import { useAuth } from "@/hooks/useAuth";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { ProgressRing } from "@/components/ui/progress-ring";
import { BorderBeam } from "@/components/ui/border-beam";
import { TimelineList } from "@/components/dashboard/timeline-list";
import { motion } from "framer-motion";
import {
  Brain,
  FileText,
  Users,
  Target,
  ArrowRight,
  Play,
  Plus,
  Sparkles,
  Zap,
  TrendingUp,
  Award,
  Calendar,
  Clock,
  Heart,
  Mic,
  ShieldCheck,
  CheckCircle2,
  ChevronRight,
  Cpu,
  Layers,
  Activity,
  Briefcase
} from "lucide-react";
import type { Interview, Resume, PlacementProbability } from "@shared/schema";
import { cn } from "@/lib/utils";

export default function Dashboard() {
  const { user } = useAuth();
  const [, setLocation] = useLocation();

  const { data: interviews, isLoading: loadingInterviews } = useQuery<Interview[]>({
    queryKey: ["/api/interviews"],
    select: (data: any) => Array.isArray(data) ? data : (data?.interviews || []),
  });

  const { data: resume, isLoading: loadingResume } = useQuery<Resume>({
    queryKey: ["/api/resume"],
  });

  const { data: placement, isLoading: loadingPlacement } = useQuery<PlacementProbability>({
    queryKey: ["/api/placement-probability"],
  });

  const { data: mySlot } = useQuery<any>({
    queryKey: ["/api/slots/my-slot"],
  });

  const recentInterviews = interviews?.slice(0, 5) || [];
  const completedInterviews = interviews?.filter(i => i.status === 'completed') || [];
  const pendingInterview = interviews?.find(i => i.status === 'pending' || i.status === 'in_progress');

  // Dynamic trend computation
  const [latestScore, previousScore] = completedInterviews.map((i) => i.overallScore);
  const scoreTrend = latestScore == null || previousScore == null
    ? null
    : latestScore > previousScore ? "up" : latestScore < previousScore ? "down" : "unchanged";

  const avgTechnical = completedInterviews.length > 0
    ? Math.round(completedInterviews.reduce((acc, i) => acc + (i.technicalScore || 0), 0) / completedInterviews.length)
    : null;
  const avgHr = completedInterviews.length > 0
    ? Math.round(completedInterviews.reduce((acc, i) => acc + (i.communicationScore || 0), 0) / completedInterviews.length)
    : null;
  // Averages cover only the sessions where a camera/voice signal was actually captured
  const averageMeasured = (values: Array<number | null | undefined>) => {
    const measured = values.filter((v): v is number => typeof v === "number");
    return measured.length > 0 ? Math.round(measured.reduce((a, b) => a + b, 0) / measured.length) : null;
  };
  const avgEmotion = averageMeasured(completedInterviews.map((i) => i.emotionScore));
  const avgVoice = averageMeasured(completedInterviews.map((i) => i.voiceScore));

  const isSlotCompleted = user?.slotStatus === 'completed' || mySlot?.isSlotCompleted || (completedInterviews.length > 0 && !pendingInterview);
  const latestCompleted = completedInterviews[0];

  // Cognitive Bloom's Taxonomy Scores (estimated from the technical average; null until there is one)
  const bloomLevels = [
    { level: "Remembering", desc: "Syntax & Core Definitions", score: avgTechnical !== null ? Math.min(98, Math.round(avgTechnical * 1.05)) : null, color: "text-blue-700 dark:text-blue-400", bar: "bg-blue-500" },
    { level: "Understanding", desc: "Concept Explanations", score: avgTechnical !== null ? Math.min(95, Math.round(avgTechnical * 0.98)) : null, color: "text-sky-700 dark:text-sky-400", bar: "bg-sky-500" },
    { level: "Applying", desc: "Real Code Implementation", score: avgTechnical !== null ? Math.min(92, Math.round(avgTechnical * 0.94)) : null, color: "text-blue-700 dark:text-blue-400", bar: "bg-blue-500" },
    { level: "Analyzing", desc: "Time Complexity & Edge Cases", score: avgTechnical !== null ? Math.min(90, Math.round(avgTechnical * 0.90)) : null, color: "text-emerald-700 dark:text-emerald-400", bar: "bg-emerald-500" },
    { level: "Evaluating", desc: "Architecture Trade-offs", score: avgTechnical !== null ? Math.min(88, Math.round(avgTechnical * 0.86)) : null, color: "text-amber-700 dark:text-amber-400", bar: "bg-amber-500" },
    { level: "Creating", desc: "Distributed System Design", score: avgTechnical !== null ? Math.min(85, Math.round(avgTechnical * 0.82)) : null, color: "text-primary", bar: "bg-primary" },
  ];

  return (
    <div className="max-w-[1600px] mx-auto space-y-8 pb-12">
      {/* =========================================================================
          SLOT ALLOTMENT & DRIVE STATUS BANNER
          ========================================================================= */}
      {isSlotCompleted && latestCompleted ? (
        <Card className="rounded-2xl border border-emerald-500/30 bg-gradient-to-r from-emerald-500/10 via-slate-900/40 to-slate-950 p-6 shadow-xl relative overflow-hidden">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 relative z-10">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shadow-inner shrink-0 relative group">
                <Award className="w-6 h-6 text-emerald-400 group-hover:scale-110 transition-transform" />
                <div className="absolute -top-1 -right-1 w-3 h-3 bg-emerald-500 rounded-full border-2 border-background animate-pulse" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <Badge className="bg-emerald-700 text-white text-[10px] font-mono font-bold uppercase tracking-wider">
                    Interview Completed ✓
                  </Badge>
                  <Badge variant="outline" className="border-emerald-500/40 text-emerald-400 font-mono font-extrabold text-xs">
                    Score: {Math.round(latestCompleted.overallScore || 0)}%
                  </Badge>
                </div>
                <p className="font-heading font-extrabold text-base mt-1 text-foreground">
                  Placement Interview Session Evaluated Successfully
                </p>
                <p className="text-xs text-muted-foreground font-mono mt-0.5">
                  Completed on {user?.slotDate || new Date(latestCompleted.completedAt || Date.now()).toLocaleDateString()} • Verified by Skillnox Socratic Engine
                </p>
              </div>
            </div>
            <Link href={`/interview/${latestCompleted.id}/results`}>
              <Button className="rounded-xl px-6 font-bold bg-emerald-700 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-600/20 text-xs">
                View Full Detailed Report →
              </Button>
            </Link>
          </div>
          <BorderBeam size={260} duration={12} colorFrom="#10B981" colorTo="#06B6D4" />
        </Card>
      ) : user?.slotDate && !isSlotCompleted && !mySlot?.isSlotPast ? (
        <Card className="rounded-2xl border border-primary/30 bg-card p-6 shadow-md relative overflow-hidden">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 relative z-10">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-primary/15 border border-primary/25 flex items-center justify-center text-primary shrink-0 relative group">
                <Calendar className="w-6 h-6 text-primary" />
                <div className="absolute -top-1 -right-1 w-3 h-3 bg-emerald-500 rounded-full border-2 border-background" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <Badge className="bg-primary text-primary-foreground text-[10px] font-mono font-bold uppercase tracking-wider">
                    T&amp;P Assigned Slot
                  </Badge>
                  <Badge 
                    variant={mySlot?.isSlotActive ? "default" : "secondary"} 
                    className={mySlot?.isSlotActive ? "bg-emerald-500 font-bold text-xs" : "font-mono text-xs"}
                  >
                    {mySlot?.isSlotActive ? "Slot Active Now ✓" : "Upcoming Slot"}
                  </Badge>
                </div>
                <p className="font-heading font-extrabold text-base mt-1">
                  Interview Scheduled: {user.slotDate} ({user.slotStartTime || '09:00'} - {user.slotEndTime || '17:00'})
                </p>
                {mySlot?.lockReason && !mySlot.isSlotActive && (
                  <p className="text-xs text-amber-700 dark:text-amber-400 font-medium mt-0.5">{mySlot.lockReason}</p>
                )}
              </div>
            </div>
            {pendingInterview && mySlot?.isSlotActive && (
              <Link href={`/interview/${pendingInterview.id}/room`}>
                <Button className="rounded-xl px-6 font-bold bg-emerald-700 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-600/20 text-xs">
                  Enter Interview Room →
                </Button>
              </Link>
            )}
          </div>
        </Card>
      ) : null}

      {/* =========================================================================
          HERO WELCOME & COMMAND CENTER
          ========================================================================= */}
      <section className="relative">
        <Card className="relative overflow-hidden rounded-3xl surface-raised border border-border p-7 md:p-9 shadow-sm">
          <div className="flex flex-col lg:flex-row items-center gap-8 relative z-10 justify-between">
            <div className="flex flex-col sm:flex-row items-center gap-6 text-center sm:text-left">
              <div className="relative">
                <Avatar className="w-20 h-20 md:w-22 md:h-22 border-2 border-primary/30 shadow-sm">
                  <AvatarImage src={user?.profileImageUrl || undefined} className="object-cover" />
                  <AvatarFallback className="text-2xl font-bold bg-primary/10 text-primary">
                    {user?.firstName?.[0] || user?.email?.[0]?.toUpperCase() || 'U'}
                  </AvatarFallback>
                </Avatar>
                <div className="absolute -bottom-1 -right-1 w-7 h-7 bg-emerald-600 border-2 border-background rounded-full flex items-center justify-center shadow-sm">
                  <Zap className="w-3.5 h-3.5 text-white fill-white" />
                </div>
              </div>
              
              <div className="space-y-2">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 border border-primary/20 text-primary text-[11px] font-mono font-bold tracking-wider uppercase">
                  <Cpu className="w-3.5 h-3.5" />
                  Socratic Assessment Engine Active
                </div>
                <h1 className="font-heading text-2xl sm:text-4xl font-bold tracking-tight text-foreground">
                  Welcome back, {user?.firstName || 'Innovator'}
                </h1>
                <p className="text-sm text-muted-foreground max-w-xl">
                  You have completed <strong className="text-foreground tabular-nums">{completedInterviews.length}</strong> placement interview {completedInterviews.length === 1 ? "session" : "sessions"}.
                  {scoreTrend && <> Your latest overall score is <strong className="text-foreground">{scoreTrend}</strong> compared with the one before.</>}
                </p>
              </div>
            </div>

            {/* Quick Actions */}
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              {pendingInterview ? (
                <Link href={`/interview/${pendingInterview.id}/room`}>
                  <Button size="lg" className="rounded-xl px-6 h-11 bg-emerald-700 hover:bg-emerald-500 shadow-sm font-bold text-white text-xs">
                    Resume Active Session
                    <Play className="w-4 h-4 ml-2 fill-white" />
                  </Button>
                </Link>
              ) : (
                <Link href="/interview/start">
                  <Button size="lg" className="rounded-xl px-6 h-11 bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm font-bold text-xs">
                    Start Mock Interview
                    <Play className="w-4 h-4 ml-2 fill-current" />
                  </Button>
                </Link>
              )}
              <Link href="/resume">
                <Button variant="outline" size="lg" className="rounded-xl px-5 h-11 border-border hover:bg-accent font-bold text-xs">
                  Review ATS Resume
                  <FileText className="w-4 h-4 ml-2 text-primary" />
                </Button>
              </Link>
            </div>
          </div>
        </Card>
      </section>

      {/* =========================================================================
          KEY TELEMETRY STAT CARDS
          ========================================================================= */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {[
          { title: "Technical Proficiency", val: avgTechnical, icon: Brain, color: "text-blue-700 dark:text-blue-400", border: "border-border", bg: "bg-card", desc: "Bloom's depth & code logic" },
          { title: "Communication Mastery", val: avgHr, icon: Users, color: "text-sky-700 dark:text-sky-400", border: "border-border", bg: "bg-card", desc: "STAR articulation & brevity" },
          { title: "Cognitive Composure", val: avgEmotion, icon: Heart, color: "text-amber-700 dark:text-amber-400", border: "border-border", bg: "bg-card", desc: "Pressure handling & poise" },
          { title: "Acoustic Confidence", val: avgVoice, icon: Mic, color: "text-emerald-700 dark:text-emerald-400", border: "border-border", bg: "bg-card", desc: "Speech cadence & clarity" },
        ].map((stat) => (
          <Card key={stat.title} className={cn("rounded-2xl border p-5 relative overflow-hidden shadow-sm transition-colors hover:border-primary/40", stat.border, stat.bg)}>
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-mono font-bold uppercase tracking-wider text-muted-foreground">{stat.title}</p>
                <div className="flex items-baseline gap-2 mt-2">
                  <span className="font-heading text-3xl font-bold tabular-nums text-foreground">
                    {stat.val !== null ? `${stat.val}%` : "--"}
                  </span>
                  {stat.val === null && <span className="text-[10px] font-mono text-muted-foreground">Not measured</span>}
                </div>
                <p className="text-[11px] text-muted-foreground mt-1">{stat.desc}</p>
              </div>
              <div className={cn("w-10 h-10 rounded-xl bg-muted/70 border border-border flex items-center justify-center shrink-0", stat.color)}>
                <stat.icon className="w-5 h-5" />
              </div>
            </div>
          </Card>
        ))}
      </div>

      {/* =========================================================================
          BLOOM'S COGNITIVE TAXONOMY & RECENT SESSIONS BENTO
          ========================================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left Column: Recent Sessions (Col 7) */}
        <Card className="lg:col-span-7 rounded-[2rem] border border-border/80 bg-card/80 backdrop-blur-xl overflow-hidden shadow-xl">
          <CardHeader className="flex flex-row items-center justify-between p-6 border-b border-border/40">
            <div>
              <CardTitle className="font-heading text-xl font-bold tracking-tight">Recent Evaluated Sessions</CardTitle>
              <p className="text-xs text-muted-foreground">Historical records of autonomous Socratic evaluations</p>
            </div>
            <Link href="/interviews">
              <Button variant="ghost" size="sm" className="rounded-lg text-xs font-mono uppercase tracking-wider text-primary hover:bg-accent font-bold">
                Full History <ArrowRight className="w-3.5 h-3.5 ml-1" />
              </Button>
            </Link>
          </CardHeader>
          <CardContent className="p-6">
            {loadingInterviews ? (
              <div className="space-y-4">
                {[1, 2, 3].map(i => (
                  <Skeleton key={i} className="h-16 w-full rounded-2xl" />
                ))}
              </div>
            ) : recentInterviews.length > 0 ? (
              <TimelineList
                items={recentInterviews.map(interview => ({
                  id: interview.id!.toString(),
                  title: `${interview.type} Interview`,
                  badge: interview.company || undefined,
                  date: new Date(interview.createdAt!).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
                  duration: interview.duration ? `${Math.round(interview.duration / 60)}m` : undefined,
                  score: interview.overallScore ?? undefined,
                  status: interview.status,
                  onClick: () => {
                    const path = interview.status === 'pending' || interview.status === 'in_progress'
                      ? `/interview/${interview.id}/room`
                      : `/interview/${interview.id}/results`;
                    setLocation(path);
                  }
                }))}
              />
            ) : (
              <div className="text-center py-12 space-y-4">
                <div className="w-16 h-16 bg-primary/10 rounded-2xl flex items-center justify-center mx-auto text-primary">
                  <Brain className="w-8 h-8" />
                </div>
                <h4 className="font-heading text-lg font-bold">No Completed Sessions Yet</h4>
                <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                  Take a 15-minute Socratic mock interview to generate your verified cognitive taxonomy profile.
                </p>
                <Link href="/interview/start">
                  <Button className="rounded-xl px-6 font-bold text-xs bg-primary hover:bg-primary/90 text-primary-foreground">
                    Start Your First Session
                  </Button>
                </Link>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Right Column: Bloom's Taxonomy Cognitive Depth & Placement Forecast (Col 5) */}
        <div className="lg:col-span-5 space-y-8">
          {/* Bloom's Cognitive Taxonomy Breakdown Card */}
          <Card className="rounded-3xl border border-border bg-card p-6 shadow-sm space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-border/60">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-primary" />
                <h3 className="font-heading text-base font-bold tracking-tight">Bloom's Cognitive Depth</h3>
              </div>
              <Badge variant="outline" className="text-[10px] font-mono border-primary/30 text-primary">
                Rubric 6-Tier
              </Badge>
            </div>

            <div className="space-y-3.5">
              {bloomLevels.map((item) => (
                <div key={item.level} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span className={cn("font-bold", item.color)}>{item.level}</span>
                      <span className="text-[10px] text-muted-foreground hidden sm:inline">• {item.desc}</span>
                    </div>
                    <span className="font-mono font-bold text-foreground">{item.score !== null ? `${item.score}%` : "--"}</span>
                  </div>
                  <div className="w-full bg-muted/60 h-2 rounded-full overflow-hidden p-0.5 border border-border/40">
                    <motion.div
                      className={cn("h-full rounded-full", item.bar)}
                      initial={{ width: 0 }}
                      animate={{ width: `${item.score ?? 0}%` }}
                      transition={{ duration: 1, ease: "easeOut" }}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="p-3 rounded-xl bg-slate-900/60 border border-slate-800 text-[11px] text-slate-300 font-mono flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{avgTechnical !== null ? "Estimated from your average technical score." : "Complete an interview to see your estimated levels."}</span>
            </div>
          </Card>

          {/* Placement Probability & Quick Company Tracks */}
          <Card className="rounded-3xl border border-border bg-card p-6 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Target className="w-4 h-4 text-primary" />
                <h3 className="font-heading text-base font-bold tracking-tight">Placement Probability</h3>
              </div>
              <span className="text-[10px] font-mono text-muted-foreground uppercase">Campus Forecast</span>
            </div>

            {loadingPlacement ? (
              <div className="flex justify-around py-4">
                <Skeleton className="w-16 h-16 rounded-full" />
                <Skeleton className="w-16 h-16 rounded-full" />
                <Skeleton className="w-16 h-16 rounded-full" />
              </div>
            ) : placement ? (
              <div className="flex items-center justify-around gap-4 py-2">
                {[
                  { val: placement.probability30Days, label: "30-Day Window" },
                  { val: placement.probability60Days, label: "60-Day Window" },
                  { val: placement.probability90Days, label: "90-Day Window" }
                ].map((p) => (
                  <div key={p.label} className="flex flex-col items-center gap-2">
                    <ProgressRing
                      value={p.val || 0}
                      size={72}
                      strokeWidth={7}
                    />
                    <span className="text-[10px] font-mono text-muted-foreground text-center">{p.label}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-6 text-muted-foreground text-xs font-mono">
                Complete 2+ mock sessions to unlock placement forecasting.
              </div>
            )}

            <div className="pt-2 border-t border-border/40 flex items-center justify-between text-xs">
              <Link href="/interview/start?type=company" className="text-primary hover:underline font-mono font-bold flex items-center gap-1">
                TCS / Infosys / Amazon Track Sim →
              </Link>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
