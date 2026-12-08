import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Briefcase,
  CheckCircle,
  AlertTriangle,
  XCircle,
  Sparkles,
  FileText,
  Download,
  Copy,
  Eye,
  Link2,
  Loader2,
  ArrowUpRight,
  ShieldCheck,
  TrendingUp,
  Trash2,
  Brain,
  Target,
  Search,
  Globe,
  ExternalLink,
  GraduationCap,
  Building2,
  Mail,
  RefreshCw,
} from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { BorderBeam } from "@/components/ui/border-beam";
import type { Resume, CareerApplication } from "@shared/schema";
import { cn } from "@/lib/utils";

function decisionStyles(decision: string) {
  switch (decision) {
    case "Apply":
      return "bg-emerald-500/15 text-emerald-400 border-emerald-500/40";
    case "Consider":
      return "bg-amber-500/15 text-amber-400 border-amber-500/40";
    case "Research first":
      return "bg-orange-500/15 text-orange-400 border-orange-500/40";
    default:
      return "bg-rose-500/15 text-rose-400 border-rose-500/40";
  }
}

function decisionIcon(decision: string) {
  switch (decision) {
    case "Apply":
      return CheckCircle;
    case "Consider":
    case "Research first":
      return AlertTriangle;
    default:
      return XCircle;
  }
}

export default function CareerOpsPage() {
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const [sourceUrl, setSourceUrl] = useState("");
  const [company, setCompany] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [maxPages, setMaxPages] = useState<1 | 2>(1);
  const [autoTailor, setAutoTailor] = useState(true);
  const [pdfPreview, setPdfPreview] = useState<{ appId: string; kind: "cv" | "cover" } | null>(null);
  const [activeSection, setActiveSection] = useState<"studio" | "boards" | "upskill">("studio");
  const [activeTab, setActiveTab] = useState<"overview" | "answers" | "report">("overview");
  const [postingCheckPreview, setPostingCheckPreview] = useState<{
    verdict: string;
    live: string;
    isAggregator: boolean;
    employerUrl: string | null;
    board: string | null;
    evidence: string;
  } | null>(null);
  const [boardQuery, setBoardQuery] = useState("");
  const [debouncedBoardQuery, setDebouncedBoardQuery] = useState("");
  const [boardAts, setBoardAts] = useState("all");

  useEffect(() => {
    const t = setTimeout(() => setDebouncedBoardQuery(boardQuery), 300);
    return () => clearTimeout(t);
  }, [boardQuery]);
  const [selectedBoard, setSelectedBoard] = useState<{
    ats: string;
    board: string;
    name: string;
    careers_url: string;
    api?: string;
  } | null>(null);
  const [boardJobs, setBoardJobs] = useState<Array<{
    title: string;
    url: string;
    company: string;
    location: string;
    department?: string;
    description?: string;
  }>>([]);
  const [pipelineJob, setPipelineJob] = useState<{
    jobId: string;
    stage: string;
    pct: number;
    message: string;
  } | null>(null);

  const { data: resume, isLoading: loadingResume } = useQuery<Resume>({
    queryKey: ["/api/resume"],
  });

  const { data: applications, isLoading: loadingApps } = useQuery<CareerApplication[]>({
    queryKey: ["/api/career-ops/applications"],
  });

  const { data: engineInfo } = useQuery<{
    version: string;
    upstreamCommit: string;
    upstreamDate: string;
    providerCount: number;
    employerBoardCount?: number;
    boardFamilies?: number;
  }>({
    queryKey: ["/api/career-ops/engine-info"],
    staleTime: 5 * 60 * 1000,
  });

  const { data: upskillData, isLoading: loadingUpskill } = useQuery<{
    totalEvaluated: number;
    averageScore: number;
    highFitCount: number;
    gaps: Array<{ skill: string; count: number; weight: number; tier: string; companies: string[]; roles: string[] }>;
    strengths: Array<{ skill: string; count: number }>;
  }>({
    queryKey: ["/api/career-ops/upskill"],
    enabled: activeSection === "upskill",
  });

  const { data: boardsData, isLoading: loadingBoards } = useQuery<{
    totalMatched: number;
    totalBoards: number;
    families: Array<{ ats: string; count: number }>;
    boards: Array<{ ats: string; board: string; name: string; careers_url: string; api?: string; region?: string }>;
  }>({
    queryKey: ["/api/career-ops/boards", debouncedBoardQuery, boardAts],
    queryFn: async () => {
      const res = await apiRequest(
        "GET",
        `/api/career-ops/boards?q=${encodeURIComponent(debouncedBoardQuery)}&ats=${encodeURIComponent(boardAts)}&limit=36`
      );
      return res.json();
    },
    enabled: activeSection === "boards",
  });

  const activeApp =
    applications?.find((a) => a.id === selectedId) || applications?.[0] || null;

  const fetchUrlMutation = useMutation({
    mutationFn: async (url: string) => {
      const res = await apiRequest("POST", "/api/career-ops/fetch-url", { url });
      return res.json();
    },
    onMutate: () => {
      setPostingCheckPreview(null);
    },
    onSuccess: (data: { text?: string; title?: string; company?: string; postingCheck?: any }) => {
      if (data?.postingCheck) {
        setPostingCheckPreview(data.postingCheck);
      } else {
        setPostingCheckPreview(null);
      }
      if (data?.text) {
        setDescription(data.text);
        if (data.title && !title.trim()) setTitle(data.title);
        if (data.company && !company.trim()) setCompany(data.company);
        toast({ title: "JD Extracted", description: "Loaded job posting text from application link." });
      }
    },
    onError: (err: Error) => {
      setPostingCheckPreview(null);
      toast({ title: "Fetch Failed", description: err.message, variant: "destructive" });
    },
  });

  const checkPostingMutation = useMutation({
    mutationFn: async (payload: { url: string; company?: string; title?: string; applicationId?: string }) => {
      const res = await apiRequest("POST", "/api/career-ops/check-posting", { ...payload, deep: true });
      return res.json();
    },
    onSuccess: (data) => {
      setPostingCheckPreview(data);
      queryClient.invalidateQueries({ queryKey: ["/api/career-ops/applications"] });
      toast({
        title: `Posting Check: ${String(data.live || data.verdict).toUpperCase()}`,
        description: data.evidence || "Verified live posting status.",
      });
    },
    onError: (err: Error) => {
      toast({ title: "Posting Check Failed", description: err.message, variant: "destructive" });
    },
  });

  const coverLetterMutation = useMutation({
    mutationFn: async (appId: string) => {
      const res = await apiRequest("POST", `/api/career-ops/applications/${appId}/cover-letter`, {});
      return res.json() as Promise<CareerApplication>;
    },
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["/api/career-ops/applications"] });
      setSelectedId(updated.id);
      toast({
        title: "Cover Letter PDF Ready",
        description: `Generated fact-checked cover letter for ${updated.company}.`,
      });
    },
    onError: (err: Error) => {
      toast({ title: "Cover Letter Failed", description: err.message, variant: "destructive" });
    },
  });

  const fetchBoardJobsMutation = useMutation({
    mutationFn: async (board: { ats: string; board: string; name: string; careers_url: string; api?: string }) => {
      setSelectedBoard(board);
      const res = await apiRequest("POST", "/api/career-ops/boards/fetch-jobs", {
        careersUrl: board.careers_url,
        name: board.name,
        ats: board.ats,
        api: board.api,
      });
      return res.json() as Promise<{ jobs: typeof boardJobs }>;
    },
    onSuccess: (data) => {
      setBoardJobs(Array.isArray(data?.jobs) ? data.jobs : []);
    },
    onError: (err: Error) => {
      setBoardJobs([]);
      toast({ title: "Board Fetch Unavailable", description: err.message, variant: "destructive" });
    },
  });

  const evaluateMutation = useMutation({
    mutationFn: async (payload: {
      title: string;
      company: string;
      sourceUrl: string;
      description: string;
      autoTailor: boolean;
      maxPages: 1 | 2;
    }) => {
      const res = await apiRequest("POST", "/api/career-ops/pipeline-start", payload);
      return res.json() as Promise<{ jobId: string; stage: string; pct: number; message: string }>;
    },
    onSuccess: (job) => {
      setPipelineJob(job);
    },
    onError: (err: Error) => {
      toast({ title: "Pipeline Start Failed", description: err.message, variant: "destructive" });
    },
  });

  useEffect(() => {
    if (!pipelineJob?.jobId) return;
    if (pipelineJob.stage === "completed" || pipelineJob.stage === "error") return;

    let cancelled = false;
    const poll = async () => {
      try {
        const res = await apiRequest("GET", `/api/career-ops/jobs/${pipelineJob.jobId}`);
        const data = await res.json();
        if (cancelled) return;
        setPipelineJob({
          jobId: data.jobId,
          stage: data.stage,
          pct: data.pct ?? 0,
          message: data.message || "",
        });
        if (data.stage === "completed") {
          queryClient.invalidateQueries({ queryKey: ["/api/career-ops/applications"] });
          queryClient.invalidateQueries({ queryKey: ["/api/career-ops/upskill"] });
          if (data.application?.id) setSelectedId(data.application.id);
          setSourceUrl("");
          setCompany("");
          setTitle("");
          setDescription("");
          setPostingCheckPreview(null);
          setActiveTab("overview");
          const app = data.application as CareerApplication | undefined;
          toast({
            title: app ? `Verdict: ${app.decision.toUpperCase()} (${(app.tailoredCareerOpsScore ?? app.careerOpsScore)?.toFixed(1) || "—"}/5)` : "Pipeline Complete",
            description: app?.tailoredMatchScore
              ? `${app.company} — ${Math.round(app.baselineMatchScore || 0)}% -> ${Math.round(app.tailoredMatchScore)}% ATS match`
              : `${app?.company || "Evaluation"} saved to your tracker.`,
          });
          setTimeout(() => !cancelled && setPipelineJob(null), 1500);
        } else if (data.stage === "error") {
          toast({ title: "Career-Ops Evaluation Error", description: data.error || "Pipeline failed.", variant: "destructive" });
          setTimeout(() => !cancelled && setPipelineJob(null), 2000);
        }
      } catch {
        // Keep polling on transient network blip
      }
    };

    const timer = setInterval(poll, 1200);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [pipelineJob?.jobId, pipelineJob?.stage, toast]);

  const tailorMutation = useMutation({
    mutationFn: async ({ id, pages }: { id: string; pages: number }) => {
      const res = await apiRequest("POST", `/api/career-ops/applications/${id}/tailor-cv`, { maxPages: pages });
      return res.json() as Promise<CareerApplication>;
    },
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["/api/career-ops/applications"] });
      queryClient.invalidateQueries({ queryKey: ["/api/career-ops/upskill"] });
      setSelectedId(updated.id);
      const before = Math.round(updated.baselineMatchScore || 0);
      const after = Math.round(updated.tailoredMatchScore || before);
      toast({
        title: "Tailored CV Generated & Re-Scored",
        description: `Score updated: ${before}% → ${after}% (+${Math.max(0, after - before)}%)`,
      });
    },
    onError: (err: Error) => {
      toast({ title: "CV Tailoring Failed", description: err.message, variant: "destructive" });
    },
  });

  const statusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const res = await apiRequest("PATCH", `/api/career-ops/applications/${id}/status`, { status });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/career-ops/applications"] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/career-ops/applications/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/career-ops/applications"] });
      queryClient.invalidateQueries({ queryKey: ["/api/career-ops/upskill"] });
      setSelectedId(null);
      toast({ title: "Removed", description: "Evaluation deleted from tracker." });
    },
  });

  const hasBaseResume = Boolean(resume?.id && (resume.parsedData as any)?.raw);
  const activeReportMeta = (activeApp?.evaluationReport as any) || {};
  const activeFactGate = (activeApp?.factGateResult as any) || null;
  const activeAtsAudit = (activeFactGate?.atsAudit || activeReportMeta?.atsAudit || null) as {
    score: number;
    grade: string;
    pass: boolean;
    issues: Array<{ severity: string; category?: string; message: string }>;
  } | null;
  const activePostingCheck = (activeReportMeta?.postingCheck || null) as {
    verdict: string;
    live: string;
    isAggregator: boolean;
    employerUrl: string | null;
    board: string | null;
    evidence: string;
  } | null;
  const ActiveVerdictIcon = activeApp ? decisionIcon(activeApp.decision) : Target;
  const isPipelineActive = Boolean(
    pipelineJob && pipelineJob.stage !== "completed" && pipelineJob.stage !== "error"
  );
  const blockHAnswers: Array<{ question: string; answer: string }> = Array.isArray(activeReportMeta.draftAnswers)
    ? activeReportMeta.draftAnswers
    : [];

  const handlePracticeInterview = (app: CareerApplication) => {
    try {
      sessionStorage.setItem(
        "skillnox_prefill_interview",
        JSON.stringify({
          company: app.company,
          role: app.jobTitle,
          jdSnippet: app.jdText?.slice(0, 1200) || "",
          archetype: app.archetype || "",
        })
      );
    } catch {
      // Ignore storage failures in restricted contexts
    }
    setLocation(
      `/interview/start?type=company&company=${encodeURIComponent(app.company)}&role=${encodeURIComponent(app.jobTitle)}`
    );
  };

  const copyNewScoreReport = (app: CareerApplication) => {
    const before = Math.round(app.baselineMatchScore || 0);
    const after = app.tailoredMatchScore !== null ? Math.round(app.tailoredMatchScore) : null;
    const opsBefore = app.careerOpsScore?.toFixed(1) || "N/A";
    const opsAfter = app.tailoredCareerOpsScore?.toFixed(1) || null;
    const summary = [
      `Role: ${app.jobTitle} at ${app.company}`,
      `Career-Ops Decision: ${app.decision.toUpperCase()} (${opsBefore}/5.0)`,
      after !== null
        ? `CV Match Score: ${before}% (Original) -> ${after}% (Tailored, +${Math.max(0, after - before)}% | ${opsAfter}/5.0)`
        : `Baseline CV Match Score: ${before}%`,
      app.keywordCoverageAfter !== null
        ? `ATS Keyword Coverage: ${Math.round(app.keywordCoverageBefore || 0)}% -> ${Math.round(app.keywordCoverageAfter)}%`
        : app.keywordCoverageBefore !== null
        ? `ATS Keyword Coverage: ${Math.round(app.keywordCoverageBefore)}%`
        : "",
      app.matchedKeywords?.length ? `Matched Keywords: ${app.matchedKeywords.join(", ")}` : "",
      app.missingKeywords?.length ? `Remaining Gaps: ${app.missingKeywords.join(", ")}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    navigator.clipboard.writeText(summary);
    toast({ title: "Copied Score Report", description: "New score summary copied to clipboard." });
  };

  return (
    <div className="max-w-[1440px] mx-auto space-y-8 pb-14">
      {/* Header */}
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 border border-primary/20 text-primary text-[10px] font-mono font-bold uppercase tracking-wider mb-3">
            <Sparkles className="w-3.5 h-3.5" />
            Career-Ops Engine {engineInfo ? `v${engineInfo.version} • ${engineInfo.upstreamCommit}` : ""}
          </div>
          <h1 className="font-heading text-3xl md:text-4xl font-bold tracking-tight text-foreground">
            JD Fit Evaluator &amp; Tailored CV Studio
          </h1>
          <p className="text-muted-foreground text-sm max-w-2xl mt-1">
            Paste any job link or description to run Career-Ops A–H analysis, inspect Block H form drafts, generate a 1-page Jake-style ATS PDF, and re-score immediately.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-muted/60 border border-border/60">
            {(
              [
                { id: "studio", label: "CV Studio", icon: Target },
                { id: "boards", label: `ATS Boards (${engineInfo?.employerBoardCount ? engineInfo.employerBoardCount.toLocaleString() : "50k+"})`, icon: Building2 },
                { id: "upskill", label: "Upskill Map", icon: GraduationCap },
              ] as const
            ).map((sec) => {
              const Icon = sec.icon;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setActiveSection(sec.id)}
                  className={cn(
                    "px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors",
                    activeSection === sec.id
                      ? "bg-background text-foreground shadow-sm border border-border/60"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Icon className="w-3.5 h-3.5 text-primary" />
                  {sec.label}
                </button>
              );
            })}
          </div>

          <Link href="/resume">
            <Button variant="outline" className="rounded-xl gap-2 text-xs font-bold">
              <FileText className="w-4 h-4 text-primary" />
              {hasBaseResume ? `Base Resume: ${resume?.fileName}` : "Upload Base Resume"}
            </Button>
          </Link>
        </div>
      </section>

      {!loadingResume && !hasBaseResume && (
        <Card className="rounded-3xl border-amber-500/30 bg-amber-500/5 p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-6 h-6 text-amber-400 shrink-0" />
            <div>
              <p className="font-bold text-sm">Base Resume Required</p>
              <p className="text-xs text-muted-foreground">
                Upload your resume on the Resume &amp; JD page first so Career-Ops can compare roles against your verified experience.
              </p>
            </div>
          </div>
          <Link href="/resume">
            <Button className="rounded-xl font-bold text-xs">Go to Resume Upload</Button>
          </Link>
        </Card>
      )}

      {activeSection === "upskill" && (
        <Card className="rounded-[2rem] glass-card p-6 md:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-black flex items-center gap-2">
                <GraduationCap className="w-5 h-5 text-primary" />
                Cross-Role Upskill Roadmap
              </h2>
              <p className="text-xs text-muted-foreground mt-1">
                Aggregated technical gaps weighted by how strongly they hold back your Career-Ops fit scores across all evaluated jobs.
              </p>
            </div>
            {upskillData && (
              <div className="flex items-center gap-3 text-xs tabular-nums">
                <Badge variant="secondary" className="px-3 py-1 font-bold">
                  {upskillData.totalEvaluated} Roles Evaluated
                </Badge>
                <Badge variant="outline" className="px-3 py-1 font-bold border-primary/30 text-primary">
                  Avg Score: {upskillData.averageScore.toFixed(1)}/5.0
                </Badge>
              </div>
            )}
          </div>

          {loadingUpskill ? (
            <div className="grid md:grid-cols-2 gap-4">
              <Skeleton className="h-36 rounded-2xl" />
              <Skeleton className="h-36 rounded-2xl" />
            </div>
          ) : !upskillData || upskillData.totalEvaluated === 0 ? (
            <div className="py-12 text-center text-xs text-muted-foreground">
              Evaluate at least 1 job description in CV Studio to unlock your weighted skill-gap roadmap.
            </div>
          ) : (
            <div className="grid lg:grid-cols-12 gap-6">
              <div className="lg:col-span-8 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
                  Prioritized Skill Gaps to Close ({upskillData.gaps.length})
                </h3>
                {upskillData.gaps.length === 0 ? (
                  <div className="p-6 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-600 dark:text-emerald-400">
                    No recurring skill gaps missing from your base resume across your evaluated applications.
                  </div>
                ) : (
                  <div className="grid sm:grid-cols-2 gap-3">
                    {upskillData.gaps.map((gap) => (
                      <div key={gap.skill} className="p-4 rounded-2xl bg-muted/30 border border-border/60 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-sm text-foreground">{gap.skill}</span>
                          <Badge
                            variant="outline"
                            className={cn(
                              "text-[10px] font-black uppercase",
                              gap.tier === "Critical"
                                ? "border-rose-500/40 bg-rose-500/10 text-rose-500"
                                : gap.tier === "High"
                                  ? "border-amber-500/40 bg-amber-500/10 text-amber-500"
                                  : "border-primary/30 text-primary"
                            )}
                          >
                            {gap.tier}
                          </Badge>
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          Requested in <strong className="text-foreground">{gap.count}</strong> role{gap.count === 1 ? "" : "s"}
                          {gap.companies.length > 0 ? ` (${gap.companies.join(", ")})` : ""}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="lg:col-span-4 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-widest text-emerald-600 dark:text-emerald-400">
                  Verified Strengths Across Roles
                </h3>
                <div className="p-4 rounded-2xl bg-muted/25 border border-border/50 flex flex-wrap gap-1.5">
                  {upskillData.strengths.length > 0 ? (
                    upskillData.strengths.map((st) => (
                      <Badge key={st.skill} variant="secondary" className="text-[11px] bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-0">
                        {st.skill} ({st.count})
                      </Badge>
                    ))
                  ) : (
                    <span className="text-xs text-muted-foreground">No repeated matched keywords yet.</span>
                  )}
                </div>
              </div>
            </div>
          )}
        </Card>
      )}

      {activeSection === "boards" && (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <Card className="lg:col-span-5 rounded-[2rem] glass-card p-6 space-y-4">
            <div>
              <h2 className="text-lg font-black flex items-center gap-2">
                <Building2 className="w-5 h-5 text-primary" />
                Direct Employer ATS Directory
              </h2>
              <p className="text-xs text-muted-foreground mt-1">
                Search {boardsData?.totalBoards?.toLocaleString() || engineInfo?.employerBoardCount?.toLocaleString() || "50,132"} verified company careers boards across 25 ATS platforms to bypass stale aggregators.
              </p>
            </div>

            <div className="flex gap-2">
              <Input
                value={boardQuery}
                onChange={(e) => setBoardQuery(e.target.value)}
                placeholder="Search company (e.g. Stripe, Databricks, Razorpay)..."
                className="rounded-xl bg-muted/30"
              />
              <Select value={boardAts} onValueChange={setBoardAts}>
                <SelectTrigger className="w-[140px] rounded-xl text-xs font-bold">
                  <SelectValue placeholder="All ATS" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all" className="text-xs">All ATS</SelectItem>
                  {(boardsData?.families || []).map((f) => (
                    <SelectItem key={f.ats} value={f.ats} className="text-xs">
                      {f.ats} ({f.count.toLocaleString()})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {loadingBoards ? (
              <div className="space-y-2">
                <Skeleton className="h-16 rounded-2xl" />
                <Skeleton className="h-16 rounded-2xl" />
              </div>
            ) : (
              <div className="space-y-2 max-h-[480px] overflow-y-auto pr-1">
                {(boardsData?.boards || []).map((b) => (
                  <div
                    key={`${b.ats}-${b.board}`}
                    className={cn(
                      "p-3.5 rounded-2xl border transition-all flex items-center justify-between gap-3",
                      selectedBoard?.board === b.board && selectedBoard?.ats === b.ats
                        ? "bg-primary/10 border-primary/40"
                        : "bg-muted/25 border-border/50 hover:border-primary/25"
                    )}
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-sm truncate">{b.name}</p>
                      <p className="text-[11px] text-muted-foreground truncate">{b.ats} · {b.board}</p>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={fetchBoardJobsMutation.isPending && selectedBoard?.board === b.board}
                      onClick={() => fetchBoardJobsMutation.mutate(b)}
                      className="rounded-xl text-xs font-bold shrink-0"
                    >
                      {fetchBoardJobsMutation.isPending && selectedBoard?.board === b.board ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        "Open Roles"
                      )}
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="lg:col-span-7 rounded-[2rem] glass-card p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-black">
                  {selectedBoard ? `${selectedBoard.name} Open Roles` : "Select an Employer Board"}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {selectedBoard ? `${selectedBoard.ats.toUpperCase()} direct feed · ${selectedBoard.careers_url}` : "Click Open Roles on any employer board to view live open positions."}
                </p>
              </div>
              {selectedBoard && (
                <Button variant="outline" size="sm" asChild className="rounded-xl text-xs font-bold gap-1">
                  <a href={selectedBoard.careers_url} target="_blank" rel="noreferrer">
                    <ExternalLink className="w-3.5 h-3.5" />
                    Board
                  </a>
                </Button>
              )}
            </div>

            {fetchBoardJobsMutation.isPending ? (
              <div className="space-y-2.5">
                <Skeleton className="h-20 rounded-2xl" />
                <Skeleton className="h-20 rounded-2xl" />
                <Skeleton className="h-20 rounded-2xl" />
              </div>
            ) : boardJobs.length === 0 ? (
              <div className="py-16 text-center text-xs text-muted-foreground">
                {selectedBoard
                  ? "No live roles loaded from this board feed (try opening the board URL directly or choosing a Greenhouse/Lever/Ashby board)."
                  : "Browse 50k+ employer boards on the left to inspect real openings directly from company ATS feeds."}
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
                {boardJobs.map((job, idx) => (
                  <div key={`${job.url}-${idx}`} className="p-4 rounded-2xl bg-muted/25 border border-border/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-bold text-sm truncate">{job.title}</p>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {[job.location, job.department].filter(Boolean).join(" · ") || job.company}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      className="rounded-xl text-xs font-bold shrink-0 gap-1.5"
                      onClick={() => {
                        setSourceUrl(job.url);
                        setCompany(job.company);
                        setTitle(job.title);
                        if (job.description && job.description.length > 80) {
                          setDescription(job.description);
                        } else {
                          setDescription("");
                          fetchUrlMutation.mutate(job.url);
                        }
                        setActiveSection("studio");
                        toast({ title: "Role Loaded", description: `${job.title} at ${job.company} loaded into CV Studio.` });
                      }}
                    >
                      <Target className="w-3.5 h-3.5" />
                      Evaluate Role
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {activeSection === "studio" && (

      <div className="grid lg:grid-cols-12 gap-8 items-start">
        {/* Left: JD Input + Saved Pipeline */}
        <div className="lg:col-span-5 space-y-6">
          <Card className="rounded-[2rem] glass-card overflow-hidden relative">
            <CardHeader className="p-6 pb-3">
              <CardTitle className="text-xl font-black flex items-center gap-2.5">
                <Search className="w-5 h-5 text-primary" />
                Evaluate New Opportunity
              </CardTitle>
              <CardDescription className="text-xs">
                Enter a job link (Greenhouse, Lever, Ashby, Workday, Instahyre) or paste the full Job Description.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-6 pt-2 space-y-4">
              <div className="space-y-1.5">
                <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Job Posting URL (Optional)
                </Label>
                <div className="flex gap-2">
                  <Input
                    value={sourceUrl}
                    onChange={(e) => {
                      setSourceUrl(e.target.value);
                      if (postingCheckPreview) setPostingCheckPreview(null);
                    }}
                    placeholder="https://boards.greenhouse.io/..."
                    className="rounded-xl bg-muted/30"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={!sourceUrl.trim() || fetchUrlMutation.isPending}
                    onClick={() => fetchUrlMutation.mutate(sourceUrl)}
                    className="rounded-xl gap-1.5 shrink-0 text-xs font-bold"
                  >
                    {fetchUrlMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}
                    Fetch JD
                  </Button>
                </div>
                {postingCheckPreview && (
                  <div
                    className={cn(
                      "mt-2 p-2.5 rounded-xl border text-[11px] flex flex-col gap-1.5",
                      postingCheckPreview.live === "expired" || postingCheckPreview.live === "closed"
                        ? "bg-rose-500/10 border-rose-500/30 text-rose-500"
                        : postingCheckPreview.employerUrl
                          ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
                          : "bg-muted/40 border-border text-muted-foreground"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold flex items-center gap-1.5">
                        <Globe className="w-3.5 h-3.5" />
                        {postingCheckPreview.live === "expired" || postingCheckPreview.live === "closed"
                          ? "Posting appears closed/expired"
                          : postingCheckPreview.employerUrl
                            ? "Direct Employer ATS Posting Confirmed"
                            : postingCheckPreview.isAggregator
                              ? "Aggregator Link (Unconfirmed at Employer)"
                              : `Posting Status: ${postingCheckPreview.live}`}
                      </span>
                      {postingCheckPreview.employerUrl && postingCheckPreview.employerUrl !== sourceUrl && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setSourceUrl(postingCheckPreview.employerUrl!)}
                          className="h-6 px-2 text-[10px] font-bold rounded-lg"
                        >
                          Use Direct URL
                        </Button>
                      )}
                    </div>
                    <p className="text-[10px] opacity-90">{postingCheckPreview.evidence}</p>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Company</Label>
                  <Input
                    value={company}
                    onChange={(e) => setCompany(e.target.value)}
                    placeholder="e.g. Razorpay"
                    className="rounded-xl bg-muted/30"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Role Title</Label>
                  <Input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. SDE-1 Backend"
                    className="rounded-xl bg-muted/30"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Job Description or Application Link *
                </Label>
                <Textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Paste the full Job Description OR paste a job application URL (https://...)..."
                  className="min-h-[160px] rounded-xl bg-muted/30 resize-y text-xs"
                />
              </div>

              <label className="flex items-center justify-between gap-2 rounded-xl bg-muted/30 px-3 py-2 text-xs cursor-pointer select-none">
                <span className="font-medium text-muted-foreground">
                  Automatically generate Tailored CV &amp; New Score for Apply / Consider roles
                </span>
                <input
                  type="checkbox"
                  checked={autoTailor}
                  onChange={(e) => setAutoTailor(e.target.checked)}
                  className="h-4 w-4 accent-primary rounded"
                />
              </label>

              <Button
                className="w-full h-11 rounded-xl font-bold uppercase tracking-wider text-xs gap-2"
                disabled={
                  !hasBaseResume ||
                  (!description.trim() && !sourceUrl.trim()) ||
                  evaluateMutation.isPending ||
                  isPipelineActive ||
                  tailorMutation.isPending
                }
                onClick={() =>
                  evaluateMutation.mutate({
                    title: title.trim(),
                    company: company.trim(),
                    sourceUrl: sourceUrl.trim(),
                    description,
                    autoTailor,
                    maxPages,
                  })
                }
              >
                {evaluateMutation.isPending || isPipelineActive ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {pipelineJob?.message || "Starting Career-Ops pipeline..."}
                  </>
                ) : tailorMutation.isPending ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Generating Tailored CV &amp; Re-Scoring...
                  </>
                ) : (
                  <>
                    <Target className="w-4 h-4" />
                    {autoTailor ? "Analyze & Generate Tailored CV" : "Analyze JD & Decide Apply / Skip"}
                  </>
                )}
              </Button>

              {isPipelineActive && pipelineJob && (
                <div className="p-3.5 rounded-xl bg-muted/50 border border-border space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-mono">
                    <span className="font-semibold text-foreground">{pipelineJob.message}</span>
                    <span className="tabular-nums text-primary font-bold">{pipelineJob.pct}%</span>
                  </div>
                  <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
                    <div
                      className="h-full bg-primary transition-all duration-300"
                      style={{ width: `${Math.max(8, Math.min(100, pipelineJob.pct))}%` }}
                    />
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Evaluated Pipeline List */}
          <Card className="rounded-[2rem] glass-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-black text-sm uppercase tracking-widest flex items-center gap-2">
                <Briefcase className="w-4 h-4 text-primary" />
                Application Pipeline ({applications?.length || 0})
              </h2>
            </div>

            {loadingApps ? (
              <div className="space-y-3">
                <Skeleton className="h-20 w-full rounded-2xl" />
                <Skeleton className="h-20 w-full rounded-2xl" />
              </div>
            ) : !applications || applications.length === 0 ? (
              <div className="py-10 text-center text-muted-foreground text-xs">
                No jobs evaluated yet. Paste a JD above to run your first Career-Ops check.
              </div>
            ) : (
              <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
                {applications.map((app) => {
                  const isSelected = activeApp?.id === app.id;
                  const hasTailored = app.tailoredMatchScore !== null && app.tailoredMatchScore !== undefined;
                  return (
                    <div
                      key={app.id}
                      onClick={() => setSelectedId(app.id)}
                      className={cn(
                        "p-4 rounded-2xl border cursor-pointer transition-all space-y-2",
                        isSelected
                          ? "bg-primary/10 border-primary/40 shadow-md"
                          : "bg-muted/30 border-border/50 hover:border-primary/25"
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-bold text-sm truncate">{app.jobTitle}</p>
                          <p className="text-[11px] text-muted-foreground truncate">{app.company}</p>
                        </div>
                        <Badge variant="outline" className={cn("text-[10px] font-black uppercase shrink-0", decisionStyles(app.decision))}>
                          {app.decision} ({app.careerOpsScore?.toFixed(1) || "—"}/5)
                        </Badge>
                      </div>

                      <div className="flex items-center justify-between text-[11px]">
                        <div className="flex items-center gap-2 tabular-nums">
                          <span className="text-muted-foreground">
                            Base: <strong className="text-foreground">{Math.round(app.baselineMatchScore || 0)}%</strong>
                          </span>
                          {hasTailored && (
                            <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                              → Tailored: {Math.round(app.tailoredMatchScore!)}%
                            </span>
                          )}
                        </div>
                        <Badge variant="secondary" className="text-[10px] px-2 py-0">
                          {app.status}
                        </Badge>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>

        {/* Right: Active Evaluation & Tailored CV Workbench */}
        <div className="lg:col-span-7 space-y-6">
          {!activeApp ? (
            <Card className="rounded-[2rem] glass-card p-12 text-center space-y-4">
              <Target className="w-12 h-12 mx-auto text-primary/40" />
              <h3 className="text-xl font-black">Select or Evaluate a Job Description</h3>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                Career-Ops scores role fit on a 1–5 scale, highlights exact evidence vs. gaps from your resume, recommends Apply or Skip, and builds a tailored ATS PDF with an updated match score.
              </p>
            </Card>
          ) : (
            <>
              {/* Decision & Score Uplift Banner */}
              <Card className="rounded-[2rem] glass-card p-6 md:p-8 space-y-6 relative overflow-hidden">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant="outline" className={cn("text-xs font-black uppercase px-3 py-1 gap-1.5", decisionStyles(activeApp.decision))}>
                        <ActiveVerdictIcon className="w-3.5 h-3.5" />
                        {activeApp.decision === "Apply" && (activeApp.careerOpsScore || 0) >= 4.5
                          ? "STRONG APPLY"
                          : activeApp.decision.toUpperCase()}
                      </Badge>
                      <Badge variant="secondary" className="text-[10px] font-bold">
                        {activeApp.archetype || "Software Engineer"}
                      </Badge>
                      <Badge variant="outline" className="text-[10px]">
                        Legitimacy: {activeApp.legitimacyTier || "High Confidence"}
                      </Badge>
                      {activeReportMeta?.postingGuard?.flagged && (
                        <Badge variant="outline" className="text-[10px] border-amber-500/40 bg-amber-500/10 text-amber-400">
                          Posting Guard: Filtered ({activeReportMeta.postingGuard.signalCount || 1})
                        </Badge>
                      )}
                      {activeApp.sourceUrl && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={checkPostingMutation.isPending}
                          onClick={() =>
                            checkPostingMutation.mutate({
                              url: activeApp.sourceUrl!,
                              company: activeApp.company,
                              title: activeApp.jobTitle,
                              applicationId: activeApp.id,
                            })
                          }
                          className="h-6 px-2.5 rounded-full text-[10px] font-bold gap-1"
                        >
                          {checkPostingMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                          {activePostingCheck ? `Live: ${activePostingCheck.live}` : "Check Live & ATS"}
                        </Button>
                      )}
                      {activePostingCheck?.employerUrl && (
                        <a
                          href={activePostingCheck.employerUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[10px] font-bold text-primary hover:underline"
                        >
                          Direct ATS <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                    <h2 className="text-2xl font-black tracking-tight pt-1">{activeApp.jobTitle}</h2>
                    <p className="text-sm text-muted-foreground font-medium">{activeApp.company}</p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Select
                      value={activeApp.status}
                      onValueChange={(val) => statusMutation.mutate({ id: activeApp.id, status: val })}
                    >
                      <SelectTrigger className="w-[130px] h-9 rounded-xl text-xs font-bold">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {["Evaluated", "CV Ready", "Applied", "Interview", "Offer", "Skipped"].map((st) => (
                          <SelectItem key={st} value={st} className="text-xs">
                            {st}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => deleteMutation.mutate(activeApp.id)}
                      className="rounded-xl text-muted-foreground hover:text-rose-400"
                      title="Delete Evaluation"
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                </div>

                {/* Before vs After Score Comparison Grid */}
                <div className="grid sm:grid-cols-3 gap-4 tabular-nums">
                  <div className="p-4 rounded-2xl bg-muted/40 border border-border/60 space-y-1">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                      Career-Ops Score
                    </p>
                    <p className="text-3xl font-bold text-foreground">
                      {(activeApp.tailoredCareerOpsScore ?? activeApp.careerOpsScore)?.toFixed(1) || "—"}
                      <span className="text-sm font-semibold text-muted-foreground"> / 5.0</span>
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {activeApp.tailoredCareerOpsScore && activeApp.careerOpsScore
                        ? `Up from ${activeApp.careerOpsScore.toFixed(1)}/5`
                        : activeReportMeta.verdictLabel || activeApp.decision}
                    </p>
                  </div>

                  <div className="p-4 rounded-2xl bg-muted/40 border border-border/60 space-y-1">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                      Original CV Match
                    </p>
                    <p className="text-3xl font-bold text-foreground">
                      {Math.round(activeApp.baselineMatchScore || 0)}%
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Keyword Coverage: {Math.round(activeApp.keywordCoverageBefore || 0)}%
                    </p>
                  </div>

                  <div
                    className={cn(
                      "p-4 rounded-2xl border space-y-1",
                      activeApp.tailoredMatchScore !== null
                        ? "bg-emerald-500/10 border-emerald-500/35"
                        : "bg-primary/5 border-primary/20"
                    )}
                  >
                    <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-600 dark:text-emerald-400">
                      New Tailored CV Score
                    </p>
                    {activeApp.tailoredMatchScore !== null ? (
                      <>
                        <div className="flex items-baseline gap-2">
                          <p className="text-3xl font-bold text-emerald-600 dark:text-emerald-400">
                            {Math.round(activeApp.tailoredMatchScore)}%
                          </p>
                          <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                            (+{Math.max(0, Math.round(activeApp.tailoredMatchScore - (activeApp.baselineMatchScore || 0)))}%)
                          </span>
                        </div>
                        <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                          ATS Keywords: {Math.round(activeApp.keywordCoverageAfter || 0)}%
                        </p>
                      </>
                    ) : (
                      <p className="text-xs text-muted-foreground pt-2">
                        Generate your tailored CV below to compute the updated score.
                      </p>
                    )}
                  </div>
                </div>

                {/* Role-Specific Action & Tab Switcher */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-3">
                  <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-muted/60 border border-border/60">
                    {(
                      [
                        { id: "overview", label: "Overview & Gaps" },
                        { id: "answers", label: `Block H Answers (${blockHAnswers.length})` },
                        { id: "report", label: "Full A–H Report" },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setActiveTab(t.id)}
                        className={cn(
                          "px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors",
                          activeTab === t.id
                            ? "bg-background text-foreground shadow-sm border border-border/60"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    variant={activeApp.decision === "Skip" ? "outline" : "default"}
                    onClick={() => handlePracticeInterview(activeApp)}
                    className="rounded-xl gap-2 text-xs font-bold"
                  >
                    <Brain className="w-3.5 h-3.5" />
                    Practice Interview for This Role
                  </Button>
                </div>

                {activeTab === "overview" && (
                  <>
                    {/* Tailored CV Generator & Actions */}
                    <div className="p-5 rounded-2xl bg-muted/30 border border-border/60 space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <h3 className="font-bold text-sm flex items-center gap-2">
                            <Sparkles className="w-4 h-4 text-primary" />
                            Tailored ATS CV Generator &amp; Re-Scorer
                          </h3>
                          <p className="text-xs text-muted-foreground">
                            {activeApp.decision === "Skip"
                              ? "Warning: Career-Ops marked this role as Skip (< 3.0/5). You can still force-generate a tailored CV."
                              : "Generates a fact-checked 1-page Jake CV from your verified profile and re-scores the rendered PDF."}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Select value={String(maxPages)} onValueChange={(v) => setMaxPages(v === "2" ? 2 : 1)}>
                            <SelectTrigger className="w-[108px] h-9 rounded-xl text-xs font-bold">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="1" className="text-xs">1 Page</SelectItem>
                              <SelectItem value="2" className="text-xs">Up to 2 Pages</SelectItem>
                            </SelectContent>
                          </Select>
                          <Button
                            disabled={tailorMutation.isPending}
                            onClick={() => tailorMutation.mutate({ id: activeApp.id, pages: maxPages })}
                            className="rounded-xl gap-2 text-xs font-bold uppercase tracking-wider"
                          >
                            {tailorMutation.isPending ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                Tailoring &amp; Scoring...
                              </>
                            ) : (
                              <>
                                <TrendingUp className="w-3.5 h-3.5" />
                                {activeApp.tailoredPdfPath ? "Re-Generate Tailored CV" : "Generate Tailored CV & Re-Score"}
                              </>
                            )}
                          </Button>
                        </div>
                      </div>

                      {activeApp.tailoredPdfPath && (
                        <div className="pt-2 border-t border-border/50 space-y-2.5">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setPdfPreview({ appId: activeApp.id, kind: "cv" })}
                              className="rounded-xl gap-1.5 text-xs font-bold border-primary/30"
                            >
                              <Eye className="w-3.5 h-3.5 text-primary" />
                              Preview Tailored PDF
                            </Button>

                            <Button variant="secondary" size="sm" asChild className="rounded-xl gap-1.5 text-xs font-bold">
                              <a href={`/api/career-ops/applications/${activeApp.id}/download-cv`} download>
                                <Download className="w-3.5 h-3.5" />
                                Download PDF
                              </a>
                            </Button>

                            {activeApp.tailoredPlainText && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  navigator.clipboard.writeText(activeApp.tailoredPlainText || "");
                                  toast({ title: "Copied Tailored CV Text", description: "ATS plain-text CV copied to clipboard." });
                                }}
                                className="rounded-xl gap-1.5 text-xs font-bold"
                              >
                                <Copy className="w-3.5 h-3.5" />
                                Copy Plain-Text CV
                              </Button>
                            )}

                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => copyNewScoreReport(activeApp)}
                              className="rounded-xl gap-1.5 text-xs font-bold border-emerald-500/30 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              Copy New Score Summary
                            </Button>

                            <Button
                              variant="outline"
                              size="sm"
                              disabled={coverLetterMutation.isPending}
                              onClick={() => coverLetterMutation.mutate(activeApp.id)}
                              className="rounded-xl gap-1.5 text-xs font-bold"
                            >
                              {coverLetterMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mail className="w-3.5 h-3.5 text-primary" />}
                              {activeReportMeta?.coverLetterRelPath ? "Regenerate Cover Letter" : "Generate Cover Letter PDF"}
                            </Button>

                            {activeReportMeta?.coverLetterRelPath && (
                              <>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setPdfPreview({ appId: activeApp.id, kind: "cover" })}
                                  className="rounded-xl gap-1.5 text-xs font-bold border-primary/30"
                                >
                                  <Eye className="w-3.5 h-3.5 text-primary" />
                                  Preview Cover Letter
                                </Button>
                                <Button variant="secondary" size="sm" asChild className="rounded-xl gap-1.5 text-xs font-bold">
                                  <a href={`/api/career-ops/applications/${activeApp.id}/download-cover-letter`} download>
                                    <Download className="w-3.5 h-3.5" />
                                    Download Cover Letter
                                  </a>
                                </Button>
                              </>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {activeFactGate && (
                              <Badge
                                variant="outline"
                                className={cn(
                                  "text-[10px] font-bold gap-1",
                                  activeFactGate.passed
                                    ? "border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
                                    : "border-amber-500/30 text-amber-600 dark:text-amber-400"
                                )}
                              >
                                <ShieldCheck className="w-3 h-3" />
                                {activeFactGate.passed ? "Fact Gate Passed (No Fabrications)" : "Fact Gate Warnings — Review"}
                              </Badge>
                            )}
                            {activeAtsAudit && (
                              <Badge
                                variant="outline"
                                className={cn(
                                  "text-[10px] font-bold gap-1",
                                  activeAtsAudit.pass
                                    ? "border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
                                    : "border-amber-500/30 text-amber-600 dark:text-amber-400"
                                )}
                              >
                                <CheckCircle className="w-3 h-3" />
                                ATS Parseability: Grade {activeAtsAudit.grade} ({activeAtsAudit.score}/100)
                              </Badge>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Keywords & Skill Gaps */}
                    <div className="grid md:grid-cols-2 gap-4">
                      <div className="p-4 rounded-2xl bg-muted/25 border border-border/50 space-y-2.5">
                        <h4 className="text-[11px] font-bold uppercase tracking-widest text-emerald-600 dark:text-emerald-400">
                          Matched JD Keywords ({activeApp.matchedKeywords?.length || 0})
                        </h4>
                        <div className="flex flex-wrap gap-1.5">
                          {activeApp.matchedKeywords && activeApp.matchedKeywords.length > 0 ? (
                            activeApp.matchedKeywords.map((kw, idx) => (
                              <Badge key={idx} variant="secondary" className="text-[11px] bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-0">
                                {kw}
                              </Badge>
                            ))
                          ) : (
                            <span className="text-xs text-muted-foreground italic">None extracted</span>
                          )}
                        </div>
                      </div>

                      <div className="p-4 rounded-2xl bg-muted/25 border border-border/50 space-y-2.5">
                        <h4 className="text-[11px] font-bold uppercase tracking-widest text-amber-600 dark:text-amber-400">
                          Remaining Gaps ({activeApp.missingKeywords?.length || 0})
                        </h4>
                        <div className="flex flex-wrap gap-1.5">
                          {activeApp.missingKeywords && activeApp.missingKeywords.length > 0 ? (
                            activeApp.missingKeywords.map((kw, idx) => (
                              <Badge key={idx} variant="outline" className="text-[11px] border-amber-500/35 text-amber-700 dark:text-amber-300">
                                + {kw}
                              </Badge>
                            ))
                          ) : (
                            <span className="text-xs text-emerald-600 dark:text-emerald-400">All tracked JD technical requirements covered!</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Targeted AI Improvements */}
                    {Array.isArray(activeReportMeta.targetedImprovements) && activeReportMeta.targetedImprovements.length > 0 && (
                      <div className="p-4 rounded-2xl bg-muted/25 border border-border/50 space-y-2">
                        <h4 className="text-[11px] font-bold uppercase tracking-widest text-primary">
                          Actionable Tailoring Insights
                        </h4>
                        <ul className="space-y-1.5">
                          {activeReportMeta.targetedImprovements.slice(0, 4).map((tip: string, idx: number) => (
                            <li key={idx} className="text-xs text-muted-foreground flex items-start gap-2">
                              <ArrowUpRight className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                              <span>{tip}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </>
                )}

                {activeTab === "answers" && (
                  <div className="space-y-3">
                    {blockHAnswers.length > 0 ? (
                      blockHAnswers.map((qa, idx) => (
                        <div key={idx} className="p-4 rounded-2xl bg-muted/30 border border-border/60 space-y-2">
                          <div className="flex items-start justify-between gap-3">
                            <p className="font-bold text-xs text-foreground">{qa.question}</p>
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 px-2.5 text-[11px] rounded-lg shrink-0 gap-1"
                              onClick={() => {
                                navigator.clipboard.writeText(qa.answer);
                                toast({ title: "Answer Copied", description: "Ready to paste into the job application form." });
                              }}
                            >
                              <Copy className="w-3 h-3" />
                              Copy
                            </Button>
                          </div>
                          <p className="text-xs text-muted-foreground leading-relaxed whitespace-pre-wrap">{qa.answer}</p>
                        </div>
                      ))
                    ) : (
                      <div className="p-6 rounded-2xl bg-muted/25 border border-border/50 text-center text-xs text-muted-foreground">
                        No structured Block H form answers were extracted for this posting (check the Full A–H Report tab or run evaluation on a role scoring &ge; 4.0/5).
                      </div>
                    )}
                  </div>
                )}

                {activeTab === "report" && (
                  <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 max-h-[520px] overflow-y-auto">
                    <pre className="whitespace-pre-wrap font-mono text-xs text-slate-200 leading-relaxed">
                      {activeApp.evaluationMarkdown || "No markdown evaluation report available."}
                    </pre>
                  </div>
                )}
              </Card>
            </>
          )}
        </div>
      </div>
      )}

      {/* Tailored CV / Cover Letter PDF Preview Dialog */}
      <Dialog open={!!pdfPreview} onOpenChange={(open) => !open && setPdfPreview(null)}>
        <DialogContent className="max-w-5xl max-h-[92vh] overflow-hidden rounded-[2rem] p-0 flex flex-col">
          <DialogHeader className="p-6 pb-4 border-b border-border shrink-0">
            <DialogTitle className="text-lg font-bold">
              {pdfPreview?.kind === "cover" ? "Cover Letter Preview" : "Tailored CV Preview"} — {activeApp?.jobTitle} ({activeApp?.company})
            </DialogTitle>
            <DialogDescription className="text-xs">
              {pdfPreview?.kind === "cover" ? (
                "Fact-checked A4 Cover Letter PDF ready to attach alongside your Tailored CV."
              ) : (
                <>
                  Original Score: {Math.round(activeApp?.baselineMatchScore || 0)}% → New Tailored Score:{" "}
                  {Math.round(activeApp?.tailoredMatchScore || activeApp?.baselineMatchScore || 0)}%
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          {pdfPreview && (
            <iframe
              src={
                pdfPreview.kind === "cover"
                  ? `/api/career-ops/applications/${pdfPreview.appId}/download-cover-letter?inline=1`
                  : `/api/career-ops/applications/${pdfPreview.appId}/download-cv?inline=1`
              }
              className="w-full h-[75vh] border-0"
              title={pdfPreview.kind === "cover" ? "Cover Letter PDF Preview" : "Tailored CV PDF Preview"}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
