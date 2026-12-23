import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import {
  Radar,
  ChevronDown,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type UnifiedAdminScanMode = "quick_refresh" | "discover_new" | "full_deep";

export interface UnifiedAdminScanState {
  scanId: string;
  mode: UnifiedAdminScanMode;
  stage:
    | "queued"
    | "curated_boards"
    | "scan_cli"
    | "discover_ats"
    | "ingesting"
    | "warming_cache"
    | "completed"
    | "error";
  pct: number;
  message: string;
  startedAt: string;
  finishedAt?: string;
  elapsedMs?: number;
  cliScannedBoards: number;
  cliFoundJobs: number;
  newJobsIngested: number;
  expiredSwept: number;
  nonIndiaArchived: number;
  recentFindings: Array<{ company: string; title: string; location: string; url: string }>;
  error?: string;
}

interface ScanStatusResponse {
  active: UnifiedAdminScanState | null;
  lastCompleted: UnifiedAdminScanState | null;
  requested: UnifiedAdminScanState | null;
}

const STAGE_LABELS: Record<UnifiedAdminScanState["stage"], string> = {
  queued: "Queued",
  curated_boards: "Curated ATS Sync",
  scan_cli: "Running scan.mjs",
  discover_ats: "Searching New Postings",
  ingesting: "India & Dedup Gate",
  warming_cache: "Warming Redis Cache",
  completed: "Completed",
  error: "Failed",
};

export function AdminJobScanControls({
  onScanCompleted,
  className,
}: {
  onScanCompleted?: () => void;
  className?: string;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [trackedScanId, setTrackedScanId] = useState<string | null>(null);
  const completedToastRef = useRef<string | null>(null);
  const onScanCompletedRef = useRef(onScanCompleted);
  useEffect(() => {
    onScanCompletedRef.current = onScanCompleted;
  }, [onScanCompleted]);

  const { data: statusData } = useQuery<ScanStatusResponse>({
    queryKey: ["/api/admin/career-ops/scan-jobs/status", "latest"],
    queryFn: async () => {
      const qs = trackedScanId ? `?scanId=${encodeURIComponent(trackedScanId)}` : "";
      const res = await fetch(`/api/admin/career-ops/scan-jobs/status${qs}`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to read scan status");
      return res.json();
    },
    refetchInterval: (query) => {
      const d = query.state.data;
      const cur = d?.active || d?.requested;
      if (cur && cur.stage !== "completed" && cur.stage !== "error") {
        return 1500;
      }
      return false;
    },
  });

  const activeScan = statusData?.active;
  const currentScan = activeScan || statusData?.requested || null;
  const isScanning = Boolean(
    currentScan && currentScan.stage !== "completed" && currentScan.stage !== "error",
  );

  useEffect(() => {
    if (activeScan?.scanId && activeScan.scanId !== trackedScanId) {
      setTrackedScanId(activeScan.scanId);
    }
  }, [activeScan?.scanId, trackedScanId]);

  useEffect(() => {
    if (!currentScan) return;
    if (currentScan.stage === "completed" && completedToastRef.current !== currentScan.scanId) {
      completedToastRef.current = currentScan.scanId;
      queryClient.invalidateQueries({ queryKey: ["/api/admin/career-ops/overview"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/career-ops/jobs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/career-ops/scanned-jobs"] });
      toast({
        title: "Career-Ops Job Scan Complete",
        description: `${currentScan.newJobsIngested} roles refreshed/added · ${currentScan.expiredSwept} expired · ${currentScan.nonIndiaArchived} archived.`,
      });
      onScanCompletedRef.current?.();
    } else if (currentScan.stage === "error" && completedToastRef.current !== currentScan.scanId) {
      completedToastRef.current = currentScan.scanId;
      toast({
        title: "Job Scan Error",
        description: currentScan.error || "Scan failed.",
        variant: "destructive",
      });
    }
  }, [currentScan, queryClient, toast]);

  const startScanMutation = useMutation({
    mutationFn: async (opts: { mode: UnifiedAdminScanMode; sinceDays: number; verifyLiveness?: boolean }) => {
      const res = await apiRequest("POST", "/api/admin/career-ops/scan-jobs", opts);
      return res.json() as Promise<{ scan: UnifiedAdminScanState; alreadyRunning: boolean }>;
    },
    onSuccess: (res) => {
      if (res?.scan?.scanId) {
        setTrackedScanId(res.scan.scanId);
      }
      queryClient.invalidateQueries({ queryKey: ["/api/admin/career-ops/scan-jobs/status"] });
      toast({
        title: res.alreadyRunning ? "Job Scan Already Running" : "Started scan.mjs Job Discovery",
        description: res.scan?.message || "Searching newly posted jobs and refreshing boards...",
      });
    },
    onError: (err: Error) => {
      toast({ title: "Could Not Start Job Scan", description: err.message, variant: "destructive" });
    },
  });

  return (
    <div className={cn("inline-flex items-center", className)}>
      <div className="inline-flex items-center rounded-xl shadow-lg overflow-hidden border border-primary/40 bg-primary">
        <Button
          size="sm"
          disabled={isScanning || startScanMutation.isPending}
          onClick={() => startScanMutation.mutate({ mode: "discover_new", sinceDays: 3, verifyLiveness: false })}
          className="rounded-none h-11 px-4 font-bold text-xs gap-1.5 border-0 shadow-none"
          title="Runs scan.mjs & ATS discovery for newly posted India roles and refreshes existing boards"
        >
          {isScanning || startScanMutation.isPending ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Radar className="w-3.5 h-3.5" />
          )}
          {isScanning ? `Scanning (${currentScan?.pct ?? 0}%)` : "Scan & Refresh Jobs"}
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="sm"
              disabled={isScanning || startScanMutation.isPending}
              className="rounded-none h-11 px-2.5 border-l border-primary-foreground/20 shadow-none"
              aria-label="Choose scan mode"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuItem
              onClick={() => startScanMutation.mutate({ mode: "quick_refresh", sinceDays: 2 })}
              className="gap-2 py-2.5 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
              <div>
                <div className="text-xs font-bold">Quick Board Refresh (scan.mjs)</div>
                <div className="text-[11px] text-muted-foreground">Refresh curated boards &amp; sweep closed jobs</div>
              </div>
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => startScanMutation.mutate({ mode: "discover_new", sinceDays: 3 })}
              className="gap-2 py-2.5 cursor-pointer"
            >
              <Search className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <div>
                <div className="text-xs font-bold">Search New Posted (Last 3d)</div>
                <div className="text-[11px] text-muted-foreground">scan.mjs + scan-ats-full.mjs public ATS discovery</div>
              </div>
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => startScanMutation.mutate({ mode: "full_deep", sinceDays: 7, verifyLiveness: true })}
              className="gap-2 py-2.5 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
              <div>
                <div className="text-xs font-bold">Deep Discovery + Liveness Verify</div>
                <div className="text-[11px] text-muted-foreground">Last 7d sweep with --verify portal checking</div>
              </div>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

export function AdminJobScanLiveBanner() {
  const { data } = useQuery<ScanStatusResponse>({
    queryKey: ["/api/admin/career-ops/scan-jobs/status", "latest"],
    queryFn: async () => {
      const res = await fetch("/api/admin/career-ops/scan-jobs/status", { credentials: "include" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    refetchInterval: (query) => {
      const d = query.state.data;
      const cur = d?.active;
      return cur && cur.stage !== "completed" && cur.stage !== "error" ? 1500 : false;
    },
  });

  const scan = data?.active || data?.lastCompleted;
  if (!scan) return null;

  const isActive = scan.stage !== "completed" && scan.stage !== "error";
  if (!isActive && Date.now() - Date.parse(scan.finishedAt || scan.startedAt) > 10 * 60 * 1000) {
    return null;
  }

  return (
    <div
      className={cn(
        "rounded-2xl border p-4 transition-all",
        isActive
          ? "border-primary/40 bg-primary/5"
          : scan.stage === "error"
            ? "border-destructive/40 bg-destructive/5"
            : "border-emerald-500/30 bg-emerald-500/5",
      )}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          {isActive ? (
            <Loader2 className="w-4 h-4 animate-spin text-primary shrink-0" />
          ) : scan.stage === "error" ? (
            <AlertTriangle className="w-4 h-4 text-destructive shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
          )}
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold">{STAGE_LABELS[scan.stage]}</span>
              <Badge variant="outline" className="text-[10px] font-mono">
                {scan.mode} · {scan.pct}%
              </Badge>
              {scan.elapsedMs != null && (
                <span className="text-[11px] font-mono text-muted-foreground">
                  {(scan.elapsedMs / 1000).toFixed(1)}s
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">{scan.message}</p>
          </div>
        </div>

        <div className="flex items-center gap-3 text-[11px] font-mono shrink-0">
          <span className="text-emerald-700 dark:text-emerald-400 font-bold">+{scan.newJobsIngested} roles</span>
          <span className="text-amber-700 dark:text-amber-400">{scan.expiredSwept} expired</span>
          <span className="text-muted-foreground">{scan.cliFoundJobs} CLI hits</span>
        </div>
      </div>

      {isActive && (
        <div className="w-full h-1.5 rounded-full bg-muted overflow-hidden mt-3">
          <div
            className="h-full bg-primary transition-all duration-500"
            style={{ width: `${Math.max(5, Math.min(100, scan.pct))}%` }}
          />
        </div>
      )}
    </div>
  );
}
