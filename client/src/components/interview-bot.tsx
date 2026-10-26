import React, { useEffect, useState, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Brain, Cpu, Volume2, CheckCircle2, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";

export type BotAgentState = "idle" | "listening" | "speaking" | "thinking";

interface InterviewBotProps {
  state: BotAgentState;
  candidateTranscript?: string;
  currentTopic?: string;
  bloomDecision?: "PROBE" | "HINT" | "ADVANCE" | "CONCLUSION";
  audioLevel?: number; // 0 to 100
  questionNumber?: number;
  totalQuestions?: number;
  className?: string;
}

export function InterviewBot({
  state,
  candidateTranscript = "",
  currentTopic = "Core Engineering Principles",
  bloomDecision = "PROBE",
  audioLevel = 0,
  questionNumber,
  totalQuestions,
  className,
}: InterviewBotProps) {
  // Blinking cycle
  const [isBlinking, setIsBlinking] = useState(false);
  useEffect(() => {
    const blinkInterval = setInterval(() => {
      setIsBlinking(true);
      setTimeout(() => setIsBlinking(false), 160);
    }, 3800);
    return () => clearInterval(blinkInterval);
  }, []);

  const spokenWordsCount = useMemo(() => {
    return candidateTranscript.trim().split(/\s+/).filter(Boolean).length;
  }, [candidateTranscript]);

  // Micro-nodding rhythm while candidate speaks answers (Skillnox Socratic Cadence)
  const [isAffirmingNod, setIsAffirmingNod] = useState(false);
  const [nodOffset, setNodOffset] = useState(0);

  // Trigger affirmative nod whenever new words are received
  useEffect(() => {
    if (state !== "listening" || spokenWordsCount === 0) return;
    setIsAffirmingNod(true);
    const timeout = setTimeout(() => setIsAffirmingNod(false), 950);
    return () => clearTimeout(timeout);
  }, [spokenWordsCount, state]);

  // Periodic ambient nodding rhythm while listening (attentive interviewer posture)
  useEffect(() => {
    if (state !== "listening") {
      setNodOffset(0);
      return;
    }
    const nodInterval = setInterval(() => {
      setNodOffset((prev) => (prev === 0 ? 5.5 : 0));
    }, 1900);
    return () => clearInterval(nodInterval);
  }, [state]);

  // Extract real-time recognized concepts from candidate transcript
  const detectedKeywords = useMemo(() => {
    if (!candidateTranscript) return [];
    const techLexicon = [
      "react", "node", "typescript", "javascript", "python", "sql", "postgresql",
      "database", "indexing", "b-tree", "vtable", "dispatch", "polymorphism",
      "inheritance", "abstraction", "complexity", "o(1)", "o(n)", "o(log n)",
      "cache", "redis", "latency", "throughput", "concurrency", "thread",
      "rest", "api", "architecture", "microservice", "docker", "kubernetes",
      "normalization", "join", "foreign key", "primary key", "star schema",
      "star method", "leadership", "optimization", "scalability", "pipeline"
    ];

    const lower = candidateTranscript.toLowerCase();
    const found = techLexicon.filter(term => lower.includes(term));
    return found.slice(-3); // show last 3 detected keywords
  }, [candidateTranscript]);

  return (
    <div className={cn("relative flex flex-col items-center justify-center select-none", className)}>
      {/* Top Question Indicator */}
      {questionNumber !== undefined && (
        <motion.div
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-1 text-sm font-mono font-black text-slate-300 tracking-wider flex items-center gap-1.5"
        >
          <span className="text-cyan-400 font-bold">Question</span>
          <span className="text-base text-white font-extrabold">{questionNumber}</span>
          {totalQuestions && <span className="text-slate-500 font-normal">/ {totalQuestions}</span>}
        </motion.div>
      )}

      {/* Main Bot Stage (Width 300px, Height 290px) */}
      <div className="relative w-80 h-72 flex items-center justify-center">
        {/* Ring 1 - Ambient Acoustic Energy Halo */}
        <motion.div
          animate={{
            scale: state === "listening" ? [1, 1.14 + (audioLevel / 200), 1] :
                   state === "speaking" ? [1, 1.18, 1] : [1, 1.05, 1],
            opacity: state === "listening" ? [0.22, 0.45, 0.22] :
                     state === "speaking" ? [0.28, 0.55, 0.28] : [0.08, 0.18, 0.08],
          }}
          transition={{
            duration: state === "listening" ? 1.3 : state === "speaking" ? 0.95 : 3.4,
            repeat: Infinity,
            ease: "easeInOut"
          }}
          className={cn(
            "absolute inset-0 rounded-full border transition-colors",
            state === "listening" ? "border-emerald-400/40 bg-emerald-500/10 shadow-[0_0_60px_rgba(16,185,129,0.25)]" :
            state === "speaking" ? "border-cyan-400/45 bg-cyan-500/10 shadow-[0_0_60px_rgba(6,182,212,0.3)]" :
            state === "thinking" ? "border-amber-400/45 bg-amber-500/10 shadow-[0_0_50px_rgba(245,158,11,0.25)]" :
            "border-indigo-500/20 bg-indigo-500/5"
          )}
        />

        {/* Ring 2 - Inner Resonant Ring */}
        <motion.div
          animate={{
            scale: state === "listening" ? [0.93, 1.05, 0.93] :
                   state === "speaking" ? [0.90, 1.08, 0.90] : [0.95, 1.01, 0.95],
            opacity: state === "listening" ? [0.3, 0.6, 0.3] :
                     state === "speaking" ? [0.4, 0.7, 0.4] : [0.15, 0.25, 0.15],
          }}
          transition={{ duration: state === "listening" ? 1.2 : 0.9, repeat: Infinity, ease: "easeInOut" }}
          className={cn(
            "absolute inset-6 rounded-full border-2 transition-colors",
            state === "listening" ? "border-emerald-400/50" :
            state === "speaking" ? "border-cyan-400/60" :
            state === "thinking" ? "border-amber-400/50" :
            "border-indigo-500/30"
          )}
        />

        {/* Floor Radar Shockwave Rings (Hover Physics) */}
        <div className="absolute -bottom-2 w-44 h-12 flex flex-col items-center justify-center pointer-events-none">
          {/* Ring Outer */}
          <motion.div
            animate={{
              scale: state === "listening" ? [0.9, 1.3, 0.9] : [0.95, 1.18, 0.95],
              opacity: state === "listening" ? [0.2, 0.5, 0.2] : [0.12, 0.3, 0.12],
            }}
            transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
            className="absolute w-32 h-5 rounded-[100%] border border-cyan-400/40"
          />
          {/* Ring Mid */}
          <motion.div
            animate={{
              scale: state === "listening" ? [0.85, 1.18, 0.85] : [0.9, 1.1, 0.9],
              opacity: state === "listening" ? [0.3, 0.65, 0.3] : [0.18, 0.4, 0.18],
            }}
            transition={{ duration: 1.5, repeat: Infinity, ease: "easeInOut", delay: 0.2 }}
            className="absolute w-24 h-4 rounded-[100%] border border-emerald-400/50"
          />
          {/* Core glow */}
          <motion.div
            animate={{ scale: [0.85, 1.1, 0.85], opacity: [0.35, 0.8, 0.35] }}
            transition={{ duration: 1.2, repeat: Infinity, ease: "easeInOut", delay: 0.4 }}
            className="w-14 h-2.5 rounded-[100%] bg-cyan-400/40 blur-[2px]"
          />
        </div>

        {/* The Animated Floating Skillnox AI Mascot: "NOX" */}
        <motion.div
          animate={{
            y: isAffirmingNod
              ? [0, 7, 2, 8, 0]
              : [-8 + nodOffset, 5 + nodOffset, -8 + nodOffset],
            rotate: isAffirmingNod
              ? [0, 2.4, -0.9, 2.6, 0]
              : state === "listening"
              ? [-1.4, 1.4, -1.4]
              : state === "thinking"
              ? [-2.5, -2.5, -2.5]
              : [0, 0, 0],
          }}
          transition={{
            duration: isAffirmingNod ? 0.9 : spokenWordsCount > 0 ? 2.3 : 3.2,
            repeat: isAffirmingNod ? 0 : Infinity,
            ease: "easeInOut"
          }}
          className="relative z-10 flex flex-col items-center"
        >
          {/* Skillnox Signature Orbital Crown Ring (Hover Halo Above Head) */}
          <motion.div
            animate={{
              rotateX: [65, 70, 65],
              rotateZ: isAffirmingNod ? [-6, 6, -6] : [-2, 2, -2],
              scale: state === "speaking" ? [1, 1.08, 1] : [1, 1.02, 1],
            }}
            transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
            className="relative -mb-2 z-20 pointer-events-none"
            style={{ perspective: 400 }}
          >
            <svg width="84" height="26" viewBox="0 0 84 26" fill="none" className="overflow-visible">
              <defs>
                <linearGradient id="skillnoxCrownGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#6366F1" stopOpacity="0.8" />
                  <stop offset="50%" stopColor="#06B6D4" stopOpacity="1" />
                  <stop offset="100%" stopColor="#10B981" stopOpacity="0.8" />
                </linearGradient>
                <filter id="crownGlow" x="-20%" y="-20%" width="140%" height="140%">
                  <feGaussianBlur stdDeviation="2.5" result="glow" />
                  <feComposite in="SourceGraphic" in2="glow" operator="over" />
                </filter>
              </defs>
              {/* Outer Orbital Ellipse */}
              <ellipse
                cx="42"
                cy="13"
                rx="38"
                ry="9"
                stroke="url(#skillnoxCrownGrad)"
                strokeWidth="2.5"
                filter="url(#crownGlow)"
              />
              {/* Revolving Neural Node Beacon */}
              <circle cx="42" cy="4" r="3" fill="#22D3EE" filter="url(#crownGlow)">
                <animate
                  attributeName="opacity"
                  values="0.4;1;0.4"
                  dur={state === "speaking" ? "0.6s" : "1.4s"}
                  repeatCount="indefinite"
                />
              </circle>
            </svg>
          </motion.div>

          {/* Proprietary Cyber Helmet & Visor (Vector SVG) */}
          <div className="relative flex flex-col items-center">
            {/* Main Robot Head SVG */}
            <svg width="130" height="110" viewBox="0 0 130 110" fill="none" className="overflow-visible drop-shadow-[0_12px_24px_rgba(6,182,212,0.35)]">
              <defs>
                {/* Outer Helmet Gradient */}
                <linearGradient id="noxHelmetGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#1E293B" />
                  <stop offset="40%" stopColor="#0F172A" />
                  <stop offset="100%" stopColor="#020617" />
                </linearGradient>

                {/* Bevel Stroke Gradient */}
                <linearGradient id="noxBevelGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#6366F1" />
                  <stop offset="50%" stopColor="#06B6D4" />
                  <stop offset="100%" stopColor="#10B981" />
                </linearGradient>

                {/* Visor Screen Background */}
                <linearGradient id="noxVisorGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#020617" />
                  <stop offset="100%" stopColor="#090D1A" />
                </linearGradient>

                {/* Glow Filter for Digital Eyes */}
                <filter id="eyeGlow" x="-30%" y="-30%" width="160%" height="160%">
                  <feGaussianBlur stdDeviation="2.2" result="glow" />
                  <feComposite in="SourceGraphic" in2="glow" operator="over" />
                </filter>
              </defs>

              {/* Left Sonic Ear Fin */}
              <rect x="6" y="38" width="6" height="34" rx="3" fill="#06B6D4" stroke="#6366F1" strokeWidth="1.5" />
              <circle cx="9" cy="46" r="1.5" fill="#22D3EE" />
              <circle cx="9" cy="55" r="1.5" fill="#10B981" />
              <circle cx="9" cy="64" r="1.5" fill="#22D3EE" />

              {/* Right Sonic Ear Fin */}
              <rect x="118" y="38" width="6" height="34" rx="3" fill="#06B6D4" stroke="#6366F1" strokeWidth="1.5" />
              <circle cx="121" cy="46" r="1.5" fill="#22D3EE" />
              <circle cx="121" cy="55" r="1.5" fill="#10B981" />
              <circle cx="121" cy="64" r="1.5" fill="#22D3EE" />

              {/* Aerodynamic Cyber Helmet Outer Shell */}
              <rect
                x="14"
                y="10"
                width="102"
                height="90"
                rx="28"
                fill="url(#noxHelmetGrad)"
                stroke="url(#noxBevelGrad)"
                strokeWidth="2.8"
              />

              {/* Top Forehead Skillnox Tri-Sensor */}
              <circle cx="65" cy="19" r="2.5" fill="#06B6D4" filter="url(#eyeGlow)" />
              <line x1="56" y1="19" x2="60" y2="19" stroke="#6366F1" strokeWidth="1" strokeLinecap="round" />
              <line x1="70" y1="19" x2="74" y2="19" stroke="#10B981" strokeWidth="1" strokeLinecap="round" />

              {/* Digital Face Visor Screen */}
              <rect
                x="22"
                y="26"
                width="86"
                height="64"
                rx="18"
                fill="url(#noxVisorGrad)"
                stroke="#1E293B"
                strokeWidth="1.8"
              />

              {/* Visor Specular Glass Reflection Arc */}
              <path
                d="M 28 32 C 45 28, 85 28, 102 32 C 90 35, 40 35, 28 32 Z"
                fill="#FFFFFF"
                opacity="0.12"
              />

              {/* ─── DYNAMIC FACIAL EXPRESSION LAYER ─── */}

              {/* LEFT EYE */}
              {isBlinking ? (
                // Closed Blinking Eyelid
                <line x1="38" y1="56" x2="52" y2="56" stroke="#E2E8F0" strokeWidth="3" strokeLinecap="round" filter="url(#eyeGlow)" />
              ) : state === "listening" ? (
                // Skillnox Inverted Smiling Crescent Eye (^ ^)
                <path
                  d="M 37 60 Q 45 46 53 60"
                  stroke="#22D3EE"
                  strokeWidth="4"
                  fill="none"
                  strokeLinecap="round"
                  filter="url(#eyeGlow)"
                />
              ) : state === "thinking" ? (
                // Synaptic Processing Dot Sweep
                <g filter="url(#eyeGlow)">
                  <circle cx="45" cy="55" r="5" fill="#F59E0B">
                    <animate attributeName="r" values="3.5;6;3.5" dur="0.9s" repeatCount="indefinite" />
                  </circle>
                  <circle cx="45" cy="55" r="2" fill="#FEF3C7" />
                </g>
              ) : (
                // Alert Circular Iris with Pupil Tracking (Speaking & Idle)
                <g filter="url(#eyeGlow)">
                  <circle cx="45" cy="55" r="7.5" fill="#06B6D4" opacity="0.9" />
                  <circle cx="45" cy="55" r="4.5" fill="#020617" />
                  <circle cx="43.5" cy="53.5" r="1.8" fill="#FFFFFF" />
                </g>
              )}

              {/* RIGHT EYE */}
              {isBlinking ? (
                // Closed Blinking Eyelid
                <line x1="78" y1="56" x2="92" y2="56" stroke="#E2E8F0" strokeWidth="3" strokeLinecap="round" filter="url(#eyeGlow)" />
              ) : state === "listening" ? (
                // Skillnox Inverted Smiling Crescent Eye (^ ^)
                <path
                  d="M 77 60 Q 85 46 93 60"
                  stroke="#22D3EE"
                  strokeWidth="4"
                  fill="none"
                  strokeLinecap="round"
                  filter="url(#eyeGlow)"
                />
              ) : state === "thinking" ? (
                <g filter="url(#eyeGlow)">
                  <circle cx="85" cy="55" r="5" fill="#F59E0B">
                    <animate attributeName="r" values="6;3.5;6" dur="0.9s" repeatCount="indefinite" />
                  </circle>
                  <circle cx="85" cy="55" r="2" fill="#FEF3C7" />
                </g>
              ) : (
                <g filter="url(#eyeGlow)">
                  <circle cx="85" cy="55" r="7.5" fill="#06B6D4" opacity="0.9" />
                  <circle cx="85" cy="55" r="4.5" fill="#020617" />
                  <circle cx="83.5" cy="53.5" r="1.8" fill="#FFFFFF" />
                </g>
              )}

              {/* Visor Mouth Reaction / Voice Waveform Equalizer */}
              {state === "speaking" ? (
                // Dynamic multi-band voice equalizer bars
                <g filter="url(#eyeGlow)">
                  <rect x="53" y="74" width="3" height="8" rx="1.5" fill="#22D3EE">
                    <animate attributeName="height" values="4;10;4" dur="0.32s" repeatCount="indefinite" />
                    <animate attributeName="y" values="76;73;76" dur="0.32s" repeatCount="indefinite" />
                  </rect>
                  <rect x="59" y="72" width="3" height="12" rx="1.5" fill="#38BDF8">
                    <animate attributeName="height" values="6;15;6" dur="0.28s" repeatCount="indefinite" />
                    <animate attributeName="y" values="75;70;75" dur="0.28s" repeatCount="indefinite" />
                  </rect>
                  <rect x="65" y="71" width="3" height="14" rx="1.5" fill="#818CF8">
                    <animate attributeName="height" values="8;17;8" dur="0.25s" repeatCount="indefinite" />
                    <animate attributeName="y" values="74;69;74" dur="0.25s" repeatCount="indefinite" />
                  </rect>
                  <rect x="71" y="72" width="3" height="12" rx="1.5" fill="#38BDF8">
                    <animate attributeName="height" values="5;13;5" dur="0.3s" repeatCount="indefinite" />
                    <animate attributeName="y" values="75;71;75" dur="0.3s" repeatCount="indefinite" />
                  </rect>
                  <rect x="77" y="74" width="3" height="8" rx="1.5" fill="#22D3EE">
                    <animate attributeName="height" values="3;9;3" dur="0.34s" repeatCount="indefinite" />
                    <animate attributeName="y" values="76;73;76" dur="0.34s" repeatCount="indefinite" />
                  </rect>
                </g>
              ) : state === "listening" ? (
                // Encouraging digital smile curve
                <path
                  d="M 57 74 Q 65 80 73 74"
                  stroke="#10B981"
                  strokeWidth="2.5"
                  fill="none"
                  strokeLinecap="round"
                  filter="url(#eyeGlow)"
                />
              ) : (
                // Subtle neutral status dash
                <line x1="60" y1="75" x2="70" y2="75" stroke="#334155" strokeWidth="2" strokeLinecap="round" />
              )}
            </svg>
          </div>

          {/* Magnetic Neck Coupler */}
          <div className="w-10 h-2.5 bg-slate-900 rounded-full border border-cyan-500/30 -my-0.5 flex items-center justify-around px-2 shadow-inner">
            <span className="w-1.5 h-1.5 rounded-full bg-cyan-400/60" />
            <span className="w-1.5 h-1.5 rounded-full bg-indigo-400/60" />
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400/60" />
          </div>

          {/* Skillnox Branded Torso Chassis with Embedded Neural S-Spark Logo */}
          <div className="w-24 h-16 rounded-[1.4rem] bg-gradient-to-b from-slate-900 via-slate-950 to-slate-900 border-2 border-cyan-500/50 shadow-2xl relative flex flex-col items-center justify-center p-2 overflow-hidden">
            {/* Specular Edge Highlight */}
            <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-cyan-400 to-transparent opacity-70" />

            {/* Embedded Skillnox "S" Neural Spark Matrix Core */}
            <motion.div
              animate={{
                boxShadow: state === "listening" ? ["0 0 6px #10B981", "0 0 18px #10B981", "0 0 6px #10B981"] :
                           state === "speaking" ? ["0 0 8px #06B6D4", "0 0 22px #06B6D4", "0 0 8px #06B6D4"] :
                           state === "thinking" ? ["0 0 6px #F59E0B", "0 0 18px #F59E0B", "0 0 6px #F59E0B"] :
                           ["0 0 3px #6366F1", "0 0 8px #6366F1", "0 0 3px #6366F1"]
              }}
              transition={{ duration: 1.4, repeat: Infinity }}
              className={cn(
                "w-8 h-8 rounded-xl flex items-center justify-center border transition-all relative",
                state === "listening" ? "bg-emerald-500/25 border-emerald-400 text-emerald-300" :
                state === "speaking" ? "bg-cyan-500/30 border-cyan-300 text-cyan-200" :
                state === "thinking" ? "bg-amber-500/25 border-amber-400 text-amber-300" :
                "bg-indigo-950/80 border-indigo-500/60 text-indigo-300"
              )}
            >
              {/* Skillnox Signature "S" Emblem in pure SVG */}
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 14.5c0 .83-.67 1.5-1.5 1.5S10 17.33 10 16.5v-2c0-.83.67-1.5 1.5-1.5s1.5.67 1.5 1.5v2zm2.5-6c0 .83-.67 1.5-1.5 1.5h-4c-.83 0-1.5-.67-1.5-1.5v-1c0-.83.67-1.5 1.5-1.5h4c.83 0 1.5.67 1.5 1.5v1z" opacity="0.3" />
                <path d="M8.5 7.5 C 8.5 6.4, 9.4 5.5, 12 5.5 C 14.6 5.5, 15.5 6.4, 15.5 7.5 C 15.5 9.2, 10 9.8, 10 11.5 C 10 12.8, 11 13.5, 12.5 13.5 C 14.8 13.5, 15.5 12.4, 15.5 12.4" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" fill="none" />
              </svg>
            </motion.div>

            {/* Aerodynamic Shoulder Thruster Pods */}
            <div className="absolute -left-2.5 top-3 w-2.5 h-8 bg-slate-900 rounded-l-lg border border-cyan-400/40" />
            <div className="absolute -right-2.5 top-3 w-2.5 h-8 bg-slate-900 rounded-r-lg border border-cyan-400/40" />
          </div>

          {/* Ion Hover Plasma Thruster Cone */}
          <div className="relative flex flex-col items-center -mt-1 pointer-events-none">
            <motion.div
              animate={{
                scaleY: state === "speaking" ? [1, 1.45, 1] :
                        state === "listening" ? [1, 1.3, 1] : [0.9, 1.15, 0.9],
                opacity: state === "speaking" ? [0.85, 1, 0.85] : [0.7, 0.95, 0.7],
              }}
              transition={{ duration: 0.5, repeat: Infinity, ease: "easeInOut" }}
              className="w-6 h-8 rounded-b-full bg-gradient-to-b from-cyan-300 via-indigo-500 to-transparent blur-[1.5px] shadow-[0_0_16px_#06B6D4]"
            />
          </div>
        </motion.div>
      </div>

      {/* Dynamic Skillnox State Subtitle Badge (Branded Cyber Pill) */}
      <div className="mt-2 text-center">
        <AnimatePresence mode="wait">
          {state === "listening" ? (
            <motion.div
              key="listening"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/50 text-emerald-400 text-xs font-mono font-bold tracking-widest shadow-[0_0_18px_rgba(16,185,129,0.3)]"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
              <span>Nox Listening In...</span>
            </motion.div>
          ) : state === "speaking" ? (
            <motion.div
              key="speaking"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-cyan-500/15 border border-cyan-400/50 text-cyan-400 text-xs font-mono font-bold tracking-widest shadow-[0_0_18px_rgba(6,182,212,0.3)]"
            >
              <Volume2 className="w-3.5 h-3.5 animate-pulse text-cyan-400" />
              <span>Skillnox Speaking...</span>
            </motion.div>
          ) : state === "thinking" ? (
            <motion.div
              key="thinking"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-400 text-xs font-mono font-bold tracking-widest shadow-[0_0_16px_rgba(245,158,11,0.25)]"
            >
              <Cpu className="w-3.5 h-3.5 animate-spin text-amber-400" />
              <span>Evaluating Socratic Depth...</span>
            </motion.div>
          ) : (
            <motion.div
              key="idle"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-slate-800/80 border border-slate-700 text-slate-300 text-xs font-mono font-semibold tracking-wider"
            >
              <span>Nox Socratic Engine Active</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Real-Time Live Reaction Chips (Recognized Engineering Concepts) */}
      <div className="min-h-[2.5rem] mt-2 flex flex-wrap items-center justify-center gap-2 max-w-sm px-2">
        <AnimatePresence>
          {state === "listening" && spokenWordsCount > 0 && (
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-900/90 border border-emerald-400/40 text-[10px] font-mono font-bold text-emerald-300 backdrop-blur-md shadow-sm"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span>Active Dialogue ({spokenWordsCount} words)</span>
            </motion.div>
          )}

          {state === "listening" && detectedKeywords.map((kw, idx) => (
            <motion.div
              key={`${kw}-${idx}`}
              initial={{ opacity: 0, scale: 0.8, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.8 }}
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-cyan-500/20 border border-cyan-400/50 text-[10px] font-mono font-bold text-cyan-300 backdrop-blur-md shadow-sm"
            >
              <CheckCircle2 className="w-3 h-3 text-emerald-400" />
              <span>Verified: {kw}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}
