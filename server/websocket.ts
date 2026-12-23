import { WebSocketServer, WebSocket } from "ws";
import type { Server as HTTPServer } from "http";
import { parse } from "url";
import { randomUUID } from "crypto";
import { db } from "./db";
import { interviews, proctoringLogs, interviewQuestions, users, resumes } from "@shared/schema";
import { eq, sql, and, isNull, desc, gt } from "drizzle-orm";
import * as pythonAI from "./pythonAI";
import { recordCommunicationScore } from "./interview-metrics";
import { evaluationQueue } from "./evaluation-queue";
import { isTrustedOriginUrl } from "./security";
import jwt from "jsonwebtoken";
import { JWT_SECRET, passwordFingerprint } from "./auth";
import { cacheGetJson, publishCacheEvent, subscribeCacheEvent, isInterviewTurnActive, withInterviewTurnLock } from "./redis";

interface ClientSession {
  ws: WebSocket;
  connId: string;
  interviewId: string;
  userId: string;
  skillGraph: Record<string, any>;
  conversationHistory: Array<{ interviewer: string; candidate: string }>;
  evidenceQuotes: Array<{ topic: string; quote: string; score: number }>;
  currentTopic: string;
  topicTurnCount: number;
  consecutiveStruggles: number;
  topicsCovered: string[];
  recentTurnScores: Array<{ topic: string; score: number; decision: string }>;
  consecutiveViolations: number;
  isThinking?: boolean;
  lastQuestionAsked?: string;
  plannedQuestionCount?: number;
  resumeContext?: string;
  jobContext?: string;
  jobFocusSkills?: string[];
  isDynamicTwoWay?: boolean;
}

const MAX_ANSWER_CHARS = 8000;
const MAX_PROCTOR_EVENTS_PER_MINUTE = 60;

const activeSessions = new Map<string, ClientSession>();
let wsSupersedeSubscribed = false;

export function getActiveWsSessionCount(): number {
  return activeSessions.size;
}

export function setupInterviewWebSocket(server: HTTPServer) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 262_144 });

  if (!wsSupersedeSubscribed) {
    wsSupersedeSubscribed = true;
    subscribeCacheEvent("ws:supersede", (msg: { interviewId?: string; connId?: string }) => {
      if (!msg?.interviewId || !msg?.connId) return;
      const existing = activeSessions.get(msg.interviewId);
      if (existing && existing.connId !== msg.connId && existing.ws && existing.ws.readyState === WebSocket.OPEN) {
        try {
          existing.ws.send(JSON.stringify({
            type: "SESSION_SUPERSEDED",
            message: "New connection established from another client. This session has been terminated.",
          }));
          existing.ws.close(4409, "Session superseded");
        } catch {}
      }
    });
  }

  // Cloudflare Tunnel keepalive ping (prevents Cloudflare 100s idle disconnect)
  const pingInterval = setInterval(() => {
    wss.clients.forEach((ws: any) => {
      if (ws.isAlive === false) {
        return ws.terminate();
      }
      ws.isAlive = false;
      try {
        ws.ping();
      } catch {
        ws.terminate();
      }
    });
  }, 25000);

  wss.on("close", () => {
    clearInterval(pingInterval);
  });

  server.on("upgrade", (request, socket, head) => {
    const { pathname, query } = parse(request.url || "", true);

    if (pathname !== "/ws/interview") {
      // Vite's HMR server owns other upgrade paths in development; in production nothing else does
      if (process.env.NODE_ENV === "production") socket.destroy();
      return;
    }

    {
      // Browsers always send Origin on WebSocket handshakes and CORS does not apply to them,
      // so cookie-authenticated upgrades need the same origin check as HTTP mutations.
      const origin = request.headers.origin;
      if (origin && !isTrustedOriginUrl(origin)) {
        socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
        socket.destroy();
        return;
      }

      const interviewId = query.interviewId as string;
      let token = "";

      // Extract JWT strictly from httpOnly cookie header (never URL query strings)
      if (request.headers.cookie) {
        const match = request.headers.cookie.match(/(?:^|;\s*)token=([^;]+)/);
        if (match) {
          try {
            token = decodeURIComponent(match[1]);
          } catch {
            token = match[1];
          }
        }
      }

      if (!interviewId) {
        socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
        socket.destroy();
        return;
      }

      if (!token) {
        socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
        socket.destroy();
        return;
      }

      let userId = "";
      let userRole = "student";
      let tokenPwv: string | undefined;
      let tokenIat: number | undefined;
      try {
        const decoded = jwt.verify(token, JWT_SECRET) as any;
        if (decoded && (decoded.id || decoded.userId)) {
          userId = decoded.id || decoded.userId;
          userRole = decoded.role || "student";
          tokenPwv = decoded.pwv;
          tokenIat = typeof decoded.iat === "number" ? decoded.iat : undefined;
        } else {
          socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
          socket.destroy();
          return;
        }
      } catch (err) {
        socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
        socket.destroy();
        return;
      }

      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit("connection", ws, request, { interviewId, userId, userRole, tokenPwv, tokenIat });
      });
    }
  });

  wss.on("connection", async (ws: WebSocket, _request: any, context: { interviewId: string; userId: string; userRole: string; tokenPwv?: string; tokenIat?: number }) => {
    const { interviewId, userId, userRole, tokenPwv, tokenIat } = context;
    console.log(`[WebSocket] 🟢 Client connected to interview session: ${interviewId} (User: ${userId}, Role: ${userRole})`);

    (ws as any).isAlive = true;
    ws.on("pong", () => {
      (ws as any).isAlive = true;
    });
    ws.on("close", (code, reason) => {
      console.log(`[WebSocket] 🔴 Client disconnected from interview: ${interviewId} (code=${code}, reason=${reason?.toString() || 'none'})`);
      if (activeSessions.get(interviewId)?.ws === ws) {
        activeSessions.delete(interviewId);
      }
    });
    ws.on("error", (err) => {
      console.error(`[WebSocket Error] on session ${interviewId}:`, err);
    });

    // Fetch existing interview data to verify authorization and restore memory/state
    let existingInterview: any = null;
    try {
      const [record] = await db.select().from(interviews).where(eq(interviews.id, interviewId)).limit(1);
      existingInterview = record;
    } catch (dbErr) {
      console.error("[WebSocket] Error fetching interview record:", dbErr);
    }

    if (!existingInterview) {
      ws.send(JSON.stringify({ type: "ERROR", message: "Interview not found" }));
      ws.close(4404, "Interview not found");
      return;
    }

    // Fetch user from DB to verify identity, role, and token revocation (fail-closed against forged or revoked claims)
    let verifiedRole = 'student';
    try {
      const [dbUser] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!dbUser) {
        ws.send(JSON.stringify({ type: "ERROR", message: "Unauthorized - User record not found" }));
        ws.close(4401, "Unauthorized");
        return;
      }
      if (tokenPwv !== passwordFingerprint((dbUser as any).passwordHash)) {
        ws.send(JSON.stringify({ type: "ERROR", message: "Unauthorized - Session invalidated after password update" }));
        ws.close(4401, "Unauthorized");
        return;
      }
      const revokedInfo = await cacheGetJson<{ revokedAtSec?: number }>(`auth:pw-revoked:${userId}`).catch(() => null);
      if (revokedInfo?.revokedAtSec && (!tokenIat || tokenIat < revokedInfo.revokedAtSec)) {
        ws.send(JSON.stringify({ type: "ERROR", message: "Unauthorized - Session revoked" }));
        ws.close(4401, "Unauthorized");
        return;
      }
      verifiedRole = dbUser.role || 'student';
    } catch (uErr) {
      console.error("[WebSocket] DB error checking user:", uErr);
      ws.close(4500, "Internal Server Error");
      return;
    }

    // Verify ownership: candidate must own the interview, or user must be verified admin
    if (existingInterview.userId !== userId && verifiedRole !== 'admin') {
      console.warn(`[WebSocket] ⛔ Unauthorized interview access attempt: User ${userId} attempted to access interview ${interviewId} owned by ${existingInterview.userId}`);
      ws.send(JSON.stringify({ type: "ERROR", message: "Forbidden - You do not own this interview" }));
      ws.close(4403, "Forbidden");
      return;
    }

    // Verify interview status: only in_progress interviews can receive streaming data (unless admin inspecting)
    if (existingInterview.status !== 'in_progress' && verifiedRole !== 'admin') {
      console.warn(`[WebSocket] ⛔ Stream rejected: Interview ${interviewId} status is ${existingInterview.status} (must be in_progress)`);
      ws.send(JSON.stringify({ type: "ERROR", message: "Forbidden - Interview is not in progress" }));
      ws.close(4403, "Interview is not in progress");
      return;
    }

    // Supersede any existing WebSocket session for this interview across all PM2 workers
    const connId = randomUUID();
    if (activeSessions.has(interviewId)) {
      const oldSession = activeSessions.get(interviewId);
      if (oldSession && oldSession.ws && oldSession.ws !== ws && oldSession.ws.readyState === WebSocket.OPEN) {
        try {
          oldSession.ws.send(JSON.stringify({
            type: "SESSION_SUPERSEDED",
            message: "New connection established from another client. This session has been terminated."
          }));
          oldSession.ws.close(4409, "Session superseded");
        } catch (_) {}
      }
    }
    void publishCacheEvent("ws:supersede", { interviewId, connId });

    // After a dropped connection the previous answer may still be processing. Its rows and skill graph are only
    // correct once it finishes, so wait for it instead of restoring a half-saved turn.
    if (await isInterviewTurnActive(interviewId)) {
      const waitUntil = Date.now() + 25_000;
      while (ws.readyState === WebSocket.OPEN && Date.now() < waitUntil && await isInterviewTurnActive(interviewId)) {
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
      if (ws.readyState !== WebSocket.OPEN) return;
      try {
        const [fresh] = await db.select().from(interviews).where(eq(interviews.id, interviewId)).limit(1);
        if (fresh) existingInterview = fresh;
      } catch (dbErr) {
        console.warn("[WebSocket] Could not refresh the interview after the pending turn:", dbErr);
      }
    }

    // Restore prior conversation history & question list in a single query
    const restoredHistory: Array<{ interviewer: string; candidate: string }> = [];
    let existingQs: any[] = [];
    try {
      existingQs = await db.select().from(interviewQuestions)
        .where(eq(interviewQuestions.interviewId, interviewId))
        .orderBy(interviewQuestions.orderIndex);
      for (const q of existingQs) {
        if (q.question && q.userAnswer) {
          restoredHistory.push({ interviewer: q.question, candidate: q.userAnswer });
        }
      }
    } catch (hErr) {
      console.warn("[WebSocket] Error restoring conversation history:", hErr);
    }

    // Restore or fetch candidate resume highlights for adaptive follow-up questioning
    let resumeContext = "";
    try {
      const targetUserId = existingInterview?.userId || userId;
      if (targetUserId) {
        const candidateResumes = await db.select().from(resumes)
          .where(eq(resumes.userId, targetUserId))
          .orderBy(desc(resumes.createdAt))
          .limit(1);
        if (candidateResumes.length > 0) {
          const parsed = candidateResumes[0].parsedData as any;
          if (parsed?.raw) {
            resumeContext = parsed.raw.slice(0, 2000);
          } else if (candidateResumes[0].skills) {
            resumeContext = `Candidate Skills: ${JSON.stringify(candidateResumes[0].skills)}`;
          }
        }
      }
    } catch (rErr) {
      console.warn("[WebSocket] Error fetching resume context:", rErr);
    }

    const restoredTopicState = pythonAI.extractTopicStateFromSkillGraph(existingInterview?.skillGraph, "Core Technical Concepts");
    const defaultSkillDomains = {
      "Core Technical Concepts": { status: "UNTESTED", score: 0 },
      "Problem Solving & Architecture": { status: "UNTESTED", score: 0 },
      "Project Experience": { status: "UNTESTED", score: 0 },
      "Communication & Articulation": { status: "UNTESTED", score: 0 },
    };
    const existingGraph = (existingInterview?.skillGraph && typeof existingInterview.skillGraph === "object")
      ? (existingInterview.skillGraph as Record<string, any>)
      : {};
    const jobContext = pythonAI.formatInterviewJobContext(existingGraph);
    const jobFocusSkills = pythonAI.getInterviewJobFocusSkills(existingGraph);
    const isDynamicTwoWay = pythonAI.isDynamicTwoWayInterview(existingGraph);
    const hasNonMetaDomains = Object.keys(existingGraph).some((k) => !k.startsWith("_"));

    const session: ClientSession = {
      ws,
      connId,
      interviewId,
      userId: existingInterview?.userId || userId,
      skillGraph: hasNonMetaDomains ? { ...existingGraph } : { ...defaultSkillDomains, ...existingGraph },
      conversationHistory: restoredHistory,
      evidenceQuotes: existingInterview?.evidenceQuotes || [],
      currentTopic: restoredTopicState.currentTopic,
      topicTurnCount: restoredTopicState.topicTurnCount,
      consecutiveStruggles: restoredTopicState.consecutiveStruggles,
      topicsCovered: restoredTopicState.topicsCovered,
      recentTurnScores: restoredTopicState.recentTurnScores,
      consecutiveViolations: 0,
      isThinking: false,
      resumeContext,
      jobContext: jobContext || undefined,
      jobFocusSkills,
      isDynamicTwoWay,
    };

    // The socket may have closed during the lookups above; its close handler already ran, so registering would leak
    if (ws.readyState !== WebSocket.OPEN) return;
    activeSessions.set(interviewId, session);

    const computeElapsedSec = () =>
      existingInterview?.startedAt
        ? Math.max(0, Math.floor((Date.now() - new Date(existingInterview.startedAt).getTime()) / 1000))
        : 0;

    // Determine planned question budget and pick the FIRST unanswered question (not last!)
    const isTestSession = (existingInterview?.simulationMode === 'test') ||
      (existingInterview?.type === 'test') ||
      (Array.isArray((existingInterview as any)?.types) && (existingInterview as any).types.some((t: any) => String(t).toLowerCase() === 'test'));

    let activeQuestionText = "";
    let totalPlannedQuestions = pythonAI.resolveInterviewTargetTurns(existingInterview, existingQs.length);
    let answeredCount = session.conversationHistory.length;
    let allQuestionsAnswered = false;

    if (existingQs.length > 0) {
      answeredCount = Math.max(
        answeredCount,
        existingQs.filter((q) => Boolean(q.userAnswer && q.userAnswer.trim())).length,
      );
      const nextUnanswered = existingQs.find((q) => !q.userAnswer || !q.userAnswer.trim());
      if (nextUnanswered?.question) {
        activeQuestionText = nextUnanswered.question;
      } else if (answeredCount >= totalPlannedQuestions) {
        allQuestionsAnswered = true;
      } else if (existingQs[existingQs.length - 1]?.question) {
        activeQuestionText = existingQs[existingQs.length - 1].question;
      }
    }

    if (!allQuestionsAnswered && !activeQuestionText && existingInterview?.questions && Array.isArray(existingInterview.questions) && existingInterview.questions.length > 0) {
      if (!isDynamicTwoWay && existingInterview.questions.length > 1) {
        totalPlannedQuestions = existingInterview.questions.length;
      }
      if (answeredCount >= totalPlannedQuestions) {
        allQuestionsAnswered = true;
      } else {
        const idx = Math.min(answeredCount, existingInterview.questions.length - 1);
        const qTarget = existingInterview.questions[idx];
        activeQuestionText = typeof qTarget === 'string' ? qTarget : (qTarget?.question || qTarget?.text || "");
      }
    }

    if (!allQuestionsAnswered && !activeQuestionText) {
      activeQuestionText = "Hello! Welcome to Skillnox AI. Before we dive into technical questions, please introduce yourself, your academic background, and your key technical strengths.";
    }

    session.plannedQuestionCount = totalPlannedQuestions;
    session.lastQuestionAsked = activeQuestionText;

    // Send connection established confirmation with active question, dialogue memory & server-authoritative elapsed time
    ws.send(JSON.stringify({
      type: "SESSION_READY",
      interviewId,
      integrityScore: existingInterview?.integrityScore ?? 100,
      currentTopic: session.currentTopic,
      initialQuestion: activeQuestionText,
      dialogueHistory: session.conversationHistory,
      answeredCount,
      totalQuestions: totalPlannedQuestions,
      elapsedSeconds: computeElapsedSec(),
      isCompleted: allQuestionsAnswered || existingInterview?.status === 'completed',
    }));

    // Message queue ONLY serializes conversational turns so heartbeats & proctor warnings never block behind LLM latency
    let messageQueue: Promise<void> = Promise.resolve();

    let proctorWindowStart = 0;
    let proctorWindowCount = 0;
    const handleProctorIncident = async (payload: any) => {
      const now = Date.now();
      if (now - proctorWindowStart > 60_000) {
        proctorWindowStart = now;
        proctorWindowCount = 0;
      }
      if (++proctorWindowCount > MAX_PROCTOR_EVENTS_PER_MINUTE) return;

      const { timestampSeconds, durationSeconds, metadata } = payload;
      const eventType = String(payload.eventType || "GAZE_OFF_SCREEN").slice(0, 64);
      const severity = payload.severity ? String(payload.severity).slice(0, 32) : undefined;
      console.log(`[WebSocket Proctor] ⚠️ ${eventType} detected at ${timestampSeconds}s (severity: ${severity})`);

      let deduction = 5;
      if (eventType === "SCREEN_SHARE_STOPPED" || eventType === "AI_EXTENSION_DETECTED") {
        deduction = 20;
      } else if (eventType === "TAB_SWITCH" || eventType === "MULTIPLE_FACES" || eventType === "CAMERA_DISABLED") {
        deduction = 15;
      } else if (eventType === "FULLSCREEN_EXITED" || eventType === "WINDOW_BLUR" || eventType === "CAMERA_OCCLUDED") {
        deduction = 10;
      } else if (eventType === "CLIPBOARD_PASTE_ATTEMPT") {
        deduction = 5;
      } else if (severity === "medium") {
        deduction = 5;
      } else if (severity === "high") {
        deduction = 15;
      }

      session.consecutiveViolations += 1;

      let updatedScore = 100;
      let requiresReview = false;
      try {
        await db.insert(proctoringLogs).values({
          interviewId,
          eventType,
          timestampSeconds: computeElapsedSec() || Math.round(timestampSeconds || 0),
          durationSeconds: durationSeconds ? parseFloat(durationSeconds) : null,
          severity: severity || "low",
          metadata: metadata || null,
        });

        const updateRes = await db.execute(sql`
          UPDATE interviews 
          SET integrity_score = GREATEST(0, COALESCE(integrity_score, 100) - ${deduction})
          WHERE id = ${interviewId}
          RETURNING integrity_score
        `);

        if (updateRes.rows && updateRes.rows.length > 0) {
          updatedScore = (updateRes.rows[0] as any).integrity_score ?? 100;
        }
        requiresReview = updatedScore < 35;
        if (requiresReview) {
          const proctorPatch = {
            needsReview: true,
            integrityScore: updatedScore,
            lastViolation: eventType,
            flaggedAt: new Date().toISOString(),
          };
          session.skillGraph._proctoring = proctorPatch;
          await db.execute(sql`
            UPDATE interviews
            SET skill_graph = COALESCE(skill_graph, '{}'::jsonb) || jsonb_build_object('_proctoring', ${JSON.stringify(proctorPatch)}::jsonb)
            WHERE id = ${interviewId}
          `);
        }
      } catch (pErr) {
        console.warn("[WebSocket Proctor] DB logging warning:", pErr);
      }

      try {
        let warnMsg = "Please maintain test integrity.";
        if (eventType === "FULLSCREEN_EXITED") {
          warnMsg = "Fullscreen violation! Exiting fullscreen is strictly monitored.";
        } else if (eventType === "SCREEN_SHARE_STOPPED") {
          warnMsg = "Desktop screen share stopped! Continuous screen sharing is mandatory.";
        } else if (eventType === "CAMERA_DISABLED") {
          warnMsg = "Camera turned off during interview! Keep webcam active for proctoring.";
        } else if (eventType === "TAB_SWITCH") {
          warnMsg = "Tab switch detected! Navigating away from the interview tab is prohibited.";
        } else if (eventType === "WINDOW_BLUR") {
          warnMsg = "Focus lost to background application. Please stay focused on the interview room.";
        } else if (eventType === "AI_EXTENSION_DETECTED") {
          warnMsg = "Prohibited AI extension / sidebar detected. Anti-cheat flagged.";
        } else if (eventType === "CLIPBOARD_PASTE_ATTEMPT") {
          warnMsg = "Clipboard pasting is blocked. Spoken verbal answers are required.";
        } else if (eventType === "CAMERA_OCCLUDED") {
          warnMsg = "Camera feed blocked or dark. Ensure your face is clearly visible.";
        } else if (eventType === "MULTIPLE_FACES") {
          warnMsg = "Multiple people detected in webcam view.";
        } else if (eventType === "GAZE_OFF_SCREEN") {
          warnMsg = "Please keep your focus centered on the screen.";
        }

        ws.send(JSON.stringify({
          type: "PROCTOR_WARNING",
          message: warnMsg,
          severity: severity || "medium",
          violationsCount: session.consecutiveViolations,
          integrityScore: updatedScore,
          requiresReview,
        }));
      } catch (wsErr) {
        console.warn("[WebSocket Proctor] Error sending warning:", wsErr);
      }
    };

    ws.on("message", (data: Buffer | string) => {
      let payload: any;
      try {
        payload = JSON.parse(data.toString());
      } catch (parseErr) {
        console.error("[WebSocket] Message parsing error:", parseErr);
        return;
      }

      if (payload?.type === "HEARTBEAT") {
        (ws as any).isAlive = true;
        try {
          ws.send(JSON.stringify({ type: "PONG" }));
        } catch {}
        return;
      }

      if (payload?.type === "PROCTOR_INCIDENT") {
        void handleProctorIncident(payload);
        return;
      }

      messageQueue = messageQueue.then(async () => {
        try {
          switch (payload.type) {
          case "CANDIDATE_UTTERANCE": {
            const { transcript, timeElapsedSeconds, totalDurationSeconds, turnId } = payload;
            const candidateAnswer = (typeof transcript === "string" ? transcript : "").trim().slice(0, MAX_ANSWER_CHARS);

            if (!candidateAnswer) {
              ws.send(JSON.stringify({
                type: "AI_ERROR",
                message: "No speech detected in turn."
              }));
              return;
            }

            if (session.isThinking) {
              ws.send(JSON.stringify({
                type: "AI_BUSY",
                message: "AI interviewer is currently processing your previous response. Please wait."
              }));
              return;
            }

            session.isThinking = true;
            console.log(`[WebSocket Agent] 🎙️ Processing turn for ${interviewId} (length: ${candidateAnswer.length} chars)`);

            // Inform client the AI is thinking / reasoning
            ws.send(JSON.stringify({ type: "AI_THINKING" }));

            try {
              const turnLockRes = await withInterviewTurnLock(interviewId, async () => {
              const isTest = (existingInterview?.simulationMode === 'test') ||
                (String((existingInterview as any)?.type || '').toLowerCase() === 'test') ||
                (Array.isArray((existingInterview as any)?.types) && (existingInterview as any).types.some((t: any) => String(t).toLowerCase() === 'test'));
              const maxAllowedQuestions = session.plannedQuestionCount || (isTest ? 8 : 15);

              const remainingBeforeTurn = await db.select().from(interviewQuestions)
                .where(and(eq(interviewQuestions.interviewId, interviewId), isNull(interviewQuestions.userAnswer)))
                .orderBy(interviewQuestions.orderIndex);
              const totalExistingAnswered = await db.select({ id: interviewQuestions.id })
                .from(interviewQuestions)
                .where(and(eq(interviewQuestions.interviewId, interviewId), sql`${interviewQuestions.userAnswer} IS NOT NULL AND ${interviewQuestions.userAnswer} <> ''`));

              if (remainingBeforeTurn.length === 0 && totalExistingAnswered.length >= maxAllowedQuestions) {
                // Interview already reached planned question limit (e.g. client reloaded right at final turn): complete cleanly without inserting orphan rows
                await db.update(interviews)
                  .set({ status: 'completed' })
                  .where(and(eq(interviews.id, interviewId), eq(interviews.status, 'in_progress')));
                ws.send(JSON.stringify({
                  type: "AI_RESPONSE",
                  turnId,
                  spokenQuestion: `Thank you. You have completed all ${maxAllowedQuestions} rounds of your interview. Our evaluation system has compiled your telemetry and your comprehensive performance report is ready.`,
                  decision: "CONCLUSION",
                  score: 0,
                  nextTopic: session.currentTopic,
                  isComplete: true,
                }));
                return;
              }

              const remainingPlannedTopics = session.isDynamicTwoWay
                ? []
                : pythonAI.buildRemainingPlannedTopics(remainingBeforeTurn, true);
              const interviewTypesList = Array.isArray((existingInterview as any)?.types)
                ? (existingInterview as any).types.map(String)
                : [existingInterview?.type || "technical"];
              const authoritativeElapsedSec = existingInterview?.startedAt ? computeElapsedSec() : (timeElapsedSeconds || 0);

              // Claim current unanswered row atomically BEFORE calling LLM so concurrent turns cannot overwrite
              let claimedRow = remainingBeforeTurn[0] || null;
              let claimedQuestionId: string | null = claimedRow?.id || null;
              let claimedOrderIndex: number | null = claimedRow?.orderIndex ?? null;
              const currentQuestionPrompt = claimedRow?.question || session.lastQuestionAsked || session.currentTopic;

              try {
                if (claimedRow) {
                  const [claimed] = await db.update(interviewQuestions)
                    .set({ userAnswer: candidateAnswer, score: null })
                    .where(and(eq(interviewQuestions.id, claimedRow.id), isNull(interviewQuestions.userAnswer)))
                    .returning();
                  if (!claimed) {
                    ws.send(JSON.stringify({
                      type: "AI_BUSY",
                      turnId,
                      message: "This interview turn was already submitted. Please continue with the next question.",
                    }));
                    return;
                  }
                } else {
                  const allRows = await db.select().from(interviewQuestions)
                    .where(eq(interviewQuestions.interviewId, interviewId))
                    .orderBy(desc(interviewQuestions.orderIndex))
                    .limit(1);
                  const nextOrder = (allRows[0]?.orderIndex ?? -1) + 1;
                  const [inserted] = await db.insert(interviewQuestions).values({
                    interviewId,
                    question: currentQuestionPrompt,
                    userAnswer: candidateAnswer,
                    score: null,
                    round: (existingInterview?.type || "technical") as string,
                    orderIndex: nextOrder,
                  }).returning();
                  claimedRow = inserted;
                  claimedQuestionId = inserted?.id || null;
                  claimedOrderIndex = inserted?.orderIndex ?? nextOrder;
                }
              } catch (claimErr) {
                console.warn("[WebSocket] Optimistic answer claim warning:", claimErr);
              }

              // Strip internal metadata keys before sending skill graph payload to Python AI
              const { _meta: _ignoredMeta, _jobContext: _ignoredJobCtx, _sessionConfig: _ignoredSessCfg, ...cleanSkillGraph } = (session.skillGraph || {});

              // 1. Execute agentic turn via Python AI with separated resume & applied-JD contexts
              let turnResponse = await pythonAI.agentInterviewTurn({
                interview_id: interviewId,
                candidate_answer: candidateAnswer,
                current_topic: session.currentTopic,
                interview_type: existingInterview?.type || "technical",
                time_elapsed_seconds: authoritativeElapsedSec,
                total_duration_seconds: totalDurationSeconds || 1200,
                skill_graph: cleanSkillGraph,
                conversation_history: session.conversationHistory,
                resume_context: session.resumeContext,
                job_context: session.jobContext,
                job_focus_skills: session.jobFocusSkills,
                max_turns: maxAllowedQuestions,
                topic_turn_count: session.topicTurnCount,
                consecutive_struggles: session.consecutiveStruggles,
                topics_covered: session.topicsCovered,
                recent_turn_scores: session.recentTurnScores,
                remaining_planned_topics: remainingPlannedTopics,
                interview_types: interviewTypesList,
              });

              // Without a real AI judgement the turn stays unscored and goes to the evaluation queue
              const isAiScored = Boolean(turnResponse) && !turnResponse?.evaluation_pending;
              if (!turnResponse) {
                const uncoveredJdSkill = (session.jobFocusSkills || []).find(
                  (sk) => !session.topicsCovered.some((t) => t.toLowerCase() === sk.toLowerCase()) && sk.toLowerCase() !== session.currentTopic.toLowerCase()
                );
                const nextFallbackTopic = uncoveredJdSkill || remainingPlannedTopics[0]?.topic || "System Design & Scalability";
                turnResponse = {
                  decision: "ADVANCE",
                  reasoning: "Transient AI connectivity delay; response captured.",
                  score: 70,
                  evidence_quote: candidateAnswer.slice(0, 120),
                  next_topic: nextFallbackTopic,
                  spoken_question: uncoveredJdSkill
                    ? `Thank you for explaining. For this role, let's talk about ${uncoveredJdSkill}: how would you apply it in a real project and what tradeoffs matter most?`
                    : "Thank you for explaining. Let's move to the next topic: can you discuss how you design and optimize databases or APIs in your projects?",
                  is_complete: false,
                };
              }

              // 2. Update session memory & stream turn telemetry into shared Redis metrics list
              if (isAiScored) recordCommunicationScore(interviewId, turnResponse.score);
              session.conversationHistory.push({
                interviewer: currentQuestionPrompt,
                candidate: candidateAnswer,
              });

              if (session.conversationHistory.length >= maxAllowedQuestions) {
                turnResponse.is_complete = true;
                turnResponse.decision = "CONCLUSION";
                turnResponse.spoken_question = `Thank you. You have completed all ${maxAllowedQuestions} rounds of your interview. Our evaluation system has compiled your telemetry and your comprehensive performance report is ready.`;
              }

              // Remember newly generated question for next turn
              session.lastQuestionAsked = turnResponse.spoken_question;

              if (isAiScored && turnResponse.evidence_quote) {
                session.evidenceQuotes.push({
                  topic: session.currentTopic,
                  quote: turnResponse.evidence_quote,
                  score: turnResponse.score,
                });
              }

              // Update skill graph node strictly based on numeric turn score
              if (isAiScored) {
                session.skillGraph[session.currentTopic] = {
                  status: turnResponse.score >= 70 ? "VERIFIED_STRONG" : (turnResponse.score >= 50 ? "DEVELOPING" : "NEEDS_WORK"),
                  score: turnResponse.score,
                  lastTestedAt: authoritativeElapsedSec,
                };
              }

              const updatedTopicState = pythonAI.advanceTopicState(
                {
                  currentTopic: session.currentTopic,
                  topicTurnCount: session.topicTurnCount,
                  consecutiveStruggles: session.consecutiveStruggles,
                  topicsCovered: session.topicsCovered,
                  recentTurnScores: session.recentTurnScores,
                },
                turnResponse,
                candidateAnswer
              );
              session.currentTopic = updatedTopicState.currentTopic;
              session.topicTurnCount = updatedTopicState.topicTurnCount;
              session.consecutiveStruggles = updatedTopicState.consecutiveStruggles;
              session.topicsCovered = updatedTopicState.topicsCovered;
              session.recentTurnScores = updatedTopicState.recentTurnScores;
              session.skillGraph._meta = updatedTopicState;

              // 3. Persist score/feedback and queue follow-up cleanly (preserving planned curriculum on PROBE/HINT)
              try {
                const [liveRow] = await db
                  .select({ status: interviews.status })
                  .from(interviews)
                  .where(eq(interviews.id, interviewId))
                  .limit(1);

                if (liveRow?.status === 'in_progress') {
                  if (claimedQuestionId) {
                    await db.update(interviewQuestions)
                      .set({
                        userAnswer: candidateAnswer,
                        score: isAiScored ? turnResponse.score : null,
                        feedback: isAiScored ? turnResponse.reasoning : "Evaluation in progress...",
                      })
                      .where(eq(interviewQuestions.id, claimedQuestionId));
                    if (!isAiScored) {
                      void evaluationQueue.add(claimedQuestionId, candidateAnswer, currentQuestionPrompt, interviewId);
                    }
                  }

                  const remainingAfter = remainingBeforeTurn.slice(claimedRow && remainingBeforeTurn[0]?.id === claimedRow.id ? 1 : 0);
                  if (!turnResponse.is_complete && turnResponse.spoken_question && session.conversationHistory.length < maxAllowedQuestions) {
                    const isFollowUp = turnResponse.decision === "PROBE" || turnResponse.decision === "HINT";
                    if (isFollowUp && claimedOrderIndex !== null) {
                      // Preserve upcoming curriculum questions by shifting later orderIndex values down by 1
                      await db.update(interviewQuestions)
                        .set({ orderIndex: sql`${interviewQuestions.orderIndex} + 1` })
                        .where(and(eq(interviewQuestions.interviewId, interviewId), gt(interviewQuestions.orderIndex, claimedOrderIndex)));
                      await db.insert(interviewQuestions).values({
                        interviewId,
                        question: turnResponse.spoken_question,
                        round: claimedRow?.round || (existingInterview?.type || "technical"),
                        orderIndex: claimedOrderIndex + 1,
                      });
                    } else if (remainingAfter.length > 0) {
                      await db.update(interviewQuestions)
                        .set({ question: turnResponse.spoken_question })
                        .where(eq(interviewQuestions.id, remainingAfter[0].id));
                    } else {
                      const allRows = await db.select().from(interviewQuestions)
                        .where(eq(interviewQuestions.interviewId, interviewId))
                        .orderBy(desc(interviewQuestions.orderIndex))
                        .limit(1);
                      const nextOrder = (allRows[0]?.orderIndex ?? -1) + 1;
                      await db.insert(interviewQuestions).values({
                        interviewId,
                        question: turnResponse.spoken_question,
                        round: (existingInterview?.type || "technical") as string,
                        orderIndex: nextOrder,
                      });
                    }
                  }

                  await db.update(interviews)
                    .set({
                      skillGraph: session.skillGraph,
                      evidenceQuotes: session.evidenceQuotes,
                      ...(turnResponse.is_complete ? { status: 'completed' } : {}),
                    })
                    .where(and(eq(interviews.id, interviewId), eq(interviews.status, 'in_progress')));
                }
              } catch (dbSaveErr) {
                console.warn("[WebSocket DB Save Warning]:", dbSaveErr);
              }

              // 4. Send AI response back to candidate browser (echo turnId for client correlation)
              if (ws.readyState === WebSocket.OPEN) {
                try {
                  ws.send(JSON.stringify({
                    type: "AI_RESPONSE",
                    turnId,
                    spokenQuestion: turnResponse.spoken_question,
                    decision: turnResponse.decision,
                    score: isAiScored ? turnResponse.score : undefined,
                    evidenceQuote: turnResponse.evidence_quote,
                    nextTopic: session.currentTopic,
                    isComplete: turnResponse.is_complete,
                  }));
                  console.log(`[WebSocket Agent] ✅ Sent AI_RESPONSE for ${interviewId} (turn=${turnId}, decision=${turnResponse.decision}, score=${turnResponse.score}, qLen=${(turnResponse.spoken_question || '').length})`);
                } catch (sendErr) {
                  console.warn(`[WebSocket Agent] Failed to send AI_RESPONSE for ${interviewId}:`, sendErr);
                }
              } else {
                console.warn(`[WebSocket Agent] ⚠️ Socket not OPEN (state=${ws.readyState}) after saving turn for ${interviewId}; client will resync from DB on reconnect/poll.`);
              }
              }); // end withInterviewTurnLock
              if (!turnLockRes.ok) {
                ws.send(JSON.stringify({
                  type: "AI_BUSY",
                  turnId,
                  message: "AI interviewer is currently processing another response for this interview.",
                }));
              }
            } catch (agentErr: any) {
              console.error("[WebSocket Agent Turn Error]:", agentErr);
              ws.send(JSON.stringify({
                type: "AI_ERROR",
                turnId,
                message: "Speech processing encountered a transient delay. Please repeat your answer.",
              }));
            } finally {
              session.isThinking = false;
            }
            break;
          }

          default:
            console.log(`[WebSocket] Unknown packet type: ${payload.type}`);
        }
      } catch (msgErr) {
        console.error("[WebSocket] Message parsing error:", msgErr);
      }
      }).catch(err => {
        console.error("[WebSocket] Uncaught queue error:", err);
      });
    });

  });

  console.log("✅ Interview WebSocket Gateway initialized on /ws/interview");
  return wss;
}
