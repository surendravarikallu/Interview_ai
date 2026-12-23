import { useState, useEffect, useRef } from "react";
import { useQuery, useMutation, keepPreviousData } from "@tanstack/react-query";
import { Link } from "wouter";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Briefcase,
  Pin,
  PinOff,
  Archive,
  RotateCcw,
  RefreshCw,
  Plus,
  Search,
  Sparkles,
  Users,
  FileText,
  TrendingUp,
  Activity,
  ExternalLink,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
} from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { AdminJobScanControls, AdminJobScanLiveBanner } from "@/components/AdminJobScanButton";

interface AdminCareerOpsOverview {
  engineInfo: {
    version: string;
    upstreamCommit: string;
    providerCount: number;
    employerBoardCount: number;
  };
  redisTelemetry?: {
    connected: boolean;
    status: string;
    latencyMs: number | null;
    hitRatePct: number | null;
    usedMemoryMb: number | null;
    keysCount: number | null;
  };
  catalogStats: {
    totalActive: number;
    totalExpired: number;
    totalArchived: number;
    totalHydrated: number;
    pinnedCount: number;
    remoteCount: number;
    lastScannedAt: string | null;
    byBand: {
      all: number;
      fresher_entry: number;
      intern: number;
      mid: number;
      senior: number;
    };
  };
  studentOverview: {
    totalApplications: number;
    uniqueStudents: number;
    tailoredCvCount: number;
    applyCount: number;
    considerCount: number;
    skipCount: number;
    avgBaselineScore: number;
    avgTailoredScore: number;
    avgCareerOpsScore: number;
    topMissingSkills: Array<{ skill: string; count: number }>;
    recentApplications: Array<{
      id: string;
      userId: string;
      studentName: string;
      studentEmail: string;
      rollNumber: string | null;
      department: string | null;
      company: string;
      jobTitle: string;
      decision: string;
      careerOpsScore: number | null;
      tailoredCareerOpsScore: number | null;
      baselineMatchScore: number | null;
      tailoredMatchScore: number | null;
      status: string;
      hasTailoredPdf: boolean;
      missingKeywords: string[] | null;
      updatedAt: string | null;
    }>;
  };
  scanner: {
    isRunning: boolean;
    lastScanSummary: {
      startedAt: string;
      finishedAt: string;
      reason: string;
      boardsAttempted: number;
      boardsSucceeded: number;
      boardsSkippedBackoff: number;
      jobsUpserted: number;
      jobsExpiredSweep: number;
      jobsArchived: number;
    } | null;
    config: {
      boardSlugs: string[];
      excludeSeniorOnScan: boolean;
      excludeNonIndiaOnScan?: boolean;
      includeGlobalRemote?: boolean;
    };
    boardHealth: Array<{
      key: string;
      ats: string;
      boardUrl: string;
      consecutiveFailures: number;
      backoffUntil?: string | null;
      lastSuccessAt?: string | null;
      lastError?: string | null;
      lastJobCount?: number;
      truncatedReason?: string | null;
      inBackoff: boolean;
    }>;
  };
}

interface AdminScannedJobItem {
  id: string;
  canonicalUrl: string;
  ats: string;
  company: string;
  title: string;
  location: string | null;
  experienceBand: string;
  yearsDisplay: string | null;
  clarityScore: number | null;
  liveStatus: string;
  isPinned: boolean;
  isArchived: boolean;
  isHydrated: boolean;
  postedAt: string | null;
}

export default function AdminCareerOpsPage() {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<"jobs" | "scanner" | "students">("jobs");

  // Catalog Inspector state
  const [jobStatusFilter, setJobStatusFilter] = useState<"active" | "pinned" | "senior" | "archived" | "expired" | "all">("active");
  const [jobBandFilter, setJobBandFilter] = useState<string>("all");
  const [jobSearch, setJobSearch] = useState("");
  const [debouncedJobSearch, setDebouncedJobSearch] = useState("");
  const [jobPage, setJobPage] = useState(1);

  // Add Custom Campus Job URL state
  const [customUrl, setCustomUrl] = useState("");
  const [customCompany, setCustomCompany] = useState("");
  const [customTitle, setCustomTitle] = useState("");

  // Scanner config draft
  const [slugsText, setSlugsText] = useState("");
  const [excludeSeniorDraft, setExcludeSeniorDraft] = useState(false);
  const [excludeNonIndiaDraft, setExcludeNonIndiaDraft] = useState(true);
  const [includeGlobalRemoteDraft, setIncludeGlobalRemoteDraft] = useState(false);

  // Student search filter
  const [studentQuery, setStudentQuery] = useState("");

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedJobSearch(jobSearch);
      setJobPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [jobSearch]);

  const { data: overview, isLoading: loadingOverview, refetch: refetchOverview } = useQuery<AdminCareerOpsOverview>({
    queryKey: ["/api/admin/career-ops/overview"],
  });

  const configHydratedRef = useRef(false);
  useEffect(() => {
    if (overview?.scanner?.config && !configHydratedRef.current) {
      configHydratedRef.current = true;
      setSlugsText(overview.scanner.config.boardSlugs.join(", "));
      setExcludeSeniorDraft(overview.scanner.config.excludeSeniorOnScan);
      setExcludeNonIndiaDraft(overview.scanner.config.excludeNonIndiaOnScan !== false);
      setIncludeGlobalRemoteDraft(Boolean(overview.scanner.config.includeGlobalRemote));
    }
  }, [overview?.scanner?.config]);

  const { data: jobsData, isLoading: loadingJobs } = useQuery<{
    items: AdminScannedJobItem[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }>({
    queryKey: ["/api/admin/career-ops/jobs", jobStatusFilter, jobBandFilter, debouncedJobSearch, jobPage],
    queryFn: async () => {
      const qs = new URLSearchParams({
        status: jobStatusFilter,
        experienceBand: jobBandFilter,
        q: debouncedJobSearch,
        page: String(jobPage),
        limit: "15",
      });
      const res = await apiRequest("GET", `/api/admin/career-ops/jobs?${qs.toString()}`);
      return res.json();
    },
    placeholderData: keepPreviousData,
    enabled: activeTab === "jobs",
  });

  const jobActionMutation = useMutation({
    mutationFn: async (payload: {
      ids?: string[];
      action: "pin" | "unpin" | "archive" | "restore" | "expire" | "archive_senior" | "archive_non_india";
    }) => {
      const res = await apiRequest("POST", "/api/admin/career-ops/jobs/action", payload);
      return res.json() as Promise<{ affected: number }>;
    },
    onSuccess: (res, vars) => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/career-ops/jobs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/career-ops/overview"] });
      queryClient.invalidateQueries({ queryKey: ["/api/career-ops/scanned-jobs"] });
      toast({
        title: "Catalog Updated",
        description: `${res.affected} job posting(s) updated (${vars.action.replace("_", " ")}).`,
      });
    },
    onError: (err: Error) => {
      toast({ title: "Catalog Update Failed", description: err.message, variant: "destructive" });
    },
  });

  const addCustomJobMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/career-ops/jobs/add-url", {
        url: customUrl.trim(),
        company: customCompany.trim() || undefined,
        title: customTitle.trim() || undefined,
        pin: true,
      });
      return res.json();
    },
    onSuccess: (created: any) => {
      setCustomUrl("");
      setCustomCompany("");
      setCustomTitle("");
      queryClient.invalidateQueries({ queryKey: ["/api/admin/career-ops/jobs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/career-ops/overview"] });
      queryClient.invalidateQueries({ queryKey: ["/api/career-ops/scanned-jobs"] });
      toast({
        title: "Campus Drive Added & Pinned",
        description: `${created.title} at ${created.company} is now live and pinned for students.`,
      });
    },
    onError: (err: Error) => {
      toast({ title: "Could Not Add Job URL", description: err.message, variant: "destructive" });
    },
  });

  const scanNowMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/career-ops/admin/scan-now", {
        maxBoards: 30,
        ignoreBackoff: true,
        wait: true,
      });
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/career-ops/overview"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/career-ops/jobs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/career-ops/scanned-jobs"] });
      const s = data?.summary;
      toast({
        title: "ATS Scan Complete",
        description: s
          ? `${s.boardsSucceeded}/${s.boardsAttempted} boards scanned, ${s.jobsUpserted} roles updated.`
          : "Background scan completed.",
      });
    },
    onError: (err: Error) => {
      toast({ title: "Scan Failed", description: err.message, variant: "destructive" });
    },
  });

  const saveConfigMutation = useMutation({
    mutationFn: async (opts: { resetBoardBackoff?: boolean }) => {
      const boardSlugs = slugsText
        .split(/[\s,]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      const res = await apiRequest("POST", "/api/admin/career-ops/scan-config", {
        boardSlugs,
        excludeSeniorOnScan: excludeSeniorDraft,
        excludeNonIndiaOnScan: excludeNonIndiaDraft,
        includeGlobalRemote: includeGlobalRemoteDraft,
        resetBoardBackoff: Boolean(opts.resetBoardBackoff),
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/career-ops/overview"] });
      toast({ title: "Scanner Configuration Saved", description: "Updated campus board slugs and filter policy." });
    },
    onError: (err: Error) => {
      toast({ title: "Save Config Failed", description: err.message, variant: "destructive" });
    },
  });

  const stats = overview?.catalogStats;
  const studentOv = overview?.studentOverview;

  const filteredStudentApps = (studentOv?.recentApplications || []).filter((app) => {
    if (!studentQuery.trim()) return true;
    const q = studentQuery.toLowerCase();
    return (
      app.studentName.toLowerCase().includes(q) ||
      (app.rollNumber || "").toLowerCase().includes(q) ||
      (app.department || "").toLowerCase().includes(q) ||
      app.company.toLowerCase().includes(q) ||
      app.jobTitle.toLowerCase().includes(q)
    );
  });

  return (
    <div className="max-w-[1440px] mx-auto space-y-6 pb-14">
      {/* Header */}
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 border border-primary/20 text-primary text-[10px] font-mono font-bold uppercase tracking-wider mb-2.5">
            <Sparkles className="w-3.5 h-3.5" />
            Admin Career-Ops Command Center{" "}
            {overview?.engineInfo ? `· v${overview.engineInfo.version} (${overview.engineInfo.upstreamCommit})` : ""}
          </div>
          <h1 className="font-heading text-3xl font-bold tracking-tight">Career-Ops Catalog &amp; Student Funnel</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Curate pre-scanned campus job postings, monitor ATS board scanners, push featured placement drives, and inspect student CV readiness.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {overview?.redisTelemetry && (
            <Badge
              variant="outline"
              className={cn(
                "rounded-xl px-3 py-1.5 text-[11px] font-mono",
                overview.redisTelemetry.connected
                  ? "border-emerald-500/40 text-emerald-700 dark:text-emerald-400 bg-emerald-500/5"
                  : "border-amber-500/40 text-amber-700 dark:text-amber-400 bg-amber-500/5",
              )}
            >
              Redis {overview.redisTelemetry.connected ? "Online" : overview.redisTelemetry.status}
              {overview.redisTelemetry.latencyMs != null ? ` · ${overview.redisTelemetry.latencyMs}ms` : ""}
              {overview.redisTelemetry.hitRatePct != null ? ` · ${overview.redisTelemetry.hitRatePct}% hit` : ""}
              {overview.redisTelemetry.usedMemoryMb != null ? ` · ${overview.redisTelemetry.usedMemoryMb}MB` : ""}
            </Badge>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => refetchOverview()}
            className="rounded-xl h-11 text-xs font-bold gap-1.5"
          >
            <RefreshCw className={cn("w-3.5 h-3.5", loadingOverview && "animate-spin")} />
            Refresh
          </Button>
          <AdminJobScanControls onScanCompleted={() => void refetchOverview()} />
          <Link href="/career-ops">
            <Button variant="secondary" size="sm" className="rounded-xl h-11 text-xs font-bold gap-1">
              Open Student View
              <ExternalLink className="w-3.5 h-3.5" />
            </Button>
          </Link>
        </div>
      </section>

      <AdminJobScanLiveBanner />

      {/* Top KPI Cards */}
      {loadingOverview ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Skeleton className="h-28 rounded-2xl" />
          <Skeleton className="h-28 rounded-2xl" />
          <Skeleton className="h-28 rounded-2xl" />
          <Skeleton className="h-28 rounded-2xl" />
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className="p-5 rounded-2xl glass-card space-y-1">
            <div className="flex items-center justify-between text-xs font-bold text-muted-foreground">
              <span>Active Cached Roles</span>
              <Briefcase className="w-4 h-4 text-primary" />
            </div>
            <p className="text-3xl font-black tabular-nums">{stats?.totalActive ?? 0}</p>
            <p className="text-[11px] text-muted-foreground tabular-nums">
              {stats?.byBand.fresher_entry ?? 0} Intern/Entry · {stats?.byBand.mid ?? 0} Mid · {stats?.byBand.senior ?? 0} Senior
            </p>
          </Card>

          <Card className="p-5 rounded-2xl glass-card space-y-1">
            <div className="flex items-center justify-between text-xs font-bold text-muted-foreground">
              <span>Student JD Evaluations</span>
              <Users className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            </div>
            <p className="text-3xl font-black tabular-nums">{studentOv?.totalApplications ?? 0}</p>
            <p className="text-[11px] text-muted-foreground tabular-nums">
              Across <strong>{studentOv?.uniqueStudents ?? 0}</strong> active students ({studentOv?.applyCount ?? 0} Apply verdicts)
            </p>
          </Card>

          <Card className="p-5 rounded-2xl glass-card space-y-1">
            <div className="flex items-center justify-between text-xs font-bold text-muted-foreground">
              <span>Tailored 1-Page CVs</span>
              <FileText className="w-4 h-4 text-amber-700 dark:text-amber-400" />
            </div>
            <p className="text-3xl font-black tabular-nums">{studentOv?.tailoredCvCount ?? 0}</p>
            <p className="text-[11px] text-muted-foreground tabular-nums">
              Avg Baseline {studentOv?.avgBaselineScore ?? 0}% → Tailored {studentOv?.avgTailoredScore ?? 0}%
            </p>
          </Card>

          <Card className="p-5 rounded-2xl glass-card space-y-1">
            <div className="flex items-center justify-between text-xs font-bold text-muted-foreground">
              <span>Catalog Health</span>
              <Activity className="w-4 h-4 text-primary" />
            </div>
            <p className="text-3xl font-black tabular-nums">{stats?.pinnedCount ?? 0} Pinned</p>
            <p className="text-[11px] text-muted-foreground tabular-nums">
              {stats?.totalHydrated ?? 0} hydrated · {stats?.totalArchived ?? 0} archived · {stats?.totalExpired ?? 0} expired
            </p>
          </Card>
        </div>
      )}

      {/* Section Switcher */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-muted/60 border border-border/60">
        {(
          [
            { id: "jobs", label: `Job Catalog & Curation (${stats?.totalActive ?? 0})`, icon: Briefcase },
            { id: "scanner", label: `Scanner & Board Health (${overview?.scanner?.boardHealth?.length ?? 0})`, icon: Activity },
            { id: "students", label: `Student Activity & Skill Gaps (${studentOv?.totalApplications ?? 0})`, icon: GraduationCap },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={cn(
                "px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors",
                activeTab === t.id
                  ? "bg-background text-foreground shadow-sm border border-border/60"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="w-3.5 h-3.5 text-primary" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: Job Catalog & Campus Curation */}
      {activeTab === "jobs" && (
        <div className="space-y-5">
          {/* Add Direct Campus Drive URL */}
          <Card className="p-5 rounded-2xl glass-card space-y-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <h2 className="text-sm font-black flex items-center gap-1.5">
                  <Plus className="w-4 h-4 text-primary" />
                  Add &amp; Pin Direct Campus Drive URL
                </h2>
                <p className="text-xs text-muted-foreground">
                  Paste an official company posting URL to hydrate and pin it at the top of every student&apos;s Career-Ops feed immediately.
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={jobActionMutation.isPending}
                  onClick={() => jobActionMutation.mutate({ action: "archive_non_india" })}
                  className="rounded-xl text-xs font-bold gap-1.5 border-rose-500/40 text-rose-700 dark:text-rose-400"
                >
                  <Archive className="w-3.5 h-3.5" />
                  Archive Out-of-India Roles
                </Button>
                {(stats?.byBand.senior ?? 0) > 0 && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={jobActionMutation.isPending}
                    onClick={() => jobActionMutation.mutate({ action: "archive_senior" })}
                    className="rounded-xl text-xs font-bold gap-1.5 border-amber-500/40 text-amber-700 dark:text-amber-400"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    Archive Unpinned Senior 5+ yr Roles ({stats?.byBand.senior})
                  </Button>
                )}
              </div>
            </div>

            <div className="grid md:grid-cols-12 gap-2.5 items-end">
              <div className="md:col-span-5 space-y-1">
                <Label htmlFor="admin-career-ops-job-posting-url" className="text-[11px] font-bold uppercase text-muted-foreground">Job Posting URL *</Label>
                <Input id="admin-career-ops-job-posting-url"
                  value={customUrl}
                  onChange={(e) => setCustomUrl(e.target.value)}
                  placeholder="https://boards.greenhouse.io/company/jobs/12345..."
                  className="rounded-xl bg-muted/30"
                />
              </div>
              <div className="md:col-span-3 space-y-1">
                <Label htmlFor="admin-career-ops-company-optional" className="text-[11px] font-bold uppercase text-muted-foreground">Company (Optional)</Label>
                <Input id="admin-career-ops-company-optional"
                  value={customCompany}
                  onChange={(e) => setCustomCompany(e.target.value)}
                  placeholder="e.g. Razorpay"
                  className="rounded-xl bg-muted/30"
                />
              </div>
              <div className="md:col-span-2 space-y-1">
                <Label htmlFor="admin-career-ops-role-title-optional" className="text-[11px] font-bold uppercase text-muted-foreground">Role Title (Optional)</Label>
                <Input id="admin-career-ops-role-title-optional"
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  placeholder="e.g. SDE Intern"
                  className="rounded-xl bg-muted/30"
                />
              </div>
              <div className="md:col-span-2">
                <Button
                  disabled={!customUrl.trim() || addCustomJobMutation.isPending}
                  onClick={() => addCustomJobMutation.mutate()}
                  className="w-full rounded-xl text-xs font-bold gap-1.5"
                >
                  {addCustomJobMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Pin className="w-3.5 h-3.5" />}
                  Add &amp; Pin
                </Button>
              </div>
            </div>
          </Card>

          {/* Filter & Table */}
          <Card className="p-5 rounded-2xl glass-card space-y-4">
            <div className="flex flex-col md:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2" />
                <Input aria-label="Search catalog by title, company, location, or ATS"
                  value={jobSearch}
                  onChange={(e) => setJobSearch(e.target.value)}
                  placeholder="Search catalog by title, company, location, or ATS..."
                  className="pl-9 rounded-xl bg-muted/30"
                />
              </div>
              <Select
                value={jobStatusFilter}
                onValueChange={(v: any) => {
                  setJobStatusFilter(v);
                  setJobPage(1);
                }}
              >
                <SelectTrigger aria-label="Filter by status" className="w-[175px] rounded-xl text-xs font-bold">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active" className="text-xs">Active ({stats?.totalActive ?? 0})</SelectItem>
                  <SelectItem value="pinned" className="text-xs">Pinned Drives ({stats?.pinnedCount ?? 0})</SelectItem>
                  <SelectItem value="senior" className="text-xs">Senior 5+ yrs ({stats?.byBand.senior ?? 0})</SelectItem>
                  <SelectItem value="archived" className="text-xs">Archived ({stats?.totalArchived ?? 0})</SelectItem>
                  <SelectItem value="expired" className="text-xs">Expired ({stats?.totalExpired ?? 0})</SelectItem>
                  <SelectItem value="all" className="text-xs">All Records</SelectItem>
                </SelectContent>
              </Select>
              <Select
                value={jobBandFilter}
                onValueChange={(v) => {
                  setJobBandFilter(v);
                  setJobPage(1);
                }}
              >
                <SelectTrigger aria-label="Filter by experience" className="w-[165px] rounded-xl text-xs font-bold">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all" className="text-xs">All Experience Bands</SelectItem>
                  <SelectItem value="fresher_entry" className="text-xs">Intern &amp; Entry</SelectItem>
                  <SelectItem value="intern" className="text-xs">Intern Only</SelectItem>
                  <SelectItem value="mid" className="text-xs">Mid-Level</SelectItem>
                  <SelectItem value="senior" className="text-xs">Senior</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {loadingJobs ? (
              <Skeleton className="h-64 rounded-2xl" />
            ) : !jobsData?.items?.length ? (
              <div className="py-12 text-center text-xs text-muted-foreground">No job postings match this filter.</div>
            ) : (
              <>
                <div className="rounded-xl border border-border/60 overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-xs">Role &amp; Company</TableHead>
                        <TableHead className="text-xs">Band / YOE</TableHead>
                        <TableHead className="text-xs">Status</TableHead>
                        <TableHead className="text-xs text-right">Curation Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {jobsData.items.map((job) => (
                        <TableRow key={job.id}>
                          <TableCell className="max-w-[380px]">
                            <div className="flex items-center gap-2 flex-wrap">
                              {job.isPinned && (
                                <Badge className="text-[10px] py-0 px-1.5 bg-primary/20 text-primary border border-primary/30">
                                  Pinned
                                </Badge>
                              )}
                              <span className="text-xs font-black text-primary">{job.company}</span>
                              <Badge variant="outline" className="text-[10px] font-mono py-0 px-1.5 uppercase">
                                {job.ats}
                              </Badge>
                            </div>
                            <p className="font-semibold text-xs text-foreground truncate mt-0.5">{job.title}</p>
                            {job.location && <p className="text-[11px] text-muted-foreground truncate">{job.location}</p>}
                          </TableCell>
                          <TableCell className="text-xs whitespace-nowrap">
                            <Badge variant="secondary" className="text-[10px] uppercase mr-1.5">
                              {job.experienceBand}
                            </Badge>
                            <span className="text-[11px] text-muted-foreground">{job.yearsDisplay || "—"}</span>
                          </TableCell>
                          <TableCell className="text-xs whitespace-nowrap">
                            <Badge
                              variant="outline"
                              className={cn(
                                "text-[10px] font-bold",
                                job.isArchived
                                  ? "border-slate-500/40 text-muted-foreground"
                                  : job.liveStatus === "active"
                                    ? "border-emerald-500/40 text-emerald-700 dark:text-emerald-400"
                                    : "border-rose-500/40 text-rose-700 dark:text-rose-400",
                              )}
                            >
                              {job.isArchived ? "Archived" : job.liveStatus}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={jobActionMutation.isPending}
                                onClick={() =>
                                  jobActionMutation.mutate({
                                    ids: [job.id],
                                    action: job.isPinned ? "unpin" : "pin",
                                  })
                                }
                                title={job.isPinned ? "Unpin" : "Pin Campus Drive"}
                                className="h-7 px-2 text-xs rounded-lg"
                              >
                                {job.isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5 text-primary" />}
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={jobActionMutation.isPending}
                                onClick={() =>
                                  jobActionMutation.mutate({
                                    ids: [job.id],
                                    action: job.isArchived ? "restore" : "archive",
                                  })
                                }
                                title={job.isArchived ? "Restore to feed" : "Archive (hide from students)"}
                                className="h-7 px-2 text-xs rounded-lg"
                              >
                                {job.isArchived ? <RotateCcw className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" /> : <Archive className="w-3.5 h-3.5" />}
                              </Button>
                              <Button size="sm" variant="ghost" asChild className="h-7 px-2 rounded-lg">
                                <a href={job.canonicalUrl} target="_blank" rel="noreferrer" title="Open ATS Link">
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                <div className="flex items-center justify-between text-xs pt-1">
                  <span className="text-muted-foreground tabular-nums">
                    Showing {(jobsData.page - 1) * jobsData.limit + 1}–{Math.min(jobsData.page * jobsData.limit, jobsData.total)} of {jobsData.total}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      aria-label="Previous page"
                      disabled={jobsData.page <= 1}
                      onClick={() => setJobPage((p) => Math.max(1, p - 1))}
                      className="h-8 rounded-xl text-xs font-bold"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </Button>
                    <span className="font-mono">
                      Page {jobsData.page} / {jobsData.totalPages}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      aria-label="Next page"
                      disabled={jobsData.page >= jobsData.totalPages}
                      onClick={() => setJobPage((p) => Math.min(jobsData.totalPages, p + 1))}
                      className="h-8 rounded-xl text-xs font-bold"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              </>
            )}
          </Card>
        </div>
      )}

      {/* TAB 2: Scanner Config & ATS Board Health */}
      {activeTab === "scanner" && (
        <div className="space-y-5">
          <Card className="p-6 rounded-2xl glass-card space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div>
                <h2 className="text-base font-black">Background Scanner Policy (PM2 Worker-0)</h2>
                <p className="text-xs text-muted-foreground">
                  Runs automatically every 4 hours with ETag caching and AIP-217 truncation protection across{" "}
                  {overview?.engineInfo.providerCount ?? 193} ATS adapters.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={saveConfigMutation.isPending}
                  onClick={() => saveConfigMutation.mutate({ resetBoardBackoff: true })}
                  className="rounded-xl text-xs font-bold"
                >
                  Reset Circuit Breakers
                </Button>
                <Button
                  size="sm"
                  disabled={saveConfigMutation.isPending}
                  onClick={() => saveConfigMutation.mutate({})}
                  className="rounded-xl text-xs font-bold"
                >
                  Save Scanner Config
                </Button>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="admin-career-ops-tracked-employer-board-slugs-comma-separ" className="text-xs font-bold">Tracked Employer Board Slugs (comma-separated)</Label>
              <Input id="admin-career-ops-tracked-employer-board-slugs-comma-separ"
                value={slugsText}
                onChange={(e) => setSlugsText(e.target.value)}
                placeholder="razorpay, postman, browserstack, hackerrank, bosch, stripe..."
                className="rounded-xl bg-muted/30 font-mono text-xs"
              />
            </div>

            <div className="space-y-2.5">
              <label className="flex items-center justify-between p-3.5 rounded-xl bg-muted/30 border border-border/50 cursor-pointer">
                <div>
                  <p className="text-xs font-bold">Restrict catalog strictly to India jobs (exclude US / EU / non-India roles)</p>
                  <p className="text-[11px] text-muted-foreground">
                    Filters all ATS boards using Career-Ops workplace geography rules so only India onsite, hybrid, and Remote-India opportunities appear.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={excludeNonIndiaDraft}
                  onChange={(e) => setExcludeNonIndiaDraft(e.target.checked)}
                  className="h-4 w-4 accent-primary rounded"
                />
              </label>

              <label className="flex items-center justify-between p-3.5 rounded-xl bg-muted/30 border border-border/50 cursor-pointer">
                <div>
                  <p className="text-xs font-bold">Also allow Worldwide / APAC Remote roles (without country restriction)</p>
                  <p className="text-[11px] text-muted-foreground">
                    Keep unchecked for strict India-only locations. Enable only if you also want globally remote roles (e.g. Remote, Global / Remote, APAC).
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={includeGlobalRemoteDraft}
                  onChange={(e) => setIncludeGlobalRemoteDraft(e.target.checked)}
                  className="h-4 w-4 accent-primary rounded"
                />
              </label>

              <label className="flex items-center justify-between p-3.5 rounded-xl bg-muted/30 border border-border/50 cursor-pointer">
                <div>
                  <p className="text-xs font-bold">Auto-exclude Senior (5+ yrs / Director / Staff) roles during scheduled scans</p>
                  <p className="text-[11px] text-muted-foreground">
                    Keeps the shared job cache focused strictly on Intern, Fresher, Entry, and Mid-Level engineering opportunities.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={excludeSeniorDraft}
                  onChange={(e) => setExcludeSeniorDraft(e.target.checked)}
                  className="h-4 w-4 accent-primary rounded"
                />
              </label>
            </div>
          </Card>

          <Card className="p-5 rounded-2xl glass-card space-y-3">
            <h3 className="text-sm font-black">Per-Board Health &amp; Circuit Breaker Status</h3>
            <div className="rounded-xl border border-border/60 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs">ATS Board</TableHead>
                    <TableHead className="text-xs">State</TableHead>
                    <TableHead className="text-xs">Cached Jobs</TableHead>
                    <TableHead className="text-xs">Truncation / Error</TableHead>
                    <TableHead className="text-xs">Last Synced</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(overview?.scanner.boardHealth || []).map((b) => (
                    <TableRow key={b.key}>
                      <TableCell className="text-xs">
                        <Badge variant="outline" className="text-[10px] uppercase font-mono mr-2">
                          {b.ats}
                        </Badge>
                        <a href={b.boardUrl} target="_blank" rel="noreferrer" className="hover:underline font-medium">
                          {b.boardUrl}
                        </a>
                      </TableCell>
                      <TableCell className="text-xs">
                        {b.inBackoff ? (
                          <Badge variant="outline" className="text-[10px] border-rose-500/40 text-rose-700 dark:text-rose-400 gap-1">
                            <AlertTriangle className="w-3 h-3" />
                            Backoff ({b.consecutiveFailures} fails)
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-[10px] border-emerald-500/40 text-emerald-700 dark:text-emerald-400 gap-1">
                            <CheckCircle2 className="w-3 h-3" />
                            Healthy
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-xs font-bold tabular-nums">{b.lastJobCount ?? 0}</TableCell>
                      <TableCell className="text-[11px] text-muted-foreground max-w-[260px] truncate">
                        {b.lastError || (b.truncatedReason ? `Partial (${b.truncatedReason})` : "Clean")}
                      </TableCell>
                      <TableCell className="text-[11px] text-muted-foreground whitespace-nowrap">
                        {b.lastSuccessAt ? new Date(b.lastSuccessAt).toLocaleString() : "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </Card>
        </div>
      )}

      {/* TAB 3: Student Readiness & Campus Skill Gaps */}
      {activeTab === "students" && (
        <div className="space-y-5">
          {studentOv && studentOv.topMissingSkills.length > 0 && (
            <Card className="p-5 rounded-2xl glass-card space-y-3">
              <h2 className="text-sm font-black flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-primary" />
                Top Campus-Wide Missing Skills Across Student JD Checks
              </h2>
              <div className="flex flex-wrap gap-2">
                {studentOv.topMissingSkills.map((s) => (
                  <Badge key={s.skill} variant="outline" className="text-xs px-3 py-1 border-amber-500/35 bg-amber-500/5">
                    {s.skill} <strong className="ml-1.5 text-amber-700 dark:text-amber-400 tabular-nums">({s.count})</strong>
                  </Badge>
                ))}
              </div>
            </Card>
          )}

          <Card className="p-5 rounded-2xl glass-card space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="text-sm font-black">Recent Student Career-Ops Evaluations</h2>
              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                <Input aria-label="Filter by student, roll no., company"
                  value={studentQuery}
                  onChange={(e) => setStudentQuery(e.target.value)}
                  placeholder="Filter by student, roll no., company..."
                  className="pl-9 rounded-xl bg-muted/30 text-xs"
                />
              </div>
            </div>

            <div className="rounded-xl border border-border/60 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs">Student</TableHead>
                    <TableHead className="text-xs">Target Role &amp; Company</TableHead>
                    <TableHead className="text-xs">Score (Before → After)</TableHead>
                    <TableHead className="text-xs">Decision</TableHead>
                    <TableHead className="text-xs">1-Page CV</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredStudentApps.map((app) => (
                    <TableRow key={app.id}>
                      <TableCell className="text-xs">
                        <p className="font-bold">{app.studentName}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {[app.rollNumber, app.department].filter(Boolean).join(" · ") || app.studentEmail}
                        </p>
                      </TableCell>
                      <TableCell className="text-xs">
                        <p className="font-bold text-primary">{app.company}</p>
                        <p className="text-muted-foreground truncate max-w-[260px]">{app.jobTitle}</p>
                      </TableCell>
                      <TableCell className="text-xs font-bold tabular-nums">
                        {Math.round(app.baselineMatchScore ?? 0)}%
                        {app.tailoredMatchScore !== null ? ` → ${Math.round(app.tailoredMatchScore)}%` : ""}
                        <span className="ml-1.5 text-[11px] font-normal text-muted-foreground">
                          ({(app.tailoredCareerOpsScore ?? app.careerOpsScore ?? 0).toFixed(1)}/5)
                        </span>
                      </TableCell>
                      <TableCell className="text-xs">
                        <Badge
                          variant="outline"
                          className={cn(
                            "text-[10px] font-bold",
                            app.decision === "Apply"
                              ? "border-emerald-500/40 text-emerald-700 dark:text-emerald-400"
                              : app.decision === "Consider"
                                ? "border-amber-500/40 text-amber-700 dark:text-amber-400"
                                : "border-rose-500/40 text-rose-700 dark:text-rose-400",
                          )}
                        >
                          {app.decision}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs">
                        {app.hasTailoredPdf ? (
                          <Badge className="text-[10px] bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30">
                            Ready
                          </Badge>
                        ) : (
                          <span className="text-[11px] text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
