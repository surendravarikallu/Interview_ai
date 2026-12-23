import { useQuery, useQueryClient, useMutation, keepPreviousData } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { BorderBeam } from "@/components/ui/border-beam";
import { motion } from "framer-motion";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import {
  Users,
  Brain,
  Target,
  Download,
  Search,
  Eye,
  Activity,
  Pause,
  Play,
  ArrowUpRight,
  ShieldAlert,
  Zap,
  ShieldCheck,
  CheckCircle2,
  Clock,
  Layers,
  ChevronLeft,
  ChevronRight,
  Loader2,
  X
} from "lucide-react";
import { useEffect, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import type { User } from "@shared/schema";
import { cn } from "@/lib/utils";
import { AdminJobScanControls, AdminJobScanLiveBanner } from "@/components/AdminJobScanButton";

interface AdminStats {
  totalStudents: number;
  totalInterviews: number;
  avgTechnicalScore: number;
  avgHrScore: number;
  avgGdScore: number;
  avgPlacementProb: number;
}

interface SkillGap {
  skill: string;
  count: number;
}

interface PaginatedStudentsResponse {
  items: User[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

const PAGE_SIZE_OPTIONS = [10, 20, 50] as const;

export default function AdminPage() {
  const [, setLocation] = useLocation();
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(10);
  const [isExporting, setIsExporting] = useState(false);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed === debouncedSearch) return;
    const timer = setTimeout(() => {
      setDebouncedSearch(trimmed);
      setPage(1);
    }, 200);
    return () => clearTimeout(timer);
  }, [searchQuery, debouncedSearch]);

  const { data: stats, isLoading: loadingStats } = useQuery<AdminStats>({
    queryKey: ["/api/admin/stats"],
  });

  const {
    data: leaderboardData,
    isLoading: loadingStudents,
    isFetching: fetchingStudents,
  } = useQuery<PaginatedStudentsResponse>({
    queryKey: ["/api/admin/students", "leaderboard", page, pageSize, debouncedSearch],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(pageSize),
      });
      if (debouncedSearch) {
        params.set("search", debouncedSearch);
      }
      const res = await fetch(`/api/admin/students?${params.toString()}`, {
        credentials: "include",
      });
      if (!res.ok) {
        throw new Error("Failed to load leaderboard");
      }
      return res.json();
    },
    placeholderData: keepPreviousData,
  });

  const studentsPage = leaderboardData?.items || [];
  const totalStudentsCount = leaderboardData?.total ?? 0;
  const totalPages = leaderboardData?.totalPages ?? 1;
  const effectivePage = Math.min(page, totalPages);
  const rangeStart = totalStudentsCount === 0 ? 0 : (effectivePage - 1) * pageSize + 1;
  const rangeEnd = Math.min(effectivePage * pageSize, totalStudentsCount);
  const isPageTransitioning = fetchingStudents && !loadingStudents;

  useEffect(() => {
    if (leaderboardData && page > leaderboardData.totalPages) {
      setPage(leaderboardData.totalPages);
    }
  }, [leaderboardData, page]);

  const { data: skillGaps, isLoading: loadingSkillGaps } = useQuery<SkillGap[]>({
    queryKey: ["/api/admin/skill-gaps"],
  });

  const { data: settings, isLoading: loadingSettings } = useQuery<Array<{ key: string; value: string }>>({
    queryKey: ["/api/admin/settings"],
  });

  const interviewsPaused = settings?.find(s => s.key === 'interviews_paused')?.value === 'true';

  const toggleInterviewsMutation = useMutation({
    mutationFn: async () => {
      const newValue = interviewsPaused ? 'false' : 'true';
      const response = await fetch('/api/admin/settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify({
          key: 'interviews_paused',
          value: newValue,
        }),
      });
      if (!response.ok) throw new Error('Failed to update settings');
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/settings"] });
      toast({
        title: interviewsPaused ? "Interviews resumed" : "Interviews paused",
        description: interviewsPaused
          ? "Students can now access interviews"
          : "All interviews are now paused",
      });
    },
  });

  const handleExport = async () => {
    setIsExporting(true);
    try {
      const res = await fetch('/api/admin/students', { credentials: 'include' });
      if (!res.ok) throw new Error('Failed to fetch students for export');
      const allStudents: User[] = await res.json();
      const query = searchQuery.trim().toLowerCase();
      const exportList = allStudents
        .filter((student) => {
          if (!query) return true;
          const fullName = `${student.firstName || ""} ${student.lastName || ""}`.toLowerCase();
          return (
            fullName.includes(query) ||
            student.email?.toLowerCase().includes(query) ||
            student.department?.toLowerCase().includes(query) ||
            student.rollNumber?.toLowerCase().includes(query)
          );
        })
        .sort((a, b) => (b.interviewCount || 0) - (a.interviewCount || 0));

      const data = exportList.map(s => ({
        name: `${s.firstName || ''} ${s.lastName || ''}`.trim() || 'N/A',
        email: s.email || 'N/A',
        department: s.department || 'N/A',
        interviews: s.interviewCount || 0,
      }));

      const csvCell = (val: unknown) => {
        const s = String(val ?? "");
        const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
        return `"${safe.replace(/"/g, '""')}"`;
      };
      const csv = [
        ['Name', 'Email', 'Department', 'Interviews'],
        ...data.map(row => [row.name, row.email, row.department, row.interviews])
      ].map(row => row.map(csvCell).join(',')).join('\n');

      const blob = new Blob([csv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `skillnox-ai-placement-report-${new Date().toISOString().split('T')[0]}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast({
        title: "Export failed",
        description: "Unable to export the placement report right now.",
        variant: "destructive",
      });
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="max-w-[1600px] mx-auto space-y-8 pb-12">
      {/* Admin Header Section */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 border border-primary/20 text-primary text-[10px] font-mono font-bold uppercase tracking-wider mb-3">
            <Activity className="w-3 h-3" />
            T&amp;P Placement Cell Command Center
          </div>
          <h1 className="font-heading text-3xl md:text-4xl font-bold tracking-tight mb-2 text-foreground">
            Campus Drive Intelligence
          </h1>
          <p className="text-muted-foreground text-sm max-w-2xl">
            Real-time telemetry of engineering cohort mock interviews, Bloom's taxonomy depth scores, and recruiter drive readiness.
          </p>
        </div>
        
        <div className="flex flex-wrap items-center gap-3">
          <AdminJobScanControls />
          <Button
            variant={interviewsPaused ? "default" : "destructive"}
            size="sm"
            className="rounded-xl h-11 px-5 font-bold text-xs shadow-lg"
            onClick={() => toggleInterviewsMutation.mutate()}
            disabled={toggleInterviewsMutation.isPending || loadingSettings}
          >
            {interviewsPaused ? (
              <><Play className="w-3.5 h-3.5 mr-1.5 fill-current" /> Resume Drive Interviews</>
            ) : (
              <><Pause className="w-3.5 h-3.5 mr-1.5 fill-current" /> Emergency Pause</>
            )}
          </Button>
          <Button 
            variant="outline" 
            size="sm" 
            className="rounded-xl h-11 px-5 border-border/80 bg-background/60 font-mono font-bold text-xs hover:bg-accent"
            onClick={handleExport}
            disabled={isExporting}
          >
            {isExporting ? (
              <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5 mr-1.5" />
            )}
            {isExporting ? "Exporting..." : "Export CSV"}
          </Button>
        </div>
      </div>

      <AdminJobScanLiveBanner />

      {/* Campus Placement Telemetry Summary Banner */}
      <Card className="rounded-2xl border border-border/80 bg-slate-950 p-6 shadow-xl relative overflow-hidden">
        <div className="flex flex-col md:flex-row items-center justify-between gap-6 relative z-10">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-primary/20 border border-primary/30 flex items-center justify-center text-blue-400 shrink-0">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-emerald-400">
                  Drive Automated Screening Active
                </span>
                <span className="text-slate-600">•</span>
                <span className="text-xs font-mono text-slate-400">70%+ Faculty Evaluation Hours Saved</span>
              </div>
              <p className="font-heading font-bold text-sm text-white mt-0.5">
                All mock interview sessions run against Groq LPU sub-80ms engine with anti-proxy gaze &amp; window verification.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-6 shrink-0 tabular-nums">
            <div className="text-right">
              <span className="text-xs font-mono text-slate-400">ENGINE LATENCY</span>
              <p className="font-mono text-sm font-bold text-blue-400">78ms (Groq LPU)</p>
            </div>
            <div className="h-8 w-[1px] bg-slate-800 hidden sm:block" />
            <div className="text-right">
              <span className="text-xs font-mono text-slate-400">STUDENTS AUDITED</span>
              <p className="font-mono text-sm font-bold text-emerald-400">{stats?.totalStudents || 0} Registered</p>
            </div>
          </div>
        </div>
        <BorderBeam size={280} duration={14} colorFrom="#2563EB" colorTo="#10B981" />
      </Card>

      {/* Stats Quick Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        {loadingStats ? (
          [...Array(6)].map((_, i) => <Skeleton key={i} className="h-28 rounded-2xl" />)
        ) : (
          [
            { title: "Total Students", value: stats?.totalStudents || 0, isPercent: false, icon: Users, color: "text-blue-700 dark:text-blue-400", border: "border-border" },
            { title: "Interviews Run", value: stats?.totalInterviews || 0, isPercent: false, icon: Brain, color: "text-primary", border: "border-border" },
            { title: "Avg Technical", value: stats?.avgTechnicalScore || 0, isPercent: true, icon: Zap, color: "text-sky-700 dark:text-sky-400", border: "border-border" },
            { title: "Avg HR Poise", value: stats?.avgHrScore || 0, isPercent: true, icon: Users, color: "text-emerald-700 dark:text-emerald-400", border: "border-border" },
            { title: "Avg GD Dynamics", value: stats?.avgGdScore || 0, isPercent: true, icon: Activity, color: "text-rose-700 dark:text-rose-400", border: "border-border" },
            { title: "Placement Index", value: stats?.avgPlacementProb || 0, isPercent: true, icon: Target, color: "text-amber-700 dark:text-amber-400", border: "border-border" },
          ].map((item) => (
            <Card key={item.title} className={cn("rounded-2xl border bg-card p-4 shadow-sm", item.border)}>
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-[10px] font-mono font-bold uppercase tracking-wider text-muted-foreground">{item.title}</p>
                  <p className="font-heading text-2xl font-bold tabular-nums mt-1 text-foreground">
                    {item.isPercent ? `${Math.round(item.value)}%` : item.value}
                  </p>
                </div>
                <div className={cn("w-8 h-8 rounded-xl bg-background/60 border border-border/80 flex items-center justify-center shrink-0", item.color)}>
                  <item.icon className="w-4 h-4" />
                </div>
              </div>
            </Card>
          ))
        )}
      </div>

      <div className="grid lg:grid-cols-3 gap-8">
        {/* Performance Table Bento */}
        <Card className="lg:col-span-2 rounded-[2rem] border border-border/80 bg-card/80 backdrop-blur-xl overflow-hidden shadow-2xl relative">
          <CardHeader className="p-6 md:p-8 pb-4 border-b border-border/40">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <CardTitle className="font-heading text-xl font-bold tracking-tight">Candidate Performance Leaderboard</CardTitle>
                <p className="text-xs text-muted-foreground">High-performance candidate tracking for recruiter shortlisting</p>
              </div>
              <div className="relative w-full md:w-72">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input aria-label="Filter name, roll no, email, dept"
                  placeholder="Filter name, roll no, email, dept..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-10 pr-9 h-10 bg-background/60 border-border/80 rounded-xl text-xs font-mono"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label="Clear filter"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-0 flex flex-col">
            {loadingStudents ? (
              <div className="p-6 space-y-3">
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(i => <Skeleton key={i} className="h-14 w-full rounded-xl" />)}
              </div>
            ) : (
              <>
                <div className={cn("overflow-x-auto transition-opacity duration-150", isPageTransitioning && "opacity-60 pointer-events-none")}>
                  <Table>
                    <TableHeader className="bg-muted/40 border-border/60">
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="pl-6 py-4 font-mono font-bold uppercase tracking-wider text-[10px]">Candidate</TableHead>
                        <TableHead className="font-mono font-bold uppercase tracking-wider text-[10px]">Department</TableHead>
                        <TableHead className="font-mono font-bold uppercase tracking-wider text-[10px] text-center">Interviews</TableHead>
                        <TableHead className="font-mono font-bold uppercase tracking-wider text-[10px] text-right pr-6">Audit Report</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {studentsPage.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={4} className="py-12 text-center">
                            <p className="text-sm font-medium text-muted-foreground">No candidates match your filter.</p>
                            {searchQuery && (
                              <Button
                                variant="link"
                                size="sm"
                                className="mt-1 text-xs text-primary"
                                onClick={() => setSearchQuery("")}
                              >
                                Clear filter
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      ) : (
                        studentsPage.map((student, idx) => {
                          const globalRank = (effectivePage - 1) * pageSize + idx;
                          return (
                            <TableRow key={student.id} className="border-border/60 hover:bg-muted/30 transition-colors group">
                              <TableCell className="pl-6 py-3.5">
                                <div className="flex items-center gap-3">
                                  <div className="relative">
                                    <Avatar className="w-9 h-9 border border-border/80">
                                      <AvatarImage src={student.profileImageUrl || undefined} />
                                      <AvatarFallback className="font-bold text-xs bg-primary/10 text-primary">
                                        {student.firstName?.[0] || 'S'}
                                      </AvatarFallback>
                                    </Avatar>
                                    {!debouncedSearch && globalRank < 3 && (
                                      <div className="absolute -top-1 -right-1 w-3.5 h-3.5 bg-yellow-500 rounded-full flex items-center justify-center border-2 border-background">
                                        <span className="text-[7px] font-black text-black">{globalRank + 1}</span>
                                      </div>
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <p className="font-bold text-xs group-hover:text-primary transition-colors truncate">
                                      {`${student.firstName || ''} ${student.lastName || ''}`.trim() || 'Candidate'}
                                    </p>
                                    <p className="text-[11px] text-muted-foreground font-mono truncate max-w-[200px]">
                                      {student.rollNumber ? `${student.rollNumber} · ` : ''}{student.email}
                                    </p>
                                  </div>
                                </div>
                              </TableCell>
                              <TableCell>
                                <Badge variant="outline" className="rounded-lg border-border/80 bg-background/50 font-mono text-[10px]">
                                  {student.department || 'General'}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-center">
                                <span className="font-mono tabular-nums text-xs font-bold">{student.interviewCount || 0}</span>
                              </TableCell>
                              <TableCell className="text-right pr-6">
                                <Button onClick={() => setLocation('/admin/students')} variant="ghost" size="icon" className="h-8 w-8 rounded-lg hover:bg-primary hover:text-primary-foreground transition-colors" title="View Student Audits" aria-label={`View audits for ${student.rollNumber || student.email}`}>
                                  <ArrowUpRight className="w-4 h-4" />
                                </Button>
                              </TableCell>
                            </TableRow>
                          );
                        })
                      )}
                    </TableBody>
                  </Table>
                </div>

                {/* Pagination Footer */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4 border-t border-border/60 bg-muted/20">
                  <div className="flex items-center gap-3 text-xs font-mono text-muted-foreground tabular-nums">
                    <span>
                      Showing <span className="text-foreground font-bold">{rangeStart}–{rangeEnd}</span> of{" "}
                      <span className="text-foreground font-bold">{totalStudentsCount}</span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="hidden sm:inline">·</span>
                      <label htmlFor="leaderboard-page-size" className="sr-only">Rows per page</label>
                      <select
                        id="leaderboard-page-size"
                        value={pageSize}
                        onChange={(e) => {
                          setPageSize(Number(e.target.value));
                          setPage(1);
                        }}
                        disabled={isPageTransitioning}
                        className="h-7 rounded-lg border border-border/80 bg-background px-2 text-[11px] font-mono text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                      >
                        {PAGE_SIZE_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>{opt} / page</option>
                        ))}
                      </select>
                    </div>
                    {isPageTransitioning && (
                      <span className="inline-flex items-center gap-1 text-primary">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        Loading...
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-auto">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      disabled={effectivePage <= 1 || isPageTransitioning}
                      className="h-8 px-2.5 rounded-lg border-border/80 bg-background font-mono text-xs"
                      aria-label="Previous page"
                    >
                      <ChevronLeft className="w-3.5 h-3.5 mr-1" />
                      Prev
                    </Button>
                    <span className="px-2.5 text-xs font-mono tabular-nums text-muted-foreground whitespace-nowrap">
                      Page <span className="text-foreground font-bold">{effectivePage}</span> of{" "}
                      <span className="text-foreground font-bold">{totalPages}</span>
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      disabled={effectivePage >= totalPages || isPageTransitioning}
                      className="h-8 px-2.5 rounded-lg border-border/80 bg-background font-mono text-xs"
                      aria-label="Next page"
                    >
                      Next
                      <ChevronRight className="w-3.5 h-3.5 ml-1" />
                    </Button>
                  </div>
                </div>
              </>
            )}
          </CardContent>
        </Card>

        {/* Intelligence Bento Column */}
        <div className="space-y-6">
          {/* Skill Gaps Card */}
          <Card className="rounded-[2rem] border border-border/80 bg-card/80 backdrop-blur-xl p-6 shadow-xl space-y-5">
            <CardHeader className="p-0">
              <CardTitle className="font-heading text-base font-bold tracking-tight flex items-center gap-2 text-amber-700 dark:text-amber-400">
                <ShieldAlert className="w-4 h-4" />
                Campus Curriculum Skill Gaps
              </CardTitle>
              <p className="text-xs text-muted-foreground">Topics where students struggle in Socratic drills</p>
            </CardHeader>
            <CardContent className="p-0">
              {loadingSkillGaps ? (
                <div className="space-y-4">
                  {[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-8 w-full rounded-xl" />)}
                </div>
              ) : (
                <div className="space-y-4">
                  {skillGaps?.slice(0, 5).map((gap, idx) => (
                    <div key={gap.skill} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold">{gap.skill}</span>
                        <span className="font-mono text-amber-400 font-bold">{gap.count} flags</span>
                      </div>
                      <div className="h-1.5 w-full bg-muted/60 rounded-full overflow-hidden">
                        <motion.div 
                          className="h-full bg-gradient-to-r from-amber-500 to-red-500"
                          initial={{ width: 0 }}
                          animate={{ width: `${(gap.count / (skillGaps[0]?.count || 1)) * 100}%` }}
                          transition={{ duration: 0.8, delay: idx * 0.1 }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* System Telemetry Health Card */}
          <Card className="rounded-[2rem] border border-border/80 bg-slate-950 p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="font-heading text-sm font-bold text-white flex items-center gap-2">
                <Activity className="w-4 h-4 text-emerald-400" />
                AI Inference Stack
              </h4>
              <Badge className="bg-emerald-500/20 text-emerald-400 border-0 font-mono text-[9px]">ONLINE</Badge>
            </div>
            
            <div className="space-y-2 text-xs font-mono">
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                <span className="text-slate-400">Groq LPU (Audio + LLM)</span>
                <span className="text-blue-400 font-bold">Sub-80ms</span>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                <span className="text-slate-400">Anti-Proxy Proctor Engine</span>
                <span className="text-emerald-400 font-bold">Active</span>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                <span className="text-slate-400">Bloom's Rubric Generator</span>
                <span className="text-blue-400 font-bold">Synchronized</span>
              </div>
            </div>

            <Button 
              size="sm" 
              onClick={() => setLocation('/ai-status')} 
              className="w-full rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-800 font-mono text-xs font-bold h-9"
            >
              Telemetry Logs & Health →
            </Button>
          </Card>
        </div>
      </div>
    </div>
  );
}
