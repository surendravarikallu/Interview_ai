import * as React from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Code2, Clock, CheckCircle2, XCircle, AlertTriangle, ShieldCheck } from "lucide-react";

export interface CodingInstructionsModalProps {
  open: boolean;
  onAgree: () => void;
  onCancel: () => void;
  timeLimitMinutes?: number;
}

export function CodingInstructionsModal({
  open,
  onAgree,
  onCancel,
  timeLimitMinutes = 25,
}: CodingInstructionsModalProps) {
  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onCancel()}>
      <DialogContent className="max-w-2xl bg-slate-950 border-2 border-indigo-500/40 text-slate-100 rounded-3xl p-6 sm:p-8 shadow-2xl backdrop-blur-2xl">
        <DialogHeader className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="w-12 h-12 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400 shadow-inner">
              <Code2 className="w-6 h-6" />
            </div>
            <Badge variant="outline" className="border-indigo-500/40 bg-indigo-500/10 text-cyan-400 font-mono text-xs px-3 py-1 font-bold uppercase tracking-wider">
              Technical Assessment Stage
            </Badge>
          </div>
          <DialogTitle className="text-2xl font-black tracking-tight text-white">
            Important Instructions Before Coding Test
          </DialogTitle>
          <DialogDescription className="text-slate-300 text-sm">
            Please read the instructions carefully before entering the live technical code editor.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 my-2">
          {/* Time Limit Notice */}
          <div className="flex items-center gap-3 p-3.5 rounded-2xl bg-indigo-950/40 border border-indigo-500/30 text-indigo-200">
            <Clock className="w-5 h-5 text-indigo-400 shrink-0" />
            <div className="text-xs">
              <span className="font-bold text-white">Allocated Time: {timeLimitMinutes} Minutes.</span> Your solution must be submitted before the countdown expires.
            </div>
          </div>

          {/* Do's & Don'ts Grid (Direct BerriBot Parity) */}
          <div className="grid sm:grid-cols-2 gap-3.5">
            {/* Do's Panel */}
            <div className="rounded-2xl bg-emerald-950/20 border border-emerald-500/30 p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-emerald-400">
                <CheckCircle2 className="w-4 h-4" />
                <span>Permitted Actions (Do's)</span>
              </div>
              <ul className="text-xs text-slate-300 space-y-2 list-none">
                <li className="flex items-start gap-2">
                  <span className="text-emerald-400 font-bold">✓</span>
                  <span>You can run your code multiple times before final submission.</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-emerald-400 font-bold">✓</span>
                  <span>Use <strong>"Review Code"</strong> to receive AI feedback on edge cases and complexity.</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-emerald-400 font-bold">✓</span>
                  <span>Inspect the database schema and sample data tabs for column types.</span>
                </li>
              </ul>
            </div>

            {/* Don'ts Panel */}
            <div className="rounded-2xl bg-rose-950/20 border border-rose-500/30 p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-rose-400">
                <XCircle className="w-4 h-4" />
                <span>Strict Prohibitions (Don'ts)</span>
              </div>
              <ul className="text-xs text-slate-300 space-y-2 list-none">
                <li className="flex items-start gap-2">
                  <span className="text-rose-400 font-bold">✗</span>
                  <span>Do <strong>not refresh</strong> or close your browser tab during the test.</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-rose-400 font-bold">✗</span>
                  <span>Do not switch tabs or open external browser windows (proctoring alert).</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-rose-400 font-bold">✗</span>
                  <span>Do not copy-paste code from external IDEs or unauthorized assistance tools.</span>
                </li>
              </ul>
            </div>
          </div>

          <div className="flex items-center gap-2 p-3 rounded-xl bg-slate-900 border border-slate-800 text-[11px] text-slate-400 font-mono">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Continuous gaze tracking and fullscreen monitoring remain active throughout the coding test.</span>
          </div>
        </div>

        <DialogFooter className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
          <Button
            type="button"
            variant="ghost"
            onClick={onCancel}
            className="w-full sm:w-auto rounded-xl text-slate-400 hover:text-white hover:bg-slate-900 text-xs"
          >
            Cancel & Return
          </Button>
          <Button
            type="button"
            onClick={onAgree}
            className="w-full sm:w-auto rounded-xl bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-indigo-400 font-bold text-white shadow-xl shadow-indigo-600/30 text-xs px-6 h-11"
          >
            I Understand &amp; Begin Coding Test →
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

