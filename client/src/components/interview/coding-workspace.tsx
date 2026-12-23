import * as React from "react";
import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Code2,
  Play,
  Sparkles,
  CheckCircle2,
  Database,
  Terminal,
  Clock,
  RotateCcw,
  FileCode,
  Layers,
  AlertTriangle,
  Lightbulb,
  Maximize2,
  ChevronDown,
  Loader2,
  Table as TableIcon
} from "lucide-react";
import { cn } from "@/lib/utils";

export interface CodingWorkspaceProps {
  problemStatement: string;
  currentTopic?: string;
  code: string;
  onChangeCode: (val: string) => void;
  language: 'sql' | 'python' | 'javascript' | 'java';
  onChangeLanguage: (lang: 'sql' | 'python' | 'javascript' | 'java') => void;
  onReviewCode: () => void;
  isReviewing: boolean;
  reviewResult: any;
  onRunCode: () => void;
  isExecuting: boolean;
  executionResult: any;
  onSubmitSolution: () => void;
  onCloseCodingMode: () => void;
  timeElapsed: number;
  leftPane: React.ReactNode;
}

export function CodingWorkspace({
  problemStatement,
  currentTopic = "Database Query Optimization",
  code,
  onChangeCode,
  language,
  onChangeLanguage,
  onReviewCode,
  isReviewing,
  reviewResult,
  onRunCode,
  isExecuting,
  executionResult,
  onSubmitSolution,
  onCloseCodingMode,
  timeElapsed,
  leftPane,
}: CodingWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<'problem' | 'schema' | 'sample'>('problem');
  const [editorTab, setEditorTab] = useState<'terminal' | 'review'>('terminal');

  // 25-minute test countdown
  const timeLimitSeconds = 25 * 60;
  const remainingSeconds = Math.max(0, timeLimitSeconds - (timeElapsed % timeLimitSeconds));
  const formatTimer = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  // Sample database rows for BerriBot test_runs parity
  const sampleRows = [
    { test_id: 101, test_name: "auth_jwt_verification", status: "pass", execution_time_ms: 145, run_date: "2026-10-22" },
    { test_id: 102, test_name: "auth_jwt_verification", status: "fail", execution_time_ms: 310, run_date: "2026-10-22" },
    { test_id: 103, test_name: "payment_checkout_flow", status: "pass", execution_time_ms: 890, run_date: "2026-10-23" },
    { test_id: 104, test_name: "payment_checkout_flow", status: "pass", execution_time_ms: 780, run_date: "2026-10-23" },
    { test_id: 105, test_name: "db_deadlock_detection", status: "fail", execution_time_ms: 1200, run_date: "2026-10-24" },
    { test_id: 106, test_name: "db_deadlock_detection", status: "pass", execution_time_ms: 450, run_date: "2026-10-24" },
  ];

  return (
    <div className="flex-1 flex flex-col gap-3 min-h-[640px] px-2 md:px-4">
      {/* Top Coding HUD */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-3 py-2 bg-slate-900/80 border border-border/60 rounded-2xl backdrop-blur-md">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-blue-500/20 border border-blue-500/40 flex items-center justify-center text-cyan-400">
            <Code2 className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-sm text-white">Live Technical Coding Assessment</span>
              <Badge variant="outline" className="border-blue-500/40 bg-blue-500/10 text-cyan-400 text-[10px] font-mono">
                {language.toUpperCase()}
              </Badge>
            </div>
            <p className="text-[11px] text-muted-foreground font-mono">
              Topic: {currentTopic} • Auto-saving in background
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Coding Round Timer */}
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-950 border border-border/80 font-mono text-xs font-bold text-amber-400 shadow-inner">
            <Clock className="w-3.5 h-3.5 animate-pulse" />
            <span>Time Left: {formatTimer(remainingSeconds)}</span>
          </div>

          <Button
            variant="outline"
            size="sm"
            className="rounded-xl border border-border/60 text-xs font-mono h-8 hover:bg-slate-800"
            onClick={onCloseCodingMode}
          >
            Switch to Speech Q&amp;A
          </Button>
        </div>
      </div>

      {/* 3-Column Technical Split-Pane (BerriBot Flagship Architecture) */}
      <div className="grid lg:grid-cols-12 gap-3.5 flex-1 items-stretch">
        {/* Left Column (3/12): Live Proctor HUD & Avatar */}
        <div className="lg:col-span-3 flex flex-col space-y-3">
          {leftPane}
        </div>

        {/* Center Column (4/12): Problem Statement & Interactive Schema */}
        <div className="lg:col-span-4 flex flex-col">
          <Card className="rounded-[1.75rem] border border-border/80 bg-card/90 backdrop-blur-xl p-4 flex flex-col justify-between shadow-xl flex-1 overflow-hidden">
            <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as any)} className="w-full flex-1 flex flex-col">
              <div className="flex items-center justify-between border-b border-border/40 pb-2 mb-3">
                <TabsList className="bg-slate-950/80 p-0.5 rounded-xl border border-border/40">
                  <TabsTrigger value="problem" className="rounded-lg text-xs py-1 px-2.5 data-[state=active]:bg-blue-600 data-[state=active]:text-white font-mono">
                    <FileCode className="w-3 h-3 mr-1" />
                    Problem
                  </TabsTrigger>
                  <TabsTrigger value="schema" className="rounded-lg text-xs py-1 px-2.5 data-[state=active]:bg-blue-600 data-[state=active]:text-white font-mono">
                    <Database className="w-3 h-3 mr-1" />
                    Schema
                  </TabsTrigger>
                  <TabsTrigger value="sample" className="rounded-lg text-xs py-1 px-2.5 data-[state=active]:bg-blue-600 data-[state=active]:text-white font-mono">
                    <TableIcon className="w-3 h-3 mr-1" />
                    Sample Data
                  </TabsTrigger>
                </TabsList>

                <Badge className="bg-amber-500/10 text-amber-400 border-amber-500/30 text-[10px] font-mono">
                  Medium
                </Badge>
              </div>

              {/* Tab 1: Problem Statement */}
              <TabsContent value="problem" className="space-y-3 text-xs leading-relaxed overflow-y-auto flex-1 max-h-[460px] pr-1">
                <div>
                  <h3 className="font-bold text-sm text-foreground mb-1">Challenge Description</h3>
                  <p className="text-muted-foreground font-mono text-[11px] whitespace-pre-wrap">
                    {problemStatement || "Write a SQL query to calculate the daily pass rate (percentage of passed tests) for each test_name over the past 7 days, filtering out tests with fewer than 5 total executions."}
                  </p>
                </div>

                <div className="rounded-xl bg-slate-950/60 border border-border/40 p-3 space-y-2">
                  <span className="font-bold text-cyan-400 text-[11px] uppercase tracking-wider block">Key Requirements</span>
                  <ul className="text-slate-300 space-y-1.5 list-disc list-inside">
                    <li>Output columns: <code>run_date</code>, <code>test_name</code>, <code>total_runs</code>, <code>passed_runs</code>, <code>pass_rate</code>.</li>
                    <li>Compute pass rate as <code>(passed_runs / total_runs) * 100</code> rounded to 2 decimal places.</li>
                    <li>Apply <code>HAVING COUNT(*) &gt;= 5</code> to ignore low-volume runs.</li>
                    <li>Order the final results by <code>run_date DESC, pass_rate DESC</code>.</li>
                  </ul>
                </div>

                <div className="rounded-xl bg-blue-950/20 border border-blue-500/20 p-2.5 flex items-center gap-2 text-[11px] text-blue-300">
                  <Lightbulb className="w-4 h-4 text-blue-400 shrink-0" />
                  <span>Tip: You can use the "Review Code" button at any time to receive AI guidance on performance.</span>
                </div>
              </TabsContent>

              {/* Tab 2: Database Schema */}
              <TabsContent value="schema" className="space-y-2 overflow-y-auto flex-1 max-h-[460px] pr-1">
                <div className="rounded-xl bg-slate-950 border border-border/60 p-3 space-y-2 font-mono text-[11px]">
                  <div className="flex items-center justify-between text-blue-400 font-bold border-b border-border/40 pb-1.5">
                    <span>TABLE: test_runs</span>
                    <span className="text-[10px] text-muted-foreground">PostgreSQL 15</span>
                  </div>
                  <div className="space-y-1.5 text-slate-300">
                    <div className="flex justify-between py-0.5 border-b border-border/20">
                      <span className="text-cyan-400 font-bold">test_id</span>
                      <span className="text-muted-foreground">INT (PRIMARY KEY)</span>
                    </div>
                    <div className="flex justify-between py-0.5 border-b border-border/20">
                      <span className="text-cyan-400 font-bold">test_name</span>
                      <span className="text-muted-foreground">VARCHAR(128)</span>
                    </div>
                    <div className="flex justify-between py-0.5 border-b border-border/20">
                      <span className="text-cyan-400 font-bold">status</span>
                      <span className="text-muted-foreground">VARCHAR(16) &bull; 'pass' | 'fail'</span>
                    </div>
                    <div className="flex justify-between py-0.5 border-b border-border/20">
                      <span className="text-cyan-400 font-bold">execution_time_ms</span>
                      <span className="text-muted-foreground">INTEGER</span>
                    </div>
                    <div className="flex justify-between py-0.5">
                      <span className="text-cyan-400 font-bold">run_date</span>
                      <span className="text-muted-foreground">DATE</span>
                    </div>
                  </div>
                </div>
              </TabsContent>

              {/* Tab 3: Sample Data */}
              <TabsContent value="sample" className="space-y-2 overflow-y-auto flex-1 max-h-[460px] pr-1">
                <div className="rounded-xl bg-slate-950 border border-border/60 overflow-hidden font-mono text-[10px]">
                  <table className="w-full text-left">
                    <thead className="bg-slate-900 border-b border-border/40 text-slate-400">
                      <tr>
                        <th className="p-1.5">id</th>
                        <th className="p-1.5">test_name</th>
                        <th className="p-1.5">status</th>
                        <th className="p-1.5">ms</th>
                        <th className="p-1.5">run_date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/20 text-slate-300">
                      {sampleRows.map((r) => (
                        <tr key={r.test_id} className="hover:bg-slate-900/50">
                          <td className="p-1.5 text-muted-foreground">{r.test_id}</td>
                          <td className="p-1.5 text-cyan-400">{r.test_name}</td>
                          <td className="p-1.5">
                            <span className={cn(
                              "px-1.5 py-0.5 rounded text-[9px] font-bold",
                              r.status === 'pass' ? "bg-emerald-500/10 text-emerald-400" : "bg-rose-500/10 text-rose-400"
                            )}>
                              {r.status}
                            </span>
                          </td>
                          <td className="p-1.5">{r.execution_time_ms}</td>
                          <td className="p-1.5 text-muted-foreground">{r.run_date}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </TabsContent>
            </Tabs>
          </Card>
        </div>

        {/* Right Column (5/12): Monaco IDE & Execution Console */}
        <div className="lg:col-span-5 flex flex-col space-y-3">
          <Card className="rounded-[1.75rem] border border-border/80 bg-slate-950 p-3.5 shadow-2xl flex flex-col flex-1 justify-between overflow-hidden">
            {/* Editor Header Bar */}
            <div className="flex items-center justify-between pb-2.5 border-b border-border/40 mb-2">
              <div className="flex items-center gap-2">
                <select
                  aria-label="Programming language"
                  value={language}
                  onChange={(e) => onChangeLanguage(e.target.value as any)}
                  className="bg-slate-900 border border-border/60 text-cyan-400 text-xs font-mono font-bold rounded-lg px-2.5 py-1 focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
                >
                  <option value="sql">SQL (PostgreSQL)</option>
                  <option value="python">Python 3.10</option>
                  <option value="javascript">JavaScript (Node.js)</option>
                  <option value="java">Java 17</option>
                </select>
                <span className="text-[10px] text-muted-foreground font-mono">UTF-8</span>
              </div>

              <div className="flex items-center gap-1.5">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onChangeCode("")}
                  className="h-7 px-2 text-[10px] text-muted-foreground hover:text-white rounded-lg font-mono"
                  title="Clear editor"
                >
                  <RotateCcw className="w-3 h-3 mr-1" />
                  Reset
                </Button>
              </div>
            </div>

            {/* Monaco-Styled Code Area */}
            <div className="relative rounded-xl bg-slate-900/90 border border-border/60 font-mono text-xs overflow-hidden flex-1 min-h-[220px] max-h-[280px] flex">
              {/* Line Numbers */}
              <div className="w-8 bg-slate-950 text-slate-600 select-none py-3 text-right pr-2 text-[11px] leading-5 font-mono border-r border-border/30">
                {Array.from({ length: 14 }).map((_, i) => (
                  <div key={i}>{i + 1}</div>
                ))}
              </div>

              {/* Textarea */}
              <textarea
                aria-label="Code editor"
                value={code}
                onChange={(e) => onChangeCode(e.target.value)}
                placeholder="-- Write your solution query or algorithm here..."
                spellCheck={false}
                className="w-full h-full bg-transparent p-3 text-emerald-400 font-mono text-xs leading-5 focus:outline-none resize-none selection:bg-blue-600 selection:text-white"
              />
            </div>

            {/* Action Bar: Review Code | Run Code | Submit Solution */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 pb-1 border-t border-border/30 mt-2">
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={onReviewCode}
                  disabled={isReviewing || !code.trim()}
                  className="rounded-xl border-blue-500/40 text-cyan-400 hover:bg-blue-500/10 text-xs font-mono h-8 px-3"
                >
                  {isReviewing ? (
                    <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Reviewing...</>
                  ) : (
                    <><Sparkles className="w-3.5 h-3.5 mr-1.5 text-cyan-400" /> Review Code</>
                  )}
                </Button>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={onRunCode}
                  disabled={isExecuting || !code.trim()}
                  className="rounded-xl border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10 text-xs font-mono h-8 px-3"
                >
                  {isExecuting ? (
                    <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Running...</>
                  ) : (
                    <><Play className="w-3.5 h-3.5 mr-1.5 text-emerald-400" /> Run Code</>
                  )}
                </Button>
              </div>

              <Button
                size="sm"
                onClick={onSubmitSolution}
                disabled={!code.trim()}
                className="rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs h-8 px-4 shadow-md shadow-blue-600/30"
              >
                <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />
                Submit Solution
              </Button>
            </div>

            {/* Bottom Output Console & AI Review Box */}
            <div className="rounded-xl bg-slate-900 border border-border/60 p-2.5 mt-2 space-y-2">
              <div className="flex items-center justify-between border-b border-border/30 pb-1.5">
                <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                  <Terminal className="w-3 h-3 text-cyan-400" />
                  <span>Execution Output &amp; AI Critique</span>
                </div>
                {reviewResult && typeof reviewResult.score === "number" && (
                  <Badge className={cn(
                    "text-[9px] font-mono uppercase",
                    reviewResult.syntax_valid ? "bg-emerald-500/10 text-emerald-400" : "bg-rose-500/10 text-rose-400"
                  )}>
                    AI Score: {reviewResult.score}%
                  </Badge>
                )}
              </div>

              {/* Console Body */}
              <div className="max-h-[110px] overflow-y-auto font-mono text-[11px] leading-relaxed pr-1">
                {reviewResult ? (
                  <div className="space-y-1.5 text-slate-300">
                    <p className="text-cyan-400 font-semibold">{reviewResult.summary}</p>
                    {reviewResult.hint && (
                      <p className="text-amber-300 text-[10px]">💡 Hint: {reviewResult.hint}</p>
                    )}
                    {reviewResult.improvements && reviewResult.improvements.length > 0 && (
                      <p className="text-slate-400 text-[10px]">&bull; {reviewResult.improvements[0]}</p>
                    )}
                  </div>
                ) : executionResult ? (
                  <div className="space-y-1 text-slate-300">
                    <p className={cn("font-bold text-xs", executionResult.success ? "text-emerald-400" : "text-rose-400")}>
                      {executionResult.success ? "✓ Execution Succeeded" : "✗ Execution Error"}
                    </p>
                    <pre className="text-[10px] text-slate-300 whitespace-pre-wrap">{executionResult.output || executionResult.error}</pre>
                  </div>
                ) : (
                  <p className="text-muted-foreground italic text-[10px]">
                    &gt;_ No output yet. Click "Run Code" to test execution or "Review Code" for AI feedback.
                  </p>
                )}
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

