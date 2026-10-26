import { WebSocketServer, WebSocket } from "ws";
import type { Server as HTTPServer } from "http";
import { parse } from "url";
import { db } from "./db";
import { interviews, proctoringLogs, interviewQuestions, users } from "@shared/schema";
import { eq, sql } from "drizzle-orm";
import * as pythonAI from "./pythonAI";
import jwt from "jsonwebtoken";

interface ClientSession {
  ws: WebSocket;
  interviewId: string;
  userId: string;
  skillGraph: Record<string, any>;
  conversationHistory: Array<{ interviewer: string; candidate: string }>;
  evidenceQuotes: Array<{ topic: string; quote: string; score: number }>;
  currentTopic: string;
  consecutiveViolations: number;
}

const activeSessions = new Map<string, ClientSession>();

export function setupInterviewWebSocket(server: HTTPServer) {
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (request, socket, head) => {
    const { pathname, query } = parse(request.url || "", true);

    if (pathname === "/ws/interview") {
      const interviewId = query.interviewId as string;
      const token = query.token as string;

      if (!interviewId) {
        socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
        socket.destroy();
        return;
      }

      let userId = "anonymous";
      if (token) {
        try {
          const secret = process.env.JWT_SECRET || "your-super-secret-jwt-key-change-this-in-production-2024";
          const decoded = jwt.verify(token, secret) as any;
          if (decoded) {
            userId = decoded.id || decoded.userId || "anonymous";
          }
        } catch (err) {
          console.warn("[WS Auth] Token verification failed, proceeding with session checks:", err);
        }
      }

      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit("connection", ws, request, { interviewId, userId });
      });
    }
  });

  wss.on("connection", async (ws: WebSocket, _request: any, context: { interviewId: string; userId: string }) => {
    const { interviewId, userId } = context;
    console.log(`[WebSocket] 🟢 Client connected to interview session: ${interviewId}`);

    // Fetch existing interview data to restore memory/state
    let existingInterview: any = null;
    try {
      const [record] = await db.select().from(interviews).where(eq(interviews.id, interviewId)).limit(1);
      existingInterview = record;
    } catch (dbErr) {
      console.error("[WebSocket] Error fetching interview record:", dbErr);
    }

    const session: ClientSession = {
      ws,
      interviewId,
      userId: existingInterview?.userId || userId,
      skillGraph: existingInterview?.skillGraph || {
        "Core Technical Concepts": { status: "UNTESTED", score: 0 },
        "Problem Solving & Architecture": { status: "UNTESTED", score: 0 },
        "Project Experience": { status: "UNTESTED", score: 0 },
        "Communication & Articulation": { status: "UNTESTED", score: 0 }
      },
      conversationHistory: [],
      evidenceQuotes: existingInterview?.evidenceQuotes || [],
      currentTopic: "Core Technical Concepts",
      consecutiveViolations: 0,
    };

    activeSessions.set(interviewId, session);

    // Fetch first question for immediate display
    let firstQuestionText = "";
    try {
      const [firstQ] = await db.select().from(interviewQuestions)
        .where(eq(interviewQuestions.interviewId, interviewId))
        .orderBy(interviewQuestions.orderIndex)
        .limit(1);
      if (firstQ?.question) {
        firstQuestionText = firstQ.question;
      }
    } catch (qErr) {
      console.warn("[WebSocket] Error fetching first question:", qErr);
    }

    if (!firstQuestionText && existingInterview?.questions && Array.isArray(existingInterview.questions) && existingInterview.questions.length > 0) {
      const q0 = existingInterview.questions[0];
      firstQuestionText = typeof q0 === 'string' ? q0 : (q0?.question || q0?.text || "");
    }

    if (!firstQuestionText) {
      firstQuestionText = "Hello! Welcome to Skillnox AI. Before we dive into technical questions, please introduce yourself, your academic background, and your key technical strengths.";
    }

    // Send connection established confirmation with initial question
    ws.send(JSON.stringify({
      type: "SESSION_READY",
      interviewId,
      integrityScore: existingInterview?.integrityScore ?? 100,
      currentTopic: session.currentTopic,
      initialQuestion: firstQuestionText,
    }));

    ws.on("message", async (data: Buffer | string) => {
      try {
        const payload = JSON.parse(data.toString());

        switch (payload.type) {
          case "HEARTBEAT":
            ws.send(JSON.stringify({ type: "PONG" }));
            break;

          case "PROCTOR_INCIDENT": {
            const { eventType, timestampSeconds, durationSeconds, severity, metadata } = payload;
            console.log(`[WebSocket Proctor] ⚠️ ${eventType} detected at ${timestampSeconds}s (severity: ${severity})`);

            let deduction = 5;
            if (eventType === "SCREEN_SHARE_STOPPED" || eventType === "AI_EXTENSION_DETECTED") {
              deduction = 20;
            } else if (eventType === "TAB_SWITCH" || eventType === "MULTIPLE_FACES") {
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
            // 1. Log incident into proctoringLogs table and update integrity score in DB
            try {
              await db.insert(proctoringLogs).values({
                interviewId,
                eventType: eventType || "GAZE_OFF_SCREEN",
                timestampSeconds: Math.round(timestampSeconds || 0),
                durationSeconds: durationSeconds ? parseFloat(durationSeconds) : null,
                severity: severity || "low",
                metadata: metadata || null,
              });

              // Deduct from interview integrity_score in DB
              const updateRes = await db.execute(sql`
                UPDATE interviews 
                SET integrity_score = GREATEST(0, COALESCE(integrity_score, 100) - ${deduction})
                WHERE id = ${interviewId}
                RETURNING integrity_score
              `);

              if (updateRes.rows && updateRes.rows.length > 0) {
                updatedScore = (updateRes.rows[0] as any).integrity_score ?? 100;
              }
            } catch (pErr) {
              console.warn("[WebSocket Proctor] DB logging warning:", pErr);
            }

            // 2. Always send warning and updated score back to candidate HUD
            try {
              let warnMsg = "Please maintain test integrity.";
              if (eventType === "FULLSCREEN_EXITED") {
                warnMsg = "Fullscreen violation! Exiting fullscreen is strictly monitored.";
              } else if (eventType === "SCREEN_SHARE_STOPPED") {
                warnMsg = "Desktop screen share stopped! Continuous screen sharing is mandatory.";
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
              }));
            } catch (wsErr) {
              console.warn("[WebSocket Proctor] Error sending warning:", wsErr);
            }
            break;
          }

          case "CANDIDATE_UTTERANCE": {
            const { transcript, timeElapsedSeconds, totalDurationSeconds } = payload;
            const candidateAnswer = (transcript || "").trim();

            if (!candidateAnswer) {
              ws.send(JSON.stringify({
                type: "AI_ERROR",
                message: "No speech detected in turn."
              }));
              return;
            }

            console.log(`[WebSocket Agent] 🎙️ Processing turn for ${interviewId} (length: ${candidateAnswer.length} chars)`);

            // Inform client the AI is thinking / reasoning
            ws.send(JSON.stringify({ type: "AI_THINKING" }));

            // 1. Execute agentic turn via Python AI
            const turnResponse = await pythonAI.agentInterviewTurn({
              interview_id: interviewId,
              candidate_answer: candidateAnswer,
              current_topic: session.currentTopic,
              interview_type: existingInterview?.type || "technical",
              time_elapsed_seconds: timeElapsedSeconds || 0,
              total_duration_seconds: totalDurationSeconds || 1200,
              skill_graph: session.skillGraph,
              conversation_history: session.conversationHistory,
            });

            if (!turnResponse) {
              ws.send(JSON.stringify({
                type: "AI_RESPONSE",
                spokenQuestion: "Thank you for explaining. Let's move to the next topic: can you discuss your experience with databases?",
                decision: "ADVANCE",
                score: 70,
                nextTopic: "Database Architecture",
                isComplete: false,
              }));
              return;
            }

            // 2. Update session memory
            session.conversationHistory.push({
              interviewer: session.currentTopic,
              candidate: candidateAnswer,
            });

            if (turnResponse.evidence_quote) {
              session.evidenceQuotes.push({
                topic: session.currentTopic,
                quote: turnResponse.evidence_quote,
                score: turnResponse.score,
              });
            }

            // Update skill graph node
            session.skillGraph[session.currentTopic] = {
              status: turnResponse.decision === "ADVANCE" ? "VERIFIED_STRONG" : "NEEDS_WORK",
              score: turnResponse.score,
              lastTestedAt: timeElapsedSeconds || 0,
            };

            if (turnResponse.next_topic && turnResponse.next_topic !== session.currentTopic) {
              session.currentTopic = turnResponse.next_topic;
            }

            // 3. Save progress asynchronously to PostgreSQL
            try {
              // Save question record
              await db.insert(interviewQuestions).values({
                interviewId,
                question: turnResponse.spoken_question,
                userAnswer: candidateAnswer,
                score: turnResponse.score,
                feedback: turnResponse.reasoning,
                orderIndex: session.conversationHistory.length,
              });

              // Update interview aggregate record
              await db.update(interviews)
                .set({
                  skillGraph: session.skillGraph,
                  evidenceQuotes: session.evidenceQuotes,
                })
                .where(eq(interviews.id, interviewId));
            } catch (dbSaveErr) {
              console.warn("[WebSocket DB Save Warning]:", dbSaveErr);
            }

            // 4. Send AI response back to candidate browser
            ws.send(JSON.stringify({
              type: "AI_RESPONSE",
              spokenQuestion: turnResponse.spoken_question,
              decision: turnResponse.decision,
              score: turnResponse.score,
              evidenceQuote: turnResponse.evidence_quote,
              nextTopic: session.currentTopic,
              isComplete: turnResponse.is_complete,
            }));
            break;
          }

          default:
            console.log(`[WebSocket] Unknown packet type: ${payload.type}`);
        }
      } catch (msgErr) {
        console.error("[WebSocket] Message parsing error:", msgErr);
      }
    });

    ws.on("close", () => {
      console.log(`[WebSocket] 🔴 Client disconnected from interview: ${interviewId}`);
      activeSessions.delete(interviewId);
    });

    ws.on("error", (err) => {
      console.error(`[WebSocket Error] on session ${interviewId}:`, err);
    });
  });

  console.log("✅ Interview WebSocket Gateway initialized on /ws/interview");
  return wss;
}
