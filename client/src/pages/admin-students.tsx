import { useState, useMemo } from "react";
import { useLocation } from "wouter";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { pressable } from "@/lib/pressable";
import {
  Users,
  Upload,
  Search,
  Download,
  Pencil,
  Trash2,
  Brain,
  FileText,
  Mail,
  Eye,
  Send,
  ExternalLink,
  Folder,
  FolderOpen,
  ChevronDown,
  ChevronRight,
  PlayCircle,
  CheckCircle2,
  Clock,
  Radio,
  X,
} from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { User } from "@shared/schema";

export default function AdminStudentsPage() {
  const [, setLocation] = useLocation();
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState<"view" | "import">("view");
  const [selectedYear, setSelectedYear] = useState<string>("All");
  const [selectedBranch, setSelectedBranch] = useState<string>("All");
  const [statusFilter, setStatusFilter] = useState<"all" | "in_progress" | "completed" | "pending" | "not_scheduled">("all");
  const [openYearFolders, setOpenYearFolders] = useState<Record<string, boolean>>({});
  const [openFolders, setOpenFolders] = useState<Record<string, boolean>>({});
  const [importFile, setImportFile] = useState<File | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({
    firstName: "",
    lastName: "",
    email: "",
    rollNumber: "",
    branch: "",
    year: "",
    password: "",
    slotDate: "",
    slotStartTime: "",
    slotEndTime: "",
    slotStatus: "scheduled",
  });
  const [studentToDelete, setStudentToDelete] = useState<User | null>(null);
  const { toast } = useToast();
  const queryClient = useQueryClient();


  const [selectedStudentForReports, setSelectedStudentForReports] = useState<User | null>(null);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);

  const { data: studentReportsData, isLoading: loadingStudentReports } = useQuery<{ student: User; interviews: any[] }>({
    queryKey: ["/api/admin/students", selectedStudentForReports?.id, "interviews"],
    enabled: !!selectedStudentForReports?.id && isReportModalOpen,
  });

  const sendEmailMutation = useMutation({
    mutationFn: async ({ interviewId, recipientEmail }: { interviewId: string; recipientEmail?: string }) => {
      const res = await fetch("/api/admin/send-report-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ interviewId, recipientEmail }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.message || "Failed to send email");
      }
      return res.json();
    },
    onSuccess: (data) => {
      toast({
        title: "Email Report Sent 🚀",
        description: data.message || "Report delivered via Brevo (Kitaghire).",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Email Failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const { data: students, isLoading: loadingStudents } = useQuery<User[]>({
    queryKey: ["/api/admin/students"],
    refetchInterval: activeTab === "view" && !isEditDialogOpen ? 15000 : false,
  });

  const toggleYearFolder = (yearKey: string) => {
    setOpenYearFolders((prev) => ({
      ...prev,
      [yearKey]: !prev[yearKey],
    }));
  };

  const toggleFolder = (folderKey: string) => {
    setOpenFolders((prev) => ({
      ...prev,
      [folderKey]: !prev[folderKey],
    }));
  };

  // Live Statistics Counters across all students
  const { totalCount, inProgressCount, completedCount, pendingCount } = useMemo(() => {
    const list = students || [];
    let inProgress = 0;
    let completed = 0;
    let pending = 0;
    for (const s of list as any[]) {
      if (s.activeInterviewStatus === "in_progress") inProgress++;
      else if (s.activeInterviewStatus === "completed") completed++;
      else if (s.activeInterviewStatus === "pending") pending++;
    }
    return { totalCount: list.length, inProgressCount: inProgress, completedCount: completed, pendingCount: pending };
  }, [students]);

  const getYearMeta = (year?: number | null) => {
    if (year === 3) return { key: "3", label: "3rd Year", order: 1 };
    if (year === 4) return { key: "4", label: "4th Year", order: 2 };
    if (year && year > 0) {
      const suffix = year === 1 ? "st" : year === 2 ? "nd" : "th";
      return { key: String(year), label: `${year}${suffix} Year`, order: year };
    }
    return { key: "unassigned", label: "Other / Unassigned Year", order: 99 };
  };

  const hasActiveSearch = searchQuery.trim().length > 0;

  const yearOptions = useMemo(() => {
    const map = new Map<string, { key: string; label: string; order: number }>();
    for (const s of students || []) {
      const meta = getYearMeta(s.year);
      if (!map.has(meta.key)) map.set(meta.key, meta);
    }
    return [
      { key: "All", label: "All Years", order: 0 },
      ...Array.from(map.values()).sort((a, b) => a.order - b.order),
    ];
  }, [students]);

  const branchOptions = useMemo(() => {
    const scoped = (students || []).filter((s) =>
      selectedYear === "All" ? true : getYearMeta(s.year).key === selectedYear
    );
    return [
      "All",
      ...Array.from(new Set(scoped.map((s) => s.department || "Unassigned"))).sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
      ),
    ];
  }, [students, selectedYear]);

  const filteredStudents = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return (
      students?.filter((student: any) => {
        if (selectedYear !== "All" && getYearMeta(student.year).key !== selectedYear) {
          return false;
        }
        const branchName = student.department || "Unassigned";
        if (selectedBranch !== "All" && branchName !== selectedBranch) {
          return false;
        }
        const fullName = `${student.firstName || ""} ${student.lastName || ""}`.toLowerCase();
        const matchesQuery =
          !query ||
          fullName.includes(query) ||
          student.rollNumber?.toLowerCase().includes(query) ||
          student.email?.toLowerCase().includes(query) ||
          branchName.toLowerCase().includes(query);

        if (!matchesQuery) return false;
        if (statusFilter === "all") return true;
        return student.activeInterviewStatus === statusFilter;
      }) || []
    );
  }, [students, searchQuery, selectedYear, selectedBranch, statusFilter]);

  const groupedByYearAndBranch = useMemo(() => {
    const yearMap = new Map<
      string,
      { key: string; label: string; order: number; branches: Map<string, User[]> }
    >();

    for (const student of filteredStudents) {
      const ym = getYearMeta(student.year);
      if (!yearMap.has(ym.key)) {
        yearMap.set(ym.key, { ...ym, branches: new Map<string, User[]>() });
      }
      const branch = student.department || "Unassigned";
      const yr = yearMap.get(ym.key)!;
      if (!yr.branches.has(branch)) yr.branches.set(branch, []);
      yr.branches.get(branch)!.push(student);
    }

    return Array.from(yearMap.values())
      .sort((a, b) => a.order - b.order)
      .map((yr) => {
        const branches = Array.from(yr.branches.entries())
          .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }))
          .map(([branch, group]) => ({
            branch,
            folderKey: `${yr.key}::${branch}`,
            students: [...group].sort((a, b) => {
              const rollA = (a.rollNumber || "").toLowerCase();
              const rollB = (b.rollNumber || "").toLowerCase();
              if (rollA && rollB && rollA !== rollB) {
                return rollA.localeCompare(rollB, undefined, { numeric: true, sensitivity: "base" });
              }
              const nameA = `${a.firstName || ""} ${a.lastName || ""}`.trim();
              const nameB = `${b.firstName || ""} ${b.lastName || ""}`.trim();
              return nameA.localeCompare(nameB);
            }),
          }));
        const allYearStudents = branches.flatMap((b) => b.students);
        return {
          key: yr.key,
          label: yr.label,
          branches,
          totalStudents: allYearStudents.length,
          liveCount: allYearStudents.filter((s: any) => s.activeInterviewStatus === "in_progress").length,
          completedCount: allYearStudents.filter((s: any) => s.activeInterviewStatus === "completed").length,
          pendingCount: allYearStudents.filter((s: any) => s.activeInterviewStatus === "pending").length,
        };
      });
  }, [filteredStudents]);

  const handleDownloadTemplate = () => {
    const header = "Name,Roll Number,Branch,Password\n";
    const example = "John Doe,23MCA001,MCA,23MCA001\nJane Smith,23ECE015,ECE,Ece@2024\n";
    const blob = new Blob([header + example], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "skillnox-students-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = async () => {
    if (!importFile) return;
    setIsImporting(true);
    try {
      const formData = new FormData();
      formData.append("file", importFile);

      const response = await fetch("/api/admin/students/import", {
        method: "POST",
        body: formData,
        credentials: "include",
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.message || "Failed to import students");
      }

      toast({
        title: "Students imported",
        description: `Created: ${data.created}, Updated: ${data.updated}, Skipped: ${data.skipped}`,
      });
      await queryClient.invalidateQueries({ queryKey: ["/api/admin/students"] });
    } catch (error: any) {
      toast({
        title: "Import failed",
        description: error.message || "Could not import students",
        variant: "destructive",
      });
    } finally {
      setIsImporting(false);
    }
  };

  const openEditDialog = (student: User) => {
    setEditingStudentId(student.id);
    setEditForm({
      firstName: student.firstName || "",
      lastName: student.lastName || "",
      email: student.email || "",
      rollNumber: student.rollNumber || "",
      branch: student.department || "",
      year: student.year ? String(student.year) : "",
      password: "",
      slotDate: (() => {
        const raw = String((student as any).slotDate || "").trim();
        const dmy = raw.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
        return dmy ? `${dmy[3]}-${dmy[2]}-${dmy[1]}` : raw;
      })(),
      slotStartTime: (() => {
        const raw = String((student as any).slotStartTime || "").trim();
        const ampm = raw.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
        if (ampm) {
          let h = Number(ampm[1]);
          if (ampm[3].toUpperCase() === "PM" && h < 12) h += 12;
          if (ampm[3].toUpperCase() === "AM" && h === 12) h = 0;
          return `${String(h).padStart(2, "0")}:${ampm[2]}`;
        }
        return raw;
      })(),
      slotEndTime: (() => {
        const raw = String((student as any).slotEndTime || "").trim();
        const ampm = raw.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
        if (ampm) {
          let h = Number(ampm[1]);
          if (ampm[3].toUpperCase() === "PM" && h < 12) h += 12;
          if (ampm[3].toUpperCase() === "AM" && h === 12) h = 0;
          return `${String(h).padStart(2, "0")}:${ampm[2]}`;
        }
        return raw;
      })(),
      slotStatus: (student as any).slotStatus || "scheduled",
    });
    setIsEditDialogOpen(true);
  };

  const handleEditFormChange = (field: keyof typeof editForm, value: string) => {
    setEditForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleUpdateStudent = async () => {
    if (!editingStudentId) return;
    try {
      const payload: Record<string, any> = {
        firstName: editForm.firstName.trim(),
        lastName: editForm.lastName.trim(),
        email: editForm.email.trim(),
        rollNumber: editForm.rollNumber.trim(),
        department: editForm.branch.trim(),
        slotDate: editForm.slotDate,
        slotStartTime: editForm.slotStartTime,
        slotEndTime: editForm.slotEndTime,
        slotStatus: editForm.slotStatus,
      };
      if (editForm.year) {
        payload.year = Number(editForm.year);
      }
      if (editForm.password.trim()) {
        payload.password = editForm.password.trim();
      }

      const response = await fetch(`/api/admin/students/${editingStudentId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.message || "Failed to update student");
      }

      toast({
        title: "Student updated",
        description: "Changes saved successfully.",
      });
      setIsEditDialogOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["/api/admin/students"] });
    } catch (error: any) {
      toast({
        title: "Update failed",
        description: error.message || "Could not update student.",
        variant: "destructive",
      });
    }
  };

  const handleDeleteStudent = async () => {
    if (!studentToDelete) return;
    try {
      const response = await fetch(`/api/admin/students/${studentToDelete.id}`, {
        method: "DELETE",
        credentials: "include",
      });
      const text = await response.text();
      let data: any = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        data = {};
      }
      if (!response.ok) {
        throw new Error(data.message || `Failed to delete student (status ${response.status})`);
      }
      toast({
        title: "Student deleted",
        description: `${studentToDelete.firstName || "Student"} removed.`,
      });
      setStudentToDelete(null);
      await queryClient.invalidateQueries({ queryKey: ["/api/admin/students"] });
    } catch (error: any) {
      toast({
        title: "Deletion failed",
        description: error.message || "Could not delete student.",
        variant: "destructive",
      });
    }
  };

  return (
    <div className="space-y-8 max-w-[1600px] mx-auto">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-2">
        <div>
          <h1 className="text-4xl font-bold tracking-tight mb-2 text-foreground">
            Student Management
          </h1>
          <p className="text-muted-foreground text-lg max-w-2xl">
            Maintain your student directory, perform bulk imports, and monitor interview readiness across all departments.
          </p>
        </div>
        <div className="flex items-center gap-3 bg-muted/30 p-1.5 rounded-2xl border border-border/50">
          <div className="px-4 py-2 text-center border-r border-border/50">
            <p className="text-[10px] uppercase font-black tracking-widest text-muted-foreground mb-1">Total Students</p>
            <p className="text-2xl font-black leading-none">{students?.length || 0}</p>
          </div>
          <div className="px-4 py-2 text-center">
            <p className="text-[10px] uppercase font-black tracking-widest text-muted-foreground mb-1">Departments</p>
            <p className="text-2xl font-black leading-none">{branchOptions.length - 1}</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        <Card className="rounded-[2rem] glass-card border-primary/10 bg-primary/5">
          <CardContent className="p-6 flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-primary/10 flex items-center justify-center">
              <Users className="w-6 h-6 text-primary" />
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Total Enrolled</p>
              <p className="text-2xl font-black">{totalCount}</p>
            </div>
          </CardContent>
        </Card>

        <Card
          className={cn(
            "rounded-[2rem] glass-card border-emerald-500/20 bg-emerald-500/5 cursor-pointer transition-all hover:scale-[1.02]",
            statusFilter === "in_progress" && "ring-2 ring-emerald-500"
          )}
          {...pressable(() => setStatusFilter(statusFilter === "in_progress" ? "all" : "in_progress"), { pressed: statusFilter === "in_progress" })}
        >
          <CardContent className="p-6 flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 flex items-center justify-center relative">
              <Radio className="w-6 h-6 text-emerald-700 dark:text-emerald-400 animate-pulse" />
              {inProgressCount > 0 && (
                <span className="absolute top-1 right-1 w-3 h-3 bg-emerald-500 rounded-full animate-ping" />
              )}
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 font-bold flex items-center gap-1">
                Live Now
              </p>
              <p className="text-2xl font-black text-emerald-700 dark:text-emerald-400">{inProgressCount}</p>
            </div>
          </CardContent>
        </Card>

        <Card
          className={cn(
            "rounded-[2rem] glass-card border-blue-500/20 bg-blue-500/5 cursor-pointer transition-all hover:scale-[1.02]",
            statusFilter === "completed" && "ring-2 ring-blue-500"
          )}
          {...pressable(() => setStatusFilter(statusFilter === "completed" ? "all" : "completed"), { pressed: statusFilter === "completed" })}
        >
          <CardContent className="p-6 flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-blue-500/10 flex items-center justify-center">
              <CheckCircle2 className="w-6 h-6 text-blue-700 dark:text-blue-400" />
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400 font-bold">Completed</p>
              <p className="text-2xl font-black text-blue-700 dark:text-blue-400">{completedCount}</p>
            </div>
          </CardContent>
        </Card>

        <Card
          className={cn(
            "rounded-[2rem] glass-card border-amber-500/20 bg-amber-500/5 cursor-pointer transition-all hover:scale-[1.02]",
            statusFilter === "pending" && "ring-2 ring-amber-500"
          )}
          {...pressable(() => setStatusFilter(statusFilter === "pending" ? "all" : "pending"), { pressed: statusFilter === "pending" })}
        >
          <CardContent className="p-6 flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/10 flex items-center justify-center">
              <Clock className="w-6 h-6 text-amber-700 dark:text-amber-400" />
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 font-bold">Not Attended / Pending</p>
              <p className="text-2xl font-black text-amber-700 dark:text-amber-400">{pendingCount}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      <Tabs value={activeTab} onValueChange={(v: any) => setActiveTab(v)} className="space-y-6">
        <TabsList className="bg-muted/50 p-1 rounded-xl h-auto max-w-full">
          <TabsTrigger value="view" className="rounded-lg px-3 sm:px-6 py-2.5 data-[state=active]:bg-background data-[state=active]:shadow-sm">
            <Users className="w-4 h-4 mr-2" />
            Year &amp; Branch Folders
          </TabsTrigger>
          <TabsTrigger value="import" className="rounded-lg px-3 sm:px-6 py-2.5 data-[state=active]:bg-background data-[state=active]:shadow-sm">
            <Upload className="w-4 h-4 mr-2" />
            Import CSV
          </TabsTrigger>
        </TabsList>

        <TabsContent value="view">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-6">
            <div className="flex items-center gap-2 w-full lg:w-96">
              <div className="relative flex-1">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input aria-label="Quick search by name or roll number"
                  placeholder="Quick search by name or roll number..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-11 pr-9 h-12 bg-background border-border rounded-2xl focus:ring-primary/20"
                />
                {hasActiveSearch && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setSearchQuery("")}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              {hasActiveSearch && (
                <Badge variant="secondary" className="shrink-0 h-8 px-2.5 font-mono text-xs tabular-nums">
                  {filteredStudents.length} found
                </Badge>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-1.5 bg-muted/40 p-1 rounded-xl">
                <Button
                  size="sm"
                  variant={statusFilter === "all" ? "default" : "ghost"}
                  className="rounded-lg text-xs font-bold h-8"
                  onClick={() => setStatusFilter("all")}
                >
                  All ({totalCount})
                </Button>
                <Button
                  size="sm"
                  variant={statusFilter === "in_progress" ? "default" : "ghost"}
                  className="rounded-lg text-xs font-bold h-8 text-emerald-700 dark:text-emerald-400"
                  onClick={() => setStatusFilter("in_progress")}
                >
                  Live ({inProgressCount})
                </Button>
                <Button
                  size="sm"
                  variant={statusFilter === "completed" ? "default" : "ghost"}
                  className="rounded-lg text-xs font-bold h-8 text-blue-700 dark:text-blue-400"
                  onClick={() => setStatusFilter("completed")}
                >
                  Completed ({completedCount})
                </Button>
                <Button
                  size="sm"
                  variant={statusFilter === "pending" ? "default" : "ghost"}
                  className="rounded-lg text-xs font-bold h-8 text-amber-700 dark:text-amber-400"
                  onClick={() => setStatusFilter("pending")}
                >
                  Pending ({pendingCount})
                </Button>
              </div>

              <Select
                value={selectedYear}
                onValueChange={(val) => {
                  setSelectedYear(val);
                  setSelectedBranch("All");
                }}
              >
                <SelectTrigger aria-label="Filter by year" className="w-[140px] h-11 rounded-xl">
                  <SelectValue placeholder="All Years" />
                </SelectTrigger>
                <SelectContent>
                  {yearOptions.map((y) => (
                    <SelectItem key={y.key} value={y.key}>
                      {y.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={selectedBranch} onValueChange={setSelectedBranch}>
                <SelectTrigger aria-label="Filter by branch" className="w-[160px] h-11 rounded-xl">
                  <SelectValue placeholder="All Branches" />
                </SelectTrigger>
                <SelectContent>
                  {branchOptions.map((branch) => (
                    <SelectItem key={branch} value={branch}>
                      {branch === "All" ? "All Branches" : branch}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-4">
            {loadingStudents ? (
              <div className="p-8 space-y-6">
                {[1, 2, 3, 4].map((i) => (
                  <Skeleton key={i} className="h-16 w-full rounded-2xl" />
                ))}
              </div>
            ) : groupedByYearAndBranch.length > 0 ? (
              groupedByYearAndBranch.map((yearGroup) => {
                const isYearOpen = hasActiveSearch || selectedYear !== "All" || Boolean(openYearFolders[yearGroup.key]);

                return (
                  <Card key={yearGroup.key} className="rounded-2xl glass-card border-border/60 overflow-hidden shadow-sm">
                    {/* Top-Level Year Folder Header */}
                    <div
                      className="bg-muted/50 hover:bg-muted/75 px-6 py-4 flex flex-wrap items-center justify-between gap-3 cursor-pointer transition-colors select-none"
                      {...pressable(() => toggleYearFolder(yearGroup.key), { expanded: isYearOpen })}
                    >
                      <div className="flex items-center gap-3.5">
                        {isYearOpen ? (
                          <FolderOpen className="w-7 h-7 text-primary shrink-0" />
                        ) : (
                          <Folder className="w-7 h-7 text-primary/80 shrink-0" />
                        )}
                        <div>
                          <h3 className="font-black text-lg tracking-tight text-foreground flex flex-wrap items-center gap-2">
                            {yearGroup.label}
                            <Badge variant="outline" className="bg-primary/10 text-primary border-primary/25 font-bold tabular-nums">
                              {yearGroup.totalStudents} Students
                            </Badge>
                            <Badge variant="secondary" className="font-semibold tabular-nums">
                              {yearGroup.branches.length} {yearGroup.branches.length === 1 ? "Branch" : "Branches"}
                            </Badge>
                          </h3>
                          <p className="text-xs text-muted-foreground font-medium">
                            {isYearOpen ? "Select a branch folder to view students sorted by roll number" : "Click to open branch folders"}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5">
                        {yearGroup.liveCount > 0 && (
                          <Badge variant="outline" className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30 font-bold gap-1 animate-pulse">
                            <Radio className="w-3 h-3" /> {yearGroup.liveCount} Live
                          </Badge>
                        )}
                        {yearGroup.completedCount > 0 && (
                          <Badge variant="outline" className="bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/30 font-bold gap-1">
                            <CheckCircle2 className="w-3 h-3" /> {yearGroup.completedCount} Done
                          </Badge>
                        )}
                        {yearGroup.pendingCount > 0 && (
                          <Badge variant="outline" className="bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30 font-bold gap-1">
                            <Clock className="w-3 h-3" /> {yearGroup.pendingCount} Pending
                          </Badge>
                        )}
                        {isYearOpen ? (
                          <ChevronDown className="w-5 h-5 text-muted-foreground ml-1" />
                        ) : (
                          <ChevronRight className="w-5 h-5 text-muted-foreground ml-1" />
                        )}
                      </div>
                    </div>

                    {/* Nested Branch Folders inside Year Folder */}
                    {isYearOpen && (
                      <div className="p-4 space-y-3 border-t border-border/50 bg-background/40">
                        {yearGroup.branches.map(({ branch, folderKey, students: branchStudents }) => {
                          const isOpen = hasActiveSearch || selectedBranch !== "All" || Boolean(openFolders[folderKey]);
                          const branchLive = branchStudents.filter((s: any) => s.activeInterviewStatus === "in_progress").length;
                          const branchComp = branchStudents.filter((s: any) => s.activeInterviewStatus === "completed").length;
                          const branchPend = branchStudents.filter((s: any) => s.activeInterviewStatus === "pending").length;

                          return (
                            <Card key={folderKey} className="rounded-xl border-border/60 overflow-hidden shadow-none bg-card">
                              {/* Branch Folder Header */}
                              <div
                                className="bg-muted/30 hover:bg-muted/55 px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 cursor-pointer transition-colors select-none"
                                {...pressable(() => toggleFolder(folderKey), { expanded: isOpen })}
                              >
                                <div className="flex items-center gap-3">
                                  {isOpen ? (
                                    <FolderOpen className="w-5 h-5 text-sky-700 dark:text-sky-400 shrink-0" />
                                  ) : (
                                    <Folder className="w-5 h-5 text-sky-600/80 dark:text-sky-400/80 shrink-0" />
                                  )}
                                  <div>
                                    <h4 className="font-bold text-sm tracking-wide text-foreground flex items-center gap-2">
                                      {branch}
                                      <Badge variant="outline" className="bg-primary/5 text-primary border-primary/20 font-semibold text-[11px] tabular-nums">
                                        {branchStudents.length} Students
                                      </Badge>
                                    </h4>
                                    <p className="text-[11px] text-muted-foreground">Sorted by Roll Number (Ascending)</p>
                                  </div>
                                </div>

                                <div className="flex items-center gap-2">
                                  {branchLive > 0 && (
                                    <Badge variant="outline" className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30 font-bold gap-1 text-[11px]">
                                      <Radio className="w-3 h-3" /> {branchLive} Live
                                    </Badge>
                                  )}
                                  {branchComp > 0 && (
                                    <Badge variant="outline" className="bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/30 font-bold gap-1 text-[11px]">
                                      <CheckCircle2 className="w-3 h-3" /> {branchComp} Done
                                    </Badge>
                                  )}
                                  {branchPend > 0 && (
                                    <Badge variant="outline" className="bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30 font-bold gap-1 text-[11px]">
                                      <Clock className="w-3 h-3" /> {branchPend} Pending
                                    </Badge>
                                  )}
                                  {isOpen ? (
                                    <ChevronDown className="w-4 h-4 text-muted-foreground ml-1" />
                                  ) : (
                                    <ChevronRight className="w-4 h-4 text-muted-foreground ml-1" />
                                  )}
                                </div>
                              </div>

                              {/* Branch Students Table */}
                              {isOpen && (
                                <div className="overflow-x-auto border-t border-border/40">
                                  <Table>
                                    <TableHeader>
                                      <TableRow className="hover:bg-transparent border-border/50 bg-muted/10">
                                        <TableHead className="pl-6 py-3 font-bold uppercase tracking-widest text-[10px]">Roll Number</TableHead>
                                        <TableHead className="font-bold uppercase tracking-widest text-[10px]">Candidate Student</TableHead>
                                        <TableHead className="font-bold uppercase tracking-widest text-[10px]">Live Interview Status</TableHead>
                                        <TableHead className="font-bold uppercase tracking-widest text-[10px]">Assigned Slot</TableHead>
                                <TableHead className="text-right font-bold uppercase tracking-widest text-[10px]">Actions</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {branchStudents.map((student: any) => {
                                const status = student.activeInterviewStatus;
                                return (
                                  <TableRow key={student.id} className="hover:bg-muted/40 transition-colors border-border/40">
                                    <TableCell className="pl-6 py-3.5 font-mono font-bold text-xs text-primary">
                                      {student.rollNumber || "-"}
                                    </TableCell>
                                    <TableCell>
                                      <div className="flex items-center gap-3">
                                        <Avatar className="w-8 h-8 border border-border">
                                          <AvatarImage src={student.profileImageUrl || undefined} className="object-cover" />
                                          <AvatarFallback className="font-bold text-xs">
                                            {student.firstName?.[0] || student.email?.[0]?.toUpperCase() || "S"}
                                          </AvatarFallback>
                                        </Avatar>
                                        <div>
                                          <p className="font-bold text-sm leading-tight">
                                            {`${student.firstName || ""} ${student.lastName || ""}`.trim() || "Unknown Student"}
                                          </p>
                                          <p className="text-xs text-muted-foreground font-mono">{student.email}</p>
                                        </div>
                                      </div>
                                    </TableCell>

                                    {/* Live Real-Time Interview Status Indicator */}
                                    <TableCell>
                                      {status === "in_progress" && (
                                        <Badge className="bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border-emerald-500/40 font-bold px-3 py-1 animate-pulse flex items-center gap-1.5 w-fit">
                                          <Radio className="w-3.5 h-3.5" />
                                          Actively In Interview (Live)
                                        </Badge>
                                      )}
                                      {status === "completed" && (
                                        <Badge className="bg-blue-500/20 text-blue-700 dark:text-blue-400 border-blue-500/40 font-bold px-3 py-1 flex items-center gap-1.5 w-fit">
                                          <CheckCircle2 className="w-3.5 h-3.5" />
                                          Completed ({student.latestInterviewScore !== null ? `${Math.round(student.latestInterviewScore)}%` : "Evaluated"})
                                        </Badge>
                                      )}
                                      {status === "pending" && (
                                        <Badge variant="outline" className="bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30 font-bold px-3 py-1 flex items-center gap-1.5 w-fit">
                                          <Clock className="w-3.5 h-3.5" />
                                          Scheduled / Not Attended
                                        </Badge>
                                      )}
                                      {status === "not_scheduled" && (
                                        <Badge variant="secondary" className="font-medium text-xs px-3 py-1 text-muted-foreground w-fit">
                                          Not Scheduled
                                        </Badge>
                                      )}
                                    </TableCell>

                                    <TableCell className="text-xs text-muted-foreground font-medium">
                                      {student.slotStartTime && student.slotEndTime ? (
                                        <span className="font-bold text-foreground">{`${student.slotStartTime} - ${student.slotEndTime}`}</span>
                                      ) : (
                                        "No slot assigned"
                                      )}
                                    </TableCell>

                                    <TableCell className="text-right pr-6">
                                      <div className="flex justify-end gap-1">
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          className="h-8 w-8 rounded-lg hover:bg-primary/10 hover:text-primary transition-colors"
                                          onClick={() => openEditDialog(student)}
                                          title="Edit Student Info / Slot"
                                          aria-label={`Edit ${student.rollNumber || student.email}`}
                                        >
                                          <Pencil className="w-4 h-4" />
                                        </Button>
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          className="h-8 w-8 rounded-lg hover:bg-primary/10 hover:text-primary transition-colors"
                                          onClick={() => {
                                            setSelectedStudentForReports(student);
                                            setIsReportModalOpen(true);
                                          }}
                                          title="View Evaluation Reports"
                                          aria-label={`View reports for ${student.rollNumber || student.email}`}
                                        >
                                          <FileText className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                                        </Button>
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          className="h-8 w-8 rounded-lg hover:bg-primary/10 hover:text-primary transition-colors"
                                          onClick={() => setLocation("/admin/assign")}
                                          title="Assign Interview Slot"
                                          aria-label={`Assign slot to ${student.rollNumber || student.email}`}
                                        >
                                          <Brain className="w-4 h-4 text-sky-700 dark:text-sky-400" />
                                        </Button>
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          className="h-8 w-8 rounded-lg hover:bg-destructive/10 hover:text-destructive transition-colors"
                                          onClick={() => setStudentToDelete(student)}
                                          title="Delete Student Record"
                                          aria-label={`Delete ${student.rollNumber || student.email}`}
                                        >
                                          <Trash2 className="w-4 h-4 text-destructive/80 hover:text-destructive" />
                                        </Button>
                                      </div>
                                    </TableCell>
                                  </TableRow>
                                );
                              })}
                            </TableBody>
                          </Table>
                        </div>
                      )}
                            </Card>
                          );
                        })}
                      </div>
                    )}
                  </Card>
                );
              })
            ) : (
              <Card className="p-12 text-center rounded-2xl glass-card">
                <Users className="w-12 h-12 mx-auto text-muted-foreground/40 mb-3" />
                <p className="font-bold text-lg">No Students Found</p>
                <p className="text-sm text-muted-foreground">Try adjusting your search filter or branch select.</p>
              </Card>
            )}
          </div>
        </TabsContent>


        <TabsContent value="import">
          <Card className="rounded-[2rem] glass-card border-border/50 overflow-hidden">
            <CardHeader className="p-8 pb-4">
              <CardTitle className="text-2xl font-black flex items-center gap-3">
                <Upload className="w-7 h-7 text-primary" />
                Import Students From CSV
              </CardTitle>
              <p className="text-muted-foreground">Batch upload students using our standard CSV template.</p>
            </CardHeader>
            <CardContent className="p-8 space-y-8">
              <div className="bg-primary/5 p-6 rounded-2xl border border-primary/10">
                <p className="text-sm leading-relaxed mb-4">
                  Use the template below to prepare your student list. Required columns: <strong>Name</strong>, <strong>Roll Number</strong>, <strong>Branch</strong>, <strong>Password (optional)</strong>.
                  If Password is blank, we default to the roll number.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadTemplate}
                  className="rounded-xl border-primary/20 hover:bg-primary/10"
                >
                  <Download className="w-4 h-4 mr-2" />
                  Download CSV Template
                </Button>
              </div>

              <div className="grid md:grid-cols-2 gap-8 items-end">
                <div className="space-y-3">
                  <Label className="text-sm font-bold uppercase tracking-wider text-muted-foreground">Step 1: Upload filled template</Label>
                  <div className="relative group">
                    <Input
                      type="file"
                      accept=".csv"
                      onChange={(e) => setImportFile(e.target.files?.[0] || null)}
                      className="h-14 rounded-2xl border-dashed border-2 border-border/50 bg-muted/10 group-hover:bg-muted/20 transition-all pt-3.5 pl-4"
                    />
                  </div>
                </div>

                <Button
                  onClick={handleImport}
                  disabled={!importFile || isImporting}
                  size="lg"
                  className="h-14 rounded-2xl font-black text-lg"
                >
                  {isImporting ? "Importing Data..." : "Process Import"}
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold flex items-center gap-2">
              <Pencil className="w-5 h-5 text-primary" /> Edit Student Candidate Profile
            </DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="admin-students-first-name" className="text-xs font-semibold">First Name</Label>
                <Input id="admin-students-first-name"
                  value={editForm.firstName}
                  onChange={(e) => handleEditFormChange("firstName", e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="admin-students-last-name" className="text-xs font-semibold">Last Name</Label>
                <Input id="admin-students-last-name"
                  value={editForm.lastName}
                  onChange={(e) => handleEditFormChange("lastName", e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="admin-students-email-address" className="text-xs font-semibold">Email Address</Label>
              <Input id="admin-students-email-address"
                type="email"
                placeholder="student@gmail.com"
                value={editForm.email}
                onChange={(e) => handleEditFormChange("email", e.target.value)}
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="admin-students-roll-number" className="text-xs font-semibold">Roll Number</Label>
                <Input id="admin-students-roll-number"
                  value={editForm.rollNumber}
                  onChange={(e) => handleEditFormChange("rollNumber", e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="admin-students-branch-dept" className="text-xs font-semibold">Branch / Dept</Label>
                <Input id="admin-students-branch-dept"
                  value={editForm.branch}
                  onChange={(e) => handleEditFormChange("branch", e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="admin-students-year" className="text-xs font-semibold">Year</Label>
                <Input id="admin-students-year"
                  type="number"
                  min={1}
                  max={5}
                  value={editForm.year}
                  onChange={(e) => handleEditFormChange("year", e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="admin-students-reset-password-optional">Reset Password (optional)</Label>
              <Input id="admin-students-reset-password-optional"
                type="text"
                value={editForm.password}
                onChange={(e) => handleEditFormChange("password", e.target.value)}
                placeholder="Leave blank to keep existing password"
              />
            </div>

            <div className="grid gap-3 border-t border-border pt-4 mt-2">
              <Label className="font-bold text-primary flex items-center gap-2">
                <Brain className="w-4 h-4" /> Day & Slot Allotment
              </Label>
              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="admin-students-slot-date" className="text-xs font-semibold">Slot Date</Label>
                  <Input id="admin-students-slot-date"
                    type="date"
                    value={editForm.slotDate}
                    onChange={(e) => handleEditFormChange("slotDate", e.target.value)}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="admin-students-slot-status" className="text-xs font-semibold">Slot Status</Label>
                  <Select value={editForm.slotStatus} onValueChange={(val) => handleEditFormChange("slotStatus", val)}>
                    <SelectTrigger id="admin-students-slot-status" className="h-10">
                      <SelectValue placeholder="Select Status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="scheduled">Scheduled</SelectItem>
                      <SelectItem value="completed">Completed</SelectItem>
                      <SelectItem value="cancelled">Cancelled</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="admin-students-start-time-24h" className="text-xs font-semibold">Start Time (24h)</Label>
                  <Input id="admin-students-start-time-24h"
                    type="time"
                    value={editForm.slotStartTime}
                    onChange={(e) => handleEditFormChange("slotStartTime", e.target.value)}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="admin-students-end-time-24h" className="text-xs font-semibold">End Time (24h)</Label>
                  <Input id="admin-students-end-time-24h"
                    type="time"
                    value={editForm.slotEndTime}
                    onChange={(e) => handleEditFormChange("slotEndTime", e.target.value)}
                  />
                </div>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setIsEditDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleUpdateStudent}>Save Changes</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!studentToDelete} onOpenChange={(open) => !open && setStudentToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete student?</AlertDialogTitle>
            <AlertDialogDescription>
              This action will permanently remove the student account and associated interview data. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={handleDeleteStudent}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Student Interview Reports Dialog */}
      <Dialog open={isReportModalOpen} onOpenChange={setIsReportModalOpen}>
        <DialogContent className="max-w-6xl sm:max-w-6xl md:max-w-6xl w-[92vw] max-h-[90vh] overflow-y-auto p-6 md:p-8 rounded-2xl border-border bg-background">
          <DialogHeader>
            <DialogTitle className="text-2xl font-black flex items-center gap-3">
              <FileText className="w-6 h-6 text-primary" />
              Interview Reports & Analysis — {selectedStudentForReports?.firstName} {selectedStudentForReports?.lastName}
            </DialogTitle>
          </DialogHeader>

          {loadingStudentReports ? (
            <div className="py-12 space-y-4">
              <Skeleton className="h-16 w-full rounded-2xl" />
              <Skeleton className="h-16 w-full rounded-2xl" />
              <Skeleton className="h-16 w-full rounded-2xl" />
            </div>
          ) : !studentReportsData?.interviews?.length ? (
            <div className="py-16 text-center text-muted-foreground space-y-4 bg-muted/20 rounded-2xl border border-dashed border-border my-4">
              <Brain className="w-14 h-14 mx-auto text-muted-foreground animate-pulse" />
              <div>
                <p className="font-bold text-lg text-foreground">No interview reports found for this student.</p>
                <p className="text-sm text-muted-foreground mt-1">The student has not completed an interview session yet.</p>
              </div>
              <Button onClick={() => setLocation("/admin/assign")} variant="default" size="default" className="rounded-xl font-bold gap-2">
                <PlayCircle className="w-4 h-4" />
                Assign Interview Now
              </Button>
            </div>
          ) : (
            <div className="space-y-6 py-2">
              <div className="p-5 rounded-2xl bg-muted/40 border border-border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div>
                  <h3 className="font-extrabold text-base text-foreground">{studentReportsData.student?.firstName} {studentReportsData.student?.lastName}</h3>
                  <p className="text-xs text-muted-foreground font-medium mt-0.5">
                    Roll Number: <span className="font-mono text-foreground font-bold">{studentReportsData.student?.rollNumber || "N/A"}</span> | Email: <span className="text-foreground">{studentReportsData.student?.email}</span> | Branch: <span className="font-bold text-primary">{studentReportsData.student?.department || "N/A"}</span>
                  </p>
                </div>
                <Badge variant="outline" className="font-bold bg-primary/10 text-primary border-primary/20 text-xs px-3 py-1 rounded-full">
                  {studentReportsData.interviews.length} Total Sessions
                </Badge>
              </div>

              <div className="space-y-6">
                {studentReportsData.interviews.map((iv: any) => {
                  const overall = Math.round(iv.overallScore || 0);
                  const tech = Math.round(iv.technicalScore ?? overall);
                  const comm = Math.round(iv.communicationScore ?? overall);
                  const voice = iv.voiceScore != null ? `${Math.round(iv.voiceScore)}%` : "Not measured";
                  const emotion = iv.emotionScore != null ? `${Math.round(iv.emotionScore)}%` : "Not measured";

                  return (
                    <Card key={iv.id} className="rounded-2xl border border-border hover:border-primary/50 transition-colors p-6 space-y-5 bg-card">
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border/60 pb-4">
                        <div>
                          <div className="flex flex-wrap items-center gap-2 mb-1.5">
                            <Badge variant="secondary" className="font-bold text-xs uppercase px-2.5 py-0.5">
                              {((iv.types as string[]) || [iv.type]).join(", ")}
                            </Badge>
                            <Badge variant="outline" className="text-xs font-semibold text-muted-foreground">
                              Difficulty: {iv.difficulty || "medium"}
                            </Badge>
                            <Badge variant={iv.status === 'completed' ? 'default' : 'outline'} className={cn("text-xs font-bold", iv.status === 'completed' && "bg-emerald-600 hover:bg-emerald-700")}>
                              {iv.status === 'completed' ? '✅ Completed' : iv.status === 'in_progress' ? '🟢 Live / Evaluating' : '⏸️ Pending'}
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground font-mono">
                            Interview ID: {iv.id} | Session Date: {new Date(iv.createdAt || Date.now()).toLocaleString()}
                          </p>
                        </div>

                        <div className="flex items-center gap-4">
                          <div className="text-right bg-primary/5 px-4 py-2 rounded-xl border border-primary/20">
                            <span className="text-xs text-muted-foreground font-bold block uppercase tracking-wider">Overall Score</span>
                            <span className="text-2xl font-black text-primary">{overall}%</span>
                          </div>

                          <div className="flex gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              className="rounded-xl font-bold gap-1.5 text-xs h-9 px-3.5"
                              onClick={() => {
                                setIsReportModalOpen(false);
                                setLocation(`/interview/${iv.id}/results`);
                              }}
                            >
                              <Eye className="w-4 h-4 text-primary" />
                              View Full Report
                            </Button>

                            <Button
                              variant="default"
                              size="sm"
                              className="rounded-xl font-bold gap-1.5 text-xs h-9 px-3.5 bg-blue-600 hover:bg-blue-700 text-white"
                              disabled={sendEmailMutation.isPending}
                              onClick={() => sendEmailMutation.mutate({ interviewId: iv.id, recipientEmail: studentReportsData.student?.email })}
                            >
                              <Mail className="w-4 h-4" />
                              Email Report
                            </Button>
                          </div>
                        </div>
                      </div>

                      {/* 4-Dimension Metric Grid */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 text-center">
                          <span className="text-[11px] font-bold uppercase text-slate-400 block tracking-wider">Technical</span>
                          <span className="text-xl font-black text-blue-700 dark:text-blue-400 mt-0.5 block">{tech}%</span>
                        </div>
                        <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 text-center">
                          <span className="text-[11px] font-bold uppercase text-slate-400 block tracking-wider">Communication</span>
                          <span className="text-xl font-black text-blue-400 mt-0.5 block">{comm}%</span>
                        </div>
                        <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 text-center">
                          <span className="text-[11px] font-bold uppercase text-slate-400 block tracking-wider">Voice & Pacing</span>
                          <span className="text-xl font-black text-pink-400 mt-0.5 block">{voice}</span>
                        </div>
                        <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 text-center">
                          <span className="text-[11px] font-bold uppercase text-slate-400 block tracking-wider">Facial & Emotion</span>
                          <span className="text-xl font-black text-emerald-400 mt-0.5 block">{emotion}</span>
                        </div>
                      </div>

                      {iv.improvements && iv.improvements.length > 0 && (
                        <div className="p-4 rounded-xl bg-amber-950/20 border border-amber-800/40 text-xs text-amber-200/90 space-y-1.5">
                          <strong className="text-amber-400 font-bold block text-xs uppercase tracking-wider">Key Improvement Recommendations:</strong>
                          <ul className="list-disc pl-4 space-y-1 text-xs">
                            {iv.improvements.map((imp: string, i: number) => (
                              <li key={i}>{imp}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {/* Question-by-Question Analysis with Spoken Answers & How To Answer Guidance */}
                      {iv.questions && Array.isArray(iv.questions) && iv.questions.length > 0 && (
                        <div className="space-y-4 pt-3 border-t border-border/60">
                          <div className="flex items-center justify-between">
                            <h4 className="font-extrabold text-sm flex items-center gap-2 text-foreground">
                              <Brain className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                              Question-by-Question Evaluation ({iv.questions.length} Questions Asked)
                            </h4>
                          </div>

                          <div className="space-y-3.5">
                            {iv.questions.map((q: any, qIdx: number) => {
                              const qScore = q.score !== null && q.score !== undefined ? Math.round(q.score) : null;
                              const answerText = (q.userAnswer || "").trim();
                              const feedbackText = q.feedback || "";
                              const mainFeedback = feedbackText.split("\n\nHow to answer:")[0];
                              const howToAnswerGuide = feedbackText.includes("\n\nHow to answer:")
                                ? feedbackText.split("\n\nHow to answer:")[1]?.trim()
                                : null;

                              return (
                                <div key={q.id || qIdx} className="p-4 rounded-xl bg-muted/30 border border-border/70 space-y-3">
                                  <div className="flex items-start justify-between gap-3">
                                    <div className="space-y-1">
                                      <div className="flex items-center gap-2">
                                        <Badge variant="outline" className="text-[10px] font-extrabold px-2 py-0.5 bg-primary/10 text-primary border-primary/20">
                                          Q{qIdx + 1} • {q.type || "Technical"}
                                        </Badge>
                                        {q.category && (
                                          <Badge variant="secondary" className="text-[10px] font-bold text-muted-foreground">
                                            {q.category}
                                          </Badge>
                                        )}
                                      </div>
                                      <p className="font-bold text-sm text-foreground mt-1">{q.question || q.text}</p>
                                    </div>
                                    {qScore !== null ? (
                                      <Badge variant={qScore >= 70 ? "default" : qScore > 0 ? "secondary" : "destructive"} className="font-black text-xs px-2.5 py-1">
                                        {qScore}% Score
                                      </Badge>
                                    ) : (
                                      <Badge variant="outline" className="text-xs">
                                        Not Scored
                                      </Badge>
                                    )}
                                  </div>

                                  {/* Student Spoken Answer */}
                                  <div className="p-3 rounded-lg bg-background/80 border border-border/60 text-xs">
                                    <span className="font-bold uppercase tracking-wider text-[10px] text-muted-foreground block mb-1">
                                      🎙️ Student Spoken Answer:
                                    </span>
                                    {answerText && answerText !== "(no answer recorded)" && answerText !== "silence detected" ? (
                                      <p className="text-foreground leading-relaxed font-medium">{answerText}</p>
                                    ) : (
                                      <p className="text-amber-400 italic">No response recorded for this question (Mic silence / unanswered).</p>
                                    )}
                                  </div>

                                  {/* AI Feedback */}
                                  {mainFeedback && (
                                    <div className="text-xs text-muted-foreground space-y-1">
                                      <span className="font-bold text-blue-700 dark:text-blue-400 block text-[11px]">AI Feedback:</span>
                                      <p className="leading-relaxed">{mainFeedback}</p>
                                    </div>
                                  )}

                                  {/* How to Answer Guidance */}
                                  {howToAnswerGuide ? (
                                    <div className="p-3 rounded-lg bg-blue-500/10 border border-blue-500/25 text-xs space-y-1">
                                      <span className="font-bold text-blue-700 dark:text-blue-300 flex items-center gap-1.5 text-[11px] uppercase tracking-wider">
                                        How to Answer this Question (Recommended Response Structure):
                                      </span>
                                      <p className="text-foreground/90 leading-relaxed">{howToAnswerGuide}</p>
                                    </div>
                                  ) : (
                                    <div className="p-3 rounded-lg bg-blue-500/10 border border-blue-500/25 text-xs space-y-1">
                                      <span className="font-bold text-blue-700 dark:text-blue-300 flex items-center gap-1.5 text-[11px] uppercase tracking-wider">
                                        How to Answer this Question:
                                      </span>
                                      <p className="text-foreground/90 leading-relaxed">
                                        Structure your response clearly using the STAR method (Situation, Task, Action, Result). State core technical concepts upfront, explain your implementation logic step-by-step, and conclude with real-world project impact.
                                      </p>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </Card>
                  );
                })}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

    </div>
  );
}
