import {
  users,
  resumes,
  jobDescriptions,
  scannedJobs,
  careerApplications,
  interviews,
  interviewQuestions,
  personalityAssessments,
  placementProbabilities,
  gdSessions,
  systemLogs,
  globalSettings,
  scheduledCampaigns,
  type User,
  type UpsertUser,
  type Resume,
  type InsertResume,
  type JobDescription,
  type InsertJobDescription,
  type ScannedJob,
  type InsertScannedJob,
  type CareerApplication,
  type InsertCareerApplication,
  type Interview,
  type InsertInterview,
  type InterviewQuestion,
  type InsertInterviewQuestion,
  type PersonalityAssessment,
  type InsertPersonalityAssessment,
  type PlacementProbability,
  type InsertPlacementProbability,
  type GdSession,
  type InsertGdSession,
  type GlobalSetting,
  type InsertGlobalSetting,
  type ScheduledCampaign,
  type InsertScheduledCampaign,
} from "@shared/schema";
import { db } from "./db";
import { eq, desc, and, or, ilike, inArray, notInArray, gte, lte, isNull, lt, sql } from "drizzle-orm";
import { cacheGetJson, cacheSetJson, cacheDel, publishCacheEvent, subscribeCacheEvent } from "./redis";

const globalSettingsL1 = new Map<string, { value: GlobalSetting | null; expiresAt: number }>();
let settingsSubInit = false;
function ensureSettingsSubscription() {
  if (settingsSubInit) return;
  settingsSubInit = true;
  subscribeCacheEvent("settings:evict", (msg: { key?: string }) => {
    if (msg?.key) globalSettingsL1.delete(msg.key);
    else globalSettingsL1.clear();
  });
}

export interface ScannedJobsFeedParams {
  userId?: string;
  query?: string;
  ats?: string;
  experienceBand?: string; // all | intern | fresher_entry | mid | senior
  archetype?: string;
  company?: string;
  remoteOnly?: boolean;
  pinnedOnly?: boolean;
  freshDays?: number;
  maxYears?: number;
  limit?: number;
  offset?: number;
}

export interface ScannedJobLightweight {
  id: string;
  dedupKey: string;
  canonicalUrl: string;
  sourceUrl: string;
  jdContentHash: string | null;
  jdSimhash: string | null;
  ats: string;
  boardSlug: string | null;
  externalPostingId: string | null;
  boardName: string | null;
  boardUrl: string | null;
  company: string;
  title: string;
  location: string | null;
  department: string | null;
  isRemote: boolean;
  archetype: string | null;
  experienceBand: string;
  minYearsRequired: number | null;
  maxYearsRequired: number | null;
  yearsStatus: string | null;
  yearsDisplay: string | null;
  mustHaveSkills: string[] | null;
  niceToHaveSkills: string[] | null;
  liveStatus: string;
  closureCode: string | null;
  isPinned: boolean;
  clarityScore: number | null;
  softVerbHeavy: boolean;
  isArchived: boolean;
  isHydrated: boolean;
  postedAt: Date | null;
  jdHydratedAt: Date | null;
  lastCheckedAt: Date | null;
  lastScannedAt: Date | null;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface StudentMatchedAppSummary {
  applicationId: string;
  careerOpsScore: number | null;
  baselineMatchScore: number | null;
  tailoredMatchScore: number | null;
  decision: string;
  decisionBand: string | null;
  status: string;
  hasTailoredPdf: boolean;
  resumeContentHash: string | null;
  jdContentHash: string | null;
  updatedAt: Date | null;
}

export type ScannedJobWithStudentApp = ScannedJobLightweight & {
  studentApplication: StudentMatchedAppSummary | null;
};

export interface ScannedJobsFullStats {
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
  topCompanies: Array<{ company: string; count: number }>;
  archetypes: Array<{ archetype: string; count: number }>;
}

export interface AdminCareerOpsApplicationRow {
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
  updatedAt: Date | null;
}

export interface IStorage {
  // User operations
  getUser(id: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  getUserByRollNumber(rollNumber: string): Promise<User | undefined>;
  upsertUser(user: UpsertUser): Promise<User>;
  getAllUsers(): Promise<User[]>;
  getStudents(limit?: number, offset?: number): Promise<User[]>;
  getStudentCount(): Promise<number>;
  updateUserInterviewCount(userId: string): Promise<void>;
  updateUser(id: string, data: Partial<UpsertUser>): Promise<User>;
  deleteUser(id: string): Promise<void>;

  // Resume operations
  getResumeByUserId(userId: string): Promise<Resume | undefined>;
  createResume(resume: InsertResume): Promise<Resume>;
  updateResume(id: string, data: Partial<InsertResume>): Promise<Resume>;

  // Job Description operations
  getJobDescriptionsByUserId(userId: string): Promise<JobDescription[]>;
  getJobDescription(id: string): Promise<JobDescription | undefined>;
  createJobDescription(jd: InsertJobDescription): Promise<JobDescription>;
  updateJobDescription(id: string, data: Partial<InsertJobDescription>): Promise<JobDescription>;

  // Scanned Jobs Catalog operations
  upsertScannedJobsBatch(items: InsertScannedJob[]): Promise<ScannedJob[]>;
  getScannedJobById(id: string): Promise<ScannedJob | undefined>;
  getScannedJobByDedupKey(dedupKey: string): Promise<ScannedJob | undefined>;
  getScannedJobsByBoardUrl(boardUrl: string, maxAgeMs?: number): Promise<ScannedJob[]>;
  updateScannedJob(id: string, data: Partial<InsertScannedJob>): Promise<ScannedJob>;
  tryAcquireScannedJobHydrationLease(jobId: string, leaseSeconds?: number): Promise<boolean>;
  getScannedJobsFeed(params: ScannedJobsFeedParams): Promise<{ items: ScannedJobWithStudentApp[]; total: number }>;
  getScannedJobsLightweightIndex(): Promise<ScannedJobLightweight[]>;
  getStudentMatchedApplicationsMap(userId: string, jobIds: string[]): Promise<Map<string, StudentMatchedAppSummary>>;
  getAdminScannedJobsList(params: {
    statusFilter?: "active" | "pinned" | "senior" | "archived" | "expired" | "all";
    query?: string;
    experienceBand?: string;
    limit?: number;
    offset?: number;
  }): Promise<{ items: ScannedJobLightweight[]; total: number }>;
  bulkUpdateScannedJobs(params: {
    ids?: string[];
    action: "pin" | "unpin" | "archive" | "restore" | "expire" | "archive_senior";
  }): Promise<number>;
  getAdminCareerOpsOverview(): Promise<{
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
    recentApplications: AdminCareerOpsApplicationRow[];
  }>;
  markMissingBoardJobsExpired(boardUrl: string, activeDedupKeys: string[]): Promise<number>;
  archiveStaleScannedJobs(olderThanDays?: number): Promise<number>;
  getScannedJobsStats(): Promise<ScannedJobsFullStats>;

  // Career-Ops Applications operations
  getCareerApplicationsByUserId(userId: string): Promise<CareerApplication[]>;
  getCareerApplication(id: string): Promise<CareerApplication | undefined>;
  findCachedCareerApplication(
    userId: string,
    scannedJobId: string,
    resumeContentHash: string,
    jdContentHash?: string | null,
  ): Promise<CareerApplication | undefined>;
  upsertCachedCareerApplication(app: InsertCareerApplication): Promise<CareerApplication>;
  createCareerApplication(app: InsertCareerApplication): Promise<CareerApplication>;
  updateCareerApplication(id: string, data: Partial<InsertCareerApplication>): Promise<CareerApplication>;
  deleteCareerApplication(id: string): Promise<void>;

  // Interview operations
  getInterviewsByUserId(userId: string, limit?: number, offset?: number): Promise<Interview[]>;
  getInterviewById(id: string): Promise<Interview | undefined>;
  createInterview(interview: InsertInterview): Promise<Interview>;
  updateInterview(id: string, data: Partial<InsertInterview>): Promise<Interview>;
  getAllInterviews(limit?: number, offset?: number): Promise<Interview[]>;
  getInterviewCount(userId?: string): Promise<number>;

  // Interview Questions operations
  getQuestionsByInterviewId(interviewId: string): Promise<InterviewQuestion[]>;
  getQuestionsByInterviewIds(interviewIds: string[]): Promise<InterviewQuestion[]>;
  createInterviewQuestion(question: InsertInterviewQuestion): Promise<InterviewQuestion>;
  createInterviewQuestionsBulk(questionsList: InsertInterviewQuestion[]): Promise<InterviewQuestion[]>;
  getInterviewQuestionById(id: string): Promise<InterviewQuestion | undefined>;
  updateInterviewQuestion(id: string, data: Partial<InsertInterviewQuestion>): Promise<InterviewQuestion>;

  // Personality Assessment operations
  getPersonalityByUserId(userId: string): Promise<PersonalityAssessment | undefined>;
  createPersonalityAssessment(assessment: InsertPersonalityAssessment): Promise<PersonalityAssessment>;
  updatePersonalityAssessment(id: string, data: Partial<InsertPersonalityAssessment>): Promise<PersonalityAssessment>;

  // Placement Probability operations
  getPlacementProbabilityByUserId(userId: string): Promise<PlacementProbability | undefined>;
  createPlacementProbability(prob: InsertPlacementProbability): Promise<PlacementProbability>;
  updatePlacementProbability(id: string, data: Partial<InsertPlacementProbability>): Promise<PlacementProbability>;

  // GD Session operations
  getGdSessionsByUserId(userId: string): Promise<GdSession[]>;
  createGdSession(session: InsertGdSession): Promise<GdSession>;
  updateGdSession(id: string, data: Partial<InsertGdSession>): Promise<GdSession>;

  // Analytics
  getAverageScores(): Promise<{ technical: number; hr: number; gd: number; overall: number }>;
  getSkillGapAnalysis(): Promise<{ skill: string; count: number }[]>;

  // Global Settings
  getGlobalSettings(): Promise<GlobalSetting[]>;
  getGlobalSetting(key: string): Promise<GlobalSetting | undefined>;
  setGlobalSetting(key: string, value: string, description?: string): Promise<GlobalSetting>;

  // Scheduled Campaign operations
  getScheduledCampaigns(): Promise<ScheduledCampaign[]>;
  getDueScheduledCampaigns(now?: Date): Promise<ScheduledCampaign[]>;
  createScheduledCampaign(campaign: InsertScheduledCampaign): Promise<ScheduledCampaign>;
  deleteScheduledCampaign(id: string): Promise<void>;
  updateScheduledCampaign(id: string, data: Partial<InsertScheduledCampaign>): Promise<ScheduledCampaign>;
  getInterviewByShareToken(shareToken: string): Promise<Interview | undefined>;
}

export class DatabaseStorage implements IStorage {
  // User operations
  async getUser(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async upsertUser(userData: UpsertUser): Promise<User> {
    // If id is provided, try to update, otherwise insert
    if (userData.id) {
      const [user] = await db
        .insert(users)
        .values(userData)
        .onConflictDoUpdate({
          target: users.id,
          set: {
            ...userData,
            updatedAt: new Date(),
          },
        })
        .returning();
      return user;
    } else {
      // Insert new user
      const [user] = await db
        .insert(users)
        .values(userData)
        .returning();
      return user;
    }
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    if (!email) return undefined;
    const [user] = await db.select().from(users).where(sql`LOWER(${users.email}) = LOWER(${email})`);
    return user;
  }

  async getUserByRollNumber(rollNumber: string): Promise<User | undefined> {
    if (!rollNumber) return undefined;
    const [user] = await db.select().from(users).where(sql`LOWER(${users.rollNumber}) = LOWER(${rollNumber})`);
    return user;
  }

  async getAllUsers(): Promise<User[]> {
    return await db.select().from(users).orderBy(desc(users.createdAt));
  }

  async getStudents(limit?: number, offset?: number): Promise<User[]> {
    let query = db.select().from(users).where(eq(users.role, 'student')).orderBy(desc(users.createdAt));

    if (limit !== undefined) {
      query = query.limit(limit) as any;
    }
    if (offset !== undefined) {
      query = query.offset(offset) as any;
    }

    return await query;
  }

  async getStudentCount(): Promise<number> {
    const [result] = await db.select({ count: sql<number>`COUNT(*)::int` }).from(users).where(eq(users.role, 'student'));
    return result?.count || 0;
  }

  async updateUser(id: string, data: Partial<UpsertUser>): Promise<User> {
    const [updated] = await db.update(users).set({
      ...data,
      updatedAt: new Date(),
    }).where(eq(users.id, id)).returning();
    return updated;
  }

  async deleteUser(id: string): Promise<void> {
    // Release referencing rows without CASCADE before deleting user cleanly
    await db.update(systemLogs).set({ userId: null }).where(eq(systemLogs.userId, id));
    await db.delete(careerApplications).where(eq(careerApplications.userId, id));
    await db.delete(users).where(eq(users.id, id));
  }

  async updateUserInterviewCount(userId: string): Promise<void> {
    await db
      .update(users)
      .set({
        interviewCount: sql`${users.interviewCount} + 1`,
        updatedAt: new Date()
      })
      .where(eq(users.id, userId));
  }

  // Resume operations
  async getResumeByUserId(userId: string): Promise<Resume | undefined> {
    const [resume] = await db.select().from(resumes).where(eq(resumes.userId, userId)).orderBy(desc(resumes.createdAt)).limit(1);
    return resume;
  }

  async createResume(resume: InsertResume): Promise<Resume> {
    const [newResume] = await db.insert(resumes).values(resume).returning();
    return newResume;
  }

  async updateResume(id: string, data: Partial<InsertResume>): Promise<Resume> {
    const [updated] = await db.update(resumes).set(data).where(eq(resumes.id, id)).returning();
    return updated;
  }

  // Job Description operations
  async getJobDescriptionsByUserId(userId: string): Promise<JobDescription[]> {
    return await db.select().from(jobDescriptions).where(eq(jobDescriptions.userId, userId)).orderBy(desc(jobDescriptions.createdAt));
  }

  async getJobDescription(id: string): Promise<JobDescription | undefined> {
    const [jd] = await db.select().from(jobDescriptions).where(eq(jobDescriptions.id, id));
    return jd;
  }

  async createJobDescription(jd: InsertJobDescription): Promise<JobDescription> {
    const [newJd] = await db.insert(jobDescriptions).values(jd).returning();
    return newJd;
  }

  async updateJobDescription(id: string, data: Partial<InsertJobDescription>): Promise<JobDescription> {
    const [updated] = await db.update(jobDescriptions).set(data).where(eq(jobDescriptions.id, id)).returning();
    return updated;
  }

  // Scanned Jobs Catalog operations
  async upsertScannedJobsBatch(items: InsertScannedJob[]): Promise<ScannedJob[]> {
    if (!items.length) return [];
    // Deduplicate within the same batch by dedupKey (last writer wins) so Postgres ON CONFLICT never hits duplicate target rows in one INSERT
    const byKey = new Map<string, InsertScannedJob>();
    for (const item of items) {
      if (item.dedupKey) byKey.set(item.dedupKey, item);
    }
    const deduped = Array.from(byKey.values());
    const results: ScannedJob[] = [];
    const CHUNK_SIZE = 100;

    for (let i = 0; i < deduped.length; i += CHUNK_SIZE) {
      const chunk = deduped.slice(i, i + CHUNK_SIZE);
      const now = new Date();
      const rows = await db
        .insert(scannedJobs)
        .values(chunk.map((row) => ({
          ...row,
          lastScannedAt: row.lastScannedAt ?? now,
          lastCheckedAt: row.lastCheckedAt ?? now,
          updatedAt: now,
        })))
        .onConflictDoUpdate({
          target: scannedJobs.dedupKey,
          set: {
            canonicalUrl: sql`EXCLUDED.canonical_url`,
            sourceUrl: sql`EXCLUDED.source_url`,
            ats: sql`EXCLUDED.ats`,
            boardSlug: sql`COALESCE(EXCLUDED.board_slug, ${scannedJobs.boardSlug})`,
            externalPostingId: sql`COALESCE(EXCLUDED.external_posting_id, ${scannedJobs.externalPostingId})`,
            boardName: sql`COALESCE(EXCLUDED.board_name, ${scannedJobs.boardName})`,
            boardUrl: sql`COALESCE(EXCLUDED.board_url, ${scannedJobs.boardUrl})`,
            company: sql`EXCLUDED.company`,
            title: sql`EXCLUDED.title`,
            location: sql`COALESCE(EXCLUDED.location, ${scannedJobs.location})`,
            department: sql`COALESCE(EXCLUDED.department, ${scannedJobs.department})`,
            isRemote: sql`EXCLUDED.is_remote`,
            archetype: sql`COALESCE(EXCLUDED.archetype, ${scannedJobs.archetype})`,
            experienceBand: sql`CASE WHEN EXCLUDED.clean_jd_text IS NOT NULL THEN EXCLUDED.experience_band ELSE COALESCE(${scannedJobs.experienceBand}, EXCLUDED.experience_band) END`,
            minYearsRequired: sql`COALESCE(EXCLUDED.min_years_required, ${scannedJobs.minYearsRequired})`,
            maxYearsRequired: sql`COALESCE(EXCLUDED.max_years_required, ${scannedJobs.maxYearsRequired})`,
            yearsStatus: sql`COALESCE(EXCLUDED.years_status, ${scannedJobs.yearsStatus})`,
            yearsDisplay: sql`COALESCE(EXCLUDED.years_display, ${scannedJobs.yearsDisplay})`,
            mustHaveSkills: sql`CASE WHEN EXCLUDED.must_have_skills IS NOT NULL AND cardinality(EXCLUDED.must_have_skills) > 0 THEN EXCLUDED.must_have_skills ELSE COALESCE(${scannedJobs.mustHaveSkills}, EXCLUDED.must_have_skills) END`,
            niceToHaveSkills: sql`CASE WHEN EXCLUDED.nice_to_have_skills IS NOT NULL AND cardinality(EXCLUDED.nice_to_have_skills) > 0 THEN EXCLUDED.nice_to_have_skills ELSE COALESCE(${scannedJobs.niceToHaveSkills}, EXCLUDED.nice_to_have_skills) END`,
            jdText: sql`COALESCE(EXCLUDED.jd_text, ${scannedJobs.jdText})`,
            cleanJdText: sql`COALESCE(EXCLUDED.clean_jd_text, ${scannedJobs.cleanJdText})`,
            jdContentHash: sql`COALESCE(EXCLUDED.jd_content_hash, ${scannedJobs.jdContentHash})`,
            jdSimhash: sql`COALESCE(EXCLUDED.jd_simhash, ${scannedJobs.jdSimhash})`,
            postingGuardMeta: sql`COALESCE(EXCLUDED.posting_guard_meta, ${scannedJobs.postingGuardMeta})`,
            jdHydratedAt: sql`COALESCE(EXCLUDED.jd_hydrated_at, ${scannedJobs.jdHydratedAt})`,
            // Upstream #8762: preserve the earliest known posted_at date so re-dated/bumped listings never masquerade as brand new
            postedAt: sql`LEAST(COALESCE(EXCLUDED.posted_at, ${scannedJobs.postedAt}), COALESCE(${scannedJobs.postedAt}, EXCLUDED.posted_at))`,
            liveStatus: sql`EXCLUDED.live_status`,
            closureCode: sql`EXCLUDED.closure_code`,
            isArchived: false,
            lastCheckedAt: now,
            lastScannedAt: now,
            updatedAt: now,
          },
        })
        .returning();
      results.push(...rows);
    }

    return results;
  }

  async getScannedJobById(id: string): Promise<ScannedJob | undefined> {
    const [row] = await db.select().from(scannedJobs).where(eq(scannedJobs.id, id));
    return row;
  }

  async getScannedJobByDedupKey(dedupKey: string): Promise<ScannedJob | undefined> {
    const [row] = await db.select().from(scannedJobs).where(eq(scannedJobs.dedupKey, dedupKey));
    return row;
  }

  async getScannedJobsByBoardUrl(boardUrl: string, maxAgeMs = 6 * 60 * 60 * 1000): Promise<ScannedJob[]> {
    const cutoff = new Date(Date.now() - maxAgeMs);
    return await db
      .select()
      .from(scannedJobs)
      .where(
        and(
          eq(scannedJobs.boardUrl, boardUrl),
          eq(scannedJobs.liveStatus, "active"),
          eq(scannedJobs.isArchived, false),
          gte(scannedJobs.lastScannedAt, cutoff),
        ),
      )
      .orderBy(desc(scannedJobs.postedAt), desc(scannedJobs.lastScannedAt));
  }

  async updateScannedJob(id: string, data: Partial<InsertScannedJob>): Promise<ScannedJob> {
    const [updated] = await db
      .update(scannedJobs)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(scannedJobs.id, id))
      .returning();
    return updated;
  }

  async tryAcquireScannedJobHydrationLease(jobId: string, leaseSeconds = 45): Promise<boolean> {
    const now = new Date();
    const until = new Date(now.getTime() + leaseSeconds * 1000);
    const rows = await db
      .update(scannedJobs)
      .set({ hydratingUntil: until, updatedAt: now })
      .where(
        and(
          eq(scannedJobs.id, jobId),
          or(isNull(scannedJobs.hydratingUntil), lt(scannedJobs.hydratingUntil, now)),
        ),
      )
      .returning({ id: scannedJobs.id });
    return rows.length > 0;
  }

  async getScannedJobsFeed(params: ScannedJobsFeedParams): Promise<{ items: ScannedJobWithStudentApp[]; total: number }> {
    const conditions = [
      eq(scannedJobs.liveStatus, "active"),
      eq(scannedJobs.isArchived, false),
    ];

    if (params.ats && params.ats !== "all") {
      conditions.push(eq(scannedJobs.ats, params.ats.toLowerCase()));
    }
    if (params.remoteOnly) {
      conditions.push(eq(scannedJobs.isRemote, true));
    }
    if (params.freshDays && params.freshDays > 0) {
      const cutoff = new Date(Date.now() - params.freshDays * 86_400_000);
      // Upstream #8762: judge posting age by the earliest date known (LEAST of postedAt and firstSeen/createdAt)
      conditions.push(gte(sql`LEAST(COALESCE(${scannedJobs.postedAt}, ${scannedJobs.createdAt}), COALESCE(${scannedJobs.createdAt}, ${scannedJobs.postedAt}))`, cutoff));
    }
    if (params.experienceBand && params.experienceBand !== "all") {
      if (params.experienceBand === "intern") {
        conditions.push(eq(scannedJobs.experienceBand, "intern"));
      } else if (params.experienceBand === "fresher_entry") {
        conditions.push(inArray(scannedJobs.experienceBand, ["intern", "fresher", "entry"]));
      } else if (params.experienceBand === "mid") {
        conditions.push(eq(scannedJobs.experienceBand, "mid"));
      } else if (params.experienceBand === "senior") {
        conditions.push(eq(scannedJobs.experienceBand, "senior"));
      }
    }
    if (typeof params.maxYears === "number" && Number.isFinite(params.maxYears)) {
      conditions.push(
        or(
          isNull(scannedJobs.minYearsRequired),
          lte(scannedJobs.minYearsRequired, params.maxYears),
        )!,
      );
    }
    if (params.query && params.query.trim()) {
      const q = `%${params.query.trim()}%`;
      const rawToken = params.query.trim();
      conditions.push(
        or(
          ilike(scannedJobs.title, q),
          ilike(scannedJobs.company, q),
          ilike(scannedJobs.location, q),
          ilike(scannedJobs.department, q),
          sql`EXISTS (SELECT 1 FROM unnest(COALESCE(${scannedJobs.mustHaveSkills}, ARRAY[]::text[])) AS s WHERE s ILIKE ${q})`,
          sql`${rawToken} = ANY(COALESCE(${scannedJobs.mustHaveSkills}, ARRAY[]::text[]))`,
        )!,
      );
    }

    const limit = Math.min(Math.max(params.limit ?? 60, 1), 250);
    const offset = Math.max(params.offset ?? 0, 0);

    const lightweightSelect = {
      id: scannedJobs.id,
      dedupKey: scannedJobs.dedupKey,
      canonicalUrl: scannedJobs.canonicalUrl,
      sourceUrl: scannedJobs.sourceUrl,
      jdContentHash: scannedJobs.jdContentHash,
      jdSimhash: scannedJobs.jdSimhash,
      ats: scannedJobs.ats,
      boardSlug: scannedJobs.boardSlug,
      externalPostingId: scannedJobs.externalPostingId,
      boardName: scannedJobs.boardName,
      boardUrl: scannedJobs.boardUrl,
      company: scannedJobs.company,
      title: scannedJobs.title,
      location: scannedJobs.location,
      department: scannedJobs.department,
      isRemote: scannedJobs.isRemote,
      archetype: scannedJobs.archetype,
      experienceBand: scannedJobs.experienceBand,
      minYearsRequired: scannedJobs.minYearsRequired,
      maxYearsRequired: scannedJobs.maxYearsRequired,
      yearsStatus: scannedJobs.yearsStatus,
      yearsDisplay: scannedJobs.yearsDisplay,
      mustHaveSkills: scannedJobs.mustHaveSkills,
      niceToHaveSkills: scannedJobs.niceToHaveSkills,
      liveStatus: scannedJobs.liveStatus,
      closureCode: scannedJobs.closureCode,
      isPinned: scannedJobs.isPinned,
      clarityScore: scannedJobs.clarityScore,
      softVerbHeavy: scannedJobs.softVerbHeavy,
      isArchived: scannedJobs.isArchived,
      isHydrated: sql<boolean>`(${scannedJobs.cleanJdText} IS NOT NULL AND length(${scannedJobs.cleanJdText}) >= 80)`.as("is_hydrated"),
      postedAt: scannedJobs.postedAt,
      jdHydratedAt: scannedJobs.jdHydratedAt,
      lastCheckedAt: scannedJobs.lastCheckedAt,
      lastScannedAt: scannedJobs.lastScannedAt,
      createdAt: scannedJobs.createdAt,
      updatedAt: scannedJobs.updatedAt,
    };

    if (params.archetype && params.archetype !== "all") {
      conditions.push(eq(scannedJobs.archetype, params.archetype));
    }
    if (params.company && params.company !== "all") {
      conditions.push(ilike(scannedJobs.company, params.company));
    }
    if (params.pinnedOnly) {
      conditions.push(eq(scannedJobs.isPinned, true));
    }

    const updatedWhere = and(...conditions);

    const [countRes, rows] = await Promise.all([
      db.select({ count: sql<number>`count(*)::int` }).from(scannedJobs).where(updatedWhere),
      db
        .select(lightweightSelect)
        .from(scannedJobs)
        .where(updatedWhere)
        .orderBy(desc(scannedJobs.isPinned), sql`COALESCE(${scannedJobs.postedAt}, ${scannedJobs.lastScannedAt}) DESC`)
        .limit(limit)
        .offset(offset),
    ]);

    const total = countRes[0]?.count ?? 0;
    if (!rows.length) {
      return { items: [], total };
    }

    const appMap = params.userId
      ? await this.getStudentMatchedApplicationsMap(params.userId, rows.map((r) => r.id))
      : new Map<string, StudentMatchedAppSummary>();

    return {
      total,
      items: rows.map((row) => ({
        ...row,
        studentApplication: appMap.get(row.id) ?? null,
      })),
    };
  }

  async getStudentMatchedApplicationsMap(
    userId: string,
    jobIds: string[],
  ): Promise<Map<string, StudentMatchedAppSummary>> {
    const appMap = new Map<string, StudentMatchedAppSummary>();
    if (!userId || !jobIds.length) return appMap;

    const userApps = await db
      .select({
        id: careerApplications.id,
        scannedJobId: careerApplications.scannedJobId,
        careerOpsScore: careerApplications.careerOpsScore,
        baselineMatchScore: careerApplications.baselineMatchScore,
        tailoredMatchScore: careerApplications.tailoredMatchScore,
        decision: careerApplications.decision,
        decisionBand: careerApplications.decisionBand,
        status: careerApplications.status,
        tailoredPdfPath: careerApplications.tailoredPdfPath,
        resumeContentHash: careerApplications.resumeContentHash,
        jdContentHash: careerApplications.jdContentHash,
        updatedAt: careerApplications.updatedAt,
      })
      .from(careerApplications)
      .where(
        and(
          eq(careerApplications.userId, userId),
          inArray(careerApplications.scannedJobId, jobIds),
        ),
      )
      .orderBy(desc(careerApplications.updatedAt));

    for (const app of userApps) {
      if (!app.scannedJobId || appMap.has(app.scannedJobId)) continue;
      appMap.set(app.scannedJobId, {
        applicationId: app.id,
        careerOpsScore: app.careerOpsScore,
        baselineMatchScore: app.baselineMatchScore,
        tailoredMatchScore: app.tailoredMatchScore,
        decision: app.decision,
        decisionBand: app.decisionBand,
        status: app.status,
        hasTailoredPdf: Boolean(app.tailoredPdfPath),
        resumeContentHash: app.resumeContentHash,
        jdContentHash: app.jdContentHash,
        updatedAt: app.updatedAt,
      });
    }
    return appMap;
  }

  async getScannedJobsLightweightIndex(): Promise<ScannedJobLightweight[]> {
    return await db
      .select({
        id: scannedJobs.id,
        dedupKey: scannedJobs.dedupKey,
        canonicalUrl: scannedJobs.canonicalUrl,
        sourceUrl: scannedJobs.sourceUrl,
        jdContentHash: scannedJobs.jdContentHash,
        jdSimhash: scannedJobs.jdSimhash,
        ats: scannedJobs.ats,
        boardSlug: scannedJobs.boardSlug,
        externalPostingId: scannedJobs.externalPostingId,
        boardName: scannedJobs.boardName,
        boardUrl: scannedJobs.boardUrl,
        company: scannedJobs.company,
        title: scannedJobs.title,
        location: scannedJobs.location,
        department: scannedJobs.department,
        isRemote: scannedJobs.isRemote,
        archetype: scannedJobs.archetype,
        experienceBand: scannedJobs.experienceBand,
        minYearsRequired: scannedJobs.minYearsRequired,
        maxYearsRequired: scannedJobs.maxYearsRequired,
        yearsStatus: scannedJobs.yearsStatus,
        yearsDisplay: scannedJobs.yearsDisplay,
        mustHaveSkills: scannedJobs.mustHaveSkills,
        niceToHaveSkills: scannedJobs.niceToHaveSkills,
        liveStatus: scannedJobs.liveStatus,
        closureCode: scannedJobs.closureCode,
        isPinned: scannedJobs.isPinned,
        clarityScore: scannedJobs.clarityScore,
        softVerbHeavy: scannedJobs.softVerbHeavy,
        isArchived: scannedJobs.isArchived,
        isHydrated: sql<boolean>`(${scannedJobs.cleanJdText} IS NOT NULL AND length(${scannedJobs.cleanJdText}) >= 80)`.as("is_hydrated"),
        postedAt: scannedJobs.postedAt,
        jdHydratedAt: scannedJobs.jdHydratedAt,
        lastCheckedAt: scannedJobs.lastCheckedAt,
        lastScannedAt: scannedJobs.lastScannedAt,
        createdAt: scannedJobs.createdAt,
        updatedAt: scannedJobs.updatedAt,
      })
      .from(scannedJobs)
      .where(and(eq(scannedJobs.liveStatus, "active"), eq(scannedJobs.isArchived, false)))
      .orderBy(desc(scannedJobs.isPinned), sql`COALESCE(${scannedJobs.postedAt}, ${scannedJobs.lastScannedAt}) DESC`)
      .limit(2000);
  }

  async getAdminScannedJobsList(params: {
    statusFilter?: "active" | "pinned" | "senior" | "archived" | "expired" | "all";
    query?: string;
    experienceBand?: string;
    limit?: number;
    offset?: number;
  }): Promise<{ items: ScannedJobLightweight[]; total: number }> {
    const conditions: any[] = [];
    const sf = params.statusFilter || "active";
    if (sf === "active") {
      conditions.push(eq(scannedJobs.liveStatus, "active"), eq(scannedJobs.isArchived, false));
    } else if (sf === "pinned") {
      conditions.push(eq(scannedJobs.isPinned, true), eq(scannedJobs.isArchived, false));
    } else if (sf === "senior") {
      conditions.push(
        eq(scannedJobs.liveStatus, "active"),
        eq(scannedJobs.isArchived, false),
        eq(scannedJobs.experienceBand, "senior"),
      );
    } else if (sf === "archived") {
      conditions.push(eq(scannedJobs.isArchived, true));
    } else if (sf === "expired") {
      conditions.push(eq(scannedJobs.liveStatus, "expired"));
    }

    if (params.experienceBand && params.experienceBand !== "all") {
      if (params.experienceBand === "fresher_entry") {
        conditions.push(inArray(scannedJobs.experienceBand, ["intern", "fresher", "entry"]));
      } else {
        conditions.push(eq(scannedJobs.experienceBand, params.experienceBand));
      }
    }

    if (params.query && params.query.trim()) {
      const q = `%${params.query.trim()}%`;
      conditions.push(
        or(
          ilike(scannedJobs.title, q),
          ilike(scannedJobs.company, q),
          ilike(scannedJobs.location, q),
          ilike(scannedJobs.ats, q),
        )!,
      );
    }

    const whereClause = conditions.length ? and(...conditions) : undefined;
    const limit = Math.min(Math.max(params.limit ?? 20, 1), 100);
    const offset = Math.max(params.offset ?? 0, 0);

    const [countRes, rows] = await Promise.all([
      db.select({ count: sql<number>`count(*)::int` }).from(scannedJobs).where(whereClause),
      db
        .select({
          id: scannedJobs.id,
          dedupKey: scannedJobs.dedupKey,
          canonicalUrl: scannedJobs.canonicalUrl,
          sourceUrl: scannedJobs.sourceUrl,
          jdContentHash: scannedJobs.jdContentHash,
          jdSimhash: scannedJobs.jdSimhash,
          ats: scannedJobs.ats,
          boardSlug: scannedJobs.boardSlug,
          externalPostingId: scannedJobs.externalPostingId,
          boardName: scannedJobs.boardName,
          boardUrl: scannedJobs.boardUrl,
          company: scannedJobs.company,
          title: scannedJobs.title,
          location: scannedJobs.location,
          department: scannedJobs.department,
          isRemote: scannedJobs.isRemote,
          archetype: scannedJobs.archetype,
          experienceBand: scannedJobs.experienceBand,
          minYearsRequired: scannedJobs.minYearsRequired,
          maxYearsRequired: scannedJobs.maxYearsRequired,
          yearsStatus: scannedJobs.yearsStatus,
          yearsDisplay: scannedJobs.yearsDisplay,
          mustHaveSkills: scannedJobs.mustHaveSkills,
          niceToHaveSkills: scannedJobs.niceToHaveSkills,
          liveStatus: scannedJobs.liveStatus,
          closureCode: scannedJobs.closureCode,
          isPinned: scannedJobs.isPinned,
          clarityScore: scannedJobs.clarityScore,
          softVerbHeavy: scannedJobs.softVerbHeavy,
          isArchived: scannedJobs.isArchived,
          isHydrated: sql<boolean>`(${scannedJobs.cleanJdText} IS NOT NULL AND length(${scannedJobs.cleanJdText}) >= 80)`.as("is_hydrated"),
          postedAt: scannedJobs.postedAt,
          jdHydratedAt: scannedJobs.jdHydratedAt,
          lastCheckedAt: scannedJobs.lastCheckedAt,
          lastScannedAt: scannedJobs.lastScannedAt,
          createdAt: scannedJobs.createdAt,
          updatedAt: scannedJobs.updatedAt,
        })
        .from(scannedJobs)
        .where(whereClause)
        .orderBy(desc(scannedJobs.isPinned), desc(scannedJobs.updatedAt), desc(scannedJobs.postedAt))
        .limit(limit)
        .offset(offset),
    ]);

    return { items: rows, total: countRes[0]?.count ?? 0 };
  }

  async bulkUpdateScannedJobs(params: {
    ids?: string[];
    action: "pin" | "unpin" | "archive" | "restore" | "expire" | "archive_senior";
  }): Promise<number> {
    const now = new Date();
    if (params.action === "archive_senior") {
      const rows = await db
        .update(scannedJobs)
        .set({ isArchived: true, updatedAt: now })
        .where(
          and(
            eq(scannedJobs.liveStatus, "active"),
            eq(scannedJobs.isArchived, false),
            eq(scannedJobs.experienceBand, "senior"),
            eq(scannedJobs.isPinned, false),
          ),
        )
        .returning({ id: scannedJobs.id });
      return rows.length;
    }

    const ids = Array.isArray(params.ids) ? params.ids.filter(Boolean) : [];
    if (!ids.length) return 0;

    let patch: Partial<InsertScannedJob> = {};
    if (params.action === "pin") patch = { isPinned: true, isArchived: false, liveStatus: "active" };
    else if (params.action === "unpin") patch = { isPinned: false };
    else if (params.action === "archive") patch = { isArchived: true, isPinned: false };
    else if (params.action === "restore") patch = { isArchived: false, liveStatus: "active" };
    else if (params.action === "expire") patch = { liveStatus: "expired", isPinned: false, closureCode: "admin_marked_expired" };

    const rows = await db
      .update(scannedJobs)
      .set({ ...patch, updatedAt: now })
      .where(inArray(scannedJobs.id, ids))
      .returning({ id: scannedJobs.id });
    return rows.length;
  }

  async getAdminCareerOpsOverview() {
    const [aggRows, missingRows, recentRows] = await Promise.all([
      db
        .select({
          totalApplications: sql<number>`count(*)::int`,
          uniqueStudents: sql<number>`count(DISTINCT ${careerApplications.userId})::int`,
          tailoredCvCount: sql<number>`count(*) FILTER (WHERE ${careerApplications.tailoredPdfPath} IS NOT NULL)::int`,
          applyCount: sql<number>`count(*) FILTER (WHERE ${careerApplications.decision} = 'Apply')::int`,
          considerCount: sql<number>`count(*) FILTER (WHERE ${careerApplications.decision} = 'Consider')::int`,
          skipCount: sql<number>`count(*) FILTER (WHERE ${careerApplications.decision} = 'Skip')::int`,
          avgBaselineScore: sql<number>`COALESCE(ROUND(AVG(${careerApplications.baselineMatchScore})::numeric, 1), 0)::float`,
          avgTailoredScore: sql<number>`COALESCE(ROUND(AVG(${careerApplications.tailoredMatchScore})::numeric, 1), 0)::float`,
          avgCareerOpsScore: sql<number>`COALESCE(ROUND(AVG(COALESCE(${careerApplications.tailoredCareerOpsScore}, ${careerApplications.careerOpsScore}))::numeric, 2), 0)::float`,
        })
        .from(careerApplications),
      db
        .select({
          skill: sql<string>`skill`,
          count: sql<number>`count(*)::int`,
        })
        .from(sql`ai.career_applications, unnest(COALESCE(missing_keywords, ARRAY[]::text[])) AS skill`)
        .groupBy(sql`skill`)
        .orderBy(sql`count(*) DESC`)
        .limit(14),
      db
        .select({
          id: careerApplications.id,
          userId: careerApplications.userId,
          firstName: users.firstName,
          lastName: users.lastName,
          email: users.email,
          rollNumber: users.rollNumber,
          department: users.department,
          company: careerApplications.company,
          jobTitle: careerApplications.jobTitle,
          decision: careerApplications.decision,
          careerOpsScore: careerApplications.careerOpsScore,
          tailoredCareerOpsScore: careerApplications.tailoredCareerOpsScore,
          baselineMatchScore: careerApplications.baselineMatchScore,
          tailoredMatchScore: careerApplications.tailoredMatchScore,
          status: careerApplications.status,
          tailoredPdfPath: careerApplications.tailoredPdfPath,
          missingKeywords: careerApplications.missingKeywords,
          updatedAt: careerApplications.updatedAt,
        })
        .from(careerApplications)
        .leftJoin(users, eq(careerApplications.userId, users.id))
        .orderBy(desc(careerApplications.updatedAt))
        .limit(40),
    ]);

    const agg = aggRows[0];
    return {
      totalApplications: agg?.totalApplications ?? 0,
      uniqueStudents: agg?.uniqueStudents ?? 0,
      tailoredCvCount: agg?.tailoredCvCount ?? 0,
      applyCount: agg?.applyCount ?? 0,
      considerCount: agg?.considerCount ?? 0,
      skipCount: agg?.skipCount ?? 0,
      avgBaselineScore: Number(agg?.avgBaselineScore ?? 0),
      avgTailoredScore: Number(agg?.avgTailoredScore ?? 0),
      avgCareerOpsScore: Number(agg?.avgCareerOpsScore ?? 0),
      topMissingSkills: missingRows.map((m) => ({ skill: String(m.skill), count: Number(m.count) })),
      recentApplications: recentRows.map((r) => ({
        id: r.id,
        userId: r.userId,
        studentName: [r.firstName, r.lastName].filter(Boolean).join(" ").trim() || r.email || "Student",
        studentEmail: r.email || "",
        rollNumber: r.rollNumber,
        department: r.department,
        company: r.company,
        jobTitle: r.jobTitle,
        decision: r.decision,
        careerOpsScore: r.careerOpsScore,
        tailoredCareerOpsScore: r.tailoredCareerOpsScore,
        baselineMatchScore: r.baselineMatchScore,
        tailoredMatchScore: r.tailoredMatchScore,
        status: r.status,
        hasTailoredPdf: Boolean(r.tailoredPdfPath),
        missingKeywords: r.missingKeywords,
        updatedAt: r.updatedAt,
      })),
    };
  }

  async markMissingBoardJobsExpired(boardUrl: string, activeDedupKeys: string[]): Promise<number> {
    if (!boardUrl) return 0;
    const now = new Date();
    const whereClause = activeDedupKeys.length > 0
      ? and(
          eq(scannedJobs.boardUrl, boardUrl),
          eq(scannedJobs.liveStatus, "active"),
          notInArray(scannedJobs.dedupKey, activeDedupKeys),
        )
      : and(
          eq(scannedJobs.boardUrl, boardUrl),
          eq(scannedJobs.liveStatus, "active"),
        );

    const updated = await db
      .update(scannedJobs)
      .set({
        liveStatus: "expired",
        closureCode: "board_sweep_absent",
        lastCheckedAt: now,
        updatedAt: now,
      })
      .where(whereClause)
      .returning({ id: scannedJobs.id });
    return updated.length;
  }

  async archiveStaleScannedJobs(olderThanDays = 45): Promise<number> {
    const cutoff = new Date(Date.now() - olderThanDays * 86_400_000);
    const updated = await db
      .update(scannedJobs)
      .set({ isArchived: true, updatedAt: new Date() })
      .where(
        and(
          eq(scannedJobs.isArchived, false),
          or(
            and(eq(scannedJobs.liveStatus, "expired"), lt(scannedJobs.updatedAt, cutoff)),
            lt(scannedJobs.lastScannedAt, cutoff),
          ),
        ),
      )
      .returning({ id: scannedJobs.id });
    return updated.length;
  }

  async getScannedJobsStats(): Promise<ScannedJobsFullStats> {
    // Collapse 3 concurrent queries into 1 single CTE query so stats consume 1 pool checkout instead of 3
    const result = await db.execute(sql`
      WITH summary AS (
        SELECT
          count(*) FILTER (WHERE live_status = 'active' AND is_archived = false)::int AS total_active,
          count(*) FILTER (WHERE live_status = 'expired')::int AS total_expired,
          count(*) FILTER (WHERE is_archived = true)::int AS total_archived,
          count(*) FILTER (WHERE live_status = 'active' AND is_archived = false AND clean_jd_text IS NOT NULL)::int AS total_hydrated,
          count(*) FILTER (WHERE is_pinned = true AND is_archived = false AND live_status = 'active')::int AS pinned_count,
          count(*) FILTER (WHERE is_remote = true AND is_archived = false AND live_status = 'active')::int AS remote_count,
          count(*) FILTER (WHERE experience_band = 'intern' AND is_archived = false AND live_status = 'active')::int AS intern_count,
          count(*) FILTER (WHERE experience_band IN ('intern', 'fresher', 'entry') AND is_archived = false AND live_status = 'active')::int AS fresher_entry_count,
          count(*) FILTER (WHERE experience_band = 'mid' AND is_archived = false AND live_status = 'active')::int AS mid_count,
          count(*) FILTER (WHERE experience_band = 'senior' AND is_archived = false AND live_status = 'active')::int AS senior_count,
          max(last_scanned_at)::text AS last_scanned_at
        FROM scanned_jobs
      ),
      top_co AS (
        SELECT company, count(*)::int AS count
        FROM scanned_jobs
        WHERE live_status = 'active' AND is_archived = false
        GROUP BY company
        ORDER BY count(*) DESC
        LIMIT 12
      ),
      top_arch AS (
        SELECT COALESCE(archetype, 'Software Engineering (Full Stack / SDE)') AS archetype, count(*)::int AS count
        FROM scanned_jobs
        WHERE live_status = 'active' AND is_archived = false
        GROUP BY COALESCE(archetype, 'Software Engineering (Full Stack / SDE)')
        ORDER BY count(*) DESC
        LIMIT 10
      )
      SELECT
        s.*,
        COALESCE((SELECT json_agg(row_to_json(top_co)) FROM top_co), '[]'::json) AS top_companies,
        COALESCE((SELECT json_agg(row_to_json(top_arch)) FROM top_arch), '[]'::json) AS archetypes
      FROM summary s
    `);

    const row: any = result.rows?.[0] || {};
    const totalActive = Number(row.total_active ?? 0);
    const topCompanies = Array.isArray(row.top_companies) ? row.top_companies : [];
    const archetypes = Array.isArray(row.archetypes) ? row.archetypes : [];

    return {
      totalActive,
      totalExpired: Number(row.total_expired ?? 0),
      totalArchived: Number(row.total_archived ?? 0),
      totalHydrated: Number(row.total_hydrated ?? 0),
      pinnedCount: Number(row.pinned_count ?? 0),
      remoteCount: Number(row.remote_count ?? 0),
      lastScannedAt: row.last_scanned_at ?? null,
      byBand: {
        all: totalActive,
        fresher_entry: Number(row.fresher_entry_count ?? 0),
        intern: Number(row.intern_count ?? 0),
        mid: Number(row.mid_count ?? 0),
        senior: Number(row.senior_count ?? 0),
      },
      topCompanies: topCompanies.map((c: any) => ({ company: String(c.company || ""), count: Number(c.count || 0) })),
      archetypes: archetypes.map((a: any) => ({ archetype: String(a.archetype || ""), count: Number(a.count || 0) })),
    };
  }

  // Career-Ops Applications operations
  async getCareerApplicationsByUserId(userId: string): Promise<CareerApplication[]> {
    return await db
      .select()
      .from(careerApplications)
      .where(eq(careerApplications.userId, userId))
      .orderBy(desc(careerApplications.createdAt));
  }

  async getCareerApplication(id: string): Promise<CareerApplication | undefined> {
    const [row] = await db
      .select()
      .from(careerApplications)
      .where(eq(careerApplications.id, id));
    return row;
  }

  async findCachedCareerApplication(
    userId: string,
    scannedJobId: string,
    resumeContentHash: string,
    jdContentHash?: string | null,
  ): Promise<CareerApplication | undefined> {
    const conditions = [
      eq(careerApplications.userId, userId),
      eq(careerApplications.scannedJobId, scannedJobId),
      eq(careerApplications.resumeContentHash, resumeContentHash),
    ];
    if (jdContentHash) {
      conditions.push(eq(careerApplications.jdContentHash, jdContentHash));
    }
    const [row] = await db
      .select()
      .from(careerApplications)
      .where(and(...conditions))
      .orderBy(desc(careerApplications.updatedAt))
      .limit(1);
    return row;
  }

  async upsertCachedCareerApplication(appData: InsertCareerApplication): Promise<CareerApplication> {
    if (appData.scannedJobId && appData.resumeContentHash) {
      const existing = await this.findCachedCareerApplication(
        appData.userId,
        appData.scannedJobId,
        appData.resumeContentHash,
        appData.jdContentHash,
      );
      if (existing) {
        return await this.updateCareerApplication(existing.id, appData);
      }
    }
    try {
      const [created] = await db.insert(careerApplications).values(appData).returning();
      return created;
    } catch (err: any) {
      // Handle concurrent worker unique constraint race cleanly by returning/updating winning row
      if (err?.code === "23505" && appData.scannedJobId && appData.resumeContentHash) {
        const winner = await this.findCachedCareerApplication(
          appData.userId,
          appData.scannedJobId,
          appData.resumeContentHash,
          appData.jdContentHash,
        );
        if (winner) return winner;
      }
      throw err;
    }
  }

  async createCareerApplication(appData: InsertCareerApplication): Promise<CareerApplication> {
    const [created] = await db.insert(careerApplications).values(appData).returning();
    return created;
  }

  async updateCareerApplication(id: string, data: Partial<InsertCareerApplication>): Promise<CareerApplication> {
    const [updated] = await db
      .update(careerApplications)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(careerApplications.id, id))
      .returning();
    return updated;
  }

  async deleteCareerApplication(id: string): Promise<void> {
    await db.delete(careerApplications).where(eq(careerApplications.id, id));
  }

  // Interview operations
  async getInterviewsByUserId(userId: string, limit?: number, offset?: number): Promise<Interview[]> {
    let query = db.select().from(interviews).where(eq(interviews.userId, userId)).orderBy(desc(interviews.createdAt));

    if (limit !== undefined) {
      query = query.limit(limit) as any;
    }
    if (offset !== undefined) {
      query = query.offset(offset) as any;
    }

    return await query;
  }

  async getInterviewById(id: string): Promise<Interview | undefined> {
    const [interview] = await db.select().from(interviews).where(eq(interviews.id, id));
    return interview;
  }

  async createInterview(interview: InsertInterview): Promise<Interview> {
    const [newInterview] = await db.insert(interviews).values(interview).returning();
    return newInterview;
  }

  async updateInterview(id: string, data: Partial<InsertInterview>): Promise<Interview> {
    const [updated] = await db.update(interviews).set(data).where(eq(interviews.id, id)).returning();
    return updated;
  }

  async getAllInterviews(limit?: number, offset?: number): Promise<Interview[]> {
    let query = db.select().from(interviews).orderBy(desc(interviews.createdAt));

    if (limit !== undefined) {
      query = query.limit(limit) as any;
    }
    if (offset !== undefined) {
      query = query.offset(offset) as any;
    }

    return await query;
  }

  async getInterviewCount(userId?: string): Promise<number> {
    const result = userId
      ? await db.select({ count: sql<number>`COUNT(*)::int` }).from(interviews).where(eq(interviews.userId, userId))
      : await db.select({ count: sql<number>`COUNT(*)::int` }).from(interviews);
    return result[0]?.count || 0;
  }

  // Interview Questions operations
  async getQuestionsByInterviewId(interviewId: string): Promise<InterviewQuestion[]> {
    return await db.select().from(interviewQuestions).where(eq(interviewQuestions.interviewId, interviewId)).orderBy(interviewQuestions.orderIndex);
  }

  async getQuestionsByInterviewIds(interviewIds: string[]): Promise<InterviewQuestion[]> {
    if (!interviewIds.length) return [];
    return await db
      .select()
      .from(interviewQuestions)
      .where(inArray(interviewQuestions.interviewId, interviewIds))
      .orderBy(interviewQuestions.interviewId, interviewQuestions.orderIndex);
  }

  async createInterviewQuestion(question: InsertInterviewQuestion): Promise<InterviewQuestion> {
    const [newQuestion] = await db.insert(interviewQuestions).values(question).returning();
    return newQuestion;
  }

  async createInterviewQuestionsBulk(questionsList: InsertInterviewQuestion[]): Promise<InterviewQuestion[]> {
    if (!questionsList.length) return [];
    return await db.insert(interviewQuestions).values(questionsList).returning();
  }

  async getInterviewQuestionById(id: string): Promise<InterviewQuestion | undefined> {
    const [question] = await db.select().from(interviewQuestions).where(eq(interviewQuestions.id, id));
    return question;
  }

  async updateInterviewQuestion(id: string, data: Partial<InsertInterviewQuestion>): Promise<InterviewQuestion> {
    const [updated] = await db.update(interviewQuestions).set(data).where(eq(interviewQuestions.id, id)).returning();
    return updated;
  }

  // Personality Assessment operations
  async getPersonalityByUserId(userId: string): Promise<PersonalityAssessment | undefined> {
    const [assessment] = await db.select().from(personalityAssessments).where(eq(personalityAssessments.userId, userId)).orderBy(desc(personalityAssessments.updatedAt)).limit(1);
    return assessment;
  }

  async createPersonalityAssessment(assessment: InsertPersonalityAssessment): Promise<PersonalityAssessment> {
    const [newAssessment] = await db.insert(personalityAssessments).values(assessment).returning();
    return newAssessment;
  }

  async updatePersonalityAssessment(id: string, data: Partial<InsertPersonalityAssessment>): Promise<PersonalityAssessment> {
    const [updated] = await db.update(personalityAssessments).set({ ...data, updatedAt: new Date() }).where(eq(personalityAssessments.id, id)).returning();
    return updated;
  }

  // Placement Probability operations
  async getPlacementProbabilityByUserId(userId: string): Promise<PlacementProbability | undefined> {
    const [prob] = await db.select().from(placementProbabilities).where(eq(placementProbabilities.userId, userId)).orderBy(desc(placementProbabilities.updatedAt)).limit(1);
    return prob;
  }

  async createPlacementProbability(prob: InsertPlacementProbability): Promise<PlacementProbability> {
    const [newProb] = await db.insert(placementProbabilities).values(prob).returning();
    return newProb;
  }

  async updatePlacementProbability(id: string, data: Partial<InsertPlacementProbability>): Promise<PlacementProbability> {
    const [updated] = await db.update(placementProbabilities).set({ ...data, updatedAt: new Date() }).where(eq(placementProbabilities.id, id)).returning();
    return updated;
  }

  // GD Session operations
  async getGdSessionsByUserId(userId: string): Promise<GdSession[]> {
    return await db.select().from(gdSessions).where(eq(gdSessions.userId, userId)).orderBy(desc(gdSessions.createdAt));
  }

  async createGdSession(session: InsertGdSession): Promise<GdSession> {
    const [newSession] = await db.insert(gdSessions).values(session).returning();
    return newSession;
  }

  async updateGdSession(id: string, data: Partial<InsertGdSession>): Promise<GdSession> {
    const [updated] = await db.update(gdSessions).set(data).where(eq(gdSessions.id, id)).returning();
    return updated;
  }

  // Analytics - optimized to use single query
  async getAverageScores(): Promise<{ technical: number; hr: number; gd: number; overall: number }> {
    const [result] = await db.select({
      technical: sql<number>`AVG(${interviews.technicalScore})`,
      hr: sql<number>`AVG(${interviews.communicationScore})`,
      overall: sql<number>`AVG(${interviews.overallScore})`,
      gd: sql<number>`(
        SELECT AVG(${gdSessions.overallScore}) 
        FROM ${gdSessions}
        WHERE ${gdSessions.overallScore} IS NOT NULL
      )`
    }).from(interviews);

    return {
      technical: result?.technical || 0,
      hr: result?.hr || 0,
      gd: result?.gd || 0,
      overall: result?.overall || 0,
    };
  }

  async getSkillGapAnalysis(): Promise<{ skill: string; count: number }[]> {
    // Optimized: Use DB aggregation instead of in-memory processing
    const skillGaps = await db.select({
      skill: sql<string>`unnest(${jobDescriptions.skillGaps})`,
      count: sql<number>`COUNT(*)::int`
    })
      .from(jobDescriptions)
      .where(sql`${jobDescriptions.skillGaps} IS NOT NULL`)
      .groupBy(sql`unnest(${jobDescriptions.skillGaps})`)
      .orderBy(desc(sql`COUNT(*)`));

    return skillGaps;
  }

  // Global Settings operations
  async getGlobalSettings(): Promise<GlobalSetting[]> {
    return await db.select().from(globalSettings);
  }

  async getGlobalSetting(key: string): Promise<GlobalSetting | undefined> {
    ensureSettingsSubscription();
    const now = Date.now();
    const l1 = globalSettingsL1.get(key);
    if (l1 && l1.expiresAt > now) {
      return l1.value ?? undefined;
    }
    const cacheKey = `global_setting:${key}`;
    const redisHit = await cacheGetJson<{ found: boolean; row: GlobalSetting | null }>(cacheKey);
    if (redisHit && typeof redisHit.found === "boolean") {
      globalSettingsL1.set(key, { value: redisHit.row, expiresAt: now + 15_000 });
      return redisHit.row ?? undefined;
    }
    const [setting] = await db.select().from(globalSettings).where(eq(globalSettings.key, key));
    globalSettingsL1.set(key, { value: setting ?? null, expiresAt: now + 15_000 });
    void cacheSetJson(cacheKey, { found: Boolean(setting), row: setting ?? null }, 120);
    return setting;
  }

  async setGlobalSetting(key: string, value: string, description?: string): Promise<GlobalSetting> {
    const [setting] = await db
      .insert(globalSettings)
      .values({ key, value, description })
      .onConflictDoUpdate({
        target: globalSettings.key,
        set: { value, updatedAt: new Date() },
      })
      .returning();
    globalSettingsL1.set(key, { value: setting, expiresAt: Date.now() + 15_000 });
    void cacheSetJson(`global_setting:${key}`, { found: true, row: setting }, 120);
    void publishCacheEvent("settings:evict", { key });
    return setting;
  }

  // Scheduled Campaign operations
  async getScheduledCampaigns(): Promise<ScheduledCampaign[]> {
    return await db.select().from(scheduledCampaigns).orderBy(desc(scheduledCampaigns.scheduledAt));
  }

  async getDueScheduledCampaigns(now: Date = new Date()): Promise<ScheduledCampaign[]> {
    return await db
      .select()
      .from(scheduledCampaigns)
      .where(and(eq(scheduledCampaigns.status, 'pending'), lte(scheduledCampaigns.scheduledAt, now)))
      .orderBy(scheduledCampaigns.scheduledAt);
  }

  async createScheduledCampaign(campaign: InsertScheduledCampaign): Promise<ScheduledCampaign> {
    const [created] = await db.insert(scheduledCampaigns).values(campaign).returning();
    return created;
  }

  async deleteScheduledCampaign(id: string): Promise<void> {
    await db.delete(scheduledCampaigns).where(eq(scheduledCampaigns.id, id));
  }

  async updateScheduledCampaign(id: string, data: Partial<InsertScheduledCampaign>): Promise<ScheduledCampaign> {
    const [updated] = await db.update(scheduledCampaigns).set(data).where(eq(scheduledCampaigns.id, id)).returning();
    return updated;
  }

  async getInterviewByShareToken(shareToken: string): Promise<Interview | undefined> {
    const [interview] = await db.select().from(interviews).where(eq(interviews.shareToken, shareToken));
    return interview;
  }
}

export const storage = new DatabaseStorage();
