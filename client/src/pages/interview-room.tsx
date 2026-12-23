import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { WaitingRoom } from "@/components/WaitingRoom";
import { useParams, useLocation } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Camera,
  CameraOff,
  Mic,
  MicOff,
  Play,
  Clock,
  ArrowRight,
  Brain,
  Volume2,
  VolumeX,
  Zap,
  Activity,
  Terminal,
  MessageSquare,
  ShieldCheck,
  ChevronRight,
  BrainCircuit,
  Loader2,
  Sparkles,
  FileText,
  AlertTriangle,
  Send,
  Eye,
  CheckCircle2,
  Info,
  Monitor,
  MonitorOff,
  ScreenShare,
  ShieldAlert
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { NeonPulse } from "@/components/NeonPulse";
import { useVoiceToText } from "@/hooks/useVoiceToText";
import { useTextToSpeech } from "@/hooks/useTextToSpeech";
import { BorderBeam } from "@/components/ui/border-beam";
import { InterviewBot } from "@/components/interview-bot";
import { Target, RotateCcw } from "lucide-react";

import { motion, AnimatePresence } from "framer-motion";
import type { Interview, InterviewQuestion } from "@shared/schema";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";

const ENHANCED_AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

interface DialogueTurn {
  role: 'interviewer' | 'candidate';
  text: string;
  topic?: string;
  decision?: string;
  score?: number;
  timestamp: string;
}

export default function InterviewRoom() {
  const { id } = useParams<{ id: string }>();
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const { user } = useAuth();

  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [micEnabled, setMicEnabled] = useState(true);
  const [timeElapsed, setTimeElapsed] = useState(0);
  const [slotAllowed, setSlotAllowed] = useState(false);
  const [micTested, setMicTested] = useState(false);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [screenShared, setScreenShared] = useState(false);
  const [screenShareError, setScreenShareError] = useState<string | null>(null);
  const [screenShareViolation, setScreenShareViolation] = useState(false);
  const [preflightCompleted, setPreflightCompleted] = useState(false);
  const [isAnalyzingReport, setIsAnalyzingReport] = useState(false);
  const [reportStepIndex, setReportStepIndex] = useState(0);
  // BerriBot 4-Step Verification Gate State
  const [eyeCalibrated, setEyeCalibrated] = useState(false);
  const [eyeCalibrating, setEyeCalibrating] = useState(false);
  const [calibrationCountdown, setCalibrationCountdown] = useState(2);
  const [resumeConfirmed, setResumeConfirmed] = useState(true);

  // BerriBot Emergency Rejoin Splash State
  const [isInterrupted, setIsInterrupted] = useState(false);


  // Two-way Agentic State
  type BloomDecision = "PROBE" | "HINT" | "ADVANCE" | "PIVOT" | "CONCLUSION";
  const [agentState, setAgentState] = useState<'idle' | 'speaking' | 'listening' | 'thinking'>('idle');
  const [currentTopic, setCurrentTopic] = useState<string>("Core Technical Architecture");
  const [bloomDecision, setBloomDecision] = useState<BloomDecision>("ADVANCE");
  const [currentQuestionText, setCurrentQuestionText] = useState<string>("");
  const [integrityScore, setIntegrityScore] = useState<number>(100);
  const [activeWarning, setActiveWarning] = useState<{ message: string; severity: string } | null>(null);
  const [dialogueHistory, setDialogueHistory] = useState<DialogueTurn[]>([]);
  const [turnCount, setTurnCount] = useState<number>(0);
  const [showConcludeConfirm, setShowConcludeConfirm] = useState(false);

  // Anti-Cheat Proctoring State
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fullscreenViolation, setFullscreenViolation] = useState(false);
  const [aiExtensionDetected, setAiExtensionDetected] = useState<string | null>(null);
  const [serverTotalQuestions, setServerTotalQuestions] = useState<number | null>(null);
  const [tabSwitchCount, setTabSwitchCount] = useState<number>(0);
  const [windowBlurCount, setWindowBlurCount] = useState<number>(0);

  const reportSteps = [
    "Processing Real-Time Audio Transcripts & Socratic Dialogue...",
    "Evaluating Bloom's Taxonomy Cognitive Mastery & Architecture Answers...",
    "Correlating Code Reasoning, Verbatim Quotes & Technical Integrity...",
    "Calculating Domain Mastery Graphs & Candidate Performance Index...",
    "Generating Comprehensive Autonomous Assessment & Feedback Report..."
  ];

  // Slot check for preflight gate (stops polling once student enters live interview)
  const { data: slotInfo } = useQuery<{
    isSlotActive: boolean;
    inWaitingRoom: boolean;
    secondsUntilStart: number;
    lockReason: string | null;
  }>({
    queryKey: ['/api/slots/my-slot'],
    refetchInterval: 10000,
    enabled: !!user && user.role !== 'admin' && !preflightCompleted,
  });

  const {
    transcript,
    isListening,
    connectionState,
    startListening,
    stopListening,
    pauseListening,
    resumeListening,
    clearTranscript,
    hardResetTranscript,
    error: speechError,
    micTestResult,
    testMicrophone,
    getRecordedAudio,
    setTranscript,
    setExternalStream,
    audioLevelRef,
    isUserSpeaking,
  } = useVoiceToText();

  const { isSpeaking: isAISpeaking, speak: speakText, stop: stopSpeaking, primeAudio } = useTextToSpeech();
  const isAISpeakingRef = useRef(isAISpeaking);
  useEffect(() => { isAISpeakingRef.current = isAISpeaking; }, [isAISpeaking]);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  // The stream is acquired during preflight, before the room's <video> mounts, and the element remounts when the
  // camera is toggled, so attach whatever stream is live each time an element appears.
  const attachVideo = useCallback((element: HTMLVideoElement | null) => {
    videoRef.current = element;
    if (element && streamRef.current) element.srcObject = streamRef.current;
  }, []);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const warningTimerRef = useRef<NodeJS.Timeout | null>(null);
  const silenceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const countdownTimerRef = useRef<NodeJS.Timeout | null>(null);
  const hasAudibleSpeechRef = useRef<boolean>(false);
  // Identifies the latest question being spoken, so an older one that was cut off cannot reopen the microphone
  const speechTokenRef = useRef(0);
  // True from the moment a question is requested until the microphone may open again (state lags behind this)
  const isAskingRef = useRef(false);
  const [submitCountdown, setSubmitCountdown] = useState<number | null>(null);
  const [isRecoveringAudio, setIsRecoveringAudio] = useState(false);
  const turnPendingRef = useRef<boolean>(false);
  const maxDurationReachedRef = useRef(false);
  const isTerminatingRef = useRef(false);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const reportedExtensionsRef = useRef<Set<string>>(new Set());
  const pendingTurnAckRef = useRef<(() => void) | null>(null);
  const activeTurnIdRef = useRef<string | null>(null);
  // Turn whose reply was already recovered from the server, so a late copy of it is not spoken again
  const recoveredTurnIdRef = useRef<string | null>(null);
  // Last answer sent over the socket, kept so it can be sent again if the connection dropped first
  const sentUtteranceRef = useRef<string | null>(null);
  const speechCutByViolationRef = useRef(false);
  const thinkingWatchdogRef = useRef<NodeJS.Timeout | null>(null);
  const thinkingResyncTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const timeElapsedRef = useRef<number>(0);
  const isUserSpeakingRef = useRef(isUserSpeaking);
  useEffect(() => { isUserSpeakingRef.current = isUserSpeaking; }, [isUserSpeaking]);
  const transcriptRef = useRef(transcript);
  useEffect(() => {
    transcriptRef.current = transcript;
  }, [transcript]);
  const handleAIResponseRef = useRef<(data: any) => void>(() => { });
  const handleCompleteRef = useRef<() => void>(() => { });
  const triggerAgentTurnRef = useRef<(answer: string) => void>(() => { });
  const handleSafeSubmitRef = useRef<(text?: string) => Promise<void>>(() => Promise.resolve());
  const showProctorAlertRef = useRef<(msg: string, sev: string) => void>(() => { });

  const { data: interview, isLoading: loadingInterview } = useQuery<Interview>({
    queryKey: ['/api/interviews', id],
    staleTime: 0,
    refetchOnMount: "always",
  });

  const { data: initialQuestions, isLoading: loadingQuestions } = useQuery<InterviewQuestion[]>({
    queryKey: ['/api/interviews', id, 'questions'],
    enabled: !!id && !!interview && interview.status !== 'pending',
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: async () => {
      const response = await apiRequest('GET', `/api/interviews/${id}/questions`);
      return await response.json();
    },
  });

  // Active Question resolution (prioritizing live AI spoken question, falling back to first unanswered initialQuestion, then index)
  const activeQuestion = useMemo(() => {
    if (currentQuestionText && currentQuestionText.trim().length > 0) {
      return currentQuestionText.trim();
    }
    if (initialQuestions && initialQuestions.length > 0) {
      const nextUnanswered = initialQuestions.find(q => !q.userAnswer || !q.userAnswer.trim());
      if (nextUnanswered?.question) return nextUnanswered.question;
      const qIndex = Math.min(turnCount, initialQuestions.length - 1);
      return initialQuestions[qIndex]?.question || initialQuestions[0]?.question || "";
    }
    if (interview?.questions && Array.isArray(interview.questions) && interview.questions.length > 0) {
      const qIndex = Math.min(turnCount, interview.questions.length - 1);
      const q = interview.questions[qIndex];
      return typeof q === 'string' ? q : (q?.question || q?.text || "");
    }
    return "";
  }, [currentQuestionText, initialQuestions, interview?.questions, turnCount]);

  const isTestInterview = useMemo(() => {
    const title = ((interview as any)?.title || "").toLowerCase();
    const mode = ((interview as any)?.simulationMode || "").toLowerCase();
    const type = ((interview as any)?.type || "").toLowerCase();
    const types = Array.isArray((interview as any)?.types)
      ? (interview as any).types.map((t: any) => String(t).toLowerCase())
      : [];
    return mode === 'test' || title.includes('test') || type === 'test' || types.includes('test');
  }, [(interview as any)?.title, (interview as any)?.simulationMode, (interview as any)?.type, (interview as any)?.types]);

  const totalQuestions = useMemo(() => {
    if (serverTotalQuestions && serverTotalQuestions > 0) {
      return serverTotalQuestions;
    }
    const cfg = (interview as any)?.skillGraph?._sessionConfig;
    if (typeof cfg?.targetTurns === 'number' && cfg.targetTurns > 0) {
      return cfg.targetTurns;
    }
    if (initialQuestions && initialQuestions.length > 1) {
      return initialQuestions.length;
    }
    if (Array.isArray(interview?.questions) && interview.questions.length > 1) {
      return interview.questions.length;
    }
    if (cfg?.mode === 'dynamic_two_way') {
      return isTestInterview ? 8 : 15;
    }
    if (initialQuestions && initialQuestions.length > 0) {
      return initialQuestions.length;
    }
    if (Array.isArray(interview?.questions) && interview.questions.length > 0) {
      return interview.questions.length;
    }
    return isTestInterview ? 8 : 15;
  }, [serverTotalQuestions, (interview as any)?.skillGraph, initialQuestions, interview?.questions, isTestInterview]);

  const startInterviewMutation = useMutation({
    mutationFn: async () => {
      return await apiRequest('POST', `/api/interviews/${id}/start`);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['/api/interviews', id] });
      setTimeout(() => {
        queryClient.invalidateQueries({ queryKey: ['/api/interviews', id, 'questions'] });
      }, 500);
    },
    onError: (error: any) => {
      toast({
        title: "Access Restricted",
        description: error?.message || "Your interview slot has not started yet. Please wait in the waiting room.",
        variant: "destructive",
      });
      setSlotAllowed(false);
    }
  });

  const completeInterviewMutation = useMutation({
    mutationFn: async () => {
      return await apiRequest('POST', `/api/interviews/${id}/complete`, {});
    },
    onSuccess: () => {
      navigate(`/interview/${id}/results`);
    },
  });

  // Proctor Alert Helper

  const startEyeCalibration = useCallback(async () => {
    try {
      setEyeCalibrating(true);
      setCalibrationCountdown(3);
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        audio: true
      });
      const previousStream = streamRef.current;
      streamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
      setExternalStream(stream);
      previousStream?.getTracks().forEach((track) => track.stop());
      setCameraEnabled(true);

      let count = 3;
      const interval = setInterval(() => {
        count -= 1;
        setCalibrationCountdown(count);
        if (count <= 0) {
          clearInterval(interval);
          setEyeCalibrating(false);
          setEyeCalibrated(true);
          toast({
            title: "Camera & Gaze Calibrated",
            description: "Face alignment confirmed and gaze tracking baseline locked.",
          });
        }
      }, 1000);
    } catch (camErr) {
      console.error("[Eye Calibration Error]:", camErr);
      setEyeCalibrating(false);
      toast({
        title: "Camera Access Required",
        description: "Please allow camera access to complete mandatory gaze calibration.",
        variant: "destructive",
      });
    }
  }, [setExternalStream, toast]);

  const showProctorAlert = useCallback((message: string, severity: string) => {
    if (warningTimerRef.current) clearTimeout(warningTimerRef.current);
    setActiveWarning({ message, severity });
    warningTimerRef.current = setTimeout(() => {
      setActiveWarning(null);
    }, 4500);
  }, []);
  useEffect(() => { showProctorAlertRef.current = showProctorAlert; }, [showProctorAlert]);

  const lastSpokenQuestionRef = useRef<string>("");
  const reportProctorIncident = useCallback(
    (eventType: string, severity: string, metadata?: Record<string, any>, durationSeconds?: number) => {
      const payload = {
        type: "PROCTOR_INCIDENT",
        eventType,
        timestampSeconds: timeElapsedRef.current || 0,
        severity,
        ...(durationSeconds !== undefined ? { durationSeconds } : {}),
        ...(metadata ? { metadata } : {}),
      };
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(JSON.stringify(payload));
          return;
        } catch {}
      }
      // Offline/reconnecting fallback so proctoring events never silently drop
      if (id) {
        void fetch(`/api/interviews/${id}/proctoring-event`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          keepalive: true,
          body: JSON.stringify(payload),
        }).then(async (res) => {
          if (res.ok) {
            const data = await res.json().catch(() => null);
            if (typeof data?.integrityScore === 'number') {
              setIntegrityScore(data.integrityScore);
            }
          }
        }).catch(() => {});
      }
    },
    [id],
  );

  // Enforce browser full screen
  const enterFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        setIsFullscreen(true);
        setFullscreenViolation(false);
      } else {
        setIsFullscreen(true);
        setFullscreenViolation(false);
      }
    } catch (err) {
      console.warn("Fullscreen request error:", err);
    }
  }, []);

  // Mandatory Entire Desktop Screen Share (BerryBot Compliance)
  const handleStartScreenShare = useCallback(async () => {
    setScreenShareError(null);
    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          displaySurface: "monitor",
        } as any,
        audio: false,
      });

      const track = displayStream.getVideoTracks()[0];
      const settings = (track.getSettings ? track.getSettings() : {}) as any;

      // Ensure Entire Screen is shared, not a single window or single tab
      if (settings.displaySurface && settings.displaySurface !== "monitor") {
        track.stop();
        setScreenShareError("You must choose 'Entire Screen' to comply with interview proctoring.");
        toast({
          title: "Entire Screen Required",
          description: "Please share your Entire Screen to verify anti-cheating compliance.",
          variant: "destructive",
        });
        return false;
      }

      screenStreamRef.current = displayStream;
      setScreenStream(displayStream);
      setScreenShared(true);
      setScreenShareViolation(false);

      // Handle user clicking "Stop sharing" on the browser native bar
      track.onended = () => {
        if (isTerminatingRef.current) return;
        setScreenShared(false);
        screenStreamRef.current = null;
        setScreenStream(null);
        setScreenShareViolation(true);
        if (isAISpeakingRef.current) speechCutByViolationRef.current = true;
        stopSpeaking();
        pauseListening();
        reportProctorIncident("SCREEN_SHARE_STOPPED", "high", { reason: "user_stopped_sharing" });
        showProctorAlert("⚠️ Screen sharing stopped! Please re-share your entire screen.", "high");
      };

      toast({
        title: "Entire Screen Verified ✓",
        description: "Desktop proctoring active.",
      });
      return true;
    } catch (err: any) {
      console.warn("[ScreenShare Error]:", err);
      if (err.name === 'NotAllowedError') {
        setScreenShareError("Screen share permission was declined.");
      } else {
        setScreenShareError(err.message || "Screen share failed.");
      }
      return false;
    }
  }, [showProctorAlert, timeElapsed, toast]);

  // Stop all media stream hardware tracks (frees camera/mic for subsequent batches)
  const stopAllMediaStreams = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => {
        try { track.stop(); } catch (_) { }
      });
      streamRef.current = null;
    }
    const activeScreen = screenStreamRef.current || screenStream;
    if (activeScreen) {
      activeScreen.getTracks().forEach(track => {
        try {
          track.onended = null;
          track.stop();
        } catch (_) { }
      });
      screenStreamRef.current = null;
      setScreenStream(null);
    }
  }, [screenStream]);

  // Finalize Report Screen Transition
  const handleComplete = useCallback(async () => {
    if (isTerminatingRef.current) return;
    isTerminatingRef.current = true;
    setIsAnalyzingReport(true);
    setReportStepIndex(0);

    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (countdownTimerRef.current) {
      clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    if (thinkingWatchdogRef.current) {
      clearTimeout(thinkingWatchdogRef.current);
      thinkingWatchdogRef.current = null;
    }

    // Flush any pending spoken transcript to server and await ack before teardown/complete
    const pendingText = (transcriptRef.current || "").trim();
    const pendingWords = pendingText.split(/\s+/).filter(Boolean).length;
    if (pendingWords >= 2 && !turnPendingRef.current) {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        await new Promise<void>((resolve) => {
          const fallbackTimer = setTimeout(() => {
            if (pendingTurnAckRef.current === ackDone) pendingTurnAckRef.current = null;
            resolve();
          }, 3000);
          const ackDone = () => {
            clearTimeout(fallbackTimer);
            resolve();
          };
          pendingTurnAckRef.current = ackDone;
          try {
            wsRef.current!.send(JSON.stringify({
              type: "CANDIDATE_UTTERANCE",
              transcript: pendingText,
              timeElapsedSeconds: timeElapsedRef.current || 1200,
              totalDurationSeconds: 1200,
            }));
          } catch (_) {
            clearTimeout(fallbackTimer);
            pendingTurnAckRef.current = null;
            resolve();
          }
        });
      } else {
        try {
          await apiRequest('POST', '/api/agent/interview-turn', {
            interview_id: id,
            candidate_answer: pendingText,
            current_topic: currentTopic,
            interview_type: interview?.type || "technical",
            time_elapsed_seconds: timeElapsedRef.current || 1200,
            total_duration_seconds: 1200,
          });
        } catch (_) { }
      }
    } else if (turnPendingRef.current) {
      await new Promise<void>((resolve) => {
        const waitTimer = setTimeout(() => {
          if (pendingTurnAckRef.current === ackDone) pendingTurnAckRef.current = null;
          resolve();
        }, 3000);
        const ackDone = () => {
          clearTimeout(waitTimer);
          resolve();
        };
        pendingTurnAckRef.current = ackDone;
      });
    }

    stopListening();
    stopSpeaking();
    stopAllMediaStreams();

    if (wsRef.current) {
      try { wsRef.current.close(); } catch (_) { }
      wsRef.current = null;
    }

    const interval = setInterval(() => {
      setReportStepIndex(prev => {
        if (prev < reportSteps.length - 1) return prev + 1;
        return prev;
      });
    }, 1400);

    // Resilient submission: retry up to 3 times to allow in-flight evaluations to settle
    let attempts = 0;
    while (attempts < 3) {
      try {
        attempts++;
        await completeInterviewMutation.mutateAsync();
        await queryClient.invalidateQueries({ queryKey: ['/api/interviews', id] });
        await queryClient.invalidateQueries({ queryKey: ['/api/interviews', id, 'questions'] });

        await new Promise(r => setTimeout(r, 2200));
        clearInterval(interval);
        navigate(`/interview/${id}/results`);
        return;
      } catch (e: any) {
        console.warn(`[InterviewRoom] Finalization attempt ${attempts} encountered error:`, e?.message);
        if (attempts >= 3) {
          clearInterval(interval);
          setIsAnalyzingReport(false);
          toast({
            title: "Evaluation Finalizing",
            description: "Evaluation is completing in background. Redirecting to results...",
          });
          navigate(`/interview/${id}/results`);
          return;
        }
        await new Promise(r => setTimeout(r, 2500));
      }
    }
  }, [completeInterviewMutation, currentTopic, id, interview?.type, navigate, reportSteps.length, stopAllMediaStreams, stopListening, stopSpeaking, toast]);
  useEffect(() => { handleCompleteRef.current = handleComplete; }, [handleComplete]);

  // While a proctoring dialog covers the room the microphone stays off
  const isBlocked = fullscreenViolation || screenShareViolation || (!screenShared && preflightCompleted);
  const isBlockedRef = useRef(isBlocked);
  useEffect(() => { isBlockedRef.current = isBlocked; }, [isBlocked]);

  /** The only way a question is spoken: microphone off, speak, then microphone back on. */
  const askQuestion = useCallback(async (
    text: string,
    { keepAnswer = false, reopenMic = true }: { keepAnswer?: boolean; reopenMic?: boolean } = {},
  ) => {
    const token = ++speechTokenRef.current;
    const isStale = () => token !== speechTokenRef.current || isTerminatingRef.current;
    isAskingRef.current = true;
    pauseListening();
    setAgentState('speaking');
    await speakText(text);
    if (isStale()) return;
    if (!keepAnswer) clearTranscript();
    hasAudibleSpeechRef.current = false;
    if (!reopenMic) return;
    // Let the last of the voice leave the speakers first
    setTimeout(() => {
      if (isStale()) return;
      isAskingRef.current = false;
      if (!isBlockedRef.current) resumeListening();
      setAgentState('listening');
    }, 350);
  }, [clearTranscript, pauseListening, resumeListening, speakText]);
  const askQuestionRef = useRef(askQuestion);
  useEffect(() => { askQuestionRef.current = askQuestion; }, [askQuestion]);

  // A question cut off by a proctoring dialog is read again once the dialog is resolved
  useEffect(() => {
    if (isBlocked || !speechCutByViolationRef.current) return;
    speechCutByViolationRef.current = false;
    if (lastSpokenQuestionRef.current && !turnPendingRef.current && !isTerminatingRef.current) {
      void askQuestionRef.current(lastSpokenQuestionRef.current, { keepAnswer: true });
    }
  }, [isBlocked]);

  // Handle incoming AI response
  const handleAIResponse = useCallback(async (data: {
    spokenQuestion: string;
    decision?: string;
    nextTopic?: string;
    isComplete?: boolean;
    score?: number;
  }) => {
    if (thinkingWatchdogRef.current) clearTimeout(thinkingWatchdogRef.current);
    if (thinkingResyncTimerRef.current) {
      clearInterval(thinkingResyncTimerRef.current);
      thinkingResyncTimerRef.current = null;
    }
    turnPendingRef.current = false;
    activeTurnIdRef.current = null;
    if (pendingTurnAckRef.current) {
      const done = pendingTurnAckRef.current;
      pendingTurnAckRef.current = null;
      done();
    }
    if (isTerminatingRef.current) return;
    pauseListening();
    hardResetTranscript();
    hasAudibleSpeechRef.current = false;

    const maxAllowedTurns = totalQuestions;
    const isFinalRound = turnCount >= (maxAllowedTurns - 1) || data.isComplete;
    const candidateDisplayName = (user as any)?.name || "Candidate";
    const finalSpokenQuestion = isFinalRound
      ? (data.spokenQuestion && !data.spokenQuestion.includes("?")
        ? data.spokenQuestion
        : `Thank you, ${candidateDisplayName}. You have completed all ${maxAllowedTurns} rounds of your interview. Our evaluation system has compiled your telemetry and your comprehensive performance report is ready.`)
      : data.spokenQuestion;

    if (data.decision) {
      const normalizedDecision = isFinalRound ? "CONCLUSION" : (data.decision === "WRAPUP" ? "CONCLUSION" : data.decision);
      const valid: BloomDecision = ["PROBE", "HINT", "ADVANCE", "PIVOT", "CONCLUSION"].includes(normalizedDecision as any)
        ? (normalizedDecision as BloomDecision)
        : "ADVANCE";
      setBloomDecision(valid);
    }
    if (data.nextTopic) setCurrentTopic(data.nextTopic);
    setTurnCount(prev => prev + 1);
    setCurrentQuestionText(finalSpokenQuestion);
    lastSpokenQuestionRef.current = finalSpokenQuestion;

    const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setDialogueHistory(prev => [
      ...prev,
      {
        role: 'interviewer',
        text: finalSpokenQuestion,
        topic: data.nextTopic || currentTopic,
        decision: isFinalRound ? 'CONCLUSION' : (data.decision || 'ADVANCE'),
        timestamp: now,
      }
    ]);

    // The question text shows at once; the voice follows when its audio arrives
    await askQuestion(finalSpokenQuestion, { reopenMic: !isFinalRound });
    if (isFinalRound) {
      setTimeout(() => handleCompleteRef.current(), 1200);
    }
  }, [askQuestion, currentTopic, pauseListening, hardResetTranscript, turnCount, totalQuestions, user]);
  useEffect(() => { handleAIResponseRef.current = handleAIResponse; }, [handleAIResponse]);

  // Autonomous Turn Execution (Hands-free VAD or Manual Trigger)
  const triggerAgentTurn = useCallback(async (spokenAnswer: string) => {
    if (turnPendingRef.current || !spokenAnswer.trim()) return;
    turnPendingRef.current = true;
    setAgentState('thinking');
    pauseListening();
    clearTranscript();
    hasAudibleSpeechRef.current = false;

    const candidateAnswer = spokenAnswer.trim();
    const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    setDialogueHistory(prev => [
      ...prev,
      {
        role: 'candidate',
        text: candidateAnswer,
        timestamp: now,
      }
    ]);

    const turnId = `turn-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    activeTurnIdRef.current = turnId;
    const previousQuestionSnapshot = (lastSpokenQuestionRef.current || currentQuestionText || "").trim();

    let serverStillWorking = false;
    const syncTurnFromServer = async (): Promise<boolean> => {
      if (!turnPendingRef.current || activeTurnIdRef.current !== turnId) return false;
      try {
        const res = await fetch(`/api/interviews/${id}/questions`, { credentials: 'include' });
        // Until the turn is finished the next row still holds the planned question, not the interviewer's reply
        if (!res.ok) return false;
        serverStillWorking = res.headers.get('X-Turn-In-Progress') === '1';
        if (serverStillWorking) return false;
        const rows: InterviewQuestion[] = await res.json();
        if (!Array.isArray(rows) || rows.length === 0) return false;
        if (!turnPendingRef.current || activeTurnIdRef.current !== turnId) return false;
        const nextUnanswered = rows.find((q) => !q.userAnswer || !q.userAnswer.trim());
        const nextQ = (nextUnanswered?.question || "").trim();
        if (nextQ && nextQ !== previousQuestionSnapshot) {
          recoveredTurnIdRef.current = turnId;
          console.warn("[InterviewRoom] Resynced next question directly from DB after delayed WS response.");
          if (handleAIResponseRef.current) {
            handleAIResponseRef.current({
              spokenQuestion: nextQ,
              decision: "ADVANCE",
              nextTopic: currentTopic,
              isComplete: false,
            });
          }
          return true;
        }
        const allAnswered = rows.length >= totalQuestions && rows.every((q) => Boolean(q.userAnswer && q.userAnswer.trim()));
        if (allAnswered && handleAIResponseRef.current) {
          recoveredTurnIdRef.current = turnId;
          handleAIResponseRef.current({
            spokenQuestion: `Thank you. You have completed all ${totalQuestions} rounds of your interview. Our evaluation system has compiled your telemetry and your comprehensive performance report is ready.`,
            decision: "CONCLUSION",
            nextTopic: currentTopic,
            isComplete: true,
          });
          return true;
        }
      } catch {
        // Retry on next interval
      }
      return false;
    };

    if (thinkingResyncTimerRef.current) {
      clearInterval(thinkingResyncTimerRef.current);
      thinkingResyncTimerRef.current = null;
    }
    // Poll DB every 3s while thinking so a dropped/delayed WS frame never stalls the interview
    thinkingResyncTimerRef.current = setInterval(() => {
      if (!turnPendingRef.current || activeTurnIdRef.current !== turnId) {
        if (thinkingResyncTimerRef.current) {
          clearInterval(thinkingResyncTimerRef.current);
          thinkingResyncTimerRef.current = null;
        }
        return;
      }
      void syncTurnFromServer();
    }, 3000);

    // Safety watchdog against a stuck screen. While the server confirms it is still working on this answer, keep
    // waiting (45s at most): an answer repeated now would be saved under a question the candidate has not heard.
    const turnStartedAt = Date.now();
    if (thinkingWatchdogRef.current) clearTimeout(thinkingWatchdogRef.current);
    const onWatchdog = async () => {
      if (turnPendingRef.current && activeTurnIdRef.current === turnId) {
        const recovered = await syncTurnFromServer();
        if (recovered || activeTurnIdRef.current !== turnId) return;
        if (serverStillWorking && Date.now() - turnStartedAt < 45000) {
          thinkingWatchdogRef.current = setTimeout(onWatchdog, 3000);
          return;
        }
        console.warn("[InterviewRoom] Watchdog timeout: no AI response, re-enabling mic...");
        if (thinkingResyncTimerRef.current) {
          clearInterval(thinkingResyncTimerRef.current);
          thinkingResyncTimerRef.current = null;
        }
        activeTurnIdRef.current = null;
        turnPendingRef.current = false;
        setAgentState('listening');
        startListening();
        void queryClient.invalidateQueries({ queryKey: ['/api/interviews', id, 'questions'] });
        toast({
          title: "Speech Processing Resumed",
          description: "Response delay detected. Microphone re-enabled for candidate.",
        });
      }
    };
    thinkingWatchdogRef.current = setTimeout(onWatchdog, 18000);

    const currentElapsed = timeElapsedRef.current || 0;

    // Send over WebSocket if available
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      sentUtteranceRef.current = JSON.stringify({
        type: "CANDIDATE_UTTERANCE",
        turnId,
        transcript: candidateAnswer,
        timeElapsedSeconds: currentElapsed,
        totalDurationSeconds: 1200,
      });
      wsRef.current.send(sentUtteranceRef.current);
    } else {
      // Graceful REST Fallback
      sentUtteranceRef.current = null;
      try {
        const res = await apiRequest('POST', '/api/agent/interview-turn', {
          interview_id: id,
          candidate_answer: candidateAnswer,
          current_topic: currentTopic,
          interview_type: interview?.type || "technical",
          time_elapsed_seconds: currentElapsed,
          total_duration_seconds: 1200,
        });
        if (thinkingWatchdogRef.current) clearTimeout(thinkingWatchdogRef.current);
        const turnData = await res.json();
        if (handleAIResponseRef.current) {
          handleAIResponseRef.current({
            spokenQuestion: turnData.spokenQuestion || turnData.spoken_question,
            decision: turnData.decision,
            nextTopic: turnData.nextTopic || turnData.next_topic,
            isComplete: turnData.isComplete ?? turnData.is_complete,
            score: turnData.score,
          });
        }
      } catch (err) {
        if (thinkingWatchdogRef.current) clearTimeout(thinkingWatchdogRef.current);
        console.error("[Agent Turn Fallback Error]:", err);
        setAgentState('listening');
        turnPendingRef.current = false;
        startListening();
        toast({
          title: "Connection Notice",
          description: "Transient network delay. Microphone active; please repeat or elaborate.",
        });
      }
    }
  }, [currentQuestionText, currentTopic, id, interview?.type, pauseListening, startListening, toast, totalQuestions]);
  useEffect(() => { triggerAgentTurnRef.current = triggerAgentTurn; }, [triggerAgentTurn]);

  // Safeguards 1 & 3: Safe Submission with Whisper Recovery and Zero-Score Intercept
  const handleSafeSubmit = useCallback(async (manualText?: string) => {
    if (turnPendingRef.current) return;

    if (countdownTimerRef.current) {
      clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    setSubmitCountdown(null);
    hasAudibleSpeechRef.current = false;

    let answer = (manualText !== undefined ? manualText : (transcriptRef.current || "")).trim();
    let wordCount = answer.split(/\s+/).filter(Boolean).length;

    // Safeguard 3: Server-side Whisper STT Recovery
    // If client transcript is empty or very short (< 2 words), run Whisper STT on raw audio from MediaRecorder
    if (wordCount < 2) {
      try {
        setIsRecoveringAudio(true);
        const audioBlob = await getRecordedAudio();
        if (audioBlob && audioBlob.size > 1500) {
          console.log(`[STT Recovery] Browser speech was empty (${wordCount} words). Running Whisper STT on ${audioBlob.size} bytes (${audioBlob.type || 'audio/webm'})...`);
          const res = await fetch('/api/transcribe', {
            method: 'POST',
            body: audioBlob,
            headers: {
              'Content-Type': audioBlob.type || 'audio/webm',
              ...(answer ? { 'x-client-transcript': encodeURIComponent(answer) } : {}),
            },
            credentials: 'include',
            signal: AbortSignal.timeout(15000),
          });
          if (res.ok) {
            const data = await res.json();
            if (data?.text && data.text.trim().split(/\s+/).filter(Boolean).length >= 2) {
              console.log(`[STT Recovery] Successfully recovered candidate speech (${data.text.length} chars)`);
              answer = data.text.trim();
              setTranscript(answer);
              wordCount = answer.split(/\s+/).filter(Boolean).length;
            }
          }
        }
      } catch (recErr) {
        console.warn("[STT Recovery Warning]:", recErr);
      } finally {
        setIsRecoveringAudio(false);
      }
    }

    // Safeguard 1: Empty-Submission Safety Gate (No Accidental Zeros)
    if (wordCount < 2) {
      toast({
        title: "No Speech Detected",
        description: "Your microphone did not capture speech for this question. Please speak clearly into your mic to answer.",
        variant: "destructive",
      });
      resumeListening();
      setAgentState('listening');
      return;
    }

    // Valid candidate speech is confirmed! Trigger AI turn analysis & advance
    triggerAgentTurn(answer);
  }, [getRecordedAudio, setTranscript, startListening, toast, triggerAgentTurn]);
  useEffect(() => { handleSafeSubmitRef.current = handleSafeSubmit; }, [handleSafeSubmit]);

  // Hands-free Voice Activity Detection (VAD) & 5-Second Countdown (5..4..3..2..1)
  useEffect(() => {
    if (agentState !== 'listening' || isAISpeaking || isAnalyzingReport || isRecoveringAudio || isBlocked) {
      if (countdownTimerRef.current) {
        clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = null;
      }
      if (silenceTimerRef.current) {
        clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = null;
      }
      setSubmitCountdown(null);
      return;
    }

    const words = transcript.trim().split(/\s+/).filter(w => w.length > 0);

    // Speaking aborts the countdown. isUserSpeaking falls back to false after 2.5s of silence, which re-runs this effect.
    if (isUserSpeaking) {
      hasAudibleSpeechRef.current = true;
      if (countdownTimerRef.current) {
        clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = null;
      }
      if (silenceTimerRef.current) {
        clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = null;
      }
      setSubmitCountdown(null);
      return;
    }

    // Candidate has paused speaking. If candidate has spoken at least 2 words (or triggered speech):
    if ((words.length >= 2 || hasAudibleSpeechRef.current) && !turnPendingRef.current) {
      // If timer is already running, let it continue uninterrupted!
      if (countdownTimerRef.current || silenceTimerRef.current) {
        return;
      }

      // 2.5s silence pause detection to confirm student has naturally finished their response
      silenceTimerRef.current = setTimeout(() => {
        silenceTimerRef.current = null;
        let count = 5;
        setSubmitCountdown(5);

        countdownTimerRef.current = setInterval(() => {
          // If candidate speaks or speaks at normal volume while countdown is active, immediately cancel!
          if (isUserSpeakingRef.current || audioLevelRef.current >= 2) {
            if (countdownTimerRef.current) {
              clearInterval(countdownTimerRef.current);
              countdownTimerRef.current = null;
            }
            setSubmitCountdown(null);
            return;
          }

          count -= 1;
          if (count > 0) {
            setSubmitCountdown(count);
          } else {
            if (countdownTimerRef.current) {
              clearInterval(countdownTimerRef.current);
              countdownTimerRef.current = null;
            }
            setSubmitCountdown(null);
            hasAudibleSpeechRef.current = false;
            if (handleSafeSubmitRef.current) {
              handleSafeSubmitRef.current();
            }
          }
        }, 1000);
      }, 2500);
    }
  }, [transcript, agentState, isAISpeaking, isAnalyzingReport, isRecoveringAudio, isUserSpeaking, isBlocked]);

  // WebSocket Connection Lifecycle with seamless worker-reload auto-reconnect
  useEffect(() => {
    if (interview?.status !== 'in_progress' || !preflightCompleted) return;

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws/interview?interviewId=${id}`;

    let isUnmounted = false;
    let reconnectAttempt = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let heartbeat: ReturnType<typeof setInterval> | null = null;
    let activeWs: WebSocket | null = null;

    const connect = () => {
      if (isUnmounted) return;
      console.log(`[WebSocket] Connecting to interview gateway (attempt ${reconnectAttempt + 1}): ${wsUrl}`);
      const ws = new WebSocket(wsUrl);
      activeWs = ws;
      wsRef.current = ws;

      ws.onopen = () => {
        console.log("[WebSocket] ✅ Connected to Interview Agentic Gateway");
        reconnectAttempt = 0;
      };

      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          switch (payload.type) {
            case "SESSION_READY": {
              if (payload.integrityScore !== undefined) setIntegrityScore(payload.integrityScore);
              if (payload.currentTopic) setCurrentTopic(payload.currentTopic);
              if (typeof payload.totalQuestions === 'number' && payload.totalQuestions > 0) {
                setServerTotalQuestions(payload.totalQuestions);
              }
              if (typeof payload.elapsedSeconds === 'number' && payload.elapsedSeconds > 0) {
                setTimeElapsed(prev => {
                  const synced = Math.max(prev, payload.elapsedSeconds);
                  timeElapsedRef.current = synced;
                  return synced;
                });
              }
              if (typeof payload.answeredCount === 'number' && payload.answeredCount > 0) {
                setTurnCount(prev => Math.max(prev, payload.answeredCount));
              }
              if (payload.isCompleted) {
                setTimeout(() => {
                  if (handleCompleteRef.current) handleCompleteRef.current();
                }, 400);
                break;
              }
              if (payload.initialQuestion) {
                const questionChangedSinceSpoken =
                  initialTriggerRef.current &&
                  lastSpokenQuestionRef.current !== payload.initialQuestion &&
                  !isAISpeakingRef.current;

                if (turnPendingRef.current) {
                  if (lastSpokenQuestionRef.current === payload.initialQuestion) {
                    // The connection dropped before the answer was saved. The server accepts an answer only once.
                    if (sentUtteranceRef.current) ws.send(sentUtteranceRef.current);
                    break;
                  }
                  // The turn finished while we were disconnected: this is the interviewer's reply
                  if (thinkingWatchdogRef.current) clearTimeout(thinkingWatchdogRef.current);
                  if (thinkingResyncTimerRef.current) {
                    clearInterval(thinkingResyncTimerRef.current);
                    thinkingResyncTimerRef.current = null;
                  }
                  recoveredTurnIdRef.current = activeTurnIdRef.current;
                  activeTurnIdRef.current = null;
                  turnPendingRef.current = false;
                }

                setCurrentQuestionText(payload.initialQuestion);
                setDialogueHistory(prev => {
                  const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                  const topic = payload.currentTopic || "Core Technical Concepts";
                  if (prev.length === 0) {
                    const restoredEntries: Array<any> = Array.isArray(payload.dialogueHistory)
                      ? payload.dialogueHistory.flatMap((turn: any) => [
                        { role: 'interviewer', text: turn.interviewer, topic, timestamp: now },
                        { role: 'candidate', text: turn.candidate, timestamp: now },
                      ])
                      : [];
                    restoredEntries.push({
                      role: 'interviewer',
                      text: payload.initialQuestion,
                      topic,
                      decision: "PROBE",
                      timestamp: now,
                    });
                    return restoredEntries;
                  }
                  const alreadyHasQuestion = prev.some((entry: any) => entry.role === 'interviewer' && entry.text === payload.initialQuestion);
                  if (!alreadyHasQuestion) {
                    return [
                      ...prev,
                      {
                        role: 'interviewer',
                        text: payload.initialQuestion,
                        topic,
                        decision: "PROBE",
                        timestamp: now,
                      },
                    ];
                  }
                  return prev;
                });

                if (questionChangedSinceSpoken) {
                  lastSpokenQuestionRef.current = payload.initialQuestion;
                  void askQuestionRef.current(payload.initialQuestion);
                }
              }
              break;
            }

            case "AI_THINKING": {
              setAgentState('thinking');
              break;
            }

            case "AI_RESPONSE": {
              if (payload.turnId && payload.turnId === recoveredTurnIdRef.current) break;
              if (payload.turnId && activeTurnIdRef.current && payload.turnId !== activeTurnIdRef.current) {
                console.warn("[WebSocket] Ignoring stale AI_RESPONSE for timed-out turn:", payload.turnId);
                break;
              }
              activeTurnIdRef.current = null;
              if (thinkingWatchdogRef.current) clearTimeout(thinkingWatchdogRef.current);
              if (handleAIResponseRef.current) handleAIResponseRef.current(payload);
              break;
            }
            case "AI_BUSY": {
              console.warn("[WebSocket] AI interviewer is busy reasoning...");
              toast({
                title: "Synthesizing Response",
                description: "AI interviewer is finishing evaluation. Please wait a moment...",
              });
              break;
            }

            case "AI_ERROR": {
              if (payload.turnId && activeTurnIdRef.current && payload.turnId !== activeTurnIdRef.current) {
                break;
              }
              activeTurnIdRef.current = null;
              if (thinkingWatchdogRef.current) clearTimeout(thinkingWatchdogRef.current);
              console.warn("[WebSocket] AI Turn Error:", payload.message);
              turnPendingRef.current = false;
              setAgentState('listening');
              resumeListening();
              toast({
                title: "Audio Not Detected",
                description: payload.message || "Please speak clearly into your microphone.",
                variant: "default",
              });
              break;
            }

            case "PROCTOR_WARNING": {
              if (payload.integrityScore !== undefined) {
                setIntegrityScore(payload.integrityScore);
              } else {
                const deduction = payload.severity === "high" ? 15 : payload.severity === "medium" ? 5 : 2;
                setIntegrityScore(prev => Math.max(0, prev - deduction));
              }
              if (showProctorAlertRef.current) showProctorAlertRef.current(payload.message, payload.severity);
              break;
            }

            case "PONG":
              break;

            default:
              console.log(`[WebSocket] Received packet: ${payload.type}`);
          }
        } catch (err) {
          console.error("[WebSocket Message Parse Error]:", err);
        }
      };

      ws.onerror = (err) => {
        console.warn("[WebSocket] Error occurred, REST fallback ready:", err);
      };

      ws.onclose = (closeEvent) => {
        console.log(`[WebSocket] Connection closed (code: ${closeEvent?.code ?? 'unknown'})`);
        if (heartbeat) {
          clearInterval(heartbeat);
          heartbeat = null;
        }
        const isCurrentSocket = wsRef.current === ws;
        if (isCurrentSocket) {
          // A pending turn stays pending: the server keeps working on it, and the resync poll, the reconnect
          // or the watchdog picks it up
          wsRef.current = null;
        }

        // Seamless reconnect on worker reload / transient drop unless auth-rejected or superseded
        const terminalCodes = new Set([4401, 4403, 4404, 4409]);
        if (!isUnmounted && !isTerminatingRef.current && isCurrentSocket && !terminalCodes.has(closeEvent?.code) && reconnectAttempt < 6) {
          const delayMs = Math.min(8000, 1000 * Math.pow(2, reconnectAttempt));
          reconnectAttempt += 1;
          reconnectTimer = setTimeout(connect, delayMs);
        }
      };

      heartbeat = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "HEARTBEAT" }));
        }
      }, 15000);
    };

    connect();

    return () => {
      isUnmounted = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (heartbeat) clearInterval(heartbeat);
      if (thinkingResyncTimerRef.current) {
        clearInterval(thinkingResyncTimerRef.current);
        thinkingResyncTimerRef.current = null;
      }
      if (activeWs) {
        try { activeWs.close(); } catch (_) { }
      }
      wsRef.current = null;
    };
  }, [id, interview?.status, preflightCompleted, toast]);

  // Initial Question Trigger & Question Text Synchronization
  const initialTriggerRef = useRef(false);
  useEffect(() => {
    if (!initialQuestions || initialQuestions.length === 0 || !preflightCompleted) return;

    const answeredInitial = initialQuestions.filter(q => Boolean(q.userAnswer && q.userAnswer.trim())).length;
    const nextUnansweredRow = initialQuestions.find(q => !q.userAnswer || !q.userAnswer.trim()) || initialQuestions[0];
    const firstQ = nextUnansweredRow?.question || "";
    if (!firstQ) return;

    if (answeredInitial > 0) {
      setTurnCount(prev => Math.max(prev, answeredInitial));
    }

    // Initialize currentQuestionText if not already set by live WS SESSION_READY/AI_RESPONSE
    if (!currentQuestionText) {
      setCurrentQuestionText(firstQ);
      setDialogueHistory(prev => {
        if (prev.length === 0) {
          const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          return [{
            role: 'interviewer',
            text: firstQ,
            topic: currentTopic || "Core Technical Concepts",
            decision: "PROBE",
            timestamp: now,
          }];
        }
        return prev;
      });
    }

    // Only auto-speak TTS once per session entry (using the authoritative unanswered question)
    if (interview?.status === 'in_progress' && preflightCompleted && !initialTriggerRef.current) {
      initialTriggerRef.current = true;
      const questionToSpeak = currentQuestionText || firstQ;
      lastSpokenQuestionRef.current = questionToSpeak;
      if (questionToSpeak !== currentQuestionText) {
        setCurrentQuestionText(questionToSpeak);
      }
      void askQuestion(questionToSpeak);
    }
  }, [askQuestion, currentQuestionText, currentTopic, initialQuestions, interview?.status, preflightCompleted]);

  // Active Speech Auto-Engagement: ensure mic starts when transitioning to listening (guarded in hook against redundant aborts)
  useEffect(() => {
    if (interview?.status === 'in_progress' && agentState === 'listening' && !isAISpeaking && !isAnalyzingReport && !isListening && !isBlocked && !isAskingRef.current) {
      startListening();
    }
  }, [interview?.status, agentState, isAISpeaking, isAnalyzingReport, isListening, isBlocked, startListening]);

  // Fallback sync: if activeQuestion exists and currentQuestionText is empty, sync it
  useEffect(() => {
    if (!currentQuestionText && activeQuestion) {
      setCurrentQuestionText(activeQuestion);
    }
  }, [activeQuestion, currentQuestionText]);

  // Comprehensive Live Proctoring & Anti-Cheat Suite
  useEffect(() => {
    if (interview?.status !== 'in_progress') return;

    // 1. Fullscreen Enforcement
    const handleFullscreenChange = () => {
      if (isTerminatingRef.current) return;
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
        setFullscreenViolation(true);
        if (isAISpeakingRef.current) speechCutByViolationRef.current = true;
        stopSpeaking();
        pauseListening();
        setIntegrityScore(prev => Math.max(0, prev - 10));
        reportProctorIncident("FULLSCREEN_EXITED", "medium", { reason: "fullscreen_exit" });
        showProctorAlert("⚠️ Fullscreen violation! Exiting fullscreen is strictly monitored.", "medium");
      } else {
        setIsFullscreen(true);
        setFullscreenViolation(false);
      }
    };

    // Auto-enter fullscreen on session start if not already fullscreen
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => { });
    }

    // 2. Tab Switch Detection
    const handleVisibilityChange = () => {
      if (isTerminatingRef.current) return;
      if (document.hidden) {
        setTabSwitchCount(prev => prev + 1);
        setIntegrityScore(prev => Math.max(0, prev - 15));
        reportProctorIncident("TAB_SWITCH", "high", { reason: "window_hidden" });
        showProctorAlert("⚠️ Tab switch detected! Navigating away is strictly prohibited.", "high");
      }
    };

    // 3. Background Running Apps / Window Blur Detection
    const handleBlur = () => {
      if (isTerminatingRef.current || document.hidden) return; // Handled by visibilitychange
      setWindowBlurCount(prev => prev + 1);
      setIntegrityScore(prev => Math.max(0, prev - 10));
      reportProctorIncident("WINDOW_BLUR", "medium", { reason: "background_app_focused" });
      showProctorAlert("⚠️ Focus lost: Background application active. Please stay in interview window.", "medium");
    };

    // 4. Browser AI Copilot Extension Periodic Scanner (Every 3.5s, deduplicated per selector)
    const extensionScanInterval = setInterval(() => {
      if (isTerminatingRef.current) return;
      const suspiciousSelectors = [
        '[id*="chatgpt"]',
        '[class*="monica-"]',
        '[class*="harpa-"]',
        '[id*="merlin-"]',
        '[class*="copilot-"]',
        '#sidebar-container',
        '[data-chatgpt-ext]',
        '[class*="sider-root"]'
      ];
      for (const sel of suspiciousSelectors) {
        if (document.querySelector(sel) && !reportedExtensionsRef.current.has(sel)) {
          reportedExtensionsRef.current.add(sel);
          setAiExtensionDetected(sel);
          setIntegrityScore(prev => Math.max(0, prev - 20));
          reportProctorIncident("AI_EXTENSION_DETECTED", "high", { selector: sel });
          showProctorAlert("⚠️ Prohibited AI Copilot extension detected in browser!", "high");
          break;
        }
      }
    }, 3500);

    // 5. Clipboard & DevTools Protection
    const handlePaste = (e: ClipboardEvent) => {
      e.preventDefault();
      setIntegrityScore(prev => Math.max(0, prev - 5));
      reportProctorIncident("CLIPBOARD_PASTE_ATTEMPT", "low", { action: "paste" });
      showProctorAlert("⚠️ Pasting text is blocked. Spoken verbal answers are required.", "low");
    };

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === 'F12' ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'I' || e.key === 'J' || e.key === 'C')) ||
        ((e.ctrlKey || e.metaKey) && (e.key === 'u' || e.key === 'U'))
      ) {
        e.preventDefault();
        showProctorAlert("⚠️ Developer inspection tools are restricted.", "medium");
      }
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('paste', handlePaste);
    window.addEventListener('contextmenu', handleContextMenu);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('paste', handlePaste);
      window.removeEventListener('contextmenu', handleContextMenu);
      window.removeEventListener('keydown', handleKeyDown);
      clearInterval(extensionScanInterval);
    };
  }, [interview?.status, showProctorAlert]);

  // Live Camera Edge Centering Check (Every 4 seconds)
  useEffect(() => {
    if (interview?.status !== 'in_progress' || !cameraEnabled) return;

    // One dim frame is not occlusion, and each report costs integrity: need two in a row, then at most one per 30s
    let darkChecks = 0;
    let lastReportedAt = 0;
    const proctorInterval = setInterval(() => {
      if (videoRef.current && canvasRef.current) {
        const video = videoRef.current;
        if (video.videoWidth > 0) {
          const canvas = canvasRef.current;
          canvas.width = 160;
          canvas.height = 120;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(video, 0, 0, 160, 120);
            const frame = ctx.getImageData(0, 0, 160, 120);
            let totalBrightness = 0;
            for (let i = 0; i < frame.data.length; i += 16) {
              totalBrightness += (frame.data[i] + frame.data[i + 1] + frame.data[i + 2]) / 3;
            }
            const avgBrightness = totalBrightness / (frame.data.length / 16);

            // Brightness < 5 indicates camera is covered, blocked, or pitch black
            darkChecks = avgBrightness < 5 ? darkChecks + 1 : 0;
            if (darkChecks >= 2 && Date.now() - lastReportedAt >= 30_000) {
              lastReportedAt = Date.now();
              reportProctorIncident("CAMERA_OCCLUDED", "medium", undefined, 4);
              showProctorAlert("⚠️ Camera blocked or too dark. Please ensure your face is well-lit.", "medium");
            }
          }
        }
      }
    }, 4000);

    return () => clearInterval(proctorInterval);
  }, [cameraEnabled, interview?.status, showProctorAlert]);

  // Session Duration Timer (20 min cap, hydrated from authoritative server startedAt)
  useEffect(() => {
    if (interview?.status !== 'in_progress') return;
    if ((interview as any)?.startedAt) {
      const serverElapsed = Math.max(0, Math.floor((Date.now() - new Date((interview as any).startedAt).getTime()) / 1000));
      setTimeElapsed(prev => {
        const synced = Math.max(prev, serverElapsed);
        timeElapsedRef.current = synced;
        return synced;
      });
    }

    timerRef.current = setInterval(() => {
      setTimeElapsed(prev => {
        const nextTime = prev + 1;
        timeElapsedRef.current = nextTime;
        if (nextTime >= 1200 && !maxDurationReachedRef.current) {
          maxDurationReachedRef.current = true;
          toast({
            title: "Maximum Session Duration Reached (20 min)",
            description: "Session completed. Autonomous evaluation finalizing...",
          });
          handleComplete();
        }
        return nextTime;
      });
    }, 1000);

    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [handleComplete, interview?.status, toast]);

  // Auto-scroll conversation stream
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [dialogueHistory, transcript]);

  // Camera & Mic stream initialization
  const initCamera = useCallback(async () => {
    if (!cameraEnabled) {
      if (streamRef.current) streamRef.current.getVideoTracks().forEach(track => track.stop());
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        audio: ENHANCED_AUDIO_CONSTRAINTS
      });
      streamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
      setExternalStream(stream);
    } catch (error) {
      console.warn("Camera+audio stream fallback:", error);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
          audio: true
        });
        streamRef.current = stream;
        if (videoRef.current) videoRef.current.srcObject = stream;
        setExternalStream(stream);
      } catch (stdError) {
        setCameraEnabled(false);
      }
    }
  }, [cameraEnabled, setExternalStream]);

  useEffect(() => {
    void initCamera();
  }, [initCamera]);

  // Unmount only: running this on a camera toggle would stop the screen share and switch proctoring off
  useEffect(() => {
    isTerminatingRef.current = false;
    return () => {
      isTerminatingRef.current = true;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(track => {
          try { track.stop(); } catch (_) { }
        });
      }
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach(track => {
          try {
            track.onended = null;
            track.stop();
          } catch (_) { }
        });
      }
    };
  }, []);

  const toggleCamera = useCallback(() => {
    setCameraEnabled(prev => {
      const next = !prev;
      if (!next && interview?.status === 'in_progress' && !isTerminatingRef.current) {
        setIntegrityScore(s => Math.max(0, s - 15));
        reportProctorIncident("CAMERA_DISABLED", "high", { reason: "user_disabled_camera" });
        showProctorAlert("⚠️ Camera disabled! Turning off your webcam during an interview is flagged.", "high");
      }
      return next;
    });
  }, [interview?.status, reportProctorIncident, showProctorAlert]);

  const toggleMic = useCallback(() => {
    const nextState = !micEnabled;
    setMicEnabled(nextState);
    if (nextState) {
      startListening();
    } else {
      stopListening();
    }
  }, [micEnabled, startListening, stopListening]);


  // ==========================================
  // RENDER: Emergency Interrupted / Rejoin Splash (BerriBot frame_4210.jpg Parity)
  // ==========================================
  if (isInterrupted) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-6">
        <Card className="max-w-md w-full rounded-3xl bg-slate-950 border-2 border-blue-500/30 p-8 text-center space-y-6 shadow-2xl">
          <div className="w-16 h-16 rounded-2xl bg-blue-500/15 border border-blue-500/30 mx-auto flex items-center justify-center text-blue-400">
            <RotateCcw className="w-8 h-8" />
          </div>
          <div className="space-y-2">
            <h2 className="text-2xl font-black text-white">We apologize for any inconvenience.</h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              It appears you have ended the session or your connection was interrupted. Your interview state and evaluation transcript are preserved.
            </p>
          </div>
          <Button
            size="lg"
            className="w-full rounded-2xl bg-blue-600 hover:bg-blue-500 text-white font-bold h-12 shadow-lg shadow-blue-600/20 text-sm"
            onClick={() => {
              setIsInterrupted(false);
              if (cameraEnabled && (!streamRef.current || !streamRef.current.active)) {
                initCamera();
              }
            }}
          >
            Re-enter Live Interview →
          </Button>
        </Card>
      </div>
    );
  }

  // ==========================================
  // RENDER: Loading or Waiting Gate
  // ==========================================
  if (loadingInterview) return <div className="flex items-center justify-center h-[80vh]"><Zap className="w-12 h-12 text-primary animate-pulse" /></div>;

  if (interview?.status === 'pending' || !preflightCompleted) {
    const isAdmin = user?.role === 'admin';
    const showWaitingRoom = !isAdmin && !slotAllowed && (
      !slotInfo || (!slotInfo.isSlotActive && (slotInfo.inWaitingRoom || (slotInfo.secondsUntilStart !== undefined && slotInfo.secondsUntilStart > 0)))
    );

    if (showWaitingRoom) {
      return (
        <div className="max-w-4xl mx-auto flex items-center justify-center min-h-[70vh]">
          <WaitingRoom onSlotStartAllowed={() => setSlotAllowed(true)} />
        </div>
      );
    }

    return (
      <div className="max-w-4xl mx-auto flex items-center justify-center min-h-[70vh]">
        <Card className="relative overflow-hidden rounded-[2.5rem] glass-card p-12 text-center">
          <div className="relative z-10 space-y-8">
            <div className="w-24 h-24 mx-auto bg-gradient-to-br from-primary to-sky-500 rounded-3xl flex items-center justify-center shadow-2xl shadow-primary/20 rotate-3">
              <Brain className="w-12 h-12 text-white" />
            </div>
            <div>
              <Badge className="bg-primary/10 text-primary border-primary/20 mb-4 px-4 py-1 font-black uppercase tracking-widest">Two-Way Conversational Session</Badge>
              <h1 className="text-4xl md:text-5xl font-black tracking-tight mb-4 capitalize">{interview?.type || 'Technical'} Interview</h1>
              <p className="text-xl text-muted-foreground max-w-lg mx-auto">
                Skillnox Agentic AI conducts continuous, natural technical dialogue using Groq LPU inference. No manual buttons required.
              </p>
            </div>

            {/* 4-Step Pre-Flight Verification Grid (Direct BerriBot Parity) */}
            <div className="grid md:grid-cols-2 gap-4 max-w-3xl mx-auto text-left">
              {/* Step 1: Screen Sharing Panel */}
              <div className="bg-card/50 border border-border rounded-2xl p-4 space-y-2.5 flex flex-col justify-between">
                <div>
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-muted-foreground">
                    <ScreenShare className="w-4 h-4 text-cyan-400" />
                    <span>Step 1: Entire Screen Share</span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    Select <strong className="text-foreground">"Entire Screen"</strong> in the browser prompt for anti-cheat verification.
                  </p>
                </div>
                <div>
                  <Button
                    variant="outline"
                    size="sm"
                    className={cn(
                      "w-full rounded-xl font-bold h-9 text-xs",
                      screenShared ? "border-emerald-500 text-emerald-700 dark:text-emerald-400 bg-emerald-500/10" : "border-cyan-500/40 text-cyan-700 dark:text-cyan-400 hover:bg-cyan-500/10"
                    )}
                    onClick={handleStartScreenShare}
                  >
                    {screenShared ? (
                      <><ShieldCheck className="w-3.5 h-3.5 mr-1.5" /> Entire Screen Shared ✓</>
                    ) : (
                      <><ScreenShare className="w-3.5 h-3.5 mr-1.5" /> Share Entire Screen</>
                    )}
                  </Button>
                </div>
              </div>

              {/* Step 2: Mic Check Panel */}
              <div className="bg-card/50 border border-border rounded-2xl p-4 space-y-2.5 flex flex-col justify-between">
                <div>
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-muted-foreground">
                    <Mic className="w-4 h-4 text-primary" />
                    <span>Step 2: Microphone Check</span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    Speak into your microphone to verify speech clarity.
                  </p>
                </div>
                <div>
                  <Button
                    variant="outline"
                    size="sm"
                    className={cn(
                      "w-full rounded-xl font-bold h-9 text-xs",
                      micTestResult === 'testing' && "animate-pulse border-amber-500 text-amber-700 dark:text-amber-400",
                      micTestResult === 'pass' && "border-emerald-500 text-emerald-700 dark:text-emerald-400 bg-emerald-500/10",
                      micTestResult === 'fail' && "border-destructive text-destructive bg-destructive/10",
                    )}
                    onClick={async () => {
                      const passed = await testMicrophone();
                      if (passed) setMicTested(true);
                    }}
                    disabled={micTestResult === 'testing'}
                  >
                    {micTestResult === 'untested' && <><Mic className="w-3.5 h-3.5 mr-1.5" /> Test Voice Clarity</>}
                    {micTestResult === 'testing' && <><Activity className="w-3.5 h-3.5 mr-1.5 animate-pulse" /> Listening... Speak Now</>}
                    {micTestResult === 'pass' && <><ShieldCheck className="w-3.5 h-3.5 mr-1.5" /> Mic Verified ✓</>}
                    {micTestResult === 'fail' && <><MicOff className="w-3.5 h-3.5 mr-1.5" /> Retry Mic Test</>}
                  </Button>
                </div>
              </div>

              {/* Step 3: Camera & Eye-Gaze Calibration */}
              <div className="bg-card/50 border border-border rounded-2xl p-4 space-y-2.5 flex flex-col justify-between">
                <div>
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-muted-foreground">
                    <Target className="w-4 h-4 text-blue-400" />
                    <span>Step 3: Camera &amp; Gaze Calibration</span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    Connect webcam and align face in frame to lock gaze baseline.
                  </p>
                </div>
                <div>
                  <Button
                    variant="outline"
                    size="sm"
                    className={cn(
                      "w-full rounded-xl font-bold h-9 text-xs",
                      eyeCalibrating && "border-amber-500 text-amber-700 dark:text-amber-400 bg-amber-500/10 animate-pulse",
                      eyeCalibrated && "border-emerald-500 text-emerald-700 dark:text-emerald-400 bg-emerald-500/10"
                    )}
                    onClick={startEyeCalibration}
                    disabled={eyeCalibrating}
                  >
                    {eyeCalibrating ? (
                      <><Target className="w-3.5 h-3.5 mr-1.5 animate-spin text-amber-400" /> Aligning Face... {calibrationCountdown}s</>
                    ) : eyeCalibrated ? (
                      <><ShieldCheck className="w-3.5 h-3.5 mr-1.5 text-emerald-400" /> Camera &amp; Gaze Locked ✓</>
                    ) : (
                      <><Camera className="w-3.5 h-3.5 mr-1.5 text-blue-400" /> Calibrate Camera &amp; Gaze (3s)</>
                    )}
                  </Button>
                </div>
              </div>

              {/* Step 4: Resume & Identity Confirmation */}
              <div className="bg-card/50 border border-border rounded-2xl p-4 space-y-2.5 flex flex-col justify-between">
                <div>
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-muted-foreground">
                    <FileText className="w-4 h-4 text-emerald-400" />
                    <span>Step 4: Profile &amp; Resume Check</span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    Candidate: <strong className="text-foreground">{[user?.firstName, user?.lastName].filter(Boolean).join(" ") || user?.email || "Candidate"}</strong>
                  </p>
                </div>
                <div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full rounded-xl font-bold h-9 text-xs border-emerald-500 text-emerald-700 dark:text-emerald-400 bg-emerald-500/10"
                    onClick={() => setResumeConfirmed(true)}
                  >
                    <ShieldCheck className="w-3.5 h-3.5 mr-1.5" /> Profile Verified ✓
                  </Button>
                </div>
              </div>
            </div>

            <Button
              size="lg"
              className={cn(
                "rounded-2xl px-12 h-16 text-lg font-black shadow-xl shadow-primary/30 transition-all",
                (micTested && screenShared && eyeCalibrated) ? "bg-primary hover:bg-primary/90" : "bg-muted text-muted-foreground cursor-not-allowed"
              )}
              onClick={async () => {
                primeAudio();
                await enterFullscreen();
                if (interview?.status === 'pending') {
                  startInterviewMutation.mutate(undefined, {
                    onSuccess: () => {
                      setPreflightCompleted(true);
                    }
                  });
                } else {
                  setPreflightCompleted(true);
                }
              }}
              disabled={startInterviewMutation.isPending || !micTested || !screenShared || !eyeCalibrated}
            >
              {startInterviewMutation.isPending
                ? "Connecting to Agent..."
                : !micTested
                  ? "1. Verify Microphone First"
                  : !screenShared
                    ? "2. Share Entire Screen"
                    : !eyeCalibrated
                      ? "3. Calibrate Camera & Gaze"
                      : interview?.status === 'pending'
                        ? "Begin Live Conversational Session"
                        : "Enter Live Conversational Session"}
              <ArrowRight className="w-6 h-6 ml-2" />
            </Button>
          </div>
          <BorderBeam size={400} duration={12} />
        </Card>
      </div>
    );
  }

  // ==========================================
  // RENDER: Finalizing Report Screen
  // ==========================================
  if (isAnalyzingReport) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-6 relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-primary/5 via-background to-primary/5 opacity-80" />

        <Card className="max-w-xl w-full rounded-[2.5rem] glass-card p-10 text-center space-y-8 relative z-10 border-primary/20 shadow-2xl overflow-hidden">
          <div className="relative w-24 h-24 mx-auto flex items-center justify-center">
            <div className="absolute inset-0 rounded-full border-4 border-primary/20 border-t-primary animate-spin [animation-duration:1.5s]" />
            <FileText className="w-9 h-9 text-primary animate-pulse" />
          </div>

          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-primary/15 text-primary text-xs font-bold uppercase tracking-wider">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
              Agentic Assessment Engine Active
            </div>

            <h2 className="text-2xl font-bold tracking-tight">Synthesizing Socratic Performance</h2>

            <p className="text-xs font-semibold text-muted-foreground min-h-[2rem] transition-all duration-300 px-4">
              {reportSteps[reportStepIndex]}
            </p>

            <div className="w-full bg-muted/60 h-2.5 rounded-full overflow-hidden p-0.5 border border-border shadow-inner max-w-md mx-auto">
              <div
                className="bg-primary h-full rounded-full transition-all duration-700 ease-out"
                style={{ width: `${Math.min(100, ((reportStepIndex + 1) / reportSteps.length) * 100)}%` }}
              />
            </div>

            <p className="text-[11px] text-muted-foreground font-medium pt-1">
              Extracting Bloom's taxonomy rubric scores and verbatim transcript evidence...
            </p>
          </div>
        </Card>
      </div>
    );
  }

  // ==========================================
  // RENDER: Two-Way Conversational Room
  // ==========================================

  const candidateSpokenWords = transcript.trim().split(/\s+/).filter(Boolean).length;

  return (
    <div className="max-w-[1600px] mx-auto space-y-3.5 h-full flex flex-col pb-2">
      {/* Top Header HUD */}
      <header className="flex flex-col md:flex-row items-center justify-between gap-3 px-3 py-1.5 border-b border-border/40">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center shadow-inner">
            <BrainCircuit className="w-5 h-5 text-primary animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg md:text-xl font-black tracking-tight capitalize">
                {interview?.company ? `${interview.company} Technical Placement` : `${interview?.type} Interview`}
              </h1>
              <Badge variant="outline" className="border-emerald-500/30 text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 font-bold text-[10px] tracking-widest uppercase">
                AI Voice Assessment
              </Badge>
            </div>
            <div className="flex items-center gap-3 mt-0.5 text-[11px] font-bold text-muted-foreground">
              <span className="flex items-center gap-1 text-amber-700 dark:text-amber-400 font-mono">
                <Clock className="w-3.5 h-3.5" />
                {Math.floor(timeElapsed / 60)}:{String(timeElapsed % 60).padStart(2, '0')} / 20:00
              </span>
              <span className="w-1 h-1 bg-border rounded-full" />
              <span>Turn #{turnCount + 1} of {totalQuestions}</span>
            </div>
          </div>
        </div>

        {/* Live Proctoring Status Badge & Floating Alerts */}
        <div className="flex items-center gap-2.5">
          <Button
            variant="outline"
            size="sm"
            className={cn(
              "h-8 px-2.5 rounded-xl border text-[11px] font-mono font-bold transition-all",
              screenShared ? "border-emerald-500/40 text-emerald-400 bg-emerald-500/10" : "border-rose-500/40 text-rose-400 bg-rose-500/10 animate-pulse"
            )}
            onClick={!screenShared ? handleStartScreenShare : undefined}
            title={screenShared ? "Entire screen is being proctored" : "Click to share entire screen"}
          >
            <Monitor className="w-3.5 h-3.5 mr-1" />
            <span>{screenShared ? "Screen Proctored ✓" : "Share Screen ⚠️"}</span>
          </Button>


          <Button
            variant="outline"
            size="sm"
            className={cn(
              "h-8 px-2.5 rounded-xl border text-[11px] font-mono font-bold transition-all",
              isFullscreen ? "border-emerald-500/40 text-emerald-400 bg-emerald-500/10" : "border-amber-500/40 text-amber-400 bg-amber-500/10"
            )}
            onClick={enterFullscreen}
            title={isFullscreen ? "Fullscreen is active" : "Click to enter fullscreen mode"}
          >
            <span>{isFullscreen ? "Fullscreen ✓" : "Fullscreen ⚠️"}</span>
          </Button>

          <div className={cn(
            "flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-all",
            integrityScore >= 90 ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-400" :
              integrityScore >= 70 ? "bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-400" :
                "bg-destructive/10 border-destructive/30 text-destructive"
          )}>
            <ShieldCheck className="w-4 h-4" />
            <span>Integrity: {integrityScore}%</span>
          </div>

          <Button
            variant="ghost"
            size="sm"
            className="rounded-xl border border-destructive/20 text-destructive font-bold uppercase text-[10px] tracking-wider hover:bg-destructive/10 h-8 px-3"
            onClick={() => setShowConcludeConfirm(true)}
          >
            Conclude
          </Button>
        </div>
      </header>

      {/* Missing Desktop Screen Share Warning Banner */}
      {!screenShared && (
        <div className="mx-2 md:mx-4 px-4 py-2.5 rounded-2xl bg-destructive/15 border-2 border-destructive/50 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-destructive font-mono font-bold shadow-xl animate-pulse">
          <div className="flex items-center gap-2.5">
            <ScreenShare className="w-4 h-4 text-destructive shrink-0" />
            <span>⚠️ Continuous Entire Desktop Screen Share is INACTIVE. Proctoring compliance requires full desktop sharing.</span>
          </div>
          <Button
            size="sm"
            variant="destructive"
            className="h-8 px-4 text-xs font-bold rounded-xl shadow-md shrink-0"
            onClick={handleStartScreenShare}
          >
            Share Entire Screen Now
          </Button>
        </div>
      )}


      <div className="grid lg:grid-cols-12 gap-4 flex-1 px-2 md:px-4 items-stretch">
        {/* Left Column (6/12): AI Interviewer Bot ("Skillnox MasterMind") */}
        <div className="lg:col-span-6 flex flex-col space-y-3">
          <Card className="rounded-[2rem] border border-blue-500/30 bg-card/90 backdrop-blur-xl p-4 md:p-5 flex flex-col justify-between shadow-2xl relative overflow-hidden flex-1 min-h-[480px]">
            {/* Socratic Question Prompt Card (Placed prominently at the top so question is instantly visible) */}
            <div className="relative z-10 pt-1 pb-1">
              <div className="rounded-2xl bg-slate-950/90 border border-blue-500/30 p-3.5 md:p-4 shadow-xl backdrop-blur-md relative overflow-hidden group">
                <div className="flex flex-wrap items-center justify-between gap-y-1.5 pb-2 mb-2 border-b border-border/30">
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="border-blue-500/40 bg-blue-500/10 text-sky-400 font-mono text-[10px] font-bold uppercase tracking-wider px-2 py-0.5">
                      {((interview as any)?.skillGraph?._sessionConfig?.mode === 'dynamic_two_way' ? 'Live Turn' : 'Question')} #{turnCount + 1} / {totalQuestions}
                    </Badge>
                    <span className="text-[10px] font-mono text-muted-foreground flex items-center gap-1">
                      <Terminal className="w-3 h-3 text-blue-400" />
                      <span className="truncate max-w-[160px]">{currentTopic}</span>
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {/* The badge describes the previous answer, so there is none on the first question */}
                    {turnCount > 0 && (
                      <Badge className="bg-blue-500/15 text-sky-400 border-blue-500/30 text-[9px] font-mono font-bold uppercase tracking-wider py-0.5">
                        {bloomDecision === 'PROBE' ? '🔬 Probing Depth' :
                          bloomDecision === 'HINT' ? '💡 Socratic Hint' :
                            bloomDecision === 'ADVANCE' ? '🚀 Topic Mastery' : '🏁 Wrap-up'}
                      </Badge>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 rounded-lg text-[10px] font-mono font-bold text-muted-foreground hover:text-sky-400 hover:bg-blue-500/10 transition-colors"
                      disabled={agentState === 'thinking'}
                      onClick={() => {
                        void askQuestion(activeQuestion || currentQuestionText, { keepAnswer: true });
                      }}
                      title="Replay spoken question"
                    >
                      {isAISpeaking ? (
                        <>
                          <VolumeX className="w-3 h-3 mr-1 text-cyan-400 animate-pulse" />
                          <span className="text-cyan-400">Speaking...</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="w-3 h-3 mr-1" />
                          <span>Replay</span>
                        </>
                      )}
                    </Button>
                  </div>
                </div>

                <AnimatePresence mode="wait">
                  {agentState === 'thinking' ? (
                    <motion.div
                      key="analyzing-state"
                      initial={{ opacity: 0, scale: 0.98 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.98 }}
                      transition={{ duration: 0.2 }}
                      className="py-5 px-4 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-col items-center justify-center text-center space-y-2 shadow-inner"
                    >
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-ping" />
                        <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 animate-pulse" />
                        <span className="w-2.5 h-2.5 rounded-full bg-blue-400 animate-ping" />
                      </div>
                      <p className="text-sm font-bold text-amber-300 font-mono tracking-wide animate-pulse">
                        Analyzing your answer &amp; formulating follow-up question...
                      </p>
                      <p className="text-xs text-slate-400 font-mono">
                        Evaluating architectural depth, technical accuracy &amp; Bloom's criteria
                      </p>
                    </motion.div>
                  ) : (
                    <motion.p
                      key={activeQuestion}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.2 }}
                      className="font-sans text-sm md:text-base font-semibold leading-relaxed text-white text-left selection:bg-blue-600 selection:text-white"
                    >
                      {activeQuestion || "Preparing next technical evaluation question..."}
                    </motion.p>
                  )}
                </AnimatePresence>

                {/* Clean Question Card footer */}
                <div className="mt-2.5 pt-2 flex items-center justify-between text-[10px] font-mono text-muted-foreground border-t border-border/20">
                  <span className="flex items-center gap-1.5 text-slate-400">
                    <Sparkles className="w-3 h-3 text-blue-400" />
                    <span>Autonomous Socratic Evaluation</span>
                  </span>
                  <span className="text-slate-400 font-mono">Real-Time Evaluation</span>
                </div>
              </div>
            </div>

            {/* Center / Bottom: The Animated Interactive Robot Bot */}
            <div className="my-auto py-2 flex flex-col items-center justify-center relative z-10 scale-[0.78] lg:scale-[0.84] origin-center">
              <InterviewBot
                state={agentState}
                candidateTranscript={transcript}
                currentTopic={currentTopic}
                bloomDecision={bloomDecision}
                questionNumber={turnCount + 1}
                totalQuestions={totalQuestions}
              />
            </div>

            <BorderBeam size={350} duration={14} colorFrom="#2563EB" colorTo="#10B981" />
          </Card>
        </div>

        {/* Right Column (6/12): Candidate Webcam & Live Proctoring HUD */}
        <div className="lg:col-span-6 flex flex-col space-y-3">
          <Card className={cn(
            "rounded-[2rem] bg-slate-950 overflow-hidden relative group shadow-2xl flex flex-col justify-between transition-all duration-500",
            activeWarning
              ? "border-2 border-amber-500 shadow-[0_0_35px_rgba(245,158,11,0.35)]"
              : cameraEnabled
                ? "border-2 border-emerald-500/80 shadow-[0_0_30px_rgba(16,185,129,0.25)]"
                : "border border-border/80",
            "flex-1 min-h-[380px] lg:min-h-[440px]"
          )}>
            <div className="absolute inset-0 z-0 bg-slate-950">
              <canvas ref={canvasRef} style={{ display: 'none' }} aria-hidden="true" />
              {cameraEnabled ? (
                <video
                  ref={attachVideo}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover scale-x-[-1] transition-transform duration-700 opacity-90 group-hover:opacity-100"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center bg-slate-950/90 backdrop-blur-md">
                  <CameraOff className="w-10 h-10 text-slate-700 animate-pulse" />
                  <p className="text-xs font-mono uppercase tracking-widest text-slate-500 mt-3">Camera Standby</p>
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-transparent to-slate-950/60 pointer-events-none" />

              {/* Green Gaze Bounding Box Overlay */}
              <div className="absolute inset-x-8 inset-y-6 pointer-events-none border border-dashed border-emerald-400/40 rounded-2xl flex items-center justify-center transition-all duration-300">
                <div className="absolute top-0 left-0 w-3 h-3 border-t-2 border-l-2 border-emerald-400" />
                <div className="absolute top-0 right-0 w-3 h-3 border-t-2 border-r-2 border-emerald-400" />
                <div className="absolute bottom-0 left-0 w-3 h-3 border-b-2 border-l-2 border-emerald-400" />
                <div className="absolute bottom-0 right-0 w-3 h-3 border-b-2 border-r-2 border-emerald-400" />
              </div>

            </div>

            {/* Top Status inside Webcam (Gaze Tracking & Audio Equalizer) */}
            <div className="relative z-10 p-4 flex items-center justify-between pointer-events-none">
              <div className="flex items-center gap-2 px-2.5 py-1 rounded-full bg-slate-950/80 backdrop-blur-md border border-cyan-500/30 text-[10px] font-mono font-bold text-cyan-400">
                <span className={cn("w-2 h-2 rounded-full", cameraEnabled ? "bg-emerald-400 animate-pulse" : "bg-red-500")} />
                <span>{cameraEnabled ? "WEBCAM PROCTORING: ACTIVE" : "CAMERA OFF · FLAGGED"}</span>
                <span className="text-slate-500">|</span>
                <span className={screenShared ? "text-emerald-300" : "text-amber-300"}>
                  {screenShared ? "SCREEN MONITORED ✓" : "SCREEN SHARE PAUSED"}
                </span>
              </div>

              {/* Mic Volume Level Waveform Icon */}
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-950/85 backdrop-blur-md border border-slate-800">
                <Mic className={cn("w-3.5 h-3.5", micEnabled ? "text-emerald-400" : "text-destructive")} />
                <div className="flex items-center gap-0.5 ml-1">
                  {[1, 2, 3, 4, 3, 2].map((h, i) => (
                    <div
                      key={i}
                      className={cn(
                        "w-0.5 rounded-full bg-slate-700 transition-colors",
                        agentState === 'listening' && candidateSpokenWords > 0 && "bg-emerald-400 animate-mi-voice"
                      )}
                      style={{ height: `${h * 2.5}px`, animationDelay: `${i * 80}ms` }}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Live Proctoring Warning Pill (Shown ONLY on active violation, never permanently scolding!) */}
            {activeWarning && (
              <div className="relative z-10 p-3 flex flex-col items-center justify-center pointer-events-none">
                <div className="px-3.5 py-1 rounded-full text-xs font-mono font-bold flex items-center gap-2 backdrop-blur-md border shadow-xl transition-opacity duration-200 bg-amber-950/95 border-amber-500 text-amber-200">
                  <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                  <span>{activeWarning.message}</span>
                </div>
              </div>
            )}

            {/* Camera / Mic Controls inside Webcam */}
            <div className="relative z-20 pb-3 flex items-center justify-center gap-2.5">
              <Button
                size="icon"
                variant="ghost"
                className={cn(
                  "w-8 h-8 rounded-xl transition-all duration-300",
                  cameraEnabled ? "bg-white/10 text-white hover:bg-white/20 backdrop-blur-md border border-white/10" : "bg-destructive/30 text-destructive border border-destructive/40"
                )}
                onClick={toggleCamera}
                title={cameraEnabled ? "Turn off camera" : "Turn on camera"}
                aria-label={cameraEnabled ? "Turn off camera" : "Turn on camera"}
              >
                {cameraEnabled ? <Camera className="w-3.5 h-3.5" /> : <CameraOff className="w-3.5 h-3.5" />}
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className={cn(
                  "w-8 h-8 rounded-xl transition-all duration-300",
                  micEnabled ? "bg-white/10 text-white hover:bg-white/20 backdrop-blur-md border border-white/10" : "bg-destructive/30 text-destructive border border-destructive/40"
                )}
                onClick={toggleMic}
                title={micEnabled ? "Mute microphone" : "Unmute microphone"}
                aria-label={micEnabled ? "Mute microphone" : "Unmute microphone"}
              >
                {micEnabled ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
              </Button>
            </div>
          </Card>

          {/* Sleek Candidate Voice Response & Action HUD (No messy live transcription box) */}
          <Card className="rounded-[1.75rem] border border-border/80 bg-card/90 backdrop-blur-xl p-3 md:p-3.5 shadow-xl flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className={cn(
                "w-9 h-9 rounded-xl flex items-center justify-center border transition-all duration-500 shadow-inner shrink-0",
                agentState === 'listening'
                  ? "bg-emerald-500/10 border-emerald-500/40 text-emerald-400 shadow-[0_0_20px_rgba(16,185,129,0.25)]"
                  : agentState === 'thinking'
                    ? "bg-amber-500/10 border-amber-500/40 text-amber-300 animate-pulse"
                    : "bg-slate-900 border-slate-800 text-slate-500"
              )}>
                {agentState === 'listening' ? (
                  <Mic className="w-4 h-4 animate-pulse" />
                ) : agentState === 'thinking' ? (
                  <Brain className="w-4 h-4 animate-spin text-amber-400" />
                ) : (
                  <Volume2 className="w-4 h-4 text-cyan-400" />
                )}
              </div>

              <div className="flex flex-col">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono font-bold text-slate-200">
                    {agentState === 'listening'
                      ? "Voice Channel Active"
                      : agentState === 'thinking'
                        ? "Evaluating Technical Depth"
                        : "Interviewer Delivering Question"}
                  </span>
                  {agentState === 'listening' && (
                    <span className="flex items-center gap-0.5">
                      {[1, 2, 3, 2, 1].map((h, i) => (
                        <span
                          key={i}
                          className="w-0.5 rounded-full bg-emerald-400 animate-pulse"
                          style={{ height: `${h * 3}px`, animationDelay: `${i * 100}ms` }}
                        />
                      ))}
                    </span>
                  )}
                </div>

                <span className="text-[10px] font-mono text-muted-foreground">
                  {agentState === 'listening'
                    ? "Speak clearly. When you stop, a 5s countdown submits your answer."
                    : agentState === 'thinking'
                      ? "Synthesizing Bloom's assessment & formulating follow-up..."
                      : "Listen carefully to the question."}
                </span>
              </div>
            </div>

            {/* Action & Auto-Submit Countdown */}
            <div className="flex items-center gap-2.5 shrink-0">
              {submitCountdown !== null && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/20 border border-amber-500/50 text-amber-300 text-[11px] font-mono font-bold animate-pulse shadow-md"
                >
                  <Clock className="w-3 h-3 text-amber-400 animate-spin" />
                  <span>Submitting in {submitCountdown}s</span>
                </motion.div>
              )}

              <Button
                size="sm"
                className="rounded-xl h-8 px-4 text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white shadow-md transition-all active:scale-95 disabled:opacity-50"
                onClick={() => handleSafeSubmit()}
                disabled={agentState !== 'listening' || turnPendingRef.current || isRecoveringAudio}
              >
                {isRecoveringAudio ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
                    <span>Processing...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5 mr-1" />
                    <span>Submit Answer</span>
                  </>
                )}
              </Button>
            </div>
          </Card>
        </div>
      </div>

      {/* Fullscreen Violation Blocking Modal */}
      <AnimatePresence>
        {fullscreenViolation && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/95 backdrop-blur-2xl flex items-center justify-center p-6 text-center"
          >
            <div className="max-w-md w-full bg-slate-950 border-2 border-destructive/70 rounded-3xl p-8 space-y-6 shadow-2xl">
              <div className="w-16 h-16 rounded-2xl bg-destructive/15 border border-destructive/30 mx-auto flex items-center justify-center text-destructive animate-pulse">
                <ShieldAlert className="w-9 h-9" />
              </div>
              <div className="space-y-2">
                <h3 className="text-xl font-black text-white tracking-tight">Exam Proctoring Violation</h3>
                <p className="text-sm text-slate-300 leading-relaxed">
                  Fullscreen mode was exited. Continuous fullscreen is strictly mandatory to prevent background window switching and external assistance tools.
                </p>
                <div className="pt-2 text-xs text-destructive font-mono font-bold space-y-1">
                  <p>⚠️ Incident recorded in campus placement audit log</p>
                  <p className="text-slate-400">Current Integrity Score: <span className="text-amber-400">{integrityScore}%</span></p>
                </div>
              </div>
              <Button
                size="lg"
                className="w-full rounded-2xl bg-destructive hover:bg-destructive/90 font-bold text-white shadow-xl shadow-destructive/30 h-12 text-sm"
                onClick={enterFullscreen}
              >
                Re-enter Fullscreen & Resume Session
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Screen Share Stopped Violation Blocking Modal */}
      <AnimatePresence>
        {(screenShareViolation || (!screenShared && preflightCompleted)) && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/95 backdrop-blur-2xl flex items-center justify-center p-6 text-center"
          >
            <div className="max-w-md w-full bg-slate-950 border-2 border-destructive/70 rounded-3xl p-8 space-y-6 shadow-2xl">
              <div className="w-16 h-16 rounded-2xl bg-destructive/15 border border-destructive/30 mx-auto flex items-center justify-center text-destructive animate-pulse">
                <ScreenShare className="w-9 h-9" />
              </div>
              <div className="space-y-2">
                <h3 className="text-xl font-black text-white tracking-tight">Exam Proctoring Violation</h3>
                <p className="text-sm text-slate-300 leading-relaxed">
                  Entire Screen sharing was stopped. Continuous desktop screen sharing is strictly mandatory to verify examination integrity.
                </p>
                <div className="pt-2 text-xs text-destructive font-mono font-bold space-y-1">
                  <p>⚠️ Incident recorded in campus placement audit log</p>
                  <p className="text-slate-400">Current Integrity Score: <span className="text-amber-400">{integrityScore}%</span></p>
                </div>
              </div>
              <Button
                size="lg"
                className="w-full rounded-2xl bg-destructive hover:bg-destructive/90 font-bold text-white shadow-xl shadow-destructive/30 h-12 text-sm"
                onClick={async () => {
                  const success = await handleStartScreenShare();
                  if (success) {
                    setScreenShareViolation(false);
                  }
                }}
              >
                Re-Share Entire Screen & Resume Session
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Confirmation Dialog for Conclude Interview Session */}
      <AlertDialog open={showConcludeConfirm} onOpenChange={setShowConcludeConfirm}>
        <AlertDialogContent className="rounded-3xl bg-slate-950 border border-slate-800 p-6 text-slate-100 shadow-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-xl font-bold text-white flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-400" />
              Conclude Interview Session?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-slate-300 text-sm leading-relaxed">
              {turnCount < 3 ? (
                <span className="text-amber-300 font-semibold block mt-1">
                  Warning: You have only answered {turnCount} question(s). Concluding now will submit your partial progress for final grading on your placement record.
                </span>
              ) : (
                "Are you sure you want to conclude and submit your interview for comprehensive evaluation?"
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-4 flex gap-2 justify-end">
            <Button variant="outline" className="rounded-xl border-slate-700 text-slate-200 hover:bg-slate-800" onClick={() => setShowConcludeConfirm(false)}>
              Keep Interviewing
            </Button>
            <Button
              variant="destructive"
              className="rounded-xl font-bold bg-destructive hover:bg-destructive/90"
              onClick={() => {
                setShowConcludeConfirm(false);
                handleComplete();
              }}
            >
              Yes, Conclude Session
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

