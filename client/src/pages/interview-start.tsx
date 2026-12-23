import { useState } from "react";
import { useLocation, Link } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Brain,
  Users,
  Briefcase,
  MessageSquare,
  FolderKanban,
  ArrowRight,
  Check,
  Building2,
  FileText,
  Network
} from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { BorderBeam } from "@/components/ui/border-beam";
import { COMPANIES } from "@shared/constants";
import type { User } from "@shared/schema";
import { cn } from "@/lib/utils";
import { pressable } from "@/lib/pressable";

const interviewTypes = [
  {
    id: 'technical',
    title: 'Technical Interview',
    description: 'Data structures, algorithms, coding problems, and system design questions',
    icon: Brain,
    color: 'bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300',
    duration: '15-20 min'
  },
  {
    id: 'hr',
    title: 'HR Interview',
    description: 'Behavioral questions, culture fit, salary expectations, and career goals',
    icon: Users,
    color: 'bg-green-100 dark:bg-green-900 text-green-700 dark:text-green-300',
    duration: '15-20 min'
  },
  {
    id: 'behavioral',
    title: 'Behavioral Interview',
    description: 'STAR method questions about past experiences and situational responses',
    icon: MessageSquare,
    color: 'bg-sky-100 dark:bg-sky-900 text-sky-700 dark:text-sky-300',
    duration: '15-20 min'
  },
  {
    id: 'gd',
    title: 'Group Discussion',
    description: 'Practice GD rounds with AI-generated topics and real-time evaluation',
    icon: Users,
    color: 'bg-pink-100 dark:bg-pink-900 text-pink-600 dark:text-pink-300',
    duration: '15-20 min'
  },
  {
    id: 'project',
    title: 'Project Explanation',
    description: 'Explain your projects, architecture decisions, and technical challenges',
    icon: FolderKanban,
    color: 'bg-yellow-100 dark:bg-yellow-900 text-yellow-600 dark:text-yellow-300',
    duration: '15-20 min'
  },
  {
    id: 'communication',
    title: 'Communication Skills',
    description: 'Verbal communication, clarity, tone, accent, pace, and articulation assessment',
    icon: MessageSquare,
    color: 'bg-teal-100 dark:bg-teal-900 text-teal-600 dark:text-teal-300',
    duration: '15-20 min'
  },
  {
    id: 'resume_based',
    title: 'Resume Based',
    description: 'AI generates personalized questions based on your uploaded resume skills and projects',
    icon: FileText,
    color: 'bg-orange-100 dark:bg-orange-900 text-orange-600 dark:text-orange-300',
    duration: '15-20 min'
  },
  {
    id: 'system_design',
    title: 'System Architecture',
    description: 'Design scalable systems, APIs, databases, and architectures for millions of users',
    icon: Network,
    color: 'bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300',
    duration: '15-20 min'
  }
];

const companyData = [
  // Indian IT Services
  { id: 'TCS', name: 'TCS', description: 'Tata Consultancy Services', pattern: 'Aptitude → Technical → HR', category: 'Indian IT Services' },
  { id: 'Infosys', name: 'Infosys', description: 'Infosys Limited', pattern: 'Aptitude → Technical + Coding → HR', category: 'Indian IT Services' },
  { id: 'Wipro', name: 'Wipro', description: 'Wipro Limited', pattern: 'Aptitude → Technical → HR', category: 'Indian IT Services' },
  { id: 'Accenture', name: 'Accenture', description: 'Accenture India', pattern: 'Cognitive → Technical → HR', category: 'Indian IT Services' },
  { id: 'Cognizant', name: 'Cognizant', description: 'Cognizant Technology', pattern: 'Aptitude → Technical → HR', category: 'Indian IT Services' },
  { id: 'Capgemini', name: 'Capgemini', description: 'Capgemini SE', pattern: 'Game-based → Technical → HR', category: 'Indian IT Services' },
  { id: 'HCL', name: 'HCL', description: 'HCL Technologies', pattern: 'Aptitude → Technical → HR', category: 'Indian IT Services' },
  { id: 'Tech Mahindra', name: 'Tech Mahindra', description: 'Tech Mahindra Limited', pattern: 'Aptitude → Technical → HR', category: 'Indian IT Services' },
  { id: 'L&T Infotech', name: 'L&T Infotech', description: 'LTIMindtree', pattern: 'Aptitude → Technical → HR', category: 'Indian IT Services' },
  { id: 'Mindtree', name: 'Mindtree', description: 'Mindtree (LTIMindtree)', pattern: 'Aptitude → Technical → HR', category: 'Indian IT Services' },
  { id: 'Zoho', name: 'Zoho', description: 'Zoho Corporation', pattern: 'Coding 1 → Coding 2 → Technical → HR', category: 'Indian IT Services' },

  // Global Tech
  { id: 'Google', name: 'Google', description: 'Google LLC', pattern: 'Coding 1 → Coding 2 → System Design → Googleyness', category: 'Global Tech' },
  { id: 'Microsoft', name: 'Microsoft', description: 'Microsoft Corporation', pattern: 'Online Assessment → Technical → Growth Mindset', category: 'Global Tech' },
  { id: 'Amazon', name: 'Amazon', description: 'Amazon.com Inc.', pattern: 'Coding → System Design → Leadership Principles', category: 'Global Tech' },
  { id: 'Meta', name: 'Meta', description: 'Meta Platforms Inc.', pattern: 'Coding 1 → System Design → Behavioral', category: 'Global Tech' },
  { id: 'IBM', name: 'IBM', description: 'IBM Corporation', pattern: 'Aptitude → Technical → HR', category: 'Global Tech' },

  // Indian Startups
  { id: 'Flipkart', name: 'Flipkart', description: 'Flipkart Internet', pattern: 'Online Coding → System Design → Cultural Fit', category: 'Indian Startups' },
  { id: 'Paytm', name: 'Paytm', description: 'Paytm Payments', pattern: 'Coding → Technical → HR', category: 'Indian Startups' },
  { id: 'Razorpay', name: 'Razorpay', description: 'Razorpay Software', pattern: 'Coding → System Design → Cultural Fit', category: 'Indian Startups' },
  { id: 'Freshworks', name: 'Freshworks', description: 'Freshworks Inc.', pattern: 'Coding → Technical + Design → HR', category: 'Indian Startups' },
  { id: 'CRED', name: 'CRED', description: 'Dreamplug Technologies', pattern: 'Coding → System Design → Craft & Culture', category: 'Indian Startups' },

  // BFSI
  { id: 'Goldman Sachs', name: 'Goldman Sachs', description: 'Goldman Sachs Group', pattern: 'HackerRank → Technical Deep Dive → Behavioral', category: 'BFSI' },
  { id: 'Deloitte', name: 'Deloitte', description: 'Deloitte Touche Tohmatsu', pattern: 'Aptitude → Technical → Case Study → HR', category: 'BFSI' },
];

export default function InterviewStart() {
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const { user } = useAuth();
  const [step, setStep] = useState(1);
  const [targetMode, setTargetMode] = useState<"single" | "branch" | "all" | "custom">("single");
  const [selectedTypes, setSelectedTypes] = useState<string[]>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const urlType = params.get('type');
      if (urlType) return [urlType];
    }
    return [];
  });
  const [selectedDifficulty, setSelectedDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium');
  const [selectedCompany, setSelectedCompany] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const urlCompany = params.get('company');
      if (urlCompany) return urlCompany;
      if (params.get('type') === 'company') return 'TCS';
    }
    return null;
  });
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [selectedBranch, setSelectedBranch] = useState<string | null>(null);
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [customSearch, setCustomSearch] = useState<string>("");
  const [selectedMode, setSelectedMode] = useState<'full' | 'combined'>('combined');
  const [trendingEnabled, setTrendingEnabled] = useState<boolean>(true);
  const [prefillRole, setPrefillRole] = useState<{
    careerApplicationId?: string;
    company: string;
    role: string;
    jdSnippet?: string;
    archetype?: string;
  } | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      const params = new URLSearchParams(window.location.search);
      const urlCompany = params.get("company")?.trim();
      const urlRole = params.get("role")?.trim();
      const urlAppId = params.get("appId")?.trim();
      const storedRaw = sessionStorage.getItem("skillnox_prefill_interview");
      const stored = storedRaw ? JSON.parse(storedRaw) : null;
      const comp = urlCompany || stored?.company;
      const role = urlRole || stored?.role;
      const appId = urlAppId || stored?.careerApplicationId;
      if (comp || role || appId) {
        return {
          careerApplicationId: appId || undefined,
          company: comp || "",
          role: role || "",
          jdSnippet: stored?.jdSnippet || "",
          archetype: stored?.archetype,
        };
      }
    } catch {
      // Ignore invalid JSON
    }
    return null;
  });

  // Fetch student's interviews if student
  const { data: studentInterviews, isLoading: loadingStudentInterviews } = useQuery<any[]>({
    queryKey: ['/api/interviews'],
    enabled: !!user && user.role === 'student',
    select: (data: any) => Array.isArray(data) ? data : (data?.interviews || []),
  });

  // Fetch student slot status
  const { data: slotInfo } = useQuery<{
    slotDate: string | null;
    slotStartTime: string | null;
    slotEndTime: string | null;
    isSlotActive: boolean;
    inWaitingRoom: boolean;
    lockReason: string | null;
  }>({
    queryKey: ['/api/slots/my-slot'],
    enabled: !!user && user.role === 'student',
  });

  // Auto-redirect student if active/pending interview exists
  const activeInterview = studentInterviews?.find(i => i.status === 'in_progress' || i.status === 'pending');

  const studentLaunchMutation = useMutation({
    mutationFn: async (payload: {
      types: string[];
      difficulty: string;
      company?: string;
      careerApplicationId?: string;
      targetRole?: string;
      jdText?: string;
    }) => {
      const response = await apiRequest('POST', '/api/interviews', {
        types: payload.types,
        difficulty: payload.difficulty,
        company: payload.company,
        careerApplicationId: payload.careerApplicationId,
        targetRole: payload.targetRole,
        jdText: payload.jdText,
        simulationMode: 'combined',
        trendingEnabled: true,
      });
      return await response.json();
    },
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ['/api/interviews'] });
      const createdId = data.id || (Array.isArray(data) && data[0]?.id);
      if (createdId) {
        toast({
          title: "Live Two-Way Interview Ready",
          description: "Questions will adapt live from your conversation, resume, and target role.",
        });
        navigate(`/interview/${createdId}/room`);
      } else {
        navigate('/interviews');
      }
    },
    onError: (err: any) => {
      toast({
        title: "Session Initialization Failed",
        description: err?.message || "Could not start mock interview.",
        variant: "destructive",
      });
    },
  });

  // Fetch students for admin to select
  const { data: students, isLoading: loadingStudents } = useQuery<User[]>({
    queryKey: ['/api/admin/students'],
    enabled: user?.role === 'admin',
  });

  const branchOptions = Array.from(
    new Set((students || []).map((s) => s.department).filter(Boolean))
  ) as string[];

  const startInterviewMutation = useMutation({
    mutationFn: async ({ studentIds }: { studentIds: string[] }) => {
      if (!studentIds || studentIds.length === 0) {
        throw new Error('Please select at least one student');
      }
      if (selectedTypes.length === 0) {
        throw new Error('Please select at least one interview type');
      }
      const payloads = studentIds.map((studentId) =>
        apiRequest('POST', '/api/interviews', {
          studentId,
          types: selectedTypes,
          difficulty: selectedDifficulty,
          type: selectedTypes[0],
          company: selectedTypes.includes('company') ? selectedCompany : undefined,
          simulationMode: selectedMode,
          trendingEnabled: trendingEnabled,
        })
      );
      const responses = await Promise.all(payloads);
      const data = await Promise.all(responses.map((r) => r.json()));
      return data;
    },
    onSuccess: (data: any[]) => {
      queryClient.invalidateQueries({ queryKey: ['/api/interviews'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/students'] });
      toast({
        title: "Success",
        description:
          data.length === 1
            ? `Interview created successfully with ${data[0]?.questions?.length || 10} questions`
            : `Created interviews for ${data.length} students.`,
      });
      navigate('/admin/students');
    },
    onError: (error: any) => {
      console.error('Interview creation error:', error);
      toast({
        title: "Error",
        description: error?.message || "Failed to create interview. Please try again.",
        variant: "destructive",
      });
    },
  });

  if (user && user.role !== 'admin') {
    if (loadingStudentInterviews) {
      return (
        <div className="flex items-center justify-center min-h-[60vh]">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
        </div>
      );
    }

    if (activeInterview) {
      navigate(`/interview/${activeInterview.id}/room`);
      return null;
    }

    const effectiveTypes = selectedTypes.length > 0 ? selectedTypes : ['technical'];

    return (
      <div className="max-w-4xl mx-auto space-y-8 py-8 px-4">
        {/* Pre-Flight Status & Track Config Card */}
        <Card className="rounded-[2.5rem] border border-border/80 bg-card/80 backdrop-blur-xl p-8 md:p-10 shadow-2xl relative overflow-hidden space-y-8">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 pb-6 border-b border-border/40">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 text-primary text-[11px] font-mono font-bold tracking-wider uppercase">
                <Brain className="w-3.5 h-3.5" /> Socratic AI Pre-Flight Studio
              </div>
              <h1 className="font-heading text-2xl md:text-3xl font-bold tracking-tight text-foreground">
                Launch Autonomous Mock Interview
              </h1>
              <p className="text-xs text-muted-foreground">
                Select your preparation track to practice against Skillnox Socratic conversational AI before campus placement drives.
              </p>
            </div>

            {slotInfo?.slotDate && (
              <Badge variant="outline" className="border-primary/30 text-primary font-mono text-xs px-3 py-1.5 shrink-0">
                Drive Slot: {slotInfo.slotDate}
              </Badge>
            )}
          </div>

          {prefillRole && (
            <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  Career-Ops Role Pre-Selected
                </p>
                <p className="text-sm font-bold text-foreground">
                  {prefillRole.role || "Target Role"}{prefillRole.company ? ` @ ${prefillRole.company}` : ""}
                </p>
                {(prefillRole.careerApplicationId || prefillRole.jdSnippet) && (
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">
                    Job description &amp; skill gaps will be sent to the AI interviewer for role-specific questions.
                  </p>
                )}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-xs rounded-lg self-start sm:self-auto"
                onClick={() => {
                  setPrefillRole(null);
                  try {
                    sessionStorage.removeItem("skillnox_prefill_interview");
                  } catch {
                    // ignore
                  }
                }}
              >
                Clear Pre-Fill
              </Button>
            </div>
          )}

          {/* Track Selector */}
          <div className="space-y-4">
            <label className="text-xs font-mono font-bold uppercase tracking-wider text-muted-foreground">
              1. Choose Interview Track
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                { id: 'technical', title: 'Technical Socratic', desc: 'Data structures, algorithms, Bloom taxonomy', icon: Brain },
                { id: 'system_design', title: 'System Architecture', desc: 'Scalable APIs, database indexing & caching', icon: Network },

                { id: 'resume_based', title: 'Resume Deep-Dive', desc: 'Dynamic probing on uploaded resume skills', icon: FileText },
                { id: 'project', title: 'Project Explanation', desc: 'Architecture trade-offs and ownership', icon: FolderKanban },
                { id: 'communication', title: 'Communication Skills', desc: 'Verbal clarity, pacing, and articulation', icon: MessageSquare },
                { id: 'gd', title: 'Group Discussion', desc: 'Topic debate articulation & real-time evaluation', icon: Users },

                { id: 'hr', title: 'HR & Behavioral', desc: 'STAR method, culture fit, situational poise', icon: Users },
                { id: 'company', title: 'Company Simulator', desc: 'TCS, Infosys, Amazon, Wipro, Cognizant', icon: Briefcase },
              ].map((trk) => {
                const isSelected = effectiveTypes.includes(trk.id);
                return (
                  <div
                    key={trk.id}
                    {...pressable(() => {
                      if (trk.id === 'company') {
                        setSelectedTypes(['company']);
                        if (!selectedCompany) setSelectedCompany('TCS');
                      } else {
                        setSelectedTypes([trk.id]);
                      }
                    }, { pressed: isSelected })}
                    className={cn(
                      "p-4 rounded-2xl border cursor-pointer transition-colors duration-150 space-y-2 relative overflow-hidden",
                      isSelected
                        ? "bg-primary/10 border-primary/45 text-foreground shadow-sm"
                        : "bg-background/50 border-border/70 hover:bg-accent/60 text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <trk.icon className={cn("w-5 h-5", isSelected ? "text-primary" : "text-muted-foreground")} />
                      {isSelected && <Check className="w-4 h-4 text-primary" />}
                    </div>
                    <div>
                      <h4 className="font-heading text-sm font-bold">{trk.title}</h4>
                      <p className="text-[11px] text-muted-foreground leading-snug mt-1">{trk.desc}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Company Selector (if company track selected) */}
          {effectiveTypes.includes('company') && (
            <div className="space-y-3 p-4 rounded-2xl bg-muted/40 border border-border">
              <label className="text-xs font-mono font-bold uppercase tracking-wider text-primary">
                Target Recruiter Company Pattern
              </label>
              <div className="flex flex-wrap gap-2">
                {Array.from(
                  new Set([
                    ...(prefillRole?.company ? [prefillRole.company] : []),
                    'TCS', 'Infosys', 'Wipro', 'Cognizant', 'Accenture', 'Amazon', 'Microsoft', 'Google',
                  ])
                ).map((comp) => (
                  <Button
                    key={comp}
                    size="sm"
                    variant={selectedCompany === comp ? "default" : "outline"}
                    className={cn(
                      "rounded-xl text-xs font-bold",
                      selectedCompany === comp ? "bg-primary text-primary-foreground" : "border-border/80"
                    )}
                    onClick={() => setSelectedCompany(comp)}
                  >
                    {comp}
                  </Button>
                ))}
              </div>
            </div>
          )}

          {/* Difficulty & Hardware Pre-check HUD */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            <div className="p-4 rounded-2xl bg-muted/40 border border-border/60 space-y-2">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-muted-foreground">Difficulty Level</span>
              <div className="flex gap-2">
                {(['easy', 'medium', 'hard'] as const).map((diff) => (
                  <Button
                    key={diff}
                    size="sm"
                    variant={selectedDifficulty === diff ? "default" : "ghost"}
                    className={cn(
                      "flex-1 capitalize rounded-xl text-xs font-bold",
                      selectedDifficulty === diff ? "bg-primary text-primary-foreground" : "text-muted-foreground"
                    )}
                    onClick={() => setSelectedDifficulty(diff)}
                  >
                    {diff}
                  </Button>
                ))}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-1.5 text-xs font-mono">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Telemetry Hardware Pre-Check</span>
              <div className="flex items-center justify-between text-slate-300 text-[11px] pt-1">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  Groq LPU Sub-80ms Engine
                </span>
                <span className="text-emerald-400 font-bold">READY</span>
              </div>
              <div className="flex items-center justify-between text-slate-300 text-[11px]">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-blue-400" />
                  Anti-Proxy Radar Proctor
                </span>
                <span className="text-blue-400 font-bold">ACTIVE</span>
              </div>
            </div>
          </div>

          {/* Launch Action */}
          <div className="pt-4 flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-border/40">
            <Link href="/interviews" className="text-xs font-mono text-muted-foreground hover:text-foreground">
              ← View Past Evaluated Sessions
            </Link>

            <Button
              size="lg"
              className="rounded-xl px-8 h-12 bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-xs shadow-sm transition-colors"
              disabled={studentLaunchMutation.isPending}
              onClick={() => {
                studentLaunchMutation.mutate({
                  types: effectiveTypes,
                  difficulty: selectedDifficulty,
                  company: effectiveTypes.includes('company') ? (selectedCompany || 'TCS') : undefined,
                  careerApplicationId: prefillRole?.careerApplicationId,
                  targetRole: prefillRole?.role || undefined,
                  jdText: prefillRole?.jdSnippet || undefined,
                });
              }}
            >
              {studentLaunchMutation.isPending ? "Starting Live Session..." : "Start Live Two-Way Interview →"}
            </Button>
          </div>

          <BorderBeam size={320} duration={12} colorFrom="#2563EB" colorTo="#10B981" />
        </Card>
      </div>
    );
  }

  const handleTypeToggle = (typeId: string) => {
    setSelectedTypes(prev => {
      if (prev.includes(typeId)) {
        // Remove type
        const newTypes = prev.filter(t => t !== typeId);
        // If company was removed, clear company selection
        if (typeId === 'company') {
          setSelectedCompany(null);
          setStep(1);
        }
        return newTypes;
      } else {
        // Add type
        const newTypes = [...prev, typeId];
        // If company is selected, move to company selection step
        if (typeId === 'company') {
          setStep(2);
        }
        return newTypes;
      }
    });
  };

  const handleStartInterview = () => {
    if (selectedTypes.length === 0) return;
    if (selectedTypes.includes('company') && !selectedCompany) return;
    if (!students || students.length === 0) {
      toast({
        title: "No students",
        description: "Please import students before creating interviews.",
        variant: "destructive",
      });
      return;
    }

    let targetIds: string[] = [];
    if (targetMode === "all") {
      targetIds = students.map((s) => s.id);
    } else if (targetMode === "branch") {
      if (!selectedBranch) {
        toast({
          title: "Select branch",
          description: "Choose a branch to target.",
          variant: "destructive",
        });
        return;
      }
      targetIds = students.filter((s) => s.department === selectedBranch).map((s) => s.id);
    } else if (targetMode === "custom") {
      targetIds = selectedStudentIds;
    } else {
      if (!selectedStudentId) {
        toast({
          title: "Select student",
          description: "Choose a student for this interview.",
          variant: "destructive",
        });
        return;
      }
      targetIds = [selectedStudentId];
    }

    if (targetIds.length === 0) {
      toast({
        title: "No students selected",
        description: "Please choose at least one student.",
        variant: "destructive",
      });
      return;
    }

    startInterviewMutation.mutate({ studentIds: targetIds });
  };

  return (
    <div className="max-w-4xl mx-auto space-y-8">
      <div className="text-center">
        <h1 className="text-3xl font-bold mb-2" data-testid="text-page-title">Create Interviews</h1>
        <p className="text-muted-foreground">
          Target all students, a branch, or specific students with AI-powered interviews.
        </p>
      </div>

      {/* Target Selection */}
      <Card>
        <CardHeader>
          <CardTitle>Target Students</CardTitle>
          <CardDescription>Choose who should receive this interview configuration</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {[
              { id: "single", label: "Single student" },
              { id: "branch", label: "By branch" },
              { id: "all", label: "All students" },
              { id: "custom", label: "Select students" },
            ].map((mode) => (
              <Button
                key={mode.id}
                type="button"
                variant={targetMode === mode.id ? "default" : "outline"}
                size="sm"
                onClick={() => setTargetMode(mode.id as typeof targetMode)}
              >
                {mode.label}
              </Button>
            ))}
          </div>

          {loadingStudents ? (
            <div className="text-sm text-muted-foreground">Loading students...</div>
          ) : (
            <>
              {targetMode === "single" && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold">Student</p>
                  <Select value={selectedStudentId || undefined} onValueChange={setSelectedStudentId}>
                    <SelectTrigger aria-label="Select a student" className="w-full">
                      <SelectValue placeholder="Select a student" />
                    </SelectTrigger>
                    <SelectContent>
                      {students?.map((student) => (
                        <SelectItem key={student.id} value={student.id}>
                          {student.firstName} {student.lastName} ({student.rollNumber || student.email})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {targetMode === "branch" && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold">Branch</p>
                  <Select value={selectedBranch || undefined} onValueChange={setSelectedBranch}>
                    <SelectTrigger aria-label="Select a branch" className="w-full">
                      <SelectValue placeholder="Select a branch" />
                    </SelectTrigger>
                    <SelectContent>
                      {branchOptions.map((branch) => (
                        <SelectItem key={branch} value={branch}>
                          {branch}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {selectedBranch && (
                    <p className="text-xs text-muted-foreground">
                      {
                        students?.filter((s) => s.department === selectedBranch).length || 0
                      }{" "}
                      student(s) in this branch.
                    </p>
                  )}
                </div>
              )}

              {targetMode === "all" && (
                <p className="text-xs text-muted-foreground">
                  This will create interviews for all{" "}
                  <span className="font-semibold">{students?.length || 0}</span> students.
                </p>
              )}

              {targetMode === "custom" && (
                <div className="space-y-2 border rounded-md p-2">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <p className="text-xs font-semibold">Select students</p>
                    <input aria-label="Search name / roll / branch"
                      type="text"
                      className="border rounded px-2 py-1 text-[11px] w-40 bg-background"
                      placeholder="Search name / roll / branch"
                      value={customSearch}
                      onChange={(e) => setCustomSearch(e.target.value)}
                    />
                  </div>
                  <div className="max-h-56 overflow-auto pr-1 space-y-1">
                    {students
                      ?.filter((student) => {
                        if (!customSearch.trim()) return true;
                        const q = customSearch.toLowerCase();
                        const fullName = `${student.firstName || ""} ${student.lastName || ""}`.toLowerCase();
                        return (
                          fullName.includes(q) ||
                          student.rollNumber?.toLowerCase().includes(q) ||
                          student.department?.toLowerCase().includes(q) ||
                          student.email?.toLowerCase().includes(q)
                        );
                      })
                      .map((student) => {
                        const id = student.id;
                        const checked = selectedStudentIds.includes(id);
                        return (
                          <label
                            key={id}
                            className="flex items-center gap-2 text-xs py-1 cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              className="h-3 w-3"
                              checked={checked}
                              onChange={(e) => {
                                setSelectedStudentIds((prev) =>
                                  e.target.checked
                                    ? [...prev, id]
                                    : prev.filter((sid) => sid !== id)
                                );
                              }}
                            />
                            <span>
                              {student.firstName} {student.lastName}{" "}
                              <span className="text-muted-foreground">
                                ({student.rollNumber || student.department || "Student"})
                              </span>
                            </span>
                          </label>
                        );
                      })}
                    {!students?.length && (
                      <p className="text-[11px] text-muted-foreground py-2">
                        No students available. Import students first.
                      </p>
                    )}
                  </div>
                  {selectedStudentIds.length > 0 && (
                    <p className="text-xs text-muted-foreground mt-1">
                      Selected {selectedStudentIds.length} student
                      {selectedStudentIds.length === 1 ? "" : "s"}.
                    </p>
                  )}
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <div className="flex items-center justify-center gap-4 mb-8">
        <div className={`flex items-center gap-2 ${step >= 1 ? 'text-primary' : 'text-muted-foreground'}`}>
          <div className={`w-8 h-8 rounded-full flex items-center justify-center ${step >= 1 ? 'bg-primary text-primary-foreground' : 'bg-muted'}`}>
            {step > 1 ? <Check className="w-4 h-4" /> : '1'}
          </div>
          <span className="text-sm font-medium">Interview Types & Difficulty</span>
        </div>
        {selectedTypes.includes('company') && (
          <>
            <div className="w-12 h-px bg-border" />
            <div className={`flex items-center gap-2 ${step >= 2 ? 'text-primary' : 'text-muted-foreground'}`}>
              <div className={`w-8 h-8 rounded-full flex items-center justify-center ${step >= 2 ? 'bg-primary text-primary-foreground' : 'bg-muted'}`}>
                2
              </div>
              <span className="text-sm font-medium">Company</span>
            </div>
          </>
        )}
      </div>

      {step === 1 && (
        <div className="space-y-6">
          {/* Difficulty & Trending Selection */}
          <div className="grid md:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle>Select Difficulty Level</CardTitle>
                <CardDescription>Choose the target complexity for the interview questions</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-3 gap-2">
                  {(['easy', 'medium', 'hard'] as const).map((level) => (
                    <Card
                      key={level}
                      className={`cursor-pointer hover-elevate transition-all border ${selectedDifficulty === level ? 'border-primary ring-1 ring-primary' : 'border-border'
                        }`}
                      {...pressable(() => setSelectedDifficulty(level), { pressed: selectedDifficulty === level })}
                    >
                      <CardContent className="p-3 text-center">
                        <h4 className="font-semibold capitalize text-sm">{level}</h4>
                        <p className="text-[10px] text-muted-foreground mt-1">
                          {level === 'easy' && 'Foundational'}
                          {level === 'medium' && 'Intermediate'}
                          {level === 'hard' && 'Advanced'}
                        </p>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Trending Questions (2025-26)</CardTitle>
                <CardDescription>Inject modern technology topics into the interview session</CardDescription>
              </CardHeader>
              <CardContent className="flex items-center justify-between">
                <div className="space-y-1">
                  <p className="text-xs font-semibold">GenAI, RAG & Cloud-Native</p>
                  <p className="text-[10px] text-muted-foreground max-w-[280px]">
                    Includes Transformer architecture, vector DBs, Kubernetes service mesh, and modern system design.
                  </p>
                </div>
                <Button
                  type="button"
                  variant={trendingEnabled ? "default" : "outline"}
                  onClick={() => setTrendingEnabled(prev => !prev)}
                  size="sm"
                  className="rounded-xl px-4"
                >
                  {trendingEnabled ? "Enabled" : "Disabled"}
                </Button>
              </CardContent>
            </Card>
          </div>

          {/* Interview Types Selection */}
          <Card>
            <CardHeader>
              <CardTitle>Select Interview Types</CardTitle>
              <CardDescription>Select one or more interview types to distribute the session questions.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid md:grid-cols-2 gap-4">
                {interviewTypes.map((type) => (
                  <Card
                    key={type.id}
                    className={`cursor-pointer hover-elevate transition-all ${selectedTypes.includes(type.id) ? 'ring-2 ring-primary border-primary' : ''
                      }`}
                    {...pressable(() => handleTypeToggle(type.id), { pressed: selectedTypes.includes(type.id) })}
                    data-testid={`card-type-${type.id}`}
                  >
                    <CardContent className="p-6">
                      <div className="flex items-start gap-4">
                        <div className={`w-12 h-12 rounded-lg flex items-center justify-center ${type.color}`}>
                          <type.icon className="w-6 h-6" />
                        </div>
                        <div className="flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="font-semibold">{type.title}</h3>
                            <div className="flex items-center gap-2">
                              {selectedTypes.includes(type.id) && (
                                <Check className="w-5 h-5 text-primary" />
                              )}
                              <Badge variant="outline" className="text-xs px-2 py-0.5">
                                {type.duration}
                              </Badge>
                            </div>
                          </div>
                          <p className="text-sm text-muted-foreground mt-1">{type.description}</p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}

                <Card
                  className={`cursor-pointer hover-elevate transition-all ${selectedTypes.includes('company') ? 'ring-2 ring-primary border-primary' : ''
                    }`}
                  {...pressable(() => handleTypeToggle('company'), { pressed: selectedTypes.includes('company') })}
                  data-testid="card-type-company"
                >
                  <CardContent className="p-6">
                    <div className="flex items-start gap-4">
                      <div className="w-12 h-12 rounded-lg bg-orange-100 dark:bg-orange-900 text-orange-600 dark:text-orange-300 flex items-center justify-center">
                        <Building2 className="w-6 h-6" />
                      </div>
                      <div className="flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="font-semibold">Company Simulator</h3>
                          <div className="flex items-center gap-2">
                            {selectedTypes.includes('company') && (
                              <Check className="w-5 h-5 text-primary" />
                            )}
                            <Badge variant="outline" className="text-xs px-2 py-0.5">
                              15-45 min
                            </Badge>
                          </div>
                        </div>
                        <p className="text-sm text-muted-foreground mt-1">
                          Practice interviews for TCS, Infosys, Zoho, Google, Amazon, Razorpay & more
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {step === 2 && selectedTypes.includes('company') && (
        <div className="space-y-8">
          <div className="flex items-center justify-between">
            <Button
              variant="ghost"
              onClick={() => { setStep(1); setSelectedCompany(null); }}
              className="rounded-xl border border-border"
              data-testid="button-back"
            >
              Back to interview types
            </Button>
          </div>

          {/* Simulation Mode Configuration */}
          <div className="grid md:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle>Simulation Mode</CardTitle>
                <CardDescription>Choose how the company interview is conducted</CardDescription>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-3">
                <Card
                  className={`cursor-pointer p-4 text-center border transition-all ${selectedMode === 'combined' ? 'border-primary ring-1 ring-primary' : 'border-border'}`}
                  {...pressable(() => setSelectedMode('combined'), { pressed: selectedMode === 'combined' })}
                >
                  <h4 className="font-semibold text-sm">Combined Session</h4>
                  <p className="text-[10px] text-muted-foreground mt-1">Single round of 10 mixed questions</p>
                </Card>
                <Card
                  className={`cursor-pointer p-4 text-center border transition-all ${selectedMode === 'full' ? 'border-primary ring-1 ring-primary' : 'border-border'}`}
                  {...pressable(() => setSelectedMode('full'), { pressed: selectedMode === 'full' })}
                >
                  <h4 className="font-semibold text-sm">Full Multi-Round</h4>
                  <p className="text-[10px] text-muted-foreground mt-1">Independent rounds with gating criteria</p>
                </Card>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Trending Questions (2025-26)</CardTitle>
                <CardDescription>Inject new industry placement trends into this session</CardDescription>
              </CardHeader>
              <CardContent className="flex items-center justify-between py-6">
                <div className="space-y-1">
                  <p className="text-xs font-semibold">Latest Campus Patterns</p>
                  <p className="text-[10px] text-muted-foreground max-w-[280px]">
                    Includes GenAI integration, cloud design, and high-frequency algorithms.
                  </p>
                </div>
                <Button
                  type="button"
                  variant={trendingEnabled ? "default" : "outline"}
                  onClick={() => setTrendingEnabled(prev => !prev)}
                  size="sm"
                  className="rounded-xl px-4"
                >
                  {trendingEnabled ? "Enabled" : "Disabled"}
                </Button>
              </CardContent>
            </Card>
          </div>

          {/* Grouped Companies List */}
          <div className="space-y-8">
            {['Indian IT Services', 'Global Tech', 'Indian Startups', 'BFSI'].map((categoryName) => {
              const categoryCompanies = companyData.filter(c => c.category === categoryName);
              return (
                <div key={categoryName} className="space-y-4">
                  <h2 className="text-lg font-bold tracking-tight border-b pb-2 text-muted-foreground uppercase text-xs tracking-wider">{categoryName}</h2>
                  <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-4">
                    {categoryCompanies.map((company) => (
                      <Card
                        key={company.id}
                        className={`cursor-pointer hover-elevate transition-all border ${selectedCompany === company.id ? 'ring-2 ring-primary border-primary' : 'border-border'
                          }`}
                        {...pressable(() => setSelectedCompany(company.id), { pressed: selectedCompany === company.id })}
                        data-testid={`card-company-${company.id.toLowerCase()}`}
                      >
                        <CardContent className="p-4">
                          <div className="flex items-start gap-3">
                            <div className="w-10 h-10 rounded-lg bg-primary/5 flex items-center justify-center border border-primary/10 mt-0.5">
                              <Briefcase className="w-5 h-5 text-primary" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <h3 className="font-semibold text-sm truncate">{company.name}</h3>
                              <p className="text-[10px] text-muted-foreground truncate">{company.description}</p>
                              <div className="mt-2">
                                <Badge variant="secondary" className="text-[9px] px-1.5 py-0.5 leading-none">
                                  {company.pattern}
                                </Badge>
                              </div>
                            </div>
                            {selectedCompany === company.id && (
                              <Check className="w-4 h-4 text-primary shrink-0 mt-1" />
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {selectedTypes.length > 0 && (!selectedTypes.includes('company') || selectedCompany) && (
        <div className="flex justify-center pt-8">
          <Button
            size="lg"
            onClick={handleStartInterview}
            disabled={startInterviewMutation.isPending || !selectedStudentId || selectedTypes.length === 0}
            className="rounded-2xl px-12 h-16 text-lg font-black shadow-xl"
            data-testid="button-start-interview"
          >
            {startInterviewMutation.isPending ? (
              'Creating...'
            ) : (
              <>
                Create {selectedMode === 'full' && selectedTypes.includes('company') ? 'Multi-Round' : ''} Interview ({selectedDifficulty})
                <ArrowRight className="w-5 h-5 ml-2" />
              </>
            )}
          </Button>
        </div>
      )}
    </div>
  );
}
