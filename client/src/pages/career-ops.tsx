import { useState, useEffect } from "react";
import { useQuery, useMutation, keepPreviousData } from "@tanstack/react-query";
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
  Zap,
  MapPin,
  Clock,
  LayoutList,
  LayoutGrid,
  Pin,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { BorderBeam } from "@/components/ui/border-beam";
import type { Resume, CareerApplication } from "@shared/schema";
import { cn } from "@/lib/utils";

function decisionStyles(decision: string) {
  switch (decision) {
    case "Apply":
      return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/40";
    case "Consider":
      return "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/40";
    case "Research first":
      return "bg-orange-500/15 text-orange-700 dark:text-orange-400 border-orange-500/40";
    default:
      return "bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/40";
  }
}

function formatReadableJdText(raw: string): string {
  if (!raw) return "";
  return raw
    .split(/\r?\n/)
    .map((line) => {
      // Collapse raw Amazon JSON location blobs into readable city/state/country labels
      if (/^Locations:\s*\{/i.test(line)) {
        const matches = Array.from(line.matchAll(/"normalizedLocation"\s*:\s*"([^"]+)"/g)).map((m) => m[1]);
        if (matches.length > 0) {
          return `Locations: ${Array.from(new Set(matches)).join(" · ")}`;
        }
      }
      return line.replace(/^#{1,3}\s+/, "");
    })
    .join("\n")
    .trim();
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

interface InstantPreMatchInfo {
  preMatchScore: number;
  matchedMustHaves: string[];
  missingMustHaves: string[];
  matchedNiceToHaves: string[];
  mustHaveTotal: number;
  niceToHaveTotal: number;
  yoeEligibility: "eligible" | "stretch" | "senior_mismatch";
  yearsLabel: string;
  isHydrated: boolean;
}

interface ScannedJobFeedItem {
  id: string;
  canonicalUrl: string;
  sourceUrl: string;
  ats: string;
  company: string;
  title: string;
  location: string | null;
  department: string | null;
  isRemote: boolean;
  archetype: string | null;
  experienceBand: string;
  minYearsRequired: number | null;
  yearsDisplay: string | null;
  mustHaveSkills: string[] | null;
  niceToHaveSkills: string[] | null;
  postedAt: string | null;
  lastScannedAt: string | null;
  isPinned?: boolean;
  clarityScore?: number | null;
  softVerbHeavy?: boolean;
  preMatch: InstantPreMatchInfo;
  studentApplication: {
    applicationId: string;
    careerOpsScore: number | null;
    baselineMatchScore: number | null;
    tailoredMatchScore: number | null;
    decision: string;
    decisionBand: string | null;
    status: string;
    hasTailoredPdf: boolean;
  } | null;
}

export default function CareerOpsPage() {
  const { toast } = useToast();
  const { user } = useAuth();
  const isAdminUser = user?.role === "admin";
  const [, setLocation] = useLocation();
  const [sourceUrl, setSourceUrl] = useState("");
  const [company, setCompany] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [maxPages, setMaxPages] = useState<1 | 2>(1);
  const [autoTailor, setAutoTailor] = useState(true);
  const [pdfPreview, setPdfPreview] = useState<{ appId: string; kind: "cv" | "cover" } | null>(null);
  const [activeSection, setActiveSection] = useState<"jobs" | "studio" | "boards" | "upskill">("jobs");
  const [activeTab, setActiveTab] = useState<"overview" | "answers" | "report">("overview");

  // Cached Campus Jobs feed filters (default students to 0-2 yrs Entry & Intern so Senior 5+ yr roles don't flood the feed)
  const [scannedQuery, setScannedQuery] = useState("");
  const [debouncedScannedQuery, setDebouncedScannedQuery] = useState("");
  const [scannedBand, setScannedBand] = useState<"all" | "fresher_entry" | "intern" | "mid" | "senior">("fresher_entry");
  const [scannedArchetype, setScannedArchetype] = useState("all");
  const [scannedCompany, setScannedCompany] = useState("all");
  const [scannedSort, setScannedSort] = useState<"best_fit" | "recent">("best_fit");
  const [scannedEligibleOnly, setScannedEligibleOnly] = useState(false);
  const [scannedRemoteOnly, setScannedRemoteOnly] = useState(false);
  const [scannedFresh7d, setScannedFresh7d] = useState(false);
  const [scannedViewMode, setScannedViewMode] = useState<"list" | "cards">("list");
  const [scannedPage, setScannedPage] = useState(1);
  const [previewJobId, setPreviewJobId] = useState<string | null>(null);
  const [matchingScannedJobId, setMatchingScannedJobId] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedScannedQuery(scannedQuery);
      setScannedPage(1);
    }, 260);
    return () => clearTimeout(t);
  }, [scannedQuery]);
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
    id?: string;
    scannedJobId?: string;
    title: string;
    url: string;
    company: string;
    location: string;
    department?: string;
    description?: string;
    yearsDisplay?: string | null;
    mustHaveSkills?: string[];
    fromCache?: boolean;
    preMatch?: InstantPreMatchInfo;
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
    staleTime: 60 * 60 * 1000,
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

  const { data: scannedJobsData, isLoading: loadingScannedJobs, refetch: refetchScannedJobs } = useQuery<{
    items: ScannedJobFeedItem[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    hasResume: boolean;
    studentSkillsCount: number;
    stats: {
      totalActive: number;
      totalExpired: number;
      totalArchived?: number;
      totalHydrated: number;
      pinnedCount?: number;
      remoteCount?: number;
      lastScannedAt: string | null;
      byBand?: {
        all: number;
        fresher_entry: number;
        intern: number;
        mid: number;
        senior: number;
      };
      topCompanies?: Array<{ company: string; count: number }>;
      archetypes?: Array<{ archetype: string; count: number }>;
    };
  }>({
    queryKey: [
      "/api/career-ops/scanned-jobs",
      debouncedScannedQuery,
      scannedBand,
      scannedArchetype,
      scannedCompany,
      scannedSort,
      scannedEligibleOnly,
      scannedRemoteOnly,
      scannedFresh7d,
      scannedPage,
    ],
    queryFn: async () => {
      const qs = new URLSearchParams({
        q: debouncedScannedQuery,
        experienceBand: scannedBand,
        archetype: scannedArchetype,
        company: scannedCompany,
        sort: scannedSort,
        eligibleOnly: String(scannedEligibleOnly),
        remoteOnly: String(scannedRemoteOnly),
        ...(scannedFresh7d ? { freshDays: "7" } : {}),
        page: String(scannedPage),
        limit: "12",
      });
      const res = await apiRequest("GET", `/api/career-ops/scanned-jobs?${qs.toString()}`);
      return res.json();
    },
    placeholderData: keepPreviousData,
  });

  const { data: previewJobData, isLoading: loadingPreviewJob } = useQuery<{
    id: string;
    title: string;
    company: string;
    ats: string;
    location: string | null;
    department: string | null;
    canonicalUrl: string;
    experienceBand: string;
    yearsDisplay: string | null;
    isRemote: boolean;
    isPinned: boolean;
    archetype: string | null;
    mustHaveSkills: string[];
    niceToHaveSkills: string[];
    cleanJdText: string;
    clarityScore: number;
    softVerbHeavy: boolean;
    roleClarity: {
      counts: { present: number; partial: number; missing: number };
      points: Array<{ id: string; label: string; status: string; evidence: string[] }>;
      softVerbs: { count: number; heavy: boolean };
      askBeforeYouCommit: boolean;
      questions: Array<{ id: string; status: string; question: string }>;
    };
    preMatch: InstantPreMatchInfo;
    studentApplication: ScannedJobFeedItem["studentApplication"];
  }>({
    queryKey: ["/api/career-ops/scanned-jobs", previewJobId, "detail"],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/career-ops/scanned-jobs/${encodeURIComponent(previewJobId!)}`);
      return res.json();
    },
    enabled: Boolean(previewJobId),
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
    placeholderData: keepPreviousData,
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
    mutationFn: async (params: {
      board: { ats: string; board: string; name: string; careers_url: string; api?: string };
      refresh?: boolean;
    }) => {
      setSelectedBoard(params.board);
      const res = await apiRequest("POST", "/api/career-ops/boards/fetch-jobs", {
        careersUrl: params.board.careers_url,
        name: params.board.name,
        ats: params.board.ats,
        api: params.board.api,
        refresh: Boolean(params.refresh),
      });
      return res.json() as Promise<{ jobs: typeof boardJobs }>;
    },
    onSuccess: (data) => {
      setBoardJobs(Array.isArray(data?.jobs) ? data.jobs : []);
      queryClient.invalidateQueries({ queryKey: ["/api/career-ops/scanned-jobs"] });
    },
    onError: (err: Error) => {
      setBoardJobs([]);
      toast({ title: "Board Fetch Unavailable", description: err.message, variant: "destructive" });
    },
  });

  const matchScannedJobMutation = useMutation({
    mutationFn: async (payload: {
      jobId: string;
      autoTailor: boolean;
      maxPages?: 1 | 2;
      forceRefresh?: boolean;
    }) => {
      setMatchingScannedJobId(payload.jobId);
      const res = await apiRequest("POST", `/api/career-ops/scanned-jobs/${encodeURIComponent(payload.jobId)}/match`, {
        autoTailor: payload.autoTailor,
        maxPages: payload.maxPages ?? maxPages,
        forceRefresh: Boolean(payload.forceRefresh),
      });
      return res.json() as Promise<{
        jobId: string;
        stage: string;
        pct: number;
        message: string;
        cacheHit?: boolean;
        applicationId?: string;
        application?: CareerApplication;
      }>;
    },
    onSuccess: (data) => {
      if (data.cacheHit && data.application) {
        setMatchingScannedJobId(null);
        queryClient.invalidateQueries({ queryKey: ["/api/career-ops/applications"] });
        queryClient.invalidateQueries({ queryKey: ["/api/career-ops/scanned-jobs"] });
        setSelectedId(data.application.id);
        setActiveTab("overview");
        setActiveSection("studio");
        toast({
          title: `Instant Cache Hit (${data.application.decision.toUpperCase()})`,
          description: `Loaded verified match for ${data.application.company} in 0s with zero redundant LLM tokens.`,
        });
        return;
      }
      setPipelineJob({
        jobId: data.jobId,
        stage: data.stage,
        pct: data.pct ?? 10,
        message: data.message || "Matching against cached JD...",
      });
    },
    onError: (err: Error) => {
      setMatchingScannedJobId(null);
      queryClient.invalidateQueries({ queryKey: ["/api/career-ops/scanned-jobs"] });
      toast({ title: "Job Match Failed", description: err.message, variant: "destructive" });
    },
  });

  const adminScanNowMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/career-ops/admin/scan-now", {
        maxBoards: 30,
        ignoreBackoff: true,
        wait: true,
      });
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/career-ops/scanned-jobs"] });
      const count = data?.summary?.jobsUpserted ?? 0;
      toast({
        title: "Job Cache Synced",
        description: `Pre-hydrated ${count} active engineering & campus roles into PostgreSQL cache.`,
      });
    },
    onError: (err: Error) => {
      toast({ title: "Scan Sync Failed", description: err.message, variant: "destructive" });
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
          setMatchingScannedJobId(null);
          queryClient.invalidateQueries({ queryKey: ["/api/career-ops/applications"] });
          queryClient.invalidateQueries({ queryKey: ["/api/career-ops/upskill"] });
          queryClient.invalidateQueries({ queryKey: ["/api/career-ops/scanned-jobs"] });
          if (data.application?.id) setSelectedId(data.application.id);
          setSourceUrl("");
          setCompany("");
          setTitle("");
          setDescription("");
          setPostingCheckPreview(null);
          setActiveTab("overview");
          setActiveSection("studio");
          const app = data.application as CareerApplication | undefined;
          toast({
            title: app ? `Verdict: ${app.decision.toUpperCase()} (${(app.tailoredCareerOpsScore ?? app.careerOpsScore)?.toFixed(1) || "—"}/5)` : "Pipeline Complete",
            description: app?.tailoredMatchScore
              ? `${app.company} — ${Math.round(app.baselineMatchScore || 0)}% -> ${Math.round(app.tailoredMatchScore)}% ATS match`
              : `${app?.company || "Evaluation"} saved to your tracker.`,
          });
          setTimeout(() => !cancelled && setPipelineJob(null), 1500);
        } else if (data.stage === "error") {
          setMatchingScannedJobId(null);
          toast({ title: "Career-Ops Evaluation Error", description: data.error || "Pipeline failed.", variant: "destructive" });
          setTimeout(() => !cancelled && setPipelineJob(null), 2000);
        }
      } catch {
        // Keep polling on transient network blip
      }
    };

    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void poll();
    }, 3000);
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
    onError: (err: Error) => {
      toast({ title: "Status Update Failed", description: err.message, variant: "destructive" });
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
          careerApplicationId: app.id,
          company: app.company,
          role: app.jobTitle,
          jdSnippet: app.jdText?.slice(0, 2400) || "",
          matchedKeywords: Array.isArray(app.matchedKeywords) ? app.matchedKeywords.slice(0, 20) : [],
          missingKeywords: Array.isArray(app.missingKeywords) ? app.missingKeywords.slice(0, 15) : [],
          archetype: app.archetype || "",
        })
      );
    } catch {
      // Ignore storage failures in restricted contexts
    }
    setLocation(
      `/interview/start?type=company&company=${encodeURIComponent(app.company)}&role=${encodeURIComponent(app.jobTitle)}&appId=${encodeURIComponent(app.id)}`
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
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-muted/60 border border-border/60">
            {(
              [
                {
                  id: "jobs",
                  label: `Campus Jobs${typeof scannedJobsData?.total === "number" ? ` (${scannedJobsData.total})` : ""}`,
                  icon: Zap,
                },
                { id: "studio", label: "CV Studio", icon: Target },
                { id: "boards", label: `ATS Boards (${engineInfo?.employerBoardCount ? engineInfo.employerBoardCount.toLocaleString() : "67"})`, icon: Building2 },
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
            <Button variant="outline" className="rounded-xl gap-2 text-xs font-bold max-w-[260px]">
              <FileText className="w-4 h-4 text-primary shrink-0" />
              <span className="truncate">{hasBaseResume ? `Base Resume: ${resume?.fileName}` : "Upload Base Resume"}</span>
            </Button>
          </Link>
        </div>
      </section>

      {!loadingResume && !hasBaseResume && (
        <Card className="rounded-3xl border-amber-500/30 bg-amber-500/5 p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-6 h-6 text-amber-700 dark:text-amber-400 shrink-0" />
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

      {isPipelineActive && pipelineJob && activeSection !== "studio" && (
        <Card className="rounded-2xl border-primary/40 bg-primary/5 p-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="font-bold flex items-center gap-2 text-foreground">
              <Loader2 className="w-4 h-4 animate-spin text-primary" />
              {pipelineJob.message}
            </span>
            <span className="tabular-nums text-primary font-black">{pipelineJob.pct}%</span>
          </div>
          <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
            <div
              className="h-full bg-primary transition-all duration-300"
              style={{ width: `${Math.max(8, Math.min(100, pipelineJob.pct))}%` }}
            />
          </div>
        </Card>
      )}

      {activeSection === "jobs" && (
        <Card className="rounded-[2rem] glass-card p-6 md:p-8 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="text-xl font-black flex items-center gap-2">
                  <Zap className="w-5 h-5 text-primary" />
                  Pre-Scanned Campus &amp; Engineering Jobs
                </h2>
                <Badge variant="outline" className="text-[11px] font-bold border-sky-500/40 text-sky-700 dark:text-sky-400 bg-sky-500/10">
                  India Only
                </Badge>
                <Badge variant="secondary" className="text-[11px] font-bold tabular-nums">
                  {scannedJobsData?.total ?? 0} Matching
                  {scannedJobsData?.stats?.totalActive && scannedJobsData.total !== scannedJobsData.stats.totalActive
                    ? ` of ${scannedJobsData.stats.totalActive} Cached`
                    : " Live Roles"}
                </Badge>
                {scannedJobsData?.hasResume && (
                  <Badge variant="outline" className="text-[11px] font-bold border-emerald-500/40 text-emerald-700 dark:text-emerald-400 bg-emerald-500/10">
                    Instant Pre-Match ({scannedJobsData.studentSkillsCount} Skills)
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                Filtered to India onsite, hybrid &amp; Remote-India roles · Defaulted to Intern &amp; Entry (0–2 yrs) with clean 12-per-page pagination. Click any title to preview the sanitized JD or launch an instant jobId match &amp; 1-page CV.
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="inline-flex items-center p-0.5 rounded-xl bg-muted/50 border border-border/60">
                <button
                  type="button"
                  onClick={() => setScannedViewMode("list")}
                  title="Compact List View"
                  className={cn(
                    "px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 transition-colors",
                    scannedViewMode === "list" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <LayoutList className="w-3.5 h-3.5" />
                  List
                </button>
                <button
                  type="button"
                  onClick={() => setScannedViewMode("cards")}
                  title="Card Grid View"
                  className={cn(
                    "px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 transition-colors",
                    scannedViewMode === "cards" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  Cards
                </button>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => refetchScannedJobs()}
                className="rounded-xl text-xs font-bold gap-1.5"
              >
                <RefreshCw className={cn("w-3.5 h-3.5", loadingScannedJobs && "animate-spin")} />
                Reload
              </Button>
              {isAdminUser && (
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={adminScanNowMutation.isPending}
                    onClick={() => adminScanNowMutation.mutate()}
                    className="rounded-xl text-xs font-bold gap-1.5"
                  >
                    {adminScanNowMutation.isPending ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5 text-primary" />
                    )}
                    Sync ATS
                  </Button>
                  <Link href="/admin/career-ops">
                    <Button size="sm" variant="outline" className="rounded-xl text-xs font-bold gap-1">
                      Admin Controls
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </Button>
                  </Link>
                </>
              )}
            </div>
          </div>

          {/* Search & Filter Toolbar */}
          <div className="space-y-3">
            <div className="flex flex-col lg:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2" />
                <Input aria-label="Search role, company, location, or skill"
                  value={scannedQuery}
                  onChange={(e) => setScannedQuery(e.target.value)}
                  placeholder="Search role, company, location, or skill (e.g. Python, React, PostgreSQL, Razorpay)..."
                  className="pl-9 rounded-xl bg-muted/30"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Select
                  value={scannedBand}
                  onValueChange={(v: any) => {
                    setScannedBand(v);
                    setScannedPage(1);
                  }}
                >
                  <SelectTrigger aria-label="Experience Band" className="w-[205px] rounded-xl text-xs font-bold">
                    <SelectValue placeholder="Experience Band" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="fresher_entry" className="text-xs font-semibold">
                      Intern &amp; Entry 0–2 yrs ({scannedJobsData?.stats?.byBand?.fresher_entry ?? "—"})
                    </SelectItem>
                    <SelectItem value="intern" className="text-xs">
                      Internships Only ({scannedJobsData?.stats?.byBand?.intern ?? "—"})
                    </SelectItem>
                    <SelectItem value="mid" className="text-xs">
                      Mid-Level 2–4 yrs ({scannedJobsData?.stats?.byBand?.mid ?? "—"})
                    </SelectItem>
                    <SelectItem value="senior" className="text-xs">
                      Senior 5+ yrs ({scannedJobsData?.stats?.byBand?.senior ?? "—"})
                    </SelectItem>
                    <SelectItem value="all" className="text-xs">
                      All Levels ({scannedJobsData?.stats?.byBand?.all ?? "—"})
                    </SelectItem>
                  </SelectContent>
                </Select>

                <Select
                  value={scannedArchetype}
                  onValueChange={(v) => {
                    setScannedArchetype(v);
                    setScannedPage(1);
                  }}
                >
                  <SelectTrigger aria-label="Filter by domain" className="w-[185px] rounded-xl text-xs font-bold">
                    <SelectValue placeholder="All Domains" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all" className="text-xs">All Domains</SelectItem>
                    {(scannedJobsData?.stats?.archetypes || []).map((a) => (
                      <SelectItem key={a.archetype} value={a.archetype} className="text-xs">
                        {a.archetype} ({a.count})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select
                  value={scannedSort}
                  onValueChange={(v: "best_fit" | "recent") => {
                    setScannedSort(v);
                    setScannedPage(1);
                  }}
                >
                  <SelectTrigger aria-label="Sort by" className="w-[165px] rounded-xl text-xs font-bold">
                    <SelectValue placeholder="Sort by" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="best_fit" className="text-xs font-semibold">Best Fit for Resume</SelectItem>
                    <SelectItem value="recent" className="text-xs font-semibold">Most Recent</SelectItem>
                  </SelectContent>
                </Select>

                <Button
                  type="button"
                  size="sm"
                  variant={scannedEligibleOnly ? "default" : "outline"}
                  onClick={() => {
                    setScannedEligibleOnly((v) => !v);
                    setScannedPage(1);
                  }}
                  className="rounded-xl text-xs font-bold"
                >
                  Eligible YOE
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={scannedRemoteOnly ? "default" : "outline"}
                  onClick={() => {
                    setScannedRemoteOnly((v) => !v);
                    setScannedPage(1);
                  }}
                  className="rounded-xl text-xs font-bold"
                >
                  Remote
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={scannedFresh7d ? "default" : "outline"}
                  onClick={() => {
                    setScannedFresh7d((v) => !v);
                    setScannedPage(1);
                  }}
                  className="rounded-xl text-xs font-bold"
                >
                  &lt; 7d
                </Button>
              </div>
            </div>

            {/* Quick Company Filter Chips */}
            {(scannedJobsData?.stats?.topCompanies?.length ?? 0) > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mr-1">
                  Companies:
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setScannedCompany("all");
                    setScannedPage(1);
                  }}
                  className={cn(
                    "px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition-colors",
                    scannedCompany === "all"
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-muted/40 text-muted-foreground border-border/60 hover:text-foreground",
                  )}
                >
                  All
                </button>
                {scannedJobsData!.stats.topCompanies!.slice(0, 10).map((c) => {
                  const active = scannedCompany.toLowerCase() === c.company.toLowerCase();
                  return (
                    <button
                      key={c.company}
                      type="button"
                      onClick={() => {
                        setScannedCompany(active ? "all" : c.company);
                        setScannedPage(1);
                      }}
                      className={cn(
                        "px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition-colors",
                        active
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-muted/40 text-muted-foreground border-border/60 hover:text-foreground",
                      )}
                    >
                      {c.company}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Job List / Cards */}
          {loadingScannedJobs ? (
            <div className="space-y-2.5">
              <Skeleton className="h-16 rounded-2xl" />
              <Skeleton className="h-16 rounded-2xl" />
              <Skeleton className="h-16 rounded-2xl" />
              <Skeleton className="h-16 rounded-2xl" />
            </div>
          ) : !scannedJobsData?.items || scannedJobsData.items.length === 0 ? (
            <div className="py-12 text-center space-y-3">
              <p className="text-sm font-bold text-foreground">
                {scannedJobsData?.stats?.totalActive === 0
                  ? "Warming up the Campus Job Cache from verified employer ATS feeds..."
                  : "No cached jobs match your current filters."}
              </p>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                {scannedJobsData?.stats?.totalActive === 0
                  ? "The background scanner is indexing roles right now. Click Reload in a few seconds, or browse any company in ATS Boards."
                  : "Try resetting filters or switching to All Levels / Mid-Level."}
              </p>
              <div className="flex items-center justify-center gap-2 pt-1 flex-wrap">
                {scannedBand !== "all" && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setScannedBand("all");
                      setScannedCompany("all");
                      setScannedArchetype("all");
                      setScannedEligibleOnly(false);
                      setScannedRemoteOnly(false);
                      setScannedFresh7d(false);
                      setScannedQuery("");
                      setScannedPage(1);
                    }}
                    className="rounded-xl text-xs font-bold"
                  >
                    Show All {scannedJobsData?.stats?.totalActive ?? 0} Roles
                  </Button>
                )}
                <Button variant="secondary" size="sm" onClick={() => setActiveSection("boards")} className="rounded-xl text-xs font-bold">
                  Browse Curated Employer Boards
                </Button>
              </div>
            </div>
          ) : scannedViewMode === "list" ? (
            <div className="divide-y divide-border/50 rounded-2xl border border-border/60 overflow-hidden bg-muted/15">
              {scannedJobsData.items.map((job) => {
                const pm = job.preMatch;
                const app = job.studentApplication;
                const isMatchingThis =
                  matchingScannedJobId === job.id && (matchScannedJobMutation.isPending || isPipelineActive);
                const fitColor =
                  pm.preMatchScore >= 72
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/40"
                    : pm.preMatchScore >= 54
                      ? "bg-primary/15 text-primary border-primary/35"
                      : "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/35";
                const yoeColor =
                  pm.yoeEligibility === "eligible"
                    ? "text-emerald-700 dark:text-emerald-400"
                    : pm.yoeEligibility === "stretch"
                      ? "text-amber-700 dark:text-amber-400"
                      : "text-rose-700 dark:text-rose-400";

                return (
                  <div
                    key={job.id}
                    className="px-4 py-3.5 hover:bg-muted/35 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        {job.isPinned && (
                          <Badge className="text-[10px] py-0 px-1.5 bg-primary/20 text-primary border border-primary/30 gap-1">
                            <Pin className="w-2.5 h-2.5" />
                            Campus Pick
                          </Badge>
                        )}
                        <span className="text-xs font-black uppercase tracking-wider text-primary">
                          {job.company}
                        </span>
                        <button
                          type="button"
                          onClick={() => setPreviewJobId(job.id)}
                          className="font-bold text-sm text-foreground hover:text-primary text-left transition-colors truncate max-w-[520px]"
                        >
                          {job.title}
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                        {job.location && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3 h-3" />
                            {job.location}
                          </span>
                        )}
                        <span className={cn("font-semibold inline-flex items-center gap-1", yoeColor)}>
                          <Clock className="w-3 h-3" />
                          {pm.yearsLabel}
                        </span>
                        {typeof job.clarityScore === "number" && (
                          <span className="text-muted-foreground">Clarity {job.clarityScore}/6</span>
                        )}
                        {pm.matchedMustHaves.slice(0, 3).map((sk) => (
                          <span
                            key={`lm-${sk}`}
                            className="px-1.5 py-0 rounded text-[10px] font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          >
                            ✓ {sk}
                          </span>
                        ))}
                        {pm.missingMustHaves.slice(0, 2).map((sk) => (
                          <span key={`lg-${sk}`} className="px-1.5 py-0 rounded text-[10px] bg-muted text-muted-foreground">
                            {sk}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Badge variant="outline" className={cn("text-xs font-black tabular-nums px-2.5 py-0.5", fitColor)}>
                        {pm.preMatchScore}% Fit
                      </Badge>
                      {app && (
                        <Badge variant="outline" className={cn("text-[10px] font-black py-0.5 px-2", decisionStyles(app.decision))}>
                          {Math.round(app.tailoredMatchScore ?? app.baselineMatchScore ?? pm.preMatchScore)}% · {app.decision}
                        </Badge>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setPreviewJobId(job.id)}
                        className="h-8 rounded-xl text-xs font-semibold px-2.5"
                      >
                        <Eye className="w-3.5 h-3.5 mr-1" />
                        Preview
                      </Button>
                      {/^https?:\/\//i.test(job.canonicalUrl || "") && (
                        <Button
                          size="sm"
                          variant="outline"
                          asChild
                          className="h-8 rounded-xl text-xs font-bold gap-1 border-primary/35 text-primary hover:bg-primary/10"
                        >
                          <a href={job.canonicalUrl} target="_blank" rel="noopener noreferrer">
                            Apply
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </Button>
                      )}
                      {app ? (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setSelectedId(app.applicationId);
                              setActiveTab("overview");
                              setActiveSection("studio");
                            }}
                            className="h-8 rounded-xl text-xs font-bold"
                          >
                            View Report
                          </Button>
                          {app.hasTailoredPdf ? (
                            <Button size="sm" asChild className="h-8 rounded-xl text-xs font-bold gap-1">
                              <a href={`/api/career-ops/applications/${app.applicationId}/download-cv`}>
                                <Download className="w-3.5 h-3.5" />
                                1-Page CV
                              </a>
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              disabled={!hasBaseResume || isMatchingThis || isPipelineActive}
                              onClick={() =>
                                matchScannedJobMutation.mutate({
                                  jobId: job.id,
                                  autoTailor: true,
                                  maxPages,
                                })
                              }
                              className="h-8 rounded-xl text-xs font-bold gap-1"
                            >
                              {isMatchingThis ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
                              Prepare CV
                            </Button>
                          )}
                        </>
                      ) : (
                        <>
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={!hasBaseResume || isMatchingThis || isPipelineActive}
                            onClick={() =>
                              matchScannedJobMutation.mutate({
                                jobId: job.id,
                                autoTailor: false,
                                maxPages,
                              })
                            }
                            className="h-8 rounded-xl text-xs font-bold gap-1"
                          >
                            {isMatchingThis ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Target className="w-3.5 h-3.5" />}
                            Match
                          </Button>
                          <Button
                            size="sm"
                            disabled={!hasBaseResume || isMatchingThis || isPipelineActive}
                            onClick={() =>
                              matchScannedJobMutation.mutate({
                                jobId: job.id,
                                autoTailor: true,
                                maxPages,
                              })
                            }
                            className="h-8 rounded-xl text-xs font-bold gap-1"
                          >
                            {isMatchingThis ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                            Match &amp; CV
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid md:grid-cols-2 gap-4">
              {scannedJobsData.items.map((job) => {
                const pm = job.preMatch;
                const app = job.studentApplication;
                const isMatchingThis =
                  matchingScannedJobId === job.id && (matchScannedJobMutation.isPending || isPipelineActive);
                const fitColor =
                  pm.preMatchScore >= 72
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/40"
                    : pm.preMatchScore >= 54
                      ? "bg-primary/15 text-primary border-primary/35"
                      : "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/35";
                const yoeColor =
                  pm.yoeEligibility === "eligible"
                    ? "border-emerald-500/30 text-emerald-700 dark:text-emerald-400 bg-emerald-500/5"
                    : pm.yoeEligibility === "stretch"
                      ? "border-amber-500/30 text-amber-700 dark:text-amber-400 bg-amber-500/5"
                      : "border-rose-500/30 text-rose-700 dark:text-rose-400 bg-rose-500/5";

                return (
                  <div
                    key={job.id}
                    className="p-5 rounded-2xl bg-muted/25 border border-border/60 hover:border-primary/35 transition-all flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            {job.isPinned && (
                              <Badge className="text-[10px] py-0 px-1.5 bg-primary/20 text-primary border border-primary/30 gap-1">
                                <Pin className="w-2.5 h-2.5" />
                                Campus Pick
                              </Badge>
                            )}
                            <span className="text-xs font-black uppercase tracking-wider text-primary">
                              {job.company}
                            </span>
                            <Badge variant="outline" className="text-[10px] uppercase py-0 px-1.5 font-mono">
                              {job.ats}
                            </Badge>
                          </div>
                          <button
                            type="button"
                            onClick={() => setPreviewJobId(job.id)}
                            className="font-bold text-base text-foreground hover:text-primary leading-snug mt-0.5 line-clamp-2 text-left"
                          >
                            {job.title}
                          </button>
                        </div>

                        <Badge variant="outline" className={cn("shrink-0 text-xs font-black tabular-nums px-2.5 py-1", fitColor)}>
                          {pm.preMatchScore}% Pre-Fit
                        </Badge>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                        {job.location && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3 h-3" />
                            {job.location}
                          </span>
                        )}
                        <Badge variant="outline" className={cn("text-[10px] font-bold py-0 px-2", yoeColor)}>
                          <Clock className="w-2.5 h-2.5 mr-1 inline" />
                          {pm.yearsLabel}
                        </Badge>
                        {typeof job.clarityScore === "number" && (
                          <Badge variant="secondary" className="text-[10px] py-0 px-1.5">
                            Clarity {job.clarityScore}/6
                          </Badge>
                        )}
                        {app && (
                          <Badge variant="outline" className={cn("text-[10px] font-black py-0 px-2", decisionStyles(app.decision))}>
                            Cached: {Math.round(app.tailoredMatchScore ?? app.baselineMatchScore ?? pm.preMatchScore)}% · {app.decision}
                          </Badge>
                        )}
                      </div>

                      {(pm.matchedMustHaves.length > 0 || pm.missingMustHaves.length > 0) && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {pm.matchedMustHaves.slice(0, 5).map((sk) => (
                            <span
                              key={`m-${sk}`}
                              className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25"
                            >
                              ✓ {sk}
                            </span>
                          ))}
                          {pm.missingMustHaves.slice(0, 3).map((sk) => (
                            <span
                              key={`g-${sk}`}
                              className="px-2 py-0.5 rounded-md text-[10px] font-medium bg-muted/60 text-muted-foreground border border-border/60"
                            >
                              {sk}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/40">
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setPreviewJobId(job.id)}
                          className="text-[11px] font-semibold text-muted-foreground hover:text-primary inline-flex items-center gap-1"
                        >
                          <Eye className="w-3 h-3" />
                          Preview JD
                        </button>
                        {/^https?:\/\//i.test(job.canonicalUrl || "") && (
                          <a
                            href={job.canonicalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[11px] font-bold text-primary hover:underline inline-flex items-center gap-1"
                          >
                            Apply Link
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {app ? (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setSelectedId(app.applicationId);
                                setActiveTab("overview");
                                setActiveSection("studio");
                              }}
                              className="h-8 rounded-xl text-xs font-bold gap-1"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              View Match
                            </Button>
                            {app.hasTailoredPdf ? (
                              <Button size="sm" asChild className="h-8 rounded-xl text-xs font-bold gap-1">
                                <a href={`/api/career-ops/applications/${app.applicationId}/download-cv`}>
                                  <Download className="w-3.5 h-3.5" />
                                  1-Page CV
                                </a>
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                disabled={!hasBaseResume || isMatchingThis || isPipelineActive}
                                onClick={() =>
                                  matchScannedJobMutation.mutate({
                                    jobId: job.id,
                                    autoTailor: true,
                                    maxPages,
                                  })
                                }
                                className="h-8 rounded-xl text-xs font-bold gap-1"
                              >
                                {isMatchingThis ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
                                Prepare CV
                              </Button>
                            )}
                          </>
                        ) : (
                          <>
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={!hasBaseResume || isMatchingThis || isPipelineActive}
                              onClick={() =>
                                matchScannedJobMutation.mutate({
                                  jobId: job.id,
                                  autoTailor: false,
                                  maxPages,
                                })
                              }
                              className="h-8 rounded-xl text-xs font-bold gap-1"
                            >
                              {isMatchingThis ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Target className="w-3.5 h-3.5" />}
                              Match Score
                            </Button>
                            <Button
                              size="sm"
                              disabled={!hasBaseResume || isMatchingThis || isPipelineActive}
                              onClick={() =>
                                matchScannedJobMutation.mutate({
                                  jobId: job.id,
                                  autoTailor: true,
                                  maxPages,
                                })
                              }
                              className="h-8 rounded-xl text-xs font-bold gap-1"
                            >
                              {isMatchingThis ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                              Match &amp; 1-Page CV
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Clean Pagination Bar */}
          {scannedJobsData && scannedJobsData.total > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-border/40 text-xs">
              <span className="text-muted-foreground tabular-nums">
                Showing{" "}
                <strong className="text-foreground">
                  {(scannedJobsData.page - 1) * scannedJobsData.limit + 1}–
                  {Math.min(scannedJobsData.page * scannedJobsData.limit, scannedJobsData.total)}
                </strong>{" "}
                of <strong className="text-foreground">{scannedJobsData.total}</strong> matching roles
              </span>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={scannedJobsData.page <= 1}
                  onClick={() => setScannedPage((p) => Math.max(1, p - 1))}
                  className="h-8 rounded-xl text-xs font-bold gap-1"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Prev
                </Button>
                <span className="px-2 font-mono text-xs tabular-nums">
                  Page {scannedJobsData.page} / {scannedJobsData.totalPages}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={scannedJobsData.page >= scannedJobsData.totalPages}
                  onClick={() => setScannedPage((p) => Math.min(scannedJobsData.totalPages, p + 1))}
                  className="h-8 rounded-xl text-xs font-bold gap-1"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          )}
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
                  <div className="p-6 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-400">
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
                                ? "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-400"
                                : gap.tier === "High"
                                  ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400"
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
                <h3 className="text-xs font-bold uppercase tracking-widest text-emerald-700 dark:text-emerald-400">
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
                Search {boardsData?.totalBoards?.toLocaleString() || engineInfo?.employerBoardCount?.toLocaleString() || "67"} verified company careers boards across curated India enterprise &amp; startup ATS platforms to bypass stale aggregators.
              </p>
            </div>

            <div className="flex gap-2">
              <Input aria-label="Search company"
                value={boardQuery}
                onChange={(e) => setBoardQuery(e.target.value)}
                placeholder="Search company (e.g. Stripe, Databricks, Razorpay)..."
                className="rounded-xl bg-muted/30"
              />
              <Select value={boardAts} onValueChange={setBoardAts}>
                <SelectTrigger aria-label="Filter by applicant tracking system" className="w-[140px] rounded-xl text-xs font-bold">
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
                      onClick={() => fetchBoardJobsMutation.mutate({ board: b })}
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
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={fetchBoardJobsMutation.isPending}
                    onClick={() => fetchBoardJobsMutation.mutate({ board: selectedBoard, refresh: true })}
                    className="rounded-xl text-xs font-bold gap-1"
                  >
                    <RefreshCw className={cn("w-3.5 h-3.5", fetchBoardJobsMutation.isPending && "animate-spin")} />
                    Refresh
                  </Button>
                  <Button variant="outline" size="sm" asChild className="rounded-xl text-xs font-bold gap-1">
                    <a href={selectedBoard.careers_url} target="_blank" rel="noreferrer">
                      <ExternalLink className="w-3.5 h-3.5" />
                      Board
                    </a>
                  </Button>
                </div>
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
                  : "Browse the curated employer boards on the left to inspect real openings directly from company ATS feeds."}
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
                {boardJobs.map((job, idx) => (
                  <div key={`${job.url}-${idx}`} className="p-4 rounded-2xl bg-muted/25 border border-border/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-bold text-sm truncate">{job.title}</p>
                        {job.preMatch && (
                          <Badge variant="outline" className="text-[10px] font-black border-primary/35 text-primary py-0 px-1.5">
                            {job.preMatch.preMatchScore}% Pre-Fit
                          </Badge>
                        )}
                        {job.preMatch?.yearsLabel && (
                          <Badge variant="secondary" className="text-[10px] py-0 px-1.5">
                            {job.preMatch.yearsLabel}
                          </Badge>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {[job.location, job.department].filter(Boolean).join(" · ") || job.company}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {job.scannedJobId ? (
                        <>
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={!hasBaseResume || isPipelineActive || matchScannedJobMutation.isPending}
                            className="rounded-xl text-xs font-bold gap-1"
                            onClick={() =>
                              matchScannedJobMutation.mutate({
                                jobId: job.scannedJobId!,
                                autoTailor: false,
                                maxPages,
                              })
                            }
                          >
                            <Target className="w-3.5 h-3.5" />
                            Score
                          </Button>
                          <Button
                            size="sm"
                            disabled={!hasBaseResume || isPipelineActive || matchScannedJobMutation.isPending}
                            className="rounded-xl text-xs font-bold gap-1"
                            onClick={() =>
                              matchScannedJobMutation.mutate({
                                jobId: job.scannedJobId!,
                                autoTailor: true,
                                maxPages,
                              })
                            }
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            Match &amp; CV
                          </Button>
                        </>
                      ) : (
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
                      )}
                      {/^https?:\/\//i.test(job.url || "") && (
                        <Button size="sm" variant="outline" asChild className="rounded-xl text-xs font-bold gap-1">
                          <a href={job.url} target="_blank" rel="noopener noreferrer">
                            Apply
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </Button>
                      )}
                    </div>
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
                Enter a job link (Greenhouse, Lever, Ashby, Workday, Wellfound) or paste the full Job Description.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-6 pt-2 space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="career-ops-job-posting-url-optional" className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Job Posting URL (Optional)
                </Label>
                <div className="flex gap-2">
                  <Input id="career-ops-job-posting-url-optional"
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
                        ? "bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-400"
                        : postingCheckPreview.employerUrl
                          ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-400"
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
                  <Label htmlFor="career-ops-company" className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Company</Label>
                  <Input id="career-ops-company"
                    value={company}
                    onChange={(e) => setCompany(e.target.value)}
                    placeholder="e.g. Razorpay"
                    className="rounded-xl bg-muted/30"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="career-ops-role-title" className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Role Title</Label>
                  <Input id="career-ops-role-title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. SDE-1 Backend"
                    className="rounded-xl bg-muted/30"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="career-ops-job-description-or-application-link" className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Job Description or Application Link *
                </Label>
                <Textarea id="career-ops-job-description-or-application-link"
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
                          <button
                            type="button"
                            aria-pressed={isSelected}
                            className="block max-w-full font-bold text-sm truncate text-left"
                          >
                            {app.jobTitle}
                          </button>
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
                            <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                              → Tailored: {Math.round(app.tailoredMatchScore!)}%
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          {app.sourceUrl && /^https?:\/\//i.test(app.sourceUrl) && (
                            <a
                              href={app.sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              title="Open Application Link"
                              className="inline-flex items-center gap-0.5 text-[10px] font-bold text-primary hover:underline px-1.5 py-0.5 rounded bg-primary/10"
                            >
                              Apply
                              <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          )}
                          <Badge variant="secondary" className="text-[10px] px-2 py-0">
                            {app.status}
                          </Badge>
                        </div>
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
                        <Badge variant="outline" className="text-[10px] border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400">
                          Posting Guard: Filtered ({activeReportMeta.postingGuard.signalCount || 1})
                        </Badge>
                      )}
                      {activeReportMeta?.eligibilityCheck?.status === "mismatch" && (
                        <Badge variant="outline" className="text-[10px] border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-300 gap-1">
                          <AlertTriangle className="w-3 h-3" />
                          Grad Year Mismatch (JD: {activeReportMeta.eligibilityCheck.jdYears?.join("/")} · CV: {activeReportMeta.eligibilityCheck.cvYear})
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
                      {((activePostingCheck?.employerUrl && /^https?:\/\//i.test(activePostingCheck.employerUrl)) || (activeApp.sourceUrl && /^https?:\/\//i.test(activeApp.sourceUrl))) && (
                        <Button size="sm" variant="default" asChild className="h-6 px-2.5 rounded-full text-[10px] font-bold gap-1">
                          <a
                            href={(activePostingCheck?.employerUrl && /^https?:\/\//i.test(activePostingCheck.employerUrl)) ? activePostingCheck.employerUrl : activeApp.sourceUrl!}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            Apply Now <ExternalLink className="w-3 h-3" />
                          </a>
                        </Button>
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
                      <SelectTrigger aria-label="Application status" className="w-[130px] h-9 rounded-xl text-xs font-bold">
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
                      onClick={() => {
                        if (window.confirm(`Delete evaluation and tailored CV for ${activeApp.company} (${activeApp.jobTitle})?`)) {
                          deleteMutation.mutate(activeApp.id);
                        }
                      }}
                      className="rounded-xl text-muted-foreground hover:text-rose-400"
                      title="Delete Evaluation"
                      aria-label={`Delete evaluation for ${activeApp.jobTitle} at ${activeApp.company}`}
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
                    <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-700 dark:text-emerald-400">
                      New Tailored CV Score
                    </p>
                    {activeApp.tailoredMatchScore !== null ? (
                      <>
                        <div className="flex items-baseline gap-2">
                          <p className="text-3xl font-bold text-emerald-700 dark:text-emerald-400">
                            {Math.round(activeApp.tailoredMatchScore)}%
                          </p>
                          <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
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
                            <SelectTrigger aria-label="CV page limit" className="w-[108px] h-9 rounded-xl text-xs font-bold">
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
                              className="rounded-xl gap-1.5 text-xs font-bold border-emerald-500/30 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10"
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
                                    ? "border-emerald-500/30 text-emerald-700 dark:text-emerald-400"
                                    : "border-amber-500/30 text-amber-700 dark:text-amber-400"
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
                                    ? "border-emerald-500/30 text-emerald-700 dark:text-emerald-400"
                                    : "border-amber-500/30 text-amber-700 dark:text-amber-400"
                                )}
                              >
                                <CheckCircle className="w-3 h-3" />
                                ATS Parseability: Grade {activeAtsAudit.grade} ({activeAtsAudit.score}/100)
                              </Badge>
                            )}
                            {(activeFactGate?.titleCheck || activeReportMeta?.titleCheck) && (
                              <Badge
                                variant="outline"
                                className="text-[10px] font-bold gap-1 border-emerald-500/30 text-emerald-700 dark:text-emerald-400"
                              >
                                <ShieldCheck className="w-3 h-3" />
                                {(activeFactGate?.titleCheck?.autoRestoredCount ?? activeReportMeta?.titleCheck?.autoRestoredCount ?? 0) > 0
                                  ? `Title Guard: Auto-restored ${activeFactGate?.titleCheck?.autoRestoredCount ?? activeReportMeta?.titleCheck?.autoRestoredCount} canonical role title(s)`
                                  : "Title Guard: Canonical CV Titles Verified"}
                              </Badge>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Keywords & Skill Gaps */}
                    <div className="grid md:grid-cols-2 gap-4">
                      <div className="p-4 rounded-2xl bg-muted/25 border border-border/50 space-y-2.5">
                        <h4 className="text-[11px] font-bold uppercase tracking-widest text-emerald-700 dark:text-emerald-400">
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
                        <h4 className="text-[11px] font-bold uppercase tracking-widest text-amber-700 dark:text-amber-400">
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
                            <span className="text-xs text-emerald-700 dark:text-emerald-400">All tracked JD technical requirements covered!</span>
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

                    {/* 6-Point Role Clarity & Recruiter Questions (role-clarity.mjs) */}
                    {activeReportMeta?.roleClarity?.points && (
                      <div className="p-4 rounded-2xl bg-muted/25 border border-border/50 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4 className="text-[11px] font-bold uppercase tracking-widest text-foreground flex items-center gap-1.5">
                            <ShieldCheck className="w-3.5 h-3.5 text-primary" />
                            6-Point JD Clarity Check ({activeReportMeta.roleClarity.counts?.present ?? 0}/6 Explicit)
                          </h4>
                          <div className="flex items-center gap-1.5">
                            {activeReportMeta.roleClarity.softVerbs?.heavy && (
                              <Badge variant="outline" className="text-[10px] border-amber-500/35 text-amber-700 dark:text-amber-400">
                                Soft-Verb Heavy ({activeReportMeta.roleClarity.softVerbs.count} hedged duties)
                              </Badge>
                            )}
                            {activeReportMeta.roleClarity.askBeforeYouCommit &&
                              Array.isArray(activeReportMeta.roleClarity.questions) &&
                              activeReportMeta.roleClarity.questions.length > 0 && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-6 px-2 text-[10px] font-bold rounded-lg gap-1"
                                  onClick={() => {
                                    const qs = activeReportMeta.roleClarity.questions
                                      .map((q: any, i: number) => `${i + 1}. ${q.question}`)
                                      .join("\n");
                                    navigator.clipboard.writeText(qs);
                                    toast({
                                      title: "Recruiter Questions Copied",
                                      description: "Copied clarification questions for unstated JD points.",
                                    });
                                  }}
                                >
                                  <Copy className="w-2.5 h-2.5" />
                                  Copy Recruiter Questions
                                </Button>
                              )}
                          </div>
                        </div>

                        <div className="grid sm:grid-cols-3 gap-2">
                          {activeReportMeta.roleClarity.points.map((pt: any) => (
                            <div
                              key={pt.id}
                              className="px-2.5 py-1.5 rounded-xl bg-background/60 border border-border/50 flex items-center justify-between gap-2 text-[11px]"
                            >
                              <span className="truncate font-medium text-muted-foreground">{pt.label}</span>
                              <span
                                className={cn(
                                  "text-[10px] font-bold uppercase shrink-0",
                                  pt.status === "present"
                                  ? "text-emerald-700 dark:text-emerald-400"
                                  : pt.status === "partial"
                                    ? "text-amber-700 dark:text-amber-400"
                                    : "text-rose-700 dark:text-rose-400",
                                )}
                              >
                                {pt.status}
                              </span>
                            </div>
                          ))}
                        </div>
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

      {/* Lazy JD Preview & Role Clarity Dialog */}
      <Dialog open={!!previewJobId} onOpenChange={(open) => !open && setPreviewJobId(null)}>
        <DialogContent className="max-w-3xl max-h-[88vh] overflow-hidden rounded-[2rem] p-0 flex flex-col">
          <DialogHeader className="p-6 pb-4 border-b border-border shrink-0">
            <div className="flex items-start justify-between gap-3">
              <div>
                <DialogTitle className="text-lg font-black leading-snug">
                  {previewJobData ? `${previewJobData.title}` : "Loading Job Specification..."}
                </DialogTitle>
                <DialogDescription className="text-xs mt-1">
                  {previewJobData
                    ? `${previewJobData.company} · ${previewJobData.location || "Flexible"} · ${previewJobData.preMatch.yearsLabel}`
                    : "Fetching sanitized JD and 6-point clarity breakdown from shared cache."}
                </DialogDescription>
              </div>
              {previewJobData && (
                <Badge variant="outline" className="shrink-0 text-xs font-black border-primary/40 text-primary">
                  {previewJobData.preMatch.preMatchScore}% Pre-Fit
                </Badge>
              )}
            </div>
          </DialogHeader>

          <div className="p-6 overflow-y-auto space-y-5 flex-1">
            {loadingPreviewJob || !previewJobData ? (
              <div className="space-y-3">
                <Skeleton className="h-16 rounded-2xl" />
                <Skeleton className="h-44 rounded-2xl" />
              </div>
            ) : (
              <>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-2xl bg-muted/30 border border-border/50 space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                      Matched Skills ({previewJobData.preMatch.matchedMustHaves.length})
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {previewJobData.preMatch.matchedMustHaves.length > 0 ? (
                        previewJobData.preMatch.matchedMustHaves.map((s) => (
                          <Badge key={s} variant="secondary" className="text-[10px] bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-0">
                            ✓ {s}
                          </Badge>
                        ))
                      ) : (
                        <span className="text-xs text-muted-foreground">None matched yet</span>
                      )}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-muted/30 border border-border/50 space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                      Missing Must-Haves ({previewJobData.preMatch.missingMustHaves.length})
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {previewJobData.preMatch.missingMustHaves.length > 0 ? (
                        previewJobData.preMatch.missingMustHaves.map((s) => (
                          <Badge key={s} variant="outline" className="text-[10px]">
                            + {s}
                          </Badge>
                        ))
                      ) : (
                        <span className="text-xs text-emerald-700 dark:text-emerald-400">Full must-have coverage!</span>
                      )}
                    </div>
                  </div>
                </div>

                {previewJobData.roleClarity?.points && (
                  <div className="p-4 rounded-2xl bg-muted/25 border border-border/50 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider">
                        6-Point JD Clarity Check ({previewJobData.roleClarity.counts.present}/6 Explicit)
                      </span>
                      {previewJobData.roleClarity.askBeforeYouCommit && previewJobData.roleClarity.questions?.length > 0 && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-6 px-2 text-[10px] font-bold rounded-lg gap-1"
                          onClick={() => {
                            const qs = previewJobData.roleClarity.questions.map((q, i) => `${i + 1}. ${q.question}`).join("\n");
                            navigator.clipboard.writeText(qs);
                            toast({ title: "Recruiter Questions Copied" });
                          }}
                        >
                          <Copy className="w-2.5 h-2.5" />
                          Copy Questions
                        </Button>
                      )}
                    </div>
                    <div className="grid sm:grid-cols-3 gap-1.5">
                      {previewJobData.roleClarity.points.map((pt) => (
                        <div key={pt.id} className="px-2.5 py-1 rounded-lg bg-background/70 border border-border/40 flex items-center justify-between text-[11px]">
                          <span className="truncate text-muted-foreground">{pt.label}</span>
                          <span
                            className={cn(
                              "font-bold uppercase text-[10px]",
                              pt.status === "present"
                                ? "text-emerald-700 dark:text-emerald-400"
                                : pt.status === "partial"
                                  ? "text-amber-700 dark:text-amber-400"
                                  : "text-rose-700 dark:text-rose-400",
                            )}
                          >
                            {pt.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="p-4 rounded-2xl bg-muted/20 border border-border/50">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-2">
                    Sanitized Job Description
                  </p>
                  <pre className="whitespace-pre-wrap font-sans text-xs text-foreground/90 leading-relaxed max-h-[300px] overflow-y-auto">
                    {formatReadableJdText(previewJobData.cleanJdText) || "No description text available."}
                  </pre>
                </div>
              </>
            )}
          </div>

          {previewJobData && (
            <div className="p-4 px-6 border-t border-border bg-muted/20 flex flex-wrap items-center justify-between gap-2 shrink-0">
              {/^https?:\/\//i.test(previewJobData.canonicalUrl || "") && (
                <Button size="sm" variant="outline" asChild className="rounded-xl text-xs font-bold gap-1.5 border-primary/40 text-primary">
                  <a href={previewJobData.canonicalUrl} target="_blank" rel="noopener noreferrer">
                    Apply on Company Site
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </Button>
              )}
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!hasBaseResume || isPipelineActive}
                  onClick={() => {
                    const id = previewJobData.id;
                    setPreviewJobId(null);
                    matchScannedJobMutation.mutate({ jobId: id, autoTailor: false, maxPages });
                  }}
                  className="rounded-xl text-xs font-bold gap-1"
                >
                  <Target className="w-3.5 h-3.5" />
                  Run Match Score
                </Button>
                <Button
                  size="sm"
                  disabled={!hasBaseResume || isPipelineActive}
                  onClick={() => {
                    const id = previewJobData.id;
                    setPreviewJobId(null);
                    matchScannedJobMutation.mutate({ jobId: id, autoTailor: true, maxPages });
                  }}
                  className="rounded-xl text-xs font-bold gap-1"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Match &amp; Prepare 1-Page CV
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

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
