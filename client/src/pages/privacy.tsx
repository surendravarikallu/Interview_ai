import { Link } from "wouter";
import { ArrowLeft, Shield, Lock, Database, EyeOff, FileCheck } from "lucide-react";

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-[#070B12] text-slate-100 px-6 py-16">
      <div className="max-w-3xl mx-auto space-y-10">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-6">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-blue-600 flex items-center justify-center shrink-0">
              <Shield className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h1 className="font-heading text-2xl font-bold tracking-tight text-white">
                Skillnox AI Privacy & Proctoring Policy
              </h1>
              <p className="text-xs text-slate-400">
                Campus Placement Assessment Platform Data Standards
              </p>
            </div>
          </div>

          <Link
            href="/"
            className="inline-flex items-center gap-2 text-xs font-medium text-slate-300 hover:text-white border border-slate-800 rounded-md px-3 py-2 bg-slate-900/60 transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Portal
          </Link>
        </div>

        <div className="space-y-6 text-sm leading-relaxed text-slate-300">
          <section className="rounded-lg border border-slate-800/80 bg-slate-900/40 p-6 space-y-2">
            <div className="flex items-center gap-2 text-white font-semibold">
              <Lock className="w-4 h-4 text-blue-400" />
              <h2>1. Academic & Student Account Data</h2>
            </div>
            <p>
              Skillnox AI stores student identification (roll number, institutional email, department, and graduation year) strictly for campus interview scheduling, performance analytics, and Placement Cell evaluation.
            </p>
          </section>

          <section className="rounded-lg border border-slate-800/80 bg-slate-900/40 p-6 space-y-2">
            <div className="flex items-center gap-2 text-white font-semibold">
              <EyeOff className="w-4 h-4 text-emerald-400" />
              <h2>2. Audio, Camera & Proctoring Telemetry</h2>
            </div>
            <p>
              Microphone audio streams are processed solely to transcribe interview responses in real time and compute vocal/communication metrics. Client-side vision signals (presence and gaze/tab switches) record integrity metadata timestamps and scores—raw continuous video frames are not archived permanently.
            </p>
          </section>

          <section className="rounded-lg border border-slate-800/80 bg-slate-900/40 p-6 space-y-2">
            <div className="flex items-center gap-2 text-white font-semibold">
              <FileCheck className="w-4 h-4 text-amber-400" />
              <h2>3. Resumes & Career-Ops Applications</h2>
            </div>
            <p>
              Uploaded resumes and tailored PDF CVs belong to the student and authorized Placement Cell administrators. Career-Ops job evaluations use your profile and resume context on-demand to compute match scores and interview preparation guidance.
            </p>
          </section>

          <section className="rounded-lg border border-slate-800/80 bg-slate-900/40 p-6 space-y-2">
            <div className="flex items-center gap-2 text-white font-semibold">
              <Database className="w-4 h-4 text-sky-400" />
              <h2>4. Shared Report Controls</h2>
            </div>
            <p>
              Shareable interview reports use cryptographically signed tokens that expose read-only evaluation summaries to recruiters or faculty you share them with, without granting access to your account settings or unrelated sessions.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
