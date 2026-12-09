import path from "path";
import { pathToFileURL } from "url";

const CAREER_OPS_CODE_ROOT = path.resolve(process.cwd(), "services", "career-ops");

// Prevent esbuild (format: "cjs") from downleveling runtime ESM .mjs imports to require()
const dynamicEsmImport = new Function("specifier", "return import(specifier)") as <T = any>(
  specifier: string,
) => Promise<T>;

export interface GuardResult {
  clean: string;
  findings: {
    verdict?: string;
    mode?: string;
    hidden_blocks?: unknown[];
    hiddenUrls?: string[];
    tinyText?: unknown[];
    instruction_shaped?: unknown[];
    mixed_script?: unknown[];
    invisible?: { tampering?: unknown[] };
    tag_chars_removed?: number;
  };
}

export interface SkillsByClass {
  required: string[];
  preferred: string[];
  sawRequired: boolean;
  sawPreferred: boolean;
  hasAlternativeRequirements: boolean;
}

export interface SkillGapBuckets {
  existing: string[];
  supportedByResume: string[];
  gap: string[];
}

export interface YearsRequirement {
  status: "stated" | "preferred-only" | "skill-only" | "none";
  min: number | null;
  max: number | null;
  confident: boolean;
  display: string;
  mentions: Array<{
    floor: number;
    ceiling: number | null;
    kind: string;
    scope: string;
    degreeAlt?: boolean;
    alternative?: boolean;
  }>;
}

export interface ApiLivenessVerdict {
  result: "active" | "expired" | "uncertain";
  code: string;
  reason: string;
}

export interface NonContentMarker {
  category: string;
  reason: string;
}

export interface RoleClarityResult {
  emptyInput: boolean;
  points: Array<{
    id: string;
    label: string;
    status: "present" | "partial" | "missing";
    evidence: string[];
  }>;
  counts: { present: number; partial: number; missing: number };
  missingThreshold: number;
  softVerbs: {
    count: number;
    heavy: boolean;
    hits: Array<{ label: string; evidence: string }>;
  };
  askBeforeYouCommit: boolean;
  questions: Array<{ id: string; status: string; question: string }>;
  note: string;
}

export interface CvTitleEntry {
  company: string;
  title: string;
  dates: string;
}

export interface CvTitleCheckResult {
  matched: Array<{ company: string; dates: string; cvTitle: string; tailoredTitle: string }>;
  mismatches: Array<{ company: string; dates: string; cvTitle: string; tailoredTitle: string }>;
  ambiguous: Array<{ company: string; dates: string; cvTitles: string[]; tailoredTitles: string[] }>;
  unmatchedTailored: CvTitleEntry[];
  unmatchedCv: CvTitleEntry[];
}

export interface CareerOpsModules {
  guard: (raw: string, mode?: "html" | "text" | null) => GuardResult;
  extractJdSkills: (jdText: string) => string[];
  extractJdSkillsByClass: (jdText: string) => SkillsByClass;
  classifySkillGaps: (jdSkills: string[], cvText: string) => SkillGapBuckets;
  extractSkills: (text: string) => Set<string>;
  canonicalize: (token: string) => string;
  parseYearsRequirement: (jd: string) => YearsRequirement;
  fetchJdText: (url: string, opts?: { boardCache?: Map<string, Promise<any>>; ctx?: any }) => Promise<string | null>;
  checkLivenessViaApi: (url: string, opts?: { boardCache?: Map<string, unknown> }) => Promise<ApiLivenessVerdict | null>;
  computeListingFingerprint: (input: {
    url?: string;
    strong?: { ats_provider?: string; board_slug?: string; posting_id?: string };
  }) => {
    schema_version: number;
    identity: "strong" | "partial";
    listing_key: string | null;
    canonical_host: string | null;
    canonical_path: string | null;
  };
  normalizeJdText: (text: string) => string;
  fingerprintText: (text: string) => string;
  similarity: (a: string, b: string) => number;
  stripTrackingParams: (raw: string) => string;
  canonicalJobKey: (raw: string) => string;
  atsVendorOf: (rawUrl: unknown) => string | null;
  detectNonContentMarker: (text: string) => NonContentMarker | null;
  analyzeRoleClarity: (text: string) => RoleClarityResult;
  parseCvExperience: (cvText: string) => CvTitleEntry[];
  parseTailoredExperience: (payload: any) => CvTitleEntry[];
  checkTitles: (cvEntries: CvTitleEntry[], tailoredEntries: CvTitleEntry[]) => CvTitleCheckResult;
  diagnoseUnverified: (
    cvEntries: CvTitleEntry[],
    tailoredEntries: CvTitleEntry[],
    result: CvTitleCheckResult,
  ) => { reason: string; message: string } | null;
  padReportNum: (value: string | number) => string;
  buildOutputName: (params: {
    report: string | number;
    company: string;
    kind: "cv" | "cover";
    candidate: string;
    date: string;
    variant?: string;
    ext?: string;
  }) => string;
  withHttpCache: <T>(
    options: { dir: string; ttlMs: number; write?: boolean },
    fn: () => Promise<T>,
  ) => Promise<T>;
  httpCacheStats: () => { hits: number; misses: number; revalidated: number } | null;
  parsePipelineEntry: (line: string) => any;
  boardTruncation: (jobs: unknown) => { reason: string; fetched?: number; total?: number; source: string } | null;
  loadProviders: (dir: string) => Promise<any>;
  resolveProvider: (entry: any, providers: any) => any;
  makeHttpCtx: () => any;
  providersMap: any;
  buildWorkplacePolicy: (policy: {
    onsite_locations: string[];
    onsite_countries?: string[];
    remote_countries: string[];
    remote_regions?: string[];
  }) => (
    location: string,
    title?: string,
    offer?: {
      description?: string;
      workplaceType?: string;
      workplace_type?: string;
      workArrangement?: string;
      isRemote?: boolean;
      geographyEvidence?: Record<string, unknown>;
    },
  ) => { eligible: boolean; reason: string };
}

let cachedModulesPromise: Promise<CareerOpsModules> | null = null;

function moduleUrl(relPath: string): string {
  return pathToFileURL(path.join(CAREER_OPS_CODE_ROOT, relPath)).href;
}

export async function getCareerOpsModules(): Promise<CareerOpsModules> {
  if (cachedModulesPromise) {
    return await cachedModulesPromise;
  }

  cachedModulesPromise = (async () => {
    const [
      postingGuardMod,
      jdSkillGapMod,
      skillExtractMod,
      jdYearsMod,
      livenessApiMod,
      listingFpMod,
      fpCoreMod,
      urlKeyMod,
      atsVendorMod,
      checkJdArchiveMod,
      roleClarityMod,
      cvTitleCheckMod,
      outputNamesMod,
      httpCacheMod,
      pipelineMdMod,
      boardTruncationMod,
      registryMod,
      httpMod,
      countryMod,
    ] = await Promise.all([
      dynamicEsmImport(moduleUrl("posting-guard.mjs")),
      dynamicEsmImport(moduleUrl("jd-skill-gap.mjs")),
      dynamicEsmImport(moduleUrl("skill-extract.mjs")),
      dynamicEsmImport(moduleUrl("jd-years.mjs")),
      dynamicEsmImport(moduleUrl("liveness-api.mjs")),
      dynamicEsmImport(moduleUrl("listing-fingerprint.mjs")),
      dynamicEsmImport(moduleUrl("fingerprint-core.mjs")),
      dynamicEsmImport(moduleUrl("url-key.mjs")),
      dynamicEsmImport(moduleUrl("ats-vendor.mjs")),
      dynamicEsmImport(moduleUrl("check-jd-archive.mjs")),
      dynamicEsmImport(moduleUrl("role-clarity.mjs")),
      dynamicEsmImport(moduleUrl("cv-title-check.mjs")),
      dynamicEsmImport(moduleUrl("lib/output-names.mjs")),
      dynamicEsmImport(moduleUrl("providers/_http-cache.mjs")),
      dynamicEsmImport(moduleUrl("lib/pipeline-md.mjs")),
      dynamicEsmImport(moduleUrl("lib/board-truncation.mjs")),
      dynamicEsmImport(moduleUrl("providers/_registry.mjs")),
      dynamicEsmImport(moduleUrl("providers/_http.mjs")),
      dynamicEsmImport(moduleUrl("providers/_country.mjs")),
    ]);

    const providersDir = path.join(CAREER_OPS_CODE_ROOT, "providers");
    const providersMap = await registryMod.loadProviders(providersDir);

    return {
      guard: postingGuardMod.guard,
      extractJdSkills: jdSkillGapMod.extractJdSkills,
      extractJdSkillsByClass: jdSkillGapMod.extractJdSkillsByClass,
      classifySkillGaps: jdSkillGapMod.classifySkillGaps,
      extractSkills: skillExtractMod.extractSkills,
      canonicalize: skillExtractMod.canonicalize,
      parseYearsRequirement: jdYearsMod.parseYearsRequirement,
      fetchJdText: jdYearsMod.fetchJdText,
      checkLivenessViaApi: livenessApiMod.checkLivenessViaApi,
      computeListingFingerprint: listingFpMod.computeListingFingerprint,
      normalizeJdText: fpCoreMod.normalizeJdText,
      fingerprintText: fpCoreMod.fingerprintText,
      similarity: fpCoreMod.similarity,
      stripTrackingParams: urlKeyMod.stripTrackingParams,
      canonicalJobKey: urlKeyMod.canonicalJobKey || urlKeyMod.postingKey,
      atsVendorOf: atsVendorMod.atsVendorOf,
      detectNonContentMarker: checkJdArchiveMod.detectNonContentMarker,
      analyzeRoleClarity: roleClarityMod.analyzeRoleClarity,
      parseCvExperience: cvTitleCheckMod.parseCvExperience,
      parseTailoredExperience: cvTitleCheckMod.parseTailoredExperience,
      checkTitles: cvTitleCheckMod.checkTitles,
      diagnoseUnverified: cvTitleCheckMod.diagnoseUnverified,
      padReportNum: outputNamesMod.padReportNum,
      buildOutputName: outputNamesMod.buildOutputName,
      withHttpCache: httpCacheMod.withHttpCache,
      httpCacheStats: httpCacheMod.httpCacheStats,
      parsePipelineEntry: pipelineMdMod.parsePipelineEntry,
      boardTruncation: boardTruncationMod.boardTruncation,
      loadProviders: registryMod.loadProviders,
      resolveProvider: registryMod.resolveProvider,
      makeHttpCtx: httpMod.makeHttpCtx,
      providersMap,
      buildWorkplacePolicy: countryMod.buildWorkplacePolicy,
    };
  })().catch((err) => {
    cachedModulesPromise = null;
    throw err;
  });

  return await cachedModulesPromise;
}
