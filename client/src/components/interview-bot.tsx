import React, { useEffect, useState, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Brain, Cpu, Volume2, ShieldCheck, Sparkles, Mic, Activity } from "lucide-react";
import { cn } from "@/lib/utils";

export type BotAgentState = "idle" | "listening" | "speaking" | "thinking";

interface InterviewBotProps {
  state: BotAgentState;
  candidateTranscript?: string;
  currentTopic?: string;
  bloomDecision?: "PROBE" | "HINT" | "ADVANCE" | "PIVOT" | "CONCLUSION";
  audioLevel?: number; // 0 to 100
  questionNumber?: number;
  totalQuestions?: number;
  className?: string;
}

export function InterviewBot({
  state,
  candidateTranscript = "",
  currentTopic = "Core Technical Architecture",
  bloomDecision = "PROBE",
  audioLevel = 0,
  questionNumber,
  totalQuestions,
  className,
}: InterviewBotProps) {
  const [pulsePhase, setPulsePhase] = useState(0);

  // Smooth ambient pulse cycle
  useEffect(() => {
    const interval = setInterval(() => {
      setPulsePhase((prev) => (prev + 1) % 100);
    }, 50);
    return () => clearInterval(interval);
  }, []);

  const spokenWordsCount = useMemo(() => {
    return candidateTranscript.trim().split(/\s+/).filter(Boolean).length;
  }, [candidateTranscript]);

  // Dynamic status details
  const statusConfig = useMemo(() => {
    switch (state) {
      case "speaking":
        return {
          label: "Interviewer Speaking",
          sublabel: "Delivering Socratic question",
          color: "text-cyan-400",
          border: "border-cyan-500/40",
          bg: "bg-cyan-500/10",
          glow: "shadow-[0_0_50px_rgba(6,182,212,0.35)]",
          accentHex: "#06B6D4",
        };
      case "listening":
        return {
          label: "Active Listening",
          sublabel: "Listening to candidate response...",
          color: "text-emerald-400",
          border: "border-emerald-500/40",
          bg: "bg-emerald-500/10",
          glow: "shadow-[0_0_50px_rgba(16,185,129,0.3)]",
          accentHex: "#10B981",
        };
      case "thinking":
        return {
          label: "Evaluating Response",
          sublabel: "Synthesizing Bloom's Taxonomy assessment",
          color: "text-amber-400",
          border: "border-amber-500/40",
          bg: "bg-amber-500/10",
          glow: "shadow-[0_0_50px_rgba(245,158,11,0.35)]",
          accentHex: "#F59E0B",
        };
      default:
        return {
          label: "Interviewer Standby",
          sublabel: "Session ready",
          color: "text-indigo-400",
          border: "border-indigo-500/30",
          bg: "bg-indigo-500/5",
          glow: "shadow-[0_0_30px_rgba(99,102,241,0.15)]",
          accentHex: "#6366F1",
        };
    }
  }, [state, spokenWordsCount]);

  return (
    <div className={cn("relative flex flex-col items-center justify-center select-none w-full max-w-sm", className)}>
      {/* Main Holographic AI Interviewer Nexus */}
      <div className="relative w-64 h-64 flex items-center justify-center my-2">
        {/* Outermost Expanding Audio-Reactive Radar Ring */}
        <motion.div
          animate={{
            scale: state === "speaking" ? [1, 1.25, 1] :
                   state === "listening" ? [1, 1.15 + (audioLevel / 250), 1] :
                   state === "thinking" ? [1, 1.08, 1] : [1, 1.04, 1],
            opacity: state === "speaking" ? [0.25, 0.55, 0.25] :
                     state === "listening" ? [0.2, 0.5, 0.2] : [0.08, 0.2, 0.08],
          }}
          transition={{
            duration: state === "speaking" ? 1.0 : state === "listening" ? 1.2 : 3.0,
            repeat: Infinity,
            ease: "easeInOut",
          }}
          className={cn(
            "absolute inset-0 rounded-full border transition-all duration-500 pointer-events-none",
            statusConfig.border,
            statusConfig.bg,
            statusConfig.glow
          )}
        />

        {/* Middle Concentric Resonant Waveform Ring */}
        <motion.div
          animate={{
            scale: state === "speaking" ? [0.92, 1.12, 0.92] :
                   state === "listening" ? [0.94, 1.06, 0.94] : [0.96, 1.02, 0.96],
            rotate: [0, 180, 360],
          }}
          transition={{
            scale: { duration: state === "speaking" ? 0.9 : 1.5, repeat: Infinity, ease: "easeInOut" },
            rotate: { duration: state === "thinking" ? 8 : 24, repeat: Infinity, ease: "linear" },
          }}
          className={cn(
            "absolute inset-4 rounded-full border border-dashed transition-colors duration-500 pointer-events-none",
            state === "speaking" ? "border-cyan-400/50" :
            state === "listening" ? "border-emerald-400/50" :
            state === "thinking" ? "border-amber-400/60" : "border-indigo-500/30"
          )}
        />

        {/* Inner Precision Orbital Axis with Node Beacons */}
        <motion.div
          animate={{ rotate: [360, 0] }}
          transition={{ duration: 16, repeat: Infinity, ease: "linear" }}
          className="absolute inset-8 rounded-full border border-slate-700/60 pointer-events-none"
        >
          <span className="absolute -top-1 left-1/2 -translate-x-1/2 w-2 h-2 rounded-full bg-cyan-400 shadow-[0_0_8px_#22D3EE]" />
          <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34D399]" />
        </motion.div>

        {/* Central Enterprise Holographic Core */}
        <motion.div
          animate={{
            scale: state === "speaking" ? [0.98, 1.04, 0.98] :
                   state === "listening" ? [0.99, 1.02, 0.99] :
                   state === "thinking" ? [0.96, 1.04, 0.96] : [1, 1.01, 1],
          }}
          transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
          className={cn(
            "relative z-10 w-40 h-40 rounded-full border-2 p-1 shadow-2xl flex flex-col items-center justify-center overflow-hidden transition-all duration-500",
            statusConfig.border,
            statusConfig.glow
          )}
        >
          {/* Photorealistic Professional AI Interviewer Avatar Portrait */}
          <div className="relative w-full h-full rounded-full overflow-hidden bg-slate-950">
            <img
              src="/images/professional-ai-interviewer.jpg"
              alt="Skillnox AI Senior Interviewer"
              className={cn(
                "w-full h-full object-cover object-top transition-transform duration-700",
                state === "speaking" ? "scale-105" :
                state === "thinking" ? "scale-100 brightness-90" : "scale-100"
              )}
            />

            {/* Subtle State-Reactive Gradient Vignette Overlay */}
            <div className={cn(
              "absolute inset-0 bg-gradient-to-t via-transparent pointer-events-none transition-colors duration-500",
              state === "speaking" ? "from-cyan-950/80 to-transparent" :
              state === "listening" ? "from-emerald-950/80 to-transparent" :
              state === "thinking" ? "from-amber-950/85 to-transparent" : "from-slate-950/70 to-transparent"
            )} />

            {/* Audio Waveform Equalizer Overlay when Interviewer is Speaking */}
            {state === "speaking" && (
              <div className="absolute inset-x-0 bottom-2.5 flex items-center justify-center gap-1 z-30 px-3">
                {[10, 18, 24, 16, 22, 14, 20, 12].map((h, i) => (
                  <motion.div
                    key={i}
                    animate={{
                      height: [h * 0.35, h * 1.0, h * 0.25],
                    }}
                    transition={{
                      duration: 0.4 + (i * 0.04),
                      repeat: Infinity,
                      repeatType: "reverse",
                      ease: "easeInOut",
                    }}
                    className="w-1 rounded-full bg-cyan-400 shadow-[0_0_8px_#22D3EE]"
                    style={{ minHeight: "5px" }}
                  />
                ))}
              </div>
            )}

            {/* Acoustic Mic Indicator Overlay when Candidate is Speaking */}
            {state === "listening" && (
              <div className="absolute inset-x-0 bottom-2 flex items-center justify-center z-30">
                <span className="flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-950/90 border border-emerald-500/50 text-[10px] font-mono font-bold text-emerald-400 shadow-lg">
                  <Mic className="w-3 h-3 animate-pulse" />
                  <span>MIC ACTIVE</span>
                </span>
              </div>
            )}

            {/* Thinking / Analyzing Indicator Overlay */}
            {state === "thinking" && (
              <div className="absolute inset-x-0 bottom-2 flex items-center justify-center z-30">
                <span className="flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-950/90 border border-amber-500/50 text-[10px] font-mono font-bold text-amber-300 shadow-lg animate-pulse">
                  <Brain className="w-3 h-3 text-amber-400" />
                  <span>ANALYZING</span>
                </span>
              </div>
            )}
          </div>
        </motion.div>
      </div>

      {/* Bottom Professional Telemetry Capsule */}
      <motion.div
        layout
        className={cn(
          "px-4 py-2 rounded-2xl border backdrop-blur-xl flex items-center gap-3 shadow-xl transition-all duration-300 mt-1",
          statusConfig.bg,
          statusConfig.border
        )}
      >
        <span className={cn("w-2.5 h-2.5 rounded-full animate-ping", statusConfig.color.replace("text-", "bg-"))} />
        <div className="text-left">
          <p className={cn("text-xs font-mono font-black uppercase tracking-wider leading-none", statusConfig.color)}>
            {statusConfig.label}
          </p>
          <p className="text-[10px] font-mono text-slate-400 mt-0.5 leading-tight">
            {statusConfig.sublabel}
          </p>
        </div>
      </motion.div>
    </div>
  );
}
