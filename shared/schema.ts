import { sql, relations } from 'drizzle-orm';
import {
  index,
  uniqueIndex,
  jsonb,
  pgTable,
  timestamp,
  varchar,
  text,
  integer,
  real,
  boolean,
  pgEnum,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// Enums
export const userRoleEnum = pgEnum('user_role', ['student', 'admin']);
export const interviewTypeEnum = pgEnum('interview_type', ['technical', 'hr', 'behavioral', 'company', 'gd', 'project', 'communication', 'resume_based', 'system_design']);
export const interviewStatusEnum = pgEnum('interview_status', ['pending', 'in_progress', 'completed', 'cancelled']);
export const difficultyEnum = pgEnum('difficulty', ['easy', 'medium', 'hard']);
export const genderEnum = pgEnum('gender', ['male', 'female']);
export const personalityDimensionEnum = pgEnum('personality_dimension', ['introvert', 'extrovert', 'thinker', 'feeler', 'logical', 'creative', 'planner', 'spontaneous']);
export const interviewRoundEnum = pgEnum('interview_round', ['aptitude', 'technical', 'hr', 'behavioral', 'coding', 'managerial', 'gd', 'resume_based', 'system_design']);
export const simulationModeEnum = pgEnum('simulation_mode', ['full', 'combined']);

// Session storage table (kept for compatibility, but not used with JWT auth)
export const sessions = pgTable(
  "sessions",
  {
    sid: varchar("sid").primaryKey(),
    sess: jsonb("sess").notNull(),
    expire: timestamp("expire").notNull(),
  },
  (table) => [index("IDX_session_expire").on(table.expire)],
);

// User storage table
export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  email: varchar("email").unique().notNull(),
  passwordHash: varchar("password_hash"),
  // Student metadata (for admin-managed logins)
  rollNumber: varchar("roll_number"),
  firstName: varchar("first_name"),
  lastName: varchar("last_name"),
  profileImageUrl: varchar("profile_image_url"),
  role: userRoleEnum("role").default('student').notNull(),
  year: integer("year"),
  department: varchar("department"),
  college: varchar("college"),
  // Slot scheduling metadata
  slotDate: varchar("slot_date"), // 'YYYY-MM-DD' e.g. '2026-07-31'
  slotStartTime: varchar("slot_start_time"), // 'HH:MM' e.g. '09:00'
  slotEndTime: varchar("slot_end_time"), // 'HH:MM' e.g. '09:15'
  slotStatus: varchar("slot_status").default("active"), // 'active', 'completed', 'expired'
  interviewCount: integer("interview_count").default(0).notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("idx_users_roll_number").on(table.rollNumber),
  index("idx_users_slot_date").on(table.slotDate),
]);

// Resume table
export const resumes = pgTable("resumes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: 'cascade' }),
  fileName: varchar("file_name").notNull(),
  fileUrl: varchar("file_url"),
  parsedData: jsonb("parsed_data"),
  skills: text("skills").array(),
  experience: jsonb("experience"),
  education: jsonb("education"),
  overallScore: real("overall_score"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_resumes_user_id").on(table.userId),
]);

// Job Description table
export const jobDescriptions = pgTable("job_descriptions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: 'cascade' }),
  title: varchar("title").notNull(),
  company: varchar("company"),
  description: text("description").notNull(),
  requiredSkills: text("required_skills").array(),
  matchScore: real("match_score"),
  skillGaps: text("skill_gaps").array(),
  // Store AI analysis (suggestions, strengths, improvements, etc.)
  // so the frontend can show JD-based recommendations
  parsedData: jsonb("parsed_data"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_job_descriptions_user_id").on(table.userId),
]);

// Global Scanned Jobs Catalog (shared across all students to avoid re-scraping / re-analyzing JDs)
export const scannedJobs = pgTable("scanned_jobs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  dedupKey: varchar("dedup_key", { length: 128 }).notNull(),
  canonicalUrl: text("canonical_url").notNull(),
  sourceUrl: text("source_url").notNull(),
  jdContentHash: varchar("jd_content_hash", { length: 64 }),
  jdSimhash: varchar("jd_simhash", { length: 16 }),
  ats: varchar("ats", { length: 48 }).notNull(),
  boardSlug: varchar("board_slug", { length: 200 }),
  externalPostingId: varchar("external_posting_id", { length: 200 }),
  boardName: varchar("board_name", { length: 200 }),
  boardUrl: text("board_url"),
  company: varchar("company", { length: 200 }).notNull(),
  title: varchar("title", { length: 300 }).notNull(),
  location: varchar("location", { length: 250 }),
  department: varchar("department", { length: 200 }),
  isRemote: boolean("is_remote").notNull().default(false),
  archetype: varchar("archetype", { length: 120 }),
  experienceBand: varchar("experience_band", { length: 32 }).notNull().default("entry"), // intern | fresher | entry | mid | senior
  minYearsRequired: integer("min_years_required"),
  maxYearsRequired: integer("max_years_required"),
  yearsStatus: varchar("years_status", { length: 32 }), // stated | preferred-only | skill-only | none
  yearsDisplay: varchar("years_display", { length: 48 }),
  mustHaveSkills: text("must_have_skills").array(),
  niceToHaveSkills: text("nice_to_have_skills").array(),
  jdText: text("jd_text"),
  cleanJdText: text("clean_jd_text"),
  postingGuardMeta: jsonb("posting_guard_meta"),
  liveStatus: varchar("live_status", { length: 24 }).notNull().default("active"), // active | expired | uncertain
  closureCode: varchar("closure_code", { length: 64 }),
  isPinned: boolean("is_pinned").notNull().default(false),
  clarityScore: integer("clarity_score"),
  softVerbHeavy: boolean("soft_verb_heavy").notNull().default(false),
  isArchived: boolean("is_archived").notNull().default(false),
  hydratingUntil: timestamp("hydrating_until"),
  postedAt: timestamp("posted_at"),
  jdHydratedAt: timestamp("jd_hydrated_at"),
  lastCheckedAt: timestamp("last_checked_at").defaultNow(),
  lastScannedAt: timestamp("last_scanned_at").defaultNow(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  uniqueIndex("scanned_jobs_dedup_key_uidx").on(table.dedupKey),
  index("idx_scanned_jobs_feed").on(table.liveStatus, table.isArchived, table.experienceBand, table.postedAt),
  index("idx_scanned_jobs_pinned_feed").on(table.isPinned, table.liveStatus, table.isArchived),
  index("idx_scanned_jobs_ats").on(table.ats),
  index("idx_scanned_jobs_simhash").on(table.jdSimhash),
]);

// Career-Ops Applications & Tailored CV table
export const careerApplications = pgTable("career_applications", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: 'cascade' }),
  resumeId: varchar("resume_id").references(() => resumes.id, { onDelete: 'set null' }),
  scannedJobId: varchar("scanned_job_id").references(() => scannedJobs.id, { onDelete: 'set null' }),
  resumeContentHash: varchar("resume_content_hash", { length: 64 }),
  jdContentHash: varchar("jd_content_hash", { length: 64 }),
  jobTitle: varchar("job_title").notNull(),
  company: varchar("company").notNull(),
  sourceUrl: text("source_url"),
  jdText: text("jd_text").notNull(),
  archetype: varchar("archetype"),
  careerOpsScore: real("career_ops_score"), // 1.0 - 5.0 Career-Ops scale
  decision: varchar("decision").notNull().default('Consider'), // Apply | Consider | Research first | Skip
  decisionBand: varchar("decision_band"), // strong_apply | apply | maybe | skip
  confidenceTier: varchar("confidence_tier"), // High | Medium | Low
  legitimacyTier: varchar("legitimacy_tier"), // High Confidence | Proceed with Caution | Suspicious
  baselineMatchScore: real("baseline_match_score"), // Original CV 0-100 score
  tailoredMatchScore: real("tailored_match_score"), // New Tailored CV 0-100 score ("new copied score")
  tailoredCareerOpsScore: real("tailored_career_ops_score"), // New Tailored CV 1.0-5.0 score
  keywordCoverageBefore: real("keyword_coverage_before"),
  keywordCoverageAfter: real("keyword_coverage_after"),
  matchedKeywords: text("matched_keywords").array(),
  missingKeywords: text("missing_keywords").array(),
  evaluationMarkdown: text("evaluation_markdown"),
  evaluationReport: jsonb("evaluation_report"), // { skillGapBuckets, machineSummary, reportPath, keywordDetails }
  tailoredHtmlPath: text("tailored_html_path"),
  tailoredPdfPath: text("tailored_pdf_path"),
  tailoredPlainText: text("tailored_plain_text"),
  factGateResult: jsonb("fact_gate_result"), // { passed, status, findings, warnings }
  status: varchar("status").notNull().default('Evaluated'), // Evaluated | CV Ready | Applied | Interview | Offer | Skipped
  notes: text("notes"),
  appliedAt: timestamp("applied_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("idx_career_applications_user_id").on(table.userId),
  index("idx_career_applications_scanned_job_id").on(table.scannedJobId),
]);

// Interview table
export const interviews = pgTable("interviews", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: 'cascade' }),
  type: interviewTypeEnum("type").notNull(), // Keep for backward compatibility
  types: jsonb("types"), // Array of interview types: ['technical', 'hr', 'behavioral', etc.]
  difficulty: difficultyEnum("difficulty"), // Difficulty level: 'easy', 'medium', 'hard'
  status: interviewStatusEnum("status").default('pending').notNull(),
  company: varchar("company"),
  avatarGender: genderEnum("avatar_gender"),
  simulationMode: varchar("simulation_mode"), // 'full' or 'combined'
  currentRound: integer("current_round").default(0), // 0-indexed round in multi-round sim
  roundResults: jsonb("round_results"), // Per-round scores: [{round, score, passed, feedback}]
  trendingEnabled: boolean("trending_enabled").default(false), // Whether trending questions were used
  questions: jsonb("questions"),
  responses: jsonb("responses"),
  technicalScore: real("technical_score"),
  communicationScore: real("communication_score"),
  emotionScore: real("emotion_score"), // Deprecated for hiring decisions per EEOC compliance
  voiceScore: real("voice_score"),
  integrityScore: real("integrity_score").default(100), // Real-time proctoring compliance (100 -> 0)
  overallScore: real("overall_score"),
  skillGraph: jsonb("skill_graph"), // Dynamic candidate skill graph & verification matrix
  evidenceQuotes: jsonb("evidence_quotes"), // Verbatim transcript quotes backing each score
  feedback: text("feedback"),
  improvements: text("improvements").array(),
  duration: integer("duration"),
  startedAt: timestamp("started_at"),
  completedAt: timestamp("completed_at"),
  shareToken: varchar("share_token"),
  isShared: boolean("is_shared").default(false),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_interviews_user_id").on(table.userId),
  index("idx_interviews_status").on(table.status),
  index("idx_interviews_created_at").on(table.createdAt),
]);

// Proctoring Logs table (real-time forensic telemetry)
export const proctoringLogs = pgTable("proctoring_logs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  interviewId: varchar("interview_id").notNull().references(() => interviews.id, { onDelete: 'cascade' }),
  eventType: varchar("event_type").notNull(), // 'GAZE_OFF_SCREEN', 'MULTIPLE_FACES', 'NO_FACE', 'TAB_BLUR', 'VOICE_ANOMALY'
  timestampSeconds: integer("timestamp_seconds").notNull(),
  durationSeconds: real("duration_seconds"),
  severity: varchar("severity").default("low").notNull(), // 'low', 'medium', 'high'
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_proctoring_logs_interview_id").on(table.interviewId),
  index("idx_proctoring_logs_event_type").on(table.eventType),
]);

// Interview Questions table
export const interviewQuestions = pgTable("interview_questions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  interviewId: varchar("interview_id").notNull().references(() => interviews.id, { onDelete: 'cascade' }),
  question: text("question").notNull(),
  round: varchar("round"), // e.g. 'aptitude', 'technical', 'hr', etc.
  expectedAnswer: text("expected_answer"),
  userAnswer: text("user_answer"),
  score: real("score"),
  feedback: text("feedback"),
  orderIndex: integer("order_index").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_interview_questions_interview_id").on(table.interviewId),
]);

// Personality Assessment table
export const personalityAssessments = pgTable("personality_assessments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: 'cascade' }),
  introvertExtrovert: real("introvert_extrovert"),
  thinkerFeeler: real("thinker_feeler"),
  logicalCreative: real("logical_creative"),
  plannerSpontaneous: real("planner_spontaneous"),
  dominantTraits: text("dominant_traits").array(),
  summary: text("summary"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Placement Probability table
export const placementProbabilities = pgTable("placement_probabilities", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: 'cascade' }),
  probability30Days: real("probability_30_days"),
  probability60Days: real("probability_60_days"),
  probability90Days: real("probability_90_days"),
  confidence: real("confidence"),
  factors: jsonb("factors"),
  recommendations: text("recommendations").array(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// GD Sessions table
export const gdSessions = pgTable("gd_sessions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: 'cascade' }),
  topic: text("topic").notNull(),
  transcript: text("transcript"),
  leadershipScore: real("leadership_score"),
  vocabularyScore: real("vocabulary_score"),
  logicScore: real("logic_score"),
  confidenceScore: real("confidence_score"),
  communicationScore: real("communication_score"),
  overallScore: real("overall_score"),
  feedback: text("feedback"),
  duration: integer("duration"),
  createdAt: timestamp("created_at").defaultNow(),
});

// System Logs table
export const systemLogs = pgTable("system_logs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").references(() => users.id),
  action: varchar("action").notNull(),
  details: jsonb("details"),
  ipAddress: varchar("ip_address"),
  createdAt: timestamp("created_at").defaultNow(),
});

// Global Settings table (for admin controls like kill switch)
export const globalSettings = pgTable("global_settings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  key: varchar("key").unique().notNull(),
  value: text("value").notNull(),
  description: text("description"),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Interview Slots table (for scheduled interview sessions)
export const interviewSlots = pgTable("interview_slots", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  startTime: timestamp("start_time").notNull(),
  endTime: timestamp("end_time").notNull(),
  isBooked: boolean("is_booked").default(false).notNull(),
  bookedByUserId: varchar("booked_by_user_id").references(() => users.id, { onDelete: 'set null' }),
  interviewId: varchar("interview_id").references(() => interviews.id, { onDelete: 'set null' }),
  createdAt: timestamp("created_at").defaultNow(),
});

// Daily Analytics table (aggregated metrics for admin dashboard)
export const dailyAnalytics = pgTable("daily_analytics", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  date: timestamp("date").notNull().unique(),
  totalInterviews: integer("total_interviews").default(0).notNull(),
  avgDurationMinutes: real("avg_duration_minutes"),
  peakHour: integer("peak_hour"), // 0-23
  totalUsers: integer("total_users").default(0).notNull(),
  aiServiceUptime: real("ai_service_uptime"), // percentage
  createdAt: timestamp("created_at").defaultNow(),
});

// Scheduled Campaigns table (for admin placement scheduling campaigns)
export const scheduledCampaigns = pgTable("scheduled_campaigns", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  title: varchar("title").notNull(),
  company: varchar("company"),
  difficulty: varchar("difficulty").notNull(),
  simulationMode: varchar("simulation_mode").notNull(),
  branch: varchar("branch"),
  scheduledAt: timestamp("scheduled_at").notNull(),
  status: varchar("status").default("pending").notNull(), // 'pending', 'active', 'completed'
  createdAt: timestamp("created_at").defaultNow(),
});

// Relations
export const usersRelations = relations(users, ({ many }) => ({
  resumes: many(resumes),
  jobDescriptions: many(jobDescriptions),
  interviews: many(interviews),
  personalityAssessments: many(personalityAssessments),
  placementProbabilities: many(placementProbabilities),
  gdSessions: many(gdSessions),
}));

export const resumesRelations = relations(resumes, ({ one }) => ({
  user: one(users, {
    fields: [resumes.userId],
    references: [users.id],
  }),
}));

export const jobDescriptionsRelations = relations(jobDescriptions, ({ one }) => ({
  user: one(users, {
    fields: [jobDescriptions.userId],
    references: [users.id],
  }),
}));

export const scannedJobsRelations = relations(scannedJobs, ({ many }) => ({
  applications: many(careerApplications),
}));

export const careerApplicationsRelations = relations(careerApplications, ({ one }) => ({
  user: one(users, {
    fields: [careerApplications.userId],
    references: [users.id],
  }),
  resume: one(resumes, {
    fields: [careerApplications.resumeId],
    references: [resumes.id],
  }),
  scannedJob: one(scannedJobs, {
    fields: [careerApplications.scannedJobId],
    references: [scannedJobs.id],
  }),
}));

export const interviewsRelations = relations(interviews, ({ one, many }) => ({
  user: one(users, {
    fields: [interviews.userId],
    references: [users.id],
  }),
  questions: many(interviewQuestions),
  proctoringLogs: many(proctoringLogs),
}));

export const proctoringLogsRelations = relations(proctoringLogs, ({ one }) => ({
  interview: one(interviews, {
    fields: [proctoringLogs.interviewId],
    references: [interviews.id],
  }),
}));

export const interviewQuestionsRelations = relations(interviewQuestions, ({ one }) => ({
  interview: one(interviews, {
    fields: [interviewQuestions.interviewId],
    references: [interviews.id],
  }),
}));

export const personalityAssessmentsRelations = relations(personalityAssessments, ({ one }) => ({
  user: one(users, {
    fields: [personalityAssessments.userId],
    references: [users.id],
  }),
}));

export const placementProbabilitiesRelations = relations(placementProbabilities, ({ one }) => ({
  user: one(users, {
    fields: [placementProbabilities.userId],
    references: [users.id],
  }),
}));

export const gdSessionsRelations = relations(gdSessions, ({ one }) => ({
  user: one(users, {
    fields: [gdSessions.userId],
    references: [users.id],
  }),
}));

export const interviewSlotsRelations = relations(interviewSlots, ({ one }) => ({
  bookedByUser: one(users, {
    fields: [interviewSlots.bookedByUserId],
    references: [users.id],
  }),
  interview: one(interviews, {
    fields: [interviewSlots.interviewId],
    references: [interviews.id],
  }),
}));

// Insert Schemas
export const insertUserSchema = createInsertSchema(users).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertResumeSchema = createInsertSchema(resumes).omit({
  id: true,
  createdAt: true,
});

export const insertJobDescriptionSchema = createInsertSchema(jobDescriptions).omit({
  id: true,
  createdAt: true,
});

export const insertScannedJobSchema = createInsertSchema(scannedJobs).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertCareerApplicationSchema = createInsertSchema(careerApplications).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertInterviewSchema = createInsertSchema(interviews).omit({
  id: true,
  createdAt: true,
});

export const insertInterviewQuestionSchema = createInsertSchema(interviewQuestions).omit({
  id: true,
  createdAt: true,
});

export const insertPersonalityAssessmentSchema = createInsertSchema(personalityAssessments).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertPlacementProbabilitySchema = createInsertSchema(placementProbabilities).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertGdSessionSchema = createInsertSchema(gdSessions).omit({
  id: true,
  createdAt: true,
});

export const insertGlobalSettingSchema = createInsertSchema(globalSettings).omit({
  id: true,
  updatedAt: true,
});

export const insertInterviewSlotSchema = createInsertSchema(interviewSlots).omit({
  id: true,
  createdAt: true,
});

export const insertDailyAnalyticsSchema = createInsertSchema(dailyAnalytics).omit({
  id: true,
  createdAt: true,
});

export const insertScheduledCampaignSchema = createInsertSchema(scheduledCampaigns).omit({
  id: true,
  createdAt: true,
});

export const insertProctoringLogSchema = createInsertSchema(proctoringLogs).omit({
  id: true,
  createdAt: true,
});

// Types
export type UpsertUser = typeof users.$inferInsert;
export type User = typeof users.$inferSelect;
export type InsertUser = z.infer<typeof insertUserSchema>;

export type Resume = typeof resumes.$inferSelect;
export type InsertResume = z.infer<typeof insertResumeSchema>;

export type JobDescription = typeof jobDescriptions.$inferSelect;
export type InsertJobDescription = z.infer<typeof insertJobDescriptionSchema>;

export type ScannedJob = typeof scannedJobs.$inferSelect;
export type InsertScannedJob = z.infer<typeof insertScannedJobSchema>;

export type CareerApplication = typeof careerApplications.$inferSelect;
export type InsertCareerApplication = z.infer<typeof insertCareerApplicationSchema>;

export type Interview = typeof interviews.$inferSelect;
export type InsertInterview = z.infer<typeof insertInterviewSchema>;

export type InterviewQuestion = typeof interviewQuestions.$inferSelect;
export type InsertInterviewQuestion = z.infer<typeof insertInterviewQuestionSchema>;

export type ProctoringLog = typeof proctoringLogs.$inferSelect;
export type InsertProctoringLog = z.infer<typeof insertProctoringLogSchema>;

export type PersonalityAssessment = typeof personalityAssessments.$inferSelect;
export type InsertPersonalityAssessment = z.infer<typeof insertPersonalityAssessmentSchema>;

export type PlacementProbability = typeof placementProbabilities.$inferSelect;
export type InsertPlacementProbability = z.infer<typeof insertPlacementProbabilitySchema>;

export type GdSession = typeof gdSessions.$inferSelect;
export type InsertGdSession = z.infer<typeof insertGdSessionSchema>;

export type GlobalSetting = typeof globalSettings.$inferSelect;
export type InsertGlobalSetting = z.infer<typeof insertGlobalSettingSchema>;

export type InterviewSlot = typeof interviewSlots.$inferSelect;
export type InsertInterviewSlot = z.infer<typeof insertInterviewSlotSchema>;

export type DailyAnalytics = typeof dailyAnalytics.$inferSelect;
export type InsertDailyAnalytics = z.infer<typeof insertDailyAnalyticsSchema>;

export type ScheduledCampaign = typeof scheduledCampaigns.$inferSelect;
export type InsertScheduledCampaign = z.infer<typeof insertScheduledCampaignSchema>;

// Company types for interview simulator
export const COMPANIES = [
  // Indian IT Services
  'TCS',
  'Infosys',
  'Wipro',
  'Accenture',
  'Cognizant',
  'Capgemini',
  'HCL',
  'Tech Mahindra',
  'L&T Infotech',
  'Mindtree',
  'Zoho',
  // Global Tech
  'Google',
  'Microsoft',
  'Amazon',
  'Meta',
  'IBM',
  // Indian Startups
  'Flipkart',
  'Paytm',
  'Razorpay',
  'Freshworks',
  'CRED',
  // BFSI
  'Goldman Sachs',
  'Deloitte',
] as const;

export type Company = typeof COMPANIES[number];

// Company categories for filtering
export const COMPANY_CATEGORIES = {
  'Indian IT Services': ['TCS', 'Infosys', 'Wipro', 'Accenture', 'Cognizant', 'Capgemini', 'HCL', 'Tech Mahindra', 'L&T Infotech', 'Mindtree', 'Zoho'],
  'Global Tech': ['Google', 'Microsoft', 'Amazon', 'Meta', 'IBM'],
  'Indian Startups': ['Flipkart', 'Paytm', 'Razorpay', 'Freshworks', 'CRED'],
  'BFSI': ['Goldman Sachs', 'Deloitte'],
} as const;
