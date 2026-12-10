import { useState, useRef, useCallback, useEffect } from "react";

export type ConnectionState = "disconnected" | "connecting" | "connected" | "reconnecting";
export type MicTestResult = "untested" | "testing" | "pass" | "fail";

interface UseVoiceToTextReturn {
  transcript: string;
  isListening: boolean;
  isSupported: boolean;
  connectionState: ConnectionState;
  startListening: () => void;
  stopListening: () => void;
  pauseListening: () => void;
  resumeListening: () => void;
  clearTranscript: () => void;
  hardResetTranscript: () => void;
  setTranscript: (text: string) => void;
  error: string | null;
  micTestResult: MicTestResult;
  testMicrophone: () => Promise<boolean>;
  getRecordedAudio: () => Promise<Blob | null>;
  setExternalStream: (stream: MediaStream | null) => void;
  audioLevel: number;
  isUserSpeaking: boolean;
}

export function useVoiceToText(): UseVoiceToTextReturn {
  const [transcript, setTranscriptState] = useState("");
  const [isListening, setIsListening] = useState(false);
  const [audioLevel, setAudioLevel] = useState<number>(0);
  const [isUserSpeaking, setIsUserSpeaking] = useState<boolean>(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const externalStreamRef = useRef<MediaStream | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>("disconnected");
  const [error, setError] = useState<string | null>(null);
  const [micTestResult, setMicTestResult] = useState<MicTestResult>("untested");
  const recognitionRef = useRef<SpeechRecognition | null>(null);
  const speechLangRef = useRef<string>("en-IN");
  const lastProcessedIndexRef = useRef<number>(0);
  const finalTranscriptRef = useRef<string>("");
  const currentSessionFinalRef = useRef<string>("");
  const autoRestartRef = useRef(false);
  const pausedRef = useRef(false);
  const restartDelayRef = useRef(300);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const consecutiveEmptyRestartsRef = useRef(0);
  const MAX_EMPTY_RESTARTS = 60;
  const noSpeechRestartRef = useRef(false);
  const audioContextVADRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const vadIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastSpeechTimeRef = useRef<number>(0);
  const lastWebSpeechResultAtRef = useRef<number>(0);
  const lastUiAudioLevelRef = useRef<number>(0);
  const lastUiAudioEmitAtRef = useRef<number>(0);
  const whisperSyncingRef = useRef<boolean>(false);
  const lastWhisperSyncRef = useRef<number>(0);
  const attachedStreamRef = useRef<MediaStream | null>(null);
  const vadSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const recorderSessionIdRef = useRef<number>(0);
  const isRecognitionActiveRef = useRef<boolean>(false);

  const TECH_TERM_MAP: Record<string, string> = {
    "re act": "React",
    "knowed": "Node",
    "node jess": "Node.js",
    "typescript": "TypeScript",
    "javascript": "JavaScript",
    "pay thon": "Python",
    "sequel": "SQL",
    "post grass": "PostgreSQL",
    "mongodeebee": "MongoDB",
    "express jess": "Express.js",
    "skill knocks": "Skillnox",
    "get hub": "GitHub",
    "get lab": "GitLab",
    "docker": "Docker",
    "kubernetes": "Kubernetes",
    "aws": "AWS",
    "azure": "Azure",
    "api": "API",
    "rest api": "REST API",
    "json": "JSON",
    "html": "HTML",
    "css": "CSS",
    // Common misheard roll number patterns (Indian college IDs)
    "23 jk": "23JK",
    "twenty three jk": "23JK",
    "23 j k": "23JK",
    "24 jk": "24JK",
    "twenty four jk": "24JK",
    "1a": "1A",
    "one a": "1A",
    "05 h4": "05H4",
    "05 i7": "05I7",
    "05 h 4": "05H4",
    "05 i 7": "05I7",
    "zero five": "05",
    "o five": "05",
    // Common tech terms said with Indian accent
    "my sequel": "MySQL",
    "no js": "Node.js",
    "express js": "Express.js",
    "next js": "Next.js",
    "react js": "React.js",
    "angular js": "AngularJS",
    "mongo db": "MongoDB",
    "no sequel": "NoSQL",
    "github": "GitHub",
    "gitlab": "GitLab",
    "vs code": "VS Code",
    "c++": "C++",
    "c sharp": "C#"
  };

  /**
   * Normalize roll numbers spoken as separate characters back into
   * a contiguous alphanumeric string. Handles patterns like:
   *   "23 JK 1A 05 H4" → "23JK1A05H4"
   *   "twenty three JK one A zero five I seven" → "23JK1A05I7"
   */
  const normalizeRollNumbers = (text: string): string => {
    // Pattern: sequences of 2-digit numbers and 1-2 char alpha groups that look like roll numbers
    // Match "23 JK 1A 05 H4" style fragmented roll numbers
    return text.replace(
      /\b(2[34])\s*([Jj][Kk])\s*(1\s*[Aa])\s*(0\s*[0-9])\s*([A-Za-z]\s*[0-9A-Za-z]?)\b/g,
      (_, yr, jk, oneA, twoDigit, tail) => {
        return (yr + jk + oneA + twoDigit + tail).replace(/\s+/g, '').toUpperCase();
      }
    );
  };

  const cleanupTranscript = (text: string) => {
    let cleaned = text;
    // 1. Apply term map substitutions
    Object.entries(TECH_TERM_MAP).forEach(([misheard, correct]) => {
      const regex = new RegExp(`\\b${misheard}\\b`, 'gi');
      cleaned = cleaned.replace(regex, correct);
    });
    // 2. Normalize fragmented roll numbers
    cleaned = normalizeRollNumbers(cleaned);
    return cleaned;
  };

  const clearRestartTimer = () => {
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  };

  const createAndStartRecognition = useCallback((forceRestart = false) => {
    if (!("webkitSpeechRecognition" in window) && !("SpeechRecognition" in window)) {
      setError("Speech recognition not supported in this browser. Please use Google Chrome.");
      setConnectionState("disconnected");
      setIsListening(false);
      return;
    }

    if (pausedRef.current || !autoRestartRef.current) {
      return;
    }

    // Never abort a healthy, actively running SpeechRecognition instance unless explicitly forced
    if (!forceRestart && recognitionRef.current && isRecognitionActiveRef.current) {
      setIsListening(true);
      return;
    }

    // Clean up existing instance safely using stop() before replacing (avoids Chrome IPC abort lockups)
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onresult = null;
        recognitionRef.current.onstart = null;
        recognitionRef.current.stop();
      } catch (e) {
        // ignore
      }
      recognitionRef.current = null;
      isRecognitionActiveRef.current = false;
    }

    const SpeechRecognition = (window as any).webkitSpeechRecognition || (window as any).SpeechRecognition;
    const recognition = new SpeechRecognition();

    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = speechLangRef.current || "en-IN";
    if ("maxAlternatives" in recognition) {
      (recognition as any).maxAlternatives = 1;
    }

    recognition.onstart = () => {
      isRecognitionActiveRef.current = true;
      setIsListening(true);
      setConnectionState("connected");
      setError(null);
      restartDelayRef.current = 300;
    };

    recognition.onspeechstart = () => {
      lastSpeechTimeRef.current = Date.now();
      setIsUserSpeaking(true);
    };

    (recognition as any).onsoundstart = () => {
      lastSpeechTimeRef.current = Date.now();
      setIsUserSpeaking(true);
    };

    recognition.onresult = (event: SpeechRecognitionEvent) => {
      consecutiveEmptyRestartsRef.current = 0;
      restartDelayRef.current = 300;
      lastSpeechTimeRef.current = Date.now();
      lastWebSpeechResultAtRef.current = Date.now();
      setIsUserSpeaking(true);

      let currentFinal = "";
      let currentInterim = "";

      for (let i = 0; i < event.results.length; i++) {
        const result = event.results[i];
        const transcriptText = result[0].transcript;
        if (result.isFinal) {
          currentFinal += transcriptText + " ";
        } else {
          currentInterim += transcriptText + " ";
        }
      }

      currentSessionFinalRef.current = currentFinal;
      const combined = (finalTranscriptRef.current + " " + currentFinal + " " + currentInterim).replace(/\s+/g, ' ').trim();
      const fullTranscript = cleanupTranscript(combined);
      setTranscriptState(fullTranscript);
    };

    recognition.onerror = (event: any) => {
      const errType = event.error;
      console.warn(`[VoiceToText] Speech recognition error: ${errType}`);

      if (errType === 'not-allowed' || errType === 'service-not-allowed') {
        autoRestartRef.current = false;
        pausedRef.current = false;
        setError("Microphone access denied. Please click the camera/microphone icon in your browser address bar and allow mic access.");
        setConnectionState("disconnected");
        setIsListening(false);
      } else if (errType === 'audio-capture') {
        autoRestartRef.current = false;
        pausedRef.current = false;
        setError("No microphone detected. Please connect a microphone.");
        setConnectionState("disconnected");
        setIsListening(false);
      } else if (errType === 'network') {
        // Fallback between en-IN and en-US
        speechLangRef.current = speechLangRef.current === "en-IN" ? "en-US" : "en-IN";
        console.warn(`[VoiceToText] Network error on speech endpoint, switching to ${speechLangRef.current}`);
        setConnectionState("reconnecting");
      } else if (errType === 'no-speech') {
        noSpeechRestartRef.current = true;
      }
    };

    recognition.onend = () => {
      isRecognitionActiveRef.current = false;
      console.log(`[VoiceToText] recognition ended. autoRestart=${autoRestartRef.current}, paused=${pausedRef.current}`);

      if (currentSessionFinalRef.current) {
        finalTranscriptRef.current = (finalTranscriptRef.current + " " + currentSessionFinalRef.current).replace(/\s+/g, ' ').trim();
        currentSessionFinalRef.current = "";
      }

      if (pausedRef.current) {
        setIsListening(false);
        return;
      }

      if (autoRestartRef.current) {
        consecutiveEmptyRestartsRef.current++;
        noSpeechRestartRef.current = false;

        setConnectionState("reconnecting");
        clearRestartTimer();
        const backoffDelay = Math.min(1200, 180 + Math.min(consecutiveEmptyRestartsRef.current, 5) * 120);
        restartTimerRef.current = setTimeout(() => {
          restartTimerRef.current = null;
          if (autoRestartRef.current && !pausedRef.current) {
            createAndStartRecognition(true);
          } else {
            setIsListening(false);
            setConnectionState("disconnected");
          }
        }, backoffDelay);
      } else {
        setIsListening(false);
        setConnectionState("disconnected");
      }
    };

    try {
      recognition.start();
      recognitionRef.current = recognition;
      isRecognitionActiveRef.current = true;
      setIsListening(true);
      setConnectionState("connected");
      if (typeof window !== "undefined") {
        (window as any).__skillnoxSpeech = recognition;
        (window as any).__simulateCandidateSpeech = (text: string, isFinal = true) => {
          if (recognition.onresult) {
            const fakeEvent = {
              results: [
                Object.assign([{ transcript: text }], { isFinal })
              ],
              resultIndex: 0
            };
            recognition.onresult(fakeEvent as any);
          }
        };
      }
    } catch (e: any) {
      console.warn("[VoiceToText] Failed to start recognition:", e);
    }
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined") {
      (window as any).__injectTranscript = (text: string) => {
        finalTranscriptRef.current = text;
        currentSessionFinalRef.current = "";
        setTranscriptState(text);
      };
    }
  }, []);

  const startMediaRecorder = useCallback(async () => {
    try {
      // If already recording, don't restart or clear chunks
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === "recording") {
        return;
      }
      // If recorder exists but is paused, just resume it (preserving chunks)
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === "paused") {
        mediaRecorderRef.current.resume();
        console.log("[VoiceToText] MediaRecorder resumed (chunks preserved)");
        return;
      }
      // Fresh recording session — clear any stale chunks
      audioChunksRef.current = [];

      // Priority 1: Reuse audio tracks from shared camera/mic stream
      if (externalStreamRef.current) {
        const extAudioTracks = externalStreamRef.current.getAudioTracks();
        if (extAudioTracks.length > 0 && extAudioTracks.every(t => t.readyState === 'live')) {
          mediaStreamRef.current = new MediaStream(extAudioTracks);
          console.log("[VoiceToText] Using shared camera microphone stream");
        }
      }

      // Priority 2: Validate existing stream
      if (mediaStreamRef.current) {
        const tracks = mediaStreamRef.current.getAudioTracks();
        if (tracks.length === 0 || tracks.some(t => t.readyState === 'ended')) {
          console.log("[VoiceToText] Audio stream track ended, acquiring new stream");
          mediaStreamRef.current = null;
        }
      }

      // Priority 3: Acquire dedicated audio stream if no shared stream
      if (!mediaStreamRef.current) {
        console.log("[VoiceToText] Acquiring dedicated getUserMedia({ audio: true }) stream");
        mediaStreamRef.current = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      let options: MediaRecorderOptions = { audioBitsPerSecond: 32000 };
      if (typeof MediaRecorder.isTypeSupported === 'function') {
        if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) {
          options.mimeType = 'audio/webm;codecs=opus';
        } else if (MediaRecorder.isTypeSupported('audio/mp4')) {
          options.mimeType = 'audio/mp4';
        }
      }

      const sessionId = ++recorderSessionIdRef.current;
      const recorder = new MediaRecorder(mediaStreamRef.current, options);
      recorder.ondataavailable = (event) => {
        if (recorderSessionIdRef.current !== sessionId) return;
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };
      recorder.onerror = (err) => {
        console.warn("[VoiceToText] MediaRecorder error:", err);
      };
      recorder.start(500); // 500ms chunks
      mediaRecorderRef.current = recorder;
      console.log(`[VoiceToText] MediaRecorder started fresh (session=${sessionId}, mime=${recorder.mimeType || 'default'})`);

      // Always re-bind AudioContext AnalyserNode when mediaStreamRef changes or context closed
      try {
        if (!audioContextVADRef.current || audioContextVADRef.current.state === 'closed') {
          const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
          audioContextVADRef.current = new AudioContextClass();
          analyserRef.current = null;
          vadSourceRef.current = null;
          attachedStreamRef.current = null;
        }
        if (audioContextVADRef.current.state === 'suspended') {
          await audioContextVADRef.current.resume().catch(() => {});
        }
        if (
          mediaStreamRef.current &&
          (attachedStreamRef.current !== mediaStreamRef.current || !analyserRef.current || analyserRef.current.context.state === 'closed')
        ) {
          if (vadSourceRef.current) {
            try { vadSourceRef.current.disconnect(); } catch {}
            vadSourceRef.current = null;
          }
          const source = audioContextVADRef.current.createMediaStreamSource(mediaStreamRef.current);
          const analyser = audioContextVADRef.current.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          vadSourceRef.current = source;
          analyserRef.current = analyser;
          attachedStreamRef.current = mediaStreamRef.current;
          console.log("[VoiceToText] Re-bound AudioContext VAD AnalyserNode to active stream");
        }
      } catch (vadErr) {
        console.warn("[VoiceToText] Analyser setup warning:", vadErr);
      }
    } catch (e) {
      console.warn("[VoiceToText] Could not start MediaRecorder:", e);
    }
  }, []);

  const stopMediaRecorder = useCallback(() => {
    return new Promise<void>((resolve) => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        try {
          const recorder = mediaRecorderRef.current;
          // Wait for the 'stop' event which fires AFTER final 'dataavailable'
          recorder.addEventListener('stop', () => resolve(), { once: true });
          recorder.stop();
          // Safety timeout in case 'stop' event doesn't fire
          setTimeout(resolve, 500);
        } catch (e) {
          resolve();
        }
      } else {
        resolve();
      }
    });
  }, []);

  const getRecordedAudio = useCallback(async (): Promise<Blob | null> => {
    const recorder = mediaRecorderRef.current;

    // Nothing to extract if recorder is not active
    if (!recorder || recorder.state === "inactive") {
      console.warn("[VoiceToText] getRecordedAudio: no active recorder, returning null");
      return null;
    }

    const mimeType = recorder.mimeType || "audio/webm";

    // STOP the recorder cleanly — guarantees final 'dataavailable' flushes before 'stop'.
    await new Promise<void>((resolve) => {
      let resolved = false;
      const done = () => {
        if (resolved) return;
        resolved = true;
        recorder.ondataavailable = null;
        resolve();
      };

      recorder.addEventListener('stop', done, { once: true });

      try {
        recorder.stop();
      } catch (e) {
        console.warn("[VoiceToText] getRecordedAudio: recorder.stop() error:", e);
        done();
        return;
      }

      // Safety timeout — if 'stop' event stalls on older Chromium, resolve after flush window
      setTimeout(done, 600);
    });

    // Invalidate current session ID before cloning/clearing chunks so stale events never leak
    recorderSessionIdRef.current++;
    const chunks = [...audioChunksRef.current];
    console.log(`[VoiceToText] getRecordedAudio: ${chunks.length} chunks collected`);

    // Clear chunks and null out old recorder reference
    audioChunksRef.current = [];
    mediaRecorderRef.current = null;

    if (chunks.length === 0) {
      if (!pausedRef.current && autoRestartRef.current) {
        await startMediaRecorder();
      }
      return null;
    }

    const blob = new Blob(chunks, { type: mimeType });
    console.log(`[VoiceToText] getRecordedAudio: blob created (${blob.size} bytes, ${mimeType})`);

    // Restart MediaRecorder immediately only if actively listening (not paused for AI speech)
    if (!pausedRef.current && autoRestartRef.current) {
      await startMediaRecorder();
    }

    return blob;
  }, [startMediaRecorder]);

  const startListening = useCallback(async () => {
    setError(null);
    pausedRef.current = false;
    autoRestartRef.current = true;
    consecutiveEmptyRestartsRef.current = 0;
    restartDelayRef.current = 300;
    setConnectionState("connecting");
    try {
      await startMediaRecorder();
    } catch (e) {}
    createAndStartRecognition();
  }, [createAndStartRecognition, startMediaRecorder]);

  const stopListening = useCallback(() => {
    autoRestartRef.current = false;
    pausedRef.current = false;
    clearRestartTimer();
    stopMediaRecorder();
    if (currentSessionFinalRef.current) {
      finalTranscriptRef.current = (finalTranscriptRef.current + " " + currentSessionFinalRef.current).replace(/\s+/g, ' ').trim();
      currentSessionFinalRef.current = "";
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null; // prevent auto-restart from firing
        recognitionRef.current.stop();
      } catch (e) {
        // ignore
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
    setConnectionState("disconnected");
  }, [stopMediaRecorder]);

  /**
   * Temporarily pause speech recognition (e.g. while AI is speaking).
   * Stops pre-answer MediaRecorder so AI TTS audio never contaminates the next answer's WebM header.
   */
  const pauseListening = useCallback(() => {
    pausedRef.current = true;
    clearRestartTimer();
    isRecognitionActiveRef.current = false;
    if (currentSessionFinalRef.current) {
      finalTranscriptRef.current = (finalTranscriptRef.current + " " + currentSessionFinalRef.current).replace(/\s+/g, ' ').trim();
      currentSessionFinalRef.current = "";
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch (e) {
        // ignore
      }
    }
    // Cleanly close active recorder chunks while AI speaks (keeps mediaStreamRef warm!)
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      try {
        recorderSessionIdRef.current++;
        mediaRecorderRef.current.ondataavailable = null;
        mediaRecorderRef.current.stop();
      } catch {}
    }
    mediaRecorderRef.current = null;
    audioChunksRef.current = [];
    setIsUserSpeaking(false);
    setAudioLevel(0);
    setIsListening(false);
  }, []);

  /**
   * Resume speech recognition after a pause with a fresh turn MediaRecorder (valid WebM byte 0).
   */
  const resumeListening = useCallback(async () => {
    pausedRef.current = false;
    autoRestartRef.current = true;
    consecutiveEmptyRestartsRef.current = 0;
    restartDelayRef.current = 300;
    lastSpeechTimeRef.current = Date.now();
    setIsListening(true);
    setConnectionState("connecting");
    try {
      await startMediaRecorder();
    } catch (e) {}
    createAndStartRecognition();
  }, [createAndStartRecognition, startMediaRecorder]);

  const clearTranscript = useCallback(() => {
    setTranscriptState("");
    finalTranscriptRef.current = "";
    currentSessionFinalRef.current = "";
    lastProcessedIndexRef.current = 0;
    // NOTE: Audio chunks and MediaRecorder are managed by getRecordedAudio()
    // which does a proper stop-flush-restart cycle. Do NOT clear chunks here
    // to avoid race conditions with the recorder's ondataavailable events.
  }, []);

  const hardResetTranscript = useCallback(() => {
    // Fully stop and clear everything
    autoRestartRef.current = false;
    pausedRef.current = false;
    clearRestartTimer();
    if (recognitionRef.current) {
      try {
        // Detach all handlers FIRST, then stop (not abort – avoids Chrome IPC deadlock)
        recognitionRef.current.onend = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onresult = null;
        recognitionRef.current.onstart = null;
        recognitionRef.current.stop();
      } catch (e) {
        // ignore – instance may already be stopped
      }
      recognitionRef.current = null;
    }

    setTranscriptState("");
    finalTranscriptRef.current = "";
    currentSessionFinalRef.current = "";
    lastProcessedIndexRef.current = 0;
    consecutiveEmptyRestartsRef.current = 0;
    restartDelayRef.current = 300;
    setIsListening(false);
    setConnectionState("disconnected");
    noSpeechRestartRef.current = false;
  }, []);

  const isSupported = typeof window !== "undefined" && ("webkitSpeechRecognition" in window || "SpeechRecognition" in window);

  const setManualTranscript = useCallback((text: string) => {
    setTranscriptState(text);
    finalTranscriptRef.current = text;
    currentSessionFinalRef.current = "";
  }, []);

  /**
   * Test microphone hardware by checking actual audio signal levels.
   * Returns true if real audio is detected (not just silence).
   * Uses AudioContext + AnalyserNode to measure volume over 3 seconds.
   */
  const testMicrophone = useCallback(async (): Promise<boolean> => {
    setMicTestResult("testing");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const audioContext = new AudioContext();
      const source = audioContext.createMediaStreamSource(stream);
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);

      const dataArray = new Uint8Array(analyser.frequencyBinCount);
      let maxLevel = 0;
      const testDuration = 3000; // 3 seconds
      const checkInterval = 100; // check every 100ms
      let elapsed = 0;

      await new Promise<void>((resolve) => {
        const interval = setInterval(() => {
          analyser.getByteFrequencyData(dataArray);
          const avg = dataArray.reduce((sum, val) => sum + val, 0) / dataArray.length;
          if (avg > maxLevel) maxLevel = avg;
          elapsed += checkInterval;
          if (elapsed >= testDuration) {
            clearInterval(interval);
            resolve();
          }
        }, checkInterval);
      });

      // Cleanup
      stream.getTracks().forEach(track => track.stop());
      await audioContext.close();

      // A maxLevel > 5 means real audio was captured (not just electrical noise)
      const passed = maxLevel > 5;
      setMicTestResult(passed ? "pass" : "fail");
      if (!passed) {
        setError("Microphone detected but no audio captured. Please check your microphone is not muted and try speaking louder.");
      } else {
        setError(null);
      }
      console.log(`[VoiceToText] Mic test: maxLevel=${maxLevel.toFixed(1)}, result=${passed ? 'PASS' : 'FAIL'}`);
      return passed;
    } catch (e: any) {
      console.error("[VoiceToText] Mic test failed:", e);
      setMicTestResult("fail");
      if (e?.name === 'NotAllowedError') {
        setError("Microphone access denied. Please allow microphone permission in your browser settings.");
      } else if (e?.name === 'NotFoundError') {
        setError("No microphone detected. Please connect a microphone device.");
      } else {
        setError(`Microphone test failed: ${e?.message || 'Unknown error'}`);
      }
      return false;
    }
  }, []);

  // Auto-restart mic when page becomes visible again (tab switch back)
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && autoRestartRef.current && !pausedRef.current) {
        console.log("[VoiceToText] Tab became visible, restarting recognition");
        consecutiveEmptyRestartsRef.current = 0;
        restartDelayRef.current = 300;
        createAndStartRecognition();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [createAndStartRecognition]);

  // Invalidate cached audio stream when audio devices change (earphones plugged in/out)
  // This ensures the next startMediaRecorder() call acquires a fresh stream from the new device
  useEffect(() => {
    const handleDeviceChange = () => {
      console.log("[VoiceToText] Audio device changed. Invalidating cached media stream so next recording uses new device.");
      if (vadSourceRef.current) {
        try { vadSourceRef.current.disconnect(); } catch {}
        vadSourceRef.current = null;
      }
      analyserRef.current = null;
      attachedStreamRef.current = null;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          recorderSessionIdRef.current++;
          mediaRecorderRef.current.ondataavailable = null;
          mediaRecorderRef.current.stop();
        } catch {}
        mediaRecorderRef.current = null;
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getAudioTracks().forEach(track => track.stop());
        mediaStreamRef.current = null;
      }
      externalStreamRef.current = null;
      if (autoRestartRef.current && !pausedRef.current) {
        startMediaRecorder().catch(() => {});
      }
    };

    navigator.mediaDevices.addEventListener('devicechange', handleDeviceChange);
    return () => navigator.mediaDevices.removeEventListener('devicechange', handleDeviceChange);
  }, []);

  // 3-Second Active Watchdog Heartbeat for Chrome Auto-Recovery
  // Only fires if isListening is false AND autoRestart is true AND we're not paused.
  // Since onend now keeps isListening=true during fast-restart, this only fires
  // when Chrome truly dropped the connection silently (no onend fired at all).
  const watchdogRef = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => {
    if (watchdogRef.current) clearInterval(watchdogRef.current);
    watchdogRef.current = setInterval(() => {
      if (autoRestartRef.current && !pausedRef.current && !isListening && !restartTimerRef.current) {
        console.log("[VoiceToText Watchdog] Mic connection lost silently. Auto-reviving...");
        try {
          createAndStartRecognition();
        } catch (e) {
          // ignore
        }
      }
    }, 3000);

    return () => {
      if (watchdogRef.current) clearInterval(watchdogRef.current);
    };
  }, [isListening, createAndStartRecognition]);

  // Overall hook unmount cleanup
  useEffect(() => {
    return () => {
      autoRestartRef.current = false;
      pausedRef.current = false;
      if (restartTimerRef.current) {
        clearTimeout(restartTimerRef.current);
        restartTimerRef.current = null;
      }
      if (watchdogRef.current) {
        clearInterval(watchdogRef.current);
        watchdogRef.current = null;
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.onerror = null;
          recognitionRef.current.onresult = null;
          recognitionRef.current.onstart = null;
          recognitionRef.current.stop();
        } catch (e) {}
        recognitionRef.current = null;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try { mediaRecorderRef.current.stop(); } catch (e) {}
        mediaRecorderRef.current = null;
      }
      if (mediaStreamRef.current) {
        try {
          mediaStreamRef.current.getTracks().forEach(t => t.stop());
        } catch (e) {}
        mediaStreamRef.current = null;
      }
      if (vadIntervalRef.current) {
        clearInterval(vadIntervalRef.current);
        vadIntervalRef.current = null;
      }
      if (audioContextVADRef.current && audioContextVADRef.current.state !== 'closed') {
        try { audioContextVADRef.current.close(); } catch (e) {}
        audioContextVADRef.current = null;
      }
      analyserRef.current = null;
    };
  }, []);

  // Real-time Audio Level & Hardware VAD (Voice Activity Detection)
  useEffect(() => {
    if (!isListening) {
      setAudioLevel(0);
      setIsUserSpeaking(false);
      return;
    }

    const interval = setInterval(() => {
      if (analyserRef.current && isListening) {
        try {
          const dataArray = new Uint8Array(analyserRef.current.frequencyBinCount);
          analyserRef.current.getByteFrequencyData(dataArray);
          const sum = dataArray.reduce((acc, val) => acc + val, 0);
          const avg = sum / dataArray.length;
          const normalized = Math.min(100, Math.round((avg / 128) * 100));
          const nowMs = Date.now();
          if (Math.abs(normalized - lastUiAudioLevelRef.current) >= 12 || (nowMs - lastUiAudioEmitAtRef.current >= 450 && normalized !== lastUiAudioLevelRef.current)) {
            lastUiAudioLevelRef.current = normalized;
            lastUiAudioEmitAtRef.current = nowMs;
            setAudioLevel(normalized);
          }

          // Highly sensitive natural conversational threshold (level >= 2) with 2500ms natural speech pause hold
          if (normalized >= 2) {
            lastSpeechTimeRef.current = Date.now();
            setIsUserSpeaking(true);
          } else if (Date.now() - lastSpeechTimeRef.current > 2500) {
            setIsUserSpeaking(false);
          }
        } catch (e) {}
      }
    }, 100);

    return () => clearInterval(interval);
  }, [isListening]);

  // Continuous background Whisper slice sync (Guaranteed live captions even when Web Speech fails)
  useEffect(() => {
    if (!isListening) return;

    const WHISPER_NOISE_PHRASES = new Set([
      "thank you", "thank you.", "thanks", "thanks for watching", "thanks for watching.",
      "you", "you.", "so", "so.", "bye", "bye.", "bye-bye", "..."
    ]);

    const syncInterval = setInterval(() => {
      if (!isListening || pausedRef.current || whisperSyncingRef.current) return;
      if (!audioChunksRef.current || audioChunksRef.current.length < 3) return;

      const now = Date.now();
      // Skip background full-buffer Whisper re-upload when Web Speech is actively streaming words
      const webSpeechHealthy = now - lastWebSpeechResultAtRef.current < 3500;
      if (!webSpeechHealthy && now - lastSpeechTimeRef.current < 3500 && now - lastWhisperSyncRef.current >= 2400) {
        const mime = mediaRecorderRef.current?.mimeType || 'audio/webm';
        const sliceBlob = new Blob([...audioChunksRef.current], { type: mime });
        if (sliceBlob.size > 2000) {
          whisperSyncingRef.current = true;
          lastWhisperSyncRef.current = now;

          fetch('/api/transcribe', {
            method: 'POST',
            body: sliceBlob,
            headers: { 'Content-Type': mime },
            credentials: 'include',
            signal: AbortSignal.timeout(8000),
          })
            .then(res => res.ok ? res.json() : null)
            .then(data => {
              if (data?.text && data.text.trim()) {
                const rawTrim = data.text.trim();
                if (WHISPER_NOISE_PHRASES.has(rawTrim.toLowerCase())) {
                  return;
                }
                const whisperText = cleanupTranscript(rawTrim);
                const whisperWords = whisperText.split(/\s+/).filter(Boolean).length;
                const currentWords = (finalTranscriptRef.current || "").split(/\s+/).filter(Boolean).length;

                // If Whisper produced more words than client Web Speech, sync it immediately!
                if (whisperWords >= currentWords || currentWords === 0) {
                  console.log(`[VoiceToText] 🎙️ Live Whisper sync updated: "${whisperText.substring(0, 40)}..." (${whisperWords} words)`);
                  finalTranscriptRef.current = whisperText;
                  currentSessionFinalRef.current = "";
                  setTranscriptState(whisperText);
                }
              }
            })
            .catch(() => {})
            .finally(() => {
              whisperSyncingRef.current = false;
            });
        }
      }
    }, 800);

    return () => clearInterval(syncInterval);
  }, [isListening]);

  const setExternalStream = useCallback((stream: MediaStream | null) => {
    const prev = externalStreamRef.current;
    externalStreamRef.current = stream;
    if (prev !== stream) {
      attachedStreamRef.current = null;
    }
    console.log(`[VoiceToText] External stream ${stream ? 'SET' : 'CLEARED'} (${stream?.getAudioTracks().length || 0} audio tracks)`);
  }, []);

  return {
    transcript,
    isListening,
    isSupported: true,
    connectionState,
    startListening,
    stopListening,
    pauseListening,
    resumeListening,
    clearTranscript,
    hardResetTranscript,
    setTranscript: setManualTranscript,
    error,
    micTestResult,
    testMicrophone,
    getRecordedAudio,
    setExternalStream,
    audioLevel,
    isUserSpeaking,
  };
}

// Type definitions for Speech Recognition API
interface SpeechRecognition extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: any) => void) | null;
  onend: (() => void) | null;
}

interface SpeechRecognitionEvent {
  resultIndex: number;
  results: SpeechRecognitionResultList;
}

interface SpeechRecognitionResultList {
  length: number;
  item(index: number): SpeechRecognitionResult;
  [index: number]: SpeechRecognitionResult;
}

interface SpeechRecognitionResult {
  length: number;
  item(index: number): SpeechRecognitionAlternative;
  [index: number]: SpeechRecognitionAlternative;
  isFinal: boolean;
}

interface SpeechRecognitionAlternative {
  transcript: string;
  confidence: number;
}

declare global {
  interface Window {
    webkitSpeechRecognition: any;
    SpeechRecognition: any;
  }
}
