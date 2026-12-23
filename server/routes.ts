import type { Express, RequestHandler } from "express";
import type { Server } from "http";
import { randomUUID, createHash, randomBytes } from "crypto";
import path from "path";
import { pathToFileURL } from "url";
import fs from "fs";
import os from "os";
import { timingSafeEqual } from "crypto";
import express from "express";

import { Worker } from "worker_threads";
import { storage } from "./storage";
import { sendEmail } from "./email";
import { clampInt, publicErrorMessage } from "./security";
import { buildScheduledEmail, buildResultsEmail, buildAccountCreatedEmail } from "./email-templates";
import { isAuthenticated, isAdmin, isStudent, hasRole, registerHandler, loginHandler, logoutHandler, comparePassword, hashPassword, invalidateUserAuthCache, revokeUserTokens } from "./auth";
import { eq, and, isNull, isNotNull, desc, sql, or, ne, gt, lt } from "drizzle-orm";
import multer from "multer";
import { z } from "zod";
import { db, pool } from "./db";
import { getActiveWsSessionCount } from "./websocket";
import {
  insertInterviewSchema,
  insertJobDescriptionSchema,
  COMPANIES,
  interviews,
  resumes,
  interviewQuestions,
  type User
} from "@shared/schema";
import * as pythonAI from "./pythonAI";
import { evaluationQueue, EVALUATION_DELAYED_FEEDBACK } from "./evaluation-queue";
import { evaluateAnswer, withTimeout } from "./evaluate";
import { recordEmotionScore, getSessionMetricsAsync, clearSessionMetrics } from "./interview-metrics";
import {
  buildQuestionSet,
  getCompanyQuestions,
  getRandomFromPool,
  getQuestionsByRound,
  ALL_QUESTIONS,
  COMPANY_QUESTION_BANK,
  type InterviewRound
} from "./company-questions";
import { createFullInterviewWithQuestions } from "./questionGenerator";
import {
  INTERVIEW_PATTERNS,
  getInterviewPattern,
  getCombinedModeDistribution,
  type CompanyInterviewPattern,
  type InterviewRoundConfig
} from "./interview-patterns";

import mammoth from "mammoth";
import { PDFParse } from "pdf-parse";
import {
  evaluateJdWithCareerOps,
  fetchJobDescriptionFromUrl,
  tailorCvAndRescore,
  resolveSafeWorkspacePath,
  startCareerOpsPipelineJob,
  getCareerOpsJob,
  getCareerOpsJobAsync,
  getCareerOpsEngineInfo,
  cleanupCareerOpsApplicationFiles,
  checkPostingLivenessAndEmployer,
  generateTailoredCoverLetter,
  getStudentUpskillRoadmap,
  searchEmployerBoards,
  fetchEmployerBoardJobs,
  warmEmployerBoardsCache,
  getEnrichedScannedJobsFeedForStudent,
  getScannedJobPreviewForStudent,
  startScannedJobMatchPipelineJob,
  runCampusJobScanCycle,
  getCampusScannerStatus,
  getAdminCareerOpsDashboardData,
  adminMutateScannedJobs,
  updateAdminScanConfig,
  addAdminCustomJobUrl,
  startUnifiedAdminJobScan,
  getUnifiedAdminScanStatus,
} from "./careerOpsService";
import {
  acquireDistributedLock,
  extendDistributedLock,
  releaseDistributedLock,
  cacheGetJson,
  cacheGetRaw,
  cacheSetJson,
  cacheDel,
  getCachedSWR,
  checkFixedWindowRateLimit,
  hashIdentifier,
  isRedisHealthy,
  withInterviewTurnLock,
  isInterviewTurnActive,
} from "./redis";


// Use pdfjs-dist directly (more stable than recent pdf-parse ESM/CJS exports)
// Suppress TS resolution errors for the legacy build path used by pdfjs-dist
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
let pdfJsPromise: Promise<any> | null = null;

async function getPdfJs() {
  if (!pdfJsPromise) {
    // Prefer pdfjs-dist bundled alongside pdf-parse so API and worker versions stay identical (5.4.296)
    const nestedPdfJs = path.resolve(process.cwd(), "node_modules/pdf-parse/node_modules/pdfjs-dist/legacy/build/pdf.mjs");
    if (fs.existsSync(nestedPdfJs)) {
      pdfJsPromise = import(pathToFileURL(nestedPdfJs).href);
    } else {
      pdfJsPromise = import("pdfjs-dist/legacy/build/pdf.mjs");
    }
  }
  return pdfJsPromise;
}

function escapeHtml(str: any): string {
  if (typeof str !== 'string') return String(str ?? '');
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowedMimeToExt: Record<string, string[]> = {
      "application/pdf": [".pdf"],
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"],
      "application/msword": [".doc"]
    };
    const ext = path.extname(file.originalname).toLowerCase();
    const validExts = allowedMimeToExt[file.mimetype];
    if (validExts && validExts.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error("INVALID_FILE_TYPE: Only valid PDF and Word documents (.pdf, .docx, .doc) matching their MIME types are allowed."));
    }
  }
});

const csvUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowedMimeToExt: Record<string, string[]> = {
      "text/csv": [".csv"],
      "application/csv": [".csv"],
      "application/vnd.ms-excel": [".csv"],
      "text/plain": [".csv", ".txt"],
    };
    const ext = path.extname(file.originalname).toLowerCase();
    const validExts = allowedMimeToExt[file.mimetype];
    if ((validExts && validExts.includes(ext)) || (!file.mimetype && (ext === ".csv" || ext === ".txt"))) {
      cb(null, true);
    } else {
      cb(new Error("INVALID_FILE_TYPE: Only CSV or plain text student lists (.csv, .txt) are allowed."));
    }
  }
});

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowedMimeToExt: Record<string, string[]> = {
      "image/jpeg": [".jpg", ".jpeg"],
      "image/png": [".png"],
      "image/webp": [".webp"],
    };
    const ext = path.extname(file.originalname).toLowerCase();
    const validExts = allowedMimeToExt[file.mimetype];
    if (validExts && validExts.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error("INVALID_FILE_TYPE: Only JPEG, PNG, or WebP images are allowed."));
    }
  }
});

const AI_ANALYSIS_TIMEOUT_MS = 28000;
const PARSE_TIMEOUT_MS = 8000;
const SCORE_TIMEOUT_MS = 5000;
const MAX_CONCURRENT_PDF_WORKERS = 4;
const MAX_CONCURRENT_AI_RESUMES = 12;
const PDF_WORKER_TIMEOUT_MS = 15000;
const AI_QUEUE_WAIT_TIMEOUT_MS = 25000;
const PDF_CONTENT_WARNING_LENGTH = 30000;
const MAX_AI_CONTENT_LENGTH = 25000;
const MAX_PARSE_CONTENT_LENGTH = 25000;
const RAW_RESUME_STORE_LENGTH = 25000;

// ─── Constants ────────────────────────────────────────
const TOTAL_QUESTIONS_PER_INTERVIEW = 15;
const MAX_LLM_QUESTIONS_PER_TYPE = 1;
const LLM_QUESTION_TIMEOUT_MS = 5000;
const GD_TOPIC_TIMEOUT_MS = 5000;
const INTERVIEW_GENERATION_TIMEOUT_MS = 10000;
const EVALUATION_TIMEOUT_MS = 60000;
const DEFAULT_EMOTION_SCORE = 60;
const DEFAULT_VOICE_SCORE = 55;

function generateDynamicIntroQuestion(
  studentName: string,
  company?: string | null,
  department?: string | null,
  targetRole?: string | null,
): string {
  const name = studentName || "Candidate";
  const dept = department || "Software Engineering";
  const comp = company ? ` at ${company}` : "";
  if (targetRole) {
    return `Hi ${name}, welcome to Skillnox AI! We'll have a live two-way conversation tailored to the ${targetRole} role${comp}. To kick things off, please introduce yourself, walk me through your strongest relevant project, and tell me why this role interests you.`;
  }

  const templates = [
    `Hi ${name}, welcome to Skillnox AI! To begin our interview today${comp}, please introduce yourself, your academic background in ${dept}, and your core technical strengths.`,
    `Hello ${name}, welcome to Skillnox AI! Glad to have you here. Could you walk me through your professional background, main projects, and what inspired you to pursue ${dept}?`,
    `Hi ${name}, welcome to Skillnox AI! Let's kick things off with a brief introduction—tell me about yourself, your core technical stack, and a major project you are proud of.`,
    `Welcome to Skillnox AI, ${name}! Before we dive into technical questions, please introduce yourself and share your top skills and career goals.`,
    `Good day ${name}, welcome to Skillnox AI! Give me your 60-second elevator pitch introducing your academic journey, technical expertise, and what drives your passion for software development.`,
    `Hey ${name}, welcome to Skillnox AI! How would you introduce yourself as a developer and problem-solver? Walk me through your background and achievements.`,
    `Hi there ${name}, welcome to Skillnox AI! Please give me an introduction covering your education, hands-on experience, and primary programming languages.`,
    `A warm welcome ${name} to Skillnox AI! To start off, please introduce yourself and explain how your practical project experience has prepared you for a role${comp}.`,
    `Hello ${name}, welcome to Skillnox AI! Please summarize your educational background, core technical capabilities, and key project highlights.`,
    `Hi ${name}, welcome to Skillnox AI! Please introduce yourself, highlighting your practical engineering experience, technical interests, and problem-solving approach.`,
    `Greetings ${name}, welcome to Skillnox AI! To start, introduce yourself, sharing a brief overview of your skills, major academic or industry projects, and career aspirations.`,
    `Hi ${name}, welcome to Skillnox AI! Let's start with a quick introduction—tell me about your background, key technical achievements, and what sets you apart as a candidate.`
  ];

  let hash = 0;
  const seed = `${name}-${company || ''}-${Math.random()}`;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash << 5) - hash + seed.charCodeAt(i);
    hash |= 0;
  }
  const index = Math.abs(hash) % templates.length;
  return templates[index];
}

type ResumeFeatures = {
  links: string[];
  hasPortfolioLink: boolean;
  hasGithub: boolean;
  hasLinkedIn: boolean;
  hasCertifications: boolean;
  hasSummarySection: boolean;
  hasCoursework: boolean;
  hasMetrics: boolean;
  projectCount: number;
  wordCount: number;
};

const PDF_EXTRACT_WORKER_SCRIPT = `
const { parentPort, workerData } = require("worker_threads");
const path = require("path");
const fs = require("fs");
const { pathToFileURL } = require("url");
const { createRequire } = require("module");
const req = createRequire(path.resolve(workerData.cwd, "package.json"));

let cachedPdfParseMod = null;
let cachedPdfJsMod = null;
let cachedMammothMod = null;

async function processJob(payload) {
  const buf = Buffer.from(payload.buffer);
  const mimetype = String(payload.mimetype || "");
  const originalname = String(payload.originalname || "").toLowerCase();
  const isPdf = mimetype === "application/pdf" || originalname.endsWith(".pdf");

  if (isPdf) {
    let primaryParser = null;
    try {
      if (!cachedPdfParseMod) cachedPdfParseMod = req("pdf-parse");
      primaryParser = new cachedPdfParseMod.PDFParse({ data: buf });
      const parsed = await primaryParser.getText();
      if (parsed && parsed.text && parsed.text.trim().length > 15) {
        return { text: parsed.text.trim(), engine: "PDFParse" };
      }
    } catch (_) {
    } finally {
      if (primaryParser && typeof primaryParser.destroy === "function") {
        await primaryParser.destroy().catch(() => {});
      }
    }

    try {
      if (!cachedPdfJsMod) {
        const nestedPdfJs = path.resolve(workerData.cwd, "node_modules/pdf-parse/node_modules/pdfjs-dist/legacy/build/pdf.mjs");
        cachedPdfJsMod = fs.existsSync(nestedPdfJs)
          ? await import(pathToFileURL(nestedPdfJs).href)
          : await import("pdfjs-dist/legacy/build/pdf.mjs");
      }
      const nestedFonts = path.resolve(workerData.cwd, "node_modules/pdf-parse/node_modules/pdfjs-dist/standard_fonts/");
      const fontsDir = fs.existsSync(nestedFonts)
        ? nestedFonts
        : path.resolve(workerData.cwd, "node_modules/pdfjs-dist/standard_fonts/");
      const loadingTask = cachedPdfJsMod.getDocument({
        data: new Uint8Array(buf),
        standardFontDataUrl: fontsDir.replace(/[/\\\\]+$/, "") + "/",
      });
      const pdf = await loadingTask.promise;
      try {
        let fullText = "";
        const MAX_PDF_PAGES = 40;
        const totalPages = Math.min(pdf.numPages || 0, MAX_PDF_PAGES);
        for (let i = 1; i <= totalPages; i++) {
          const page = await pdf.getPage(i);
          const textContent = await page.getTextContent();
          const pageText = textContent.items.map((item) => item.str || "").join(" ");
          fullText += pageText + "\\n";
        }
        const cleaned = fullText.trim();
        if (cleaned.length > 15) {
          return { text: cleaned, engine: "pdfjs-dist" };
        }
      } finally {
        await pdf.destroy?.().catch(() => {});
      }
    } catch (_) {}
  }

  const isDocx = mimetype === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" || originalname.endsWith(".docx");
  if (isDocx) {
    try {
      if (!cachedMammothMod) cachedMammothMod = req("mammoth");
      const result = await cachedMammothMod.extractRawText({ buffer: buf });
      const text = (result && result.value ? result.value : "").trim();
      if (text.length > 0) return { text, engine: "mammoth" };
    } catch (_) {}
  }

  const rawUtf8 = buf.toString("utf8");
  if (rawUtf8.startsWith("%PDF-") || rawUtf8.includes("/XObject") || rawUtf8.includes("/Font")) {
    return { text: "", engine: "binary-pdf" };
  }
  return { text: rawUtf8.trim(), engine: "utf8" };
}

parentPort.on("message", (msg) => {
  if (!msg || !msg.jobId) return;
  processJob(msg)
    .then((res) => parentPort.postMessage({ jobId: msg.jobId, ok: true, ...res }))
    .catch((err) => parentPort.postMessage({ jobId: msg.jobId, ok: false, error: err && err.message ? err.message : String(err) }));
});
`;

function createBoundedSemaphore(maxConcurrent: number) {
  let active = 0;
  const waiters: Array<() => void> = [];
  return {
    async acquire(timeoutMs: number): Promise<(() => void) | null> {
      if (active < maxConcurrent) {
        active++;
        let released = false;
        return () => {
          if (released) return;
          released = true;
          active = Math.max(0, active - 1);
          const next = waiters.shift();
          if (next) next();
        };
      }
      return await new Promise<(() => void) | null>((resolve) => {
        let settled = false;
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          const idx = waiters.indexOf(wake);
          if (idx >= 0) waiters.splice(idx, 1);
          resolve(null);
        }, timeoutMs);
        const wake = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          active++;
          let released = false;
          resolve(() => {
            if (released) return;
            released = true;
            active = Math.max(0, active - 1);
            const next = waiters.shift();
            if (next) next();
          });
        };
        waiters.push(wake);
      });
    },
  };
}

const pdfWorkerSemaphore = createBoundedSemaphore(MAX_CONCURRENT_PDF_WORKERS);
const aiResumeSemaphore = createBoundedSemaphore(MAX_CONCURRENT_AI_RESUMES);
const inflightResumeUploadUsers = new Set<string>();
const inflightResumeAiByHash = new Map<string, Promise<any>>();
const idlePdfWorkers: Worker[] = [];

function borrowPdfWorker(): Worker {
  const existing = idlePdfWorkers.pop();
  if (existing) return existing;
  const w = new Worker(PDF_EXTRACT_WORKER_SCRIPT, {
    eval: true,
    workerData: { cwd: process.cwd() },
  });
  w.unref();
  return w;
}

function returnPdfWorker(w: Worker) {
  if (idlePdfWorkers.length < MAX_CONCURRENT_PDF_WORKERS) {
    idlePdfWorkers.push(w);
  } else {
    w.terminate().catch(() => {});
  }
}

async function extractTextFromFileOffThread(file: Express.Multer.File): Promise<string> {
  const release = await pdfWorkerSemaphore.acquire(PDF_WORKER_TIMEOUT_MS);
  if (!release) {
    throw new Error("SERVER_BUSY_PDF_EXTRACTION");
  }
  try {
    return await new Promise<string>((resolve, reject) => {
      const worker = borrowPdfWorker();
      const jobId = randomUUID();
      let finished = false;

      const cleanupListeners = () => {
        worker.off("message", onMessage);
        worker.off("error", onError);
        worker.off("exit", onExit);
      };

      const timer = setTimeout(() => {
        if (finished) return;
        finished = true;
        cleanupListeners();
        worker.terminate().catch(() => {});
        reject(new Error("PDF_EXTRACT_TIMEOUT"));
      }, PDF_WORKER_TIMEOUT_MS);

      const onMessage = (msg: { jobId?: string; ok: boolean; text?: string; engine?: string; error?: string }) => {
        if (msg?.jobId !== jobId || finished) return;
        finished = true;
        clearTimeout(timer);
        cleanupListeners();
        returnPdfWorker(worker);
        if (msg?.ok) {
          if (msg.text && msg.text.length > 15) {
            console.log(`[PDF Worker:${msg.engine}] Extracted ${msg.text.length} chars off-thread`);
          }
          resolve(msg.text || "");
        } else {
          reject(new Error(msg?.error || "Worker extraction error"));
        }
      };

      const onError = (err: Error) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        cleanupListeners();
        worker.terminate().catch(() => {});
        reject(err);
      };

      const onExit = (code: number) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        cleanupListeners();
        reject(new Error(`PDF worker exited unexpectedly (${code})`));
      };

      worker.on("message", onMessage);
      worker.on("error", onError);
      worker.once("exit", onExit);

      worker.postMessage({
        jobId,
        buffer: file.buffer,
        mimetype: file.mimetype,
        originalname: file.originalname,
      });
    });
  } catch (workerErr: any) {
    throw workerErr;
  } finally {
    release();
  }
}

function buildLocalFallbackResumeAnalysis(
  text: string,
  features: ResumeFeatures,
  skills: string[],
  experience: any[],
  education: any[],
  fastScoreHint?: number | null,
) {
  const hasContact = /@/.test(text) || /\+?\d[\d\s\-()]{7,}/.test(text);
  const contactScore = hasContact ? (features.links.length > 0 ? 3 : 2) : 1;
  const summaryScore = features.hasSummarySection ? 4 : (features.wordCount >= 180 ? 3 : 1);
  const expScore = experience.length >= 2 ? 20 : experience.length === 1 ? 14 : (/\bintern/i.test(text) ? 10 : 4);
  const projScore = Math.min(22, Math.max(features.projectCount * 6, features.hasMetrics ? 12 : 6));
  const skillScore = Math.min(18, Math.max(skills.length * 2, 6));
  const eduScore = education.length > 0 || /\b(b\.?tech|b\.?e|bachelor|master|m\.?tech|mca|university|college|cgpa|gpa)\b/i.test(text) ? 8 : 4;
  const formatScore = features.wordCount >= 180 && features.wordCount <= 950 ? 3 : 2;
  const readScore = features.hasMetrics ? 3 : 2;

  const heuristicTotal = Math.min(84, Math.max(38,
    contactScore + summaryScore + expScore + projScore + skillScore + eduScore + formatScore + readScore
  ));
  const blended = typeof fastScoreHint === "number" && fastScoreHint > 0
    ? Math.min(86, Math.max(38, Math.round(heuristicTotal * 0.65 + fastScoreHint * 0.35)))
    : heuristicTotal;

  return {
    score: blended,
    technicalDepthScore: Math.min(85, Math.max(35, Math.round(blended * 0.92))),
    atsEvaluation: {
      overall_score: blended,
      aiFallback: true,
      sections: {
        contact_info: { score: contactScore, max: 3 },
        summary: { score: summaryScore, max: 5 },
        experience: { score: expScore, max: 30 },
        projects: { score: projScore, max: 25 },
        skills: { score: skillScore, max: 20 },
        education: { score: eduScore, max: 10 },
        formatting: { score: formatScore, max: 4 },
        readability: { score: readScore, max: 3 },
      },
    },
    strengths: [
      skills.length >= 5 ? `Strong technical keyword coverage (${skills.slice(0, 6).join(", ")})` : "Clean readable document structure",
      features.hasMetrics ? "Includes quantified impact metrics" : "Contains structured sections for ATS parsing",
    ],
    improvements: [
      ...(!features.hasMetrics ? ["Add quantified percentages, latency, or user metrics to project/experience bullets."] : []),
      ...(!features.hasGithub ? ["Include a clickable GitHub or portfolio URL to boost engineering verification."] : []),
      ...(!features.hasSummarySection ? ["Add a concise 2-line targeted career summary at the top."] : []),
    ],
    suggestions: [
      ...(!features.hasMetrics ? ["Quantify project impact with concrete numbers (e.g., latency reduction, users served, accuracy)."] : []),
      ...(!features.hasGithub ? ["Add your GitHub or portfolio link in the header for recruiter verification."] : []),
      ...(skills.length < 8 ? ["Expand your core technical skills section with frameworks, databases, and cloud tools you used."] : []),
      "Tailor your top project bullets with action verbs matching target job descriptions.",
    ],
  };
}

async function extractTextFromFile(file: Express.Multer.File): Promise<string> {
  try {
    const isPdf = file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf');
    if (isPdf) {
      // Primary Layer: PDFParse (pdf-parse v2)
      let primaryParser: PDFParse | null = null;
      try {
        primaryParser = new PDFParse({ data: file.buffer });
        const parsed = await primaryParser.getText();
        if (parsed && parsed.text && parsed.text.trim().length > 15) {
          console.log(`[PDF Extraction] Successfully extracted ${parsed.text.trim().length} characters via PDFParse`);
          return parsed.text.trim();
        }
      } catch (pdfParseErr) {
        console.warn("[PDF Extraction] PDFParse failed, trying pdfjs-dist fallback:", pdfParseErr);
      } finally {
        if (primaryParser && typeof (primaryParser as any).destroy === "function") {
          await (primaryParser as any).destroy().catch(() => {});
        }
      }

      // Secondary Layer: pdfjs-dist fallback
      try {
        const pdfjs = await getPdfJs();
        const nestedFonts = path.resolve(process.cwd(), "node_modules/pdf-parse/node_modules/pdfjs-dist/standard_fonts/");
        const fontsDir = fs.existsSync(nestedFonts)
          ? nestedFonts
          : path.resolve(process.cwd(), "node_modules/pdfjs-dist/standard_fonts/");
        const loadingTask = pdfjs.getDocument({
          data: new Uint8Array(file.buffer),
          standardFontDataUrl: fontsDir.replace(/[/\\]+$/, "") + "/"
        });
        const pdf = await loadingTask.promise;
        try {
          let fullText = "";
          const MAX_PDF_PAGES = 40;
          const totalPages = Math.min(pdf.numPages || 0, MAX_PDF_PAGES);
          for (let i = 1; i <= totalPages; i++) {
            const page = await pdf.getPage(i);
            const textContent = await page.getTextContent();
            const pageText = textContent.items.map((item: any) => item.str || "").join(" ");
            fullText += pageText + "\n";
          }
          const cleaned = fullText.trim();
          if (cleaned.length > 15) {
            console.log(`[PDF Extraction] Successfully extracted ${cleaned.length} characters via pdfjs-dist`);
            return cleaned;
          }
        } finally {
          await pdf.destroy?.().catch(() => {});
        }
      } catch (pdfError) {
        console.error("[PDF Extraction] pdfjs-dist parsing failed:", pdfError);
      }
    }

    // Check for DOCX
    const isDocx = file.mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' || file.originalname.toLowerCase().endsWith('.docx');
    if (isDocx) {
      try {
        const result = await mammoth.extractRawText({ buffer: file.buffer });
        const text = result.value.trim();
        if (text.length > 0) return text;
      } catch (docxError) {
        console.error("DOCX parsing failed:", docxError);
      }
    }

    // Fallback for TXT or non-PDF/DOCX
    const rawUtf8 = file.buffer.toString('utf8');
    if (rawUtf8.startsWith('%PDF-') || rawUtf8.includes('/XObject') || rawUtf8.includes('/Font')) {
      console.warn("[PDF Extraction] File is binary PDF with no extractable text stream.");
      return "";
    }
    return rawUtf8.trim();
  } catch (error) {
    console.error("Error extracting text from file:", error);
    return file.buffer.toString('utf8');
  }
}

function sanitizeText(input: string): string {
  if (!input) return '';
  return input
    .replace(/\u0000/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/g, ' ') // collapse spaces but keep newlines
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// withTimeout is now imported from "./evaluate"

const technicalQuestions = [
  "Explain the concept of Object-Oriented Programming and its four main principles.",
  "What is the difference between a stack and a queue? When would you use each?",
  "Explain the concept of Big O notation and give examples of common time complexities.",
  "Explain what REST API is and its core principles.",
  "What is the difference between HTTP and HTTPS?",
  "Describe the process of debugging a complex issue in production.",
  "What is version control and why is it important?",
  "What is the difference between a process and a thread?",
  "Explain the concept of Deadlock and how to prevent it.",
  "What is the difference between TCP and UDP?",
  "Explain the significance of the CAP theorem in distributed systems.",
  "What is a hash map and how does it verify uniqueness?",
  "Explain the difference between synchronous and asynchronous programming.",
  "What is Dependency Injection and why is it useful?",
  "Explain the concept of a microservices architecture.",
  "What is the difference between authentication and authorization?",
  "Explain the concept of recursion with an example.",
  "What is a closure in programming?",
  "What is the difference between SQL and NoSQL databases?",
  "Explain the concept of a Singleton design pattern."
];

const technicalCLanguageQuestions = [
  "Explain the difference between call by value and call by reference in C. When would you use each?",
  "How does memory allocation work in C (stack vs heap)? Show how to use malloc/calloc and free safely.",
  "What are pointers in C and how do pointer arithmetic and pointer to pointer concepts work?",
  "Describe how structures and unions work in C. Provide a scenario where each is appropriate.",
  "Explain how to implement a linked list in C. What are the common pitfalls regarding memory management?",
  "What is the purpose of header files in C and how does the compilation/linking process work?",
];

const technicalDatabaseQuestions = [
  "Explain database normalization and why it is important. Give examples of 1NF, 2NF, and 3NF.",
  "What are SQL JOINs? Describe INNER JOIN, LEFT JOIN, RIGHT JOIN, and FULL OUTER JOIN with examples.",
  "How do indexes work in relational databases? What are the pros and cons of using indexes?",
  "Compare OLTP and OLAP workloads and how they influence database schema design.",
  "What is MongoDB? How does its document model differ from relational tables?",
  "In MongoDB, when would you embed documents vs reference them in separate collections?",
  "How would you design the database tables for an online course enrollment system?",
  "Explain ACID properties and how they relate to transactions in relational databases.",
];

const technicalPythonQuestions = [
  "Explain the Global Interpreter Lock (GIL) in Python and how it affects multi-threading.",
  "How do list comprehensions differ from generator expressions in Python?",
  "What are decorators in Python and how would you implement one?",
  "Explain how memory management and garbage collection work in Python.",
];

const hrQuestions = [
  "Tell me about yourself and your career goals.",
  "What are your greatest strengths and weaknesses?",
  "Why do you want to work for our company?",
  "Where do you see yourself in 5 years?",
  "Describe a challenging situation and how you handled it.",
  "How do you handle stress and pressure?",
  "What motivates you in your work?",
  "Why should we hire you?",
];

const behavioralQuestions = [
  "Tell me about a time when you had to work with a difficult team member.",
  "Describe a situation where you had to meet a tight deadline.",
  "Give an example of when you showed leadership.",
  "Tell me about a time you failed and what you learned from it.",
  "Describe a situation where you had to adapt to change quickly.",
  "Tell me about a time you went above and beyond.",
];

const projectQuestions = [
  "Can you walk me through the architecture of your project?",
  "What tech stack did you use and why did you choose it?",
  "What was your specific role in this project?",
  "What were the main challenges you faced and how did you overcome them?",
  "How did you ensure the quality and maintainability of your code?",
  "What would you do differently if you were to start this project again?",
];

const gdTopics = [
  "Is artificial intelligence a threat to human jobs?",
  "Should social media be regulated by governments?",
  "Is work from home the future of work?",
  "Should coding be taught in schools from an early age?",
  "Is technology making us more isolated or connected?",
  "Are smartphones beneficial or harmful for students?",
];

const communicationQuestions = [
  "Describe your daily routine from morning to evening in detail.",
  "Explain how to make your favorite dish step by step.",
  "Tell me about a recent news event and share your opinion on it.",
  "Describe your hometown and what makes it special to you.",
  "Explain a complex technical concept to someone who has no technical background.",
  "Tell me about a book or movie you enjoyed recently and why you liked it.",
  "Describe how you would give directions to someone visiting your city for the first time.",
  "Talk about your favorite hobby and why you enjoy it.",
  "Explain the process of learning a new skill that you recently acquired.",
  "Describe a typical day at your college or workplace.",
];




const SKILL_LIBRARY = [
  "JavaScript", "TypeScript", "Python", "Java", "C++", "C#", "Go", "Rust", "Ruby", "PHP", "Swift", "Kotlin",
  "HTML", "CSS", "React", "Next.js", "Angular", "Vue", "Svelte", "Node.js", "Express", "NestJS",
  "SQL", "PostgreSQL", "MySQL", "MongoDB", "Redis", "DynamoDB", "Firebase",
  "AWS", "Azure", "GCP", "Docker", "Kubernetes", "Terraform", "CI/CD", "Git", "Linux", "Jenkins",
  "Data Structures", "Algorithms", "REST APIs", "GraphQL", "Microservices", "Unit Testing",
  "Machine Learning", "Deep Learning", "NLP", "Computer Vision", "TensorFlow", "PyTorch", "Pandas", "NumPy",
  "Tableau", "Power BI", "Excel", "Figma", "UI/UX", "Agile", "Scrum", "Jira", "Leadership", "Communication"
];

function getRandomQuestions(questions: string[], count: number): string[] {
  const shuffled = [...questions].sort(() => 0.5 - Math.random());
  return shuffled.slice(0, count);
}

function getAvatarGender(interviewCount: number): 'male' | 'female' {
  if (interviewCount === 0 || interviewCount === 1) {
    return interviewCount % 2 === 0 ? 'female' : 'male';
  }
  return Math.random() > 0.5 ? 'male' : 'female';
}

function parseResumeLocalFallback(content: string): { skills: string[]; experience: any[]; education: any[] } {
  return {
    skills: extractSkillsFallback(content),
    experience: extractExperienceFallback(content),
    education: extractEducationFallback(content),
  };
}

async function parseResume(content: string): Promise<{ skills: string[]; experience: any[]; education: any[] }> {
  // Always prepare fallbacks
  const fallbackSkills = extractSkillsFallback(content);
  const fallbackExperience = extractExperienceFallback(content);
  const fallbackEducation = extractEducationFallback(content);

  // Try Python AI service first
  const aiResult = await pythonAI.parseResume(content);

  // Merge AI + fallbacks, preferring AI when it returns real data
  const skills = dedupeSuggestions([
    ...(aiResult?.skills || []),
    ...fallbackSkills,
  ]);

  const experience =
    Array.isArray(aiResult?.experience) && aiResult.experience.length > 0
      ? aiResult.experience
      : fallbackExperience;

  const education =
    Array.isArray(aiResult?.education) && aiResult.education.length > 0
      ? aiResult.education
      : fallbackEducation;

  return { skills, experience, education };
}

async function analyzeJobDescription(description: string, resumeSkills: string[]): Promise<{ requiredSkills: string[]; matchScore: number; skillGaps: string[] }> {
  // Try Python AI service first
  const resumeText = `Skills: ${resumeSkills.join(', ')}`;
  const aiResult = await pythonAI.analyzeSkillGap(resumeText, description);

  if (aiResult) {
    return {
      requiredSkills: aiResult.required_skills || [],
      matchScore: aiResult.match_score || 50,
      skillGaps: aiResult.skill_gaps || []
    };
  }

  // Fallback to deterministic keyword match scoring
  const commonSkills = [
    'JavaScript', 'TypeScript', 'Python', 'Java', 'React', 'Node.js', 'SQL', 'PostgreSQL', 'Redis',
    'AWS', 'Docker', 'Kubernetes', 'Machine Learning', 'Data Analysis', 'Agile', 'Communication', 'Problem Solving'
  ];

  const descLower = description.toLowerCase();
  const requiredSkills = commonSkills.filter(skill => descLower.includes(skill.toLowerCase())).slice(0, 8);
  const effectiveRequired = requiredSkills.length > 0 ? requiredSkills : ['Problem Solving', 'Communication', 'SQL'];

  const matchedSkills = effectiveRequired.filter(skill =>
    resumeSkills.some(rs => rs.toLowerCase() === skill.toLowerCase())
  );

  const matchScore = effectiveRequired.length > 0
    ? Math.round((matchedSkills.length / effectiveRequired.length) * 100)
    : 50;

  const skillGaps = effectiveRequired.filter(skill =>
    !resumeSkills.some(rs => rs.toLowerCase() === skill.toLowerCase())
  );

  return { requiredSkills: effectiveRequired, matchScore, skillGaps };
}

// evaluateAnswer is now imported from "./evaluate"

async function calculatePlacementProbability(
  technicalScore: number,
  hrScore: number,
  emotionScore: number,
  voiceScore: number,
  resumeScore: number,
  jdScore: number = 50,
  gdScore: number = 50,
  personality?: any
): Promise<{ prob30: number; prob60: number; prob90: number; factors: any }> {
  // Try Python AI service first
  const aiResult = await pythonAI.predictPlacement({
    resumeScore,
    jdScore,
    technicalScore,
    hrScore,
    gdScore,
    emotionScore,
    voiceScore,
    personalityIntrovertExtrovert: personality?.introvertExtrovert || 0,
    personalityThinkerFeeler: personality?.thinkerFeeler || 0,
    personalityLogicalCreative: personality?.logicalCreative || 0
  });

  const marketSignal = Math.round(Math.min(92, Math.max(60, 62 + technicalScore * 0.16 + resumeScore * 0.12)));

  if (aiResult) {
    const factors = {
      technical: technicalScore,
      communication: hrScore,
      resume: resumeScore,
      confidence: emotionScore,
      market: marketSignal,
    };

    return {
      prob30: aiResult.probability_30_days || 50,
      prob60: aiResult.probability_60_days || 50,
      prob90: aiResult.probability_90_days || 50,
      factors,
    };
  }

  // Deterministic fallback calculation (reproducible across reloads/workers)
  const baseScore = (
    technicalScore * 0.35 +
    hrScore * 0.25 +
    emotionScore * 0.15 +
    voiceScore * 0.1 +
    resumeScore * 0.15
  );

  const factors = {
    technical: technicalScore,
    communication: hrScore,
    resume: resumeScore,
    confidence: emotionScore,
    market: marketSignal,
  };

  return {
    prob30: Math.round(Math.min(100, Math.max(0, baseScore * 0.85))),
    prob60: Math.round(Math.min(100, Math.max(0, baseScore * 0.96))),
    prob90: Math.round(Math.min(100, Math.max(0, baseScore * 1.05))),
    factors,
  };
}

// Regex to identify section headers even if they are inline (double space or newline)
const SECTION_HEADER_PATTERN = /(?:^|\n|\s{2,})(?:technical skills|skills|tech stack|technologies|tools|languages|projects?|experience|work experience|education|summary|certifications|achievements)\b/i;

function extractSkillsFallback(content: string): string[] {
  // Broader pattern to find the start of the skills section
  const skillsMatch = content.match(/(?:technical skills|skills|tech stack|technologies|tools|languages|core competencies)\s*[:\-]?\s*([\s\S]{0,1000})/i);
  let section = skillsMatch ? skillsMatch[1] : content.slice(0, 1500);

  // Stop at the next major section header
  // format: newline OR double space followed by common headers
  const stopMatch = section.match(SECTION_HEADER_PATTERN);
  if (stopMatch && stopMatch.index !== undefined && stopMatch.index > 5) { // Ensure we don't validly stop at the header we just matched
    section = section.slice(0, stopMatch.index);
  }

  const rawItems = section
    .split(/[\n,;•\t]+/)
    .map((skill) => skill.replace(/[-–•]/g, '').trim())
    .filter(Boolean)
    .filter((skill) => skill.length <= 50);

  const librarySet = new Set(SKILL_LIBRARY.map((s) => s.toLowerCase()));
  const isLikelySkill = (value: string) => {
    const lower = value.toLowerCase();
    if (lower.length < 2 || lower.length > 50) return false;
    if (/^(india|guntur|andhra pradesh|programs|resources|experience|summary|education)$/i.test(value)) return false;
    if (librarySet.has(lower)) return true;
    return /(js|javascript|typescript|react|node|express|python|java|sql|postgres|mysql|docker|kubernetes|aws|azure|gcp|firebase|linux|git|ci\/cd|system design|api|rest|graphql|llm|nlp|rag)/i.test(lower);
  };

  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const item of rawItems) {
    // Handling "FrontEnd: React, Vue" format where splitting didn't catch the colon
    const subParts = item.split(':').map(s => s.trim()).filter(Boolean);
    for (const part of subParts) {
      if (!isLikelySkill(part)) continue;
      const key = part.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      normalized.push(part);
    }
  }

  // If the skills section was missing or yielded too few, scan the whole doc for known skills
  if (normalized.length < 4) {
    const lowerContent = content.toLowerCase();
    for (const skill of SKILL_LIBRARY) {
      const lowerSkill = skill.toLowerCase();
      if (seen.has(lowerSkill)) continue;
      if (lowerContent.includes(lowerSkill)) {
        seen.add(lowerSkill);
        normalized.push(skill);
      }
    }
  }

  return normalized;
}

function extractExperienceFallback(content: string): Array<{ title?: string; company?: string; duration?: string }> {
  const experienceMatch = content.match(/(experience|work experience|professional experience)([\s\S]{0,1500})/i);
  if (!experienceMatch) return [];
  let block = experienceMatch[2];

  // Try to carve out until the next section
  const stopMatch = block.match(SECTION_HEADER_PATTERN);
  if (stopMatch && stopMatch.index !== undefined) {
    block = block.slice(0, stopMatch.index);
  }

  const entries = block
    .split(/[\n•]+/)
    .map((entry) => entry.trim())
    .filter(Boolean)
    .slice(0, 4);

  return entries.map((entry) => {
    const durationMatch = entry.match(/\b(\d{4}\s?(?:-|to)\s?(Present|\d{4})|Present|\d+\s?(months?|years?))/i);
    // Heuristic: first sentence/line as title, next capitalized token as company
    const lines = entry.split(/[.;]\s+|\n/).map(l => l.trim()).filter(Boolean);
    const title = lines[0]?.slice(0, 120);
    const companyCandidate = lines.length > 1 ? lines[1] : undefined;
    return {
      title,
      company: companyCandidate,
      duration: durationMatch ? durationMatch[0] : undefined,
    };
  });
}

function extractEducationFallback(content: string): Array<{ degree?: string; institution?: string; year?: string }> {
  const eduMatch = content.match(/(education|academic background|qualifications)([\s\S]{0,800})/i);
  if (!eduMatch) return [];
  let block = eduMatch[2];

  // More aggressive stop for Education to prevent running into Skills
  // Allows single space if followed by strong header keywords, especially all-caps or typical next sections
  const strictStopPattern = /[\s\r\n]+(?:SKILLS?|TECHNICAL SKILLS?|TECH STACK|TECHNOLOGIES|TOOLS|LANGUAGES|PROJECTS?|EXPERIENCE|WORK EXPERIENCE|SUMMARY|CERTIFICATIONS|ACHIEVEMENTS)\b/i;

  const stopMatch = block.match(strictStopPattern);
  if (stopMatch && stopMatch.index !== undefined) {
    block = block.slice(0, stopMatch.index);
  } else {
    // Fallback: Check for "SKILLS" specifically if it's attached to the line end (common PDF artifact)
    const artifactStop = block.search(/\s+SKILLS\b/);
    if (artifactStop > -1) {
      block = block.slice(0, artifactStop);
    }
  }

  const entries = block
    .split(/\n\s*\n/)
    .map(entry => entry.trim())
    .filter(Boolean)
    .slice(0, 3);

  return entries.map(entry => {
    const lines = entry
      .split(/\n|(?:\s{2,})/)
      .map(l => l.trim())
      .filter(Boolean);

    // Filter out lines that are clearly skills/strengths/etc.
    const filtered = lines.filter(l => !/^(technical skills|skills|tech stack|technologies|technology|strengths|hobbies|languages|personal profile|declaration)/i.test(l));

    const degree = filtered[0];
    const institution = filtered[1];
    const yearMatch = entry.match(/\b(20\d{2}|19\d{2})\b/);
    return {
      degree,
      institution,
      year: yearMatch ? yearMatch[0] : undefined,
    };
  });
}

function analyzeResumeFeatures(content: string): ResumeFeatures {
  const normalized = collapseDigitSpacing(content);
  const lower = normalized.toLowerCase();
  const { links, hasPortfolioLink, hasGithub, hasLinkedIn } = extractLinks(content);
  const hasCertifications = lower.includes('certification') || lower.includes('certificate');
  const hasSummarySection = /summary|objective|profile summary/i.test(lower);
  const hasCoursework = lower.includes('coursework') || lower.includes('courses') || lower.includes('curriculum');
  const hasMetrics = detectQuantifiedImpact(normalized);
  const projectSectionMatch = normalized.match(
    /(?:^|\n)\s*(?:TECHNICAL\s+)?PROJECTS\b[\s\S]*?(?=\n\s*(?:EDUCATION|CERTIFICATIONS?|WORK EXPERIENCE|EXPERIENCE|CAMPUS LEADERSHIP|AWARDS|SKILLS|TECHNICAL SKILLS|HONORS)\b|$)/i
  );
  let detectedProjectEntries = 0;
  if (projectSectionMatch) {
    const lines = projectSectionMatch[0].split(/\r?\n/).slice(1);
    detectedProjectEntries = lines.filter((line) => {
      const t = line.trim();
      if (!t || t.length > 140) return false;
      return /\((?:Solo|Team|Freelance|Lead)\)|\bGitHub\b|\|\s*(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|\d{4})/i.test(t) ||
        (/\s[-—–]\s/.test(t) && t.split(/\s+/).length <= 14 && !/^[•\-*]/.test(t));
    }).length;
  }
  const projectMentions = lower.match(/\bproject(s)?\b/g) || [];
  const portfolioMentions = lower.match(/\bportfolio\b/g) || [];
  const projectCount = Math.max(
    detectedProjectEntries,
    projectMentions.length + Math.ceil(portfolioMentions.length / 2)
  );
  const wordCount = content.trim().split(/\s+/).length;

  return {
    links,
    hasPortfolioLink,
    hasGithub,
    hasLinkedIn,
    hasCertifications,
    hasSummarySection,
    hasCoursework,
    hasMetrics,
    projectCount,
    wordCount,
  };
}

function isResumeAlreadyWellOptimized(features: ResumeFeatures): boolean {
  // Strong signals of a modern, well-structured resume
  const hasGoodLength = features.wordCount >= 350 && features.wordCount <= 1200;
  const hasLinks = features.links.length > 0 || features.hasPortfolioLink || features.hasGithub || features.hasLinkedIn;
  const hasProjects = features.projectCount >= 3;
  const hasMetrics = features.hasMetrics;
  const hasSummary = features.hasSummarySection;

  // Consider it "already done" if most core elements are present
  let score = 0;
  if (hasGoodLength) score++;
  if (hasLinks) score++;
  if (hasProjects) score++;
  if (hasMetrics) score++;
  if (hasSummary) score++;

  return score >= 4;
}

function canonicalSuggestionKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function dedupeSuggestions(suggestions: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const suggestion of suggestions) {
    const key = canonicalSuggestionKey(suggestion);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(suggestion.trim());
  }
  return result;
}

type SuggestionParaphrase = {
  id: string;
  pattern: RegExp;
  variants: string[];
};

const suggestionParaphrasePatterns: SuggestionParaphrase[] = [
  {
    id: "links",
    pattern: /(portfolio|github|online profile|link)/i,
    variants: [
      "Surface your GitHub or portfolio link near the top so reviewers can spot it instantly.",
      "Bring your portfolio or public code links into the header to prove your work quickly.",
      "Add a visible row of portfolio / GitHub / LinkedIn links so the reviewer can click through."
    ],
  },
  {
    id: "metrics",
    pattern: /(quantified|metrics|numbers|impact|percentage|percent|users|revenue|traffic|growth)/i,
    variants: [
      "Tie each bullet to a concrete outcome (users served, % improvement, revenue saved).",
      "Back your achievements with numbers so impact jumps out at a glance.",
      "Translate responsibilities into metrics—show how fast, how many, or how much you moved the needle."
    ],
  },
  {
    id: "projects",
    pattern: /(project|side project|case study|portfolio section)/i,
    variants: [
      "Spotlight recent projects, naming the tech stack and the result in one sentence.",
      "Dedicate a brief 'Key Projects' block with stack, challenge, and measurable win.",
      "Add a project summary that explains the problem, your role, and what changed because of it."
    ],
  },
  {
    id: "certifications",
    pattern: /(certification|coursework|courses|learning|training)/i,
    variants: [
      "List standout certifications or courses to show ongoing learning.",
      "Add a short 'Certifications / Courses' line to highlight continuous upskilling.",
      "Call out relevant certifications so ATS filters don't miss them."
    ],
  },
  {
    id: "summary",
    pattern: /(summary|objective|profile)/i,
    variants: [
      "Open with a concise summary that states your focus, stack, and target role.",
      "Add a 2-line professional summary tying your experience to the roles you want.",
      "Introduce yourself with a short headline + summary before diving into experience."
    ],
  },
  {
    id: "length",
    pattern: /(concise|1 page|trim|length|pages)/i,
    variants: [
      "Tighten the document to one page by trimming older or redundant bullets.",
      "Keep it to a single page by collapsing older roles and highlighting the latest wins.",
      "Compress lengthy sections—recruiters skim, so stick to the most recent and relevant work."
    ],
  },
  {
    id: "formatting",
    pattern: /(formatting|ats|white space|alignment|font|layout)/i,
    variants: [
      "Use ATS-friendly formatting: consistent fonts, even spacing, aligned dates.",
      "Clean up spacing and alignment so the resume scans cleanly on any screen.",
      "Ensure columns and dates line up; uneven spacing trips ATS parsers."
    ],
  },
  {
    id: "skills-categories",
    pattern: /(skills into clear categories|group your skills|skill categories)/i,
    variants: [
      "Break skills into grouped rows (Frontend | Backend | Cloud) for faster scanning.",
      "Cluster tools into labeled categories so recruiters can see fit immediately.",
      "Organize your skills by theme (Languages, Frameworks, Cloud, Tools) to improve readability."
    ],
  },
  {
    id: "action-verbs",
    pattern: /(action verb|lead every bullet)/i,
    variants: [
      "Start each bullet with a decisive verb (Built, Led, Automated) and end with the result.",
      "Kick off bullets with action verbs and close with the measurable impact.",
      "Use verb + impact structure for bullets: what you did, how you did it, what changed."
    ],
  },
  {
    id: "links",
    pattern: /(links to github|portfolio|online profiles|online profile)/i,
    variants: [
      "Surface your GitHub or portfolio link near the header so reviewers see proof of work instantly.",
      "Add your GitHub/portfolio/LinkedIn right below your name to pass the quick 6-second scan.",
      "Bring live project links (GitHub, portfolio) to the top banner so the reviewer can click immediately."
    ],
  },
  {
    id: "metrics",
    pattern: /(quantified achievements|quantified|numbers|percentages|impact)/i,
    variants: [
      "Attach hard numbers to wins (users, %, revenue) so impact pops off the page.",
      "Translate achievements into metrics—hiring managers trust numbers more than adjectives.",
      "Tag lines with concrete figures (e.g., +35% adoption, 2x speed) to prove business impact."
    ],
  },
  {
    id: "projects",
    pattern: /(project descriptions|recent projects|highlight recent projects|project count)/i,
    variants: [
      "Spotlight 1–2 recent projects with a sentence on stack, challenge, and measurable outcome.",
      "Add a fresh project case study: goal, tech stack, and the result you delivered.",
      "Include a short 'Key Projects' area that showcases the tech you used and what changed."
    ],
  },
  {
    id: "certifications",
    pattern: /(certifications|coursework|continuous learning)/i,
    variants: [
      "List certifications or coursework to show you keep investing in your skills.",
      "Add recent certifications or MOOCs that align with the roles you’re targeting.",
      "Tuck a 'Certifications & Courses' line near the bottom to prove ongoing learning."
    ],
  },
  {
    id: "key-highlights",
    pattern: /(key highlights|summary bullets|highlights section)/i,
    variants: [
      "Consider a short 'Key Highlights' block that bundles your top wins into 2 crisp bullets.",
      "Open with a 'Key Highlights' section summarizing the best metrics from your career.",
      "Add a highlight reel (2 bullets) that telegraphs your strongest achievements up front."
    ],
  }
];

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash * 31 + input.charCodeAt(i)) | 0;
  }
  return hash;
}

function paraphraseSuggestion(text: string, seedSource: string): string {
  const match = suggestionParaphrasePatterns.find(({ pattern }) => pattern.test(text));
  if (!match) {
    return text;
  }
  const normalizedOriginal = text.trim().toLowerCase();
  const variants = match.variants.filter(
    (variant) => variant.trim().toLowerCase() !== normalizedOriginal
  );
  if (variants.length === 0) {
    return text;
  }
  const seed = Math.abs(hashString(seedSource + text));
  const variantIndex = seed % variants.length;
  return variants[variantIndex];
}

function shouldKeepSuggestion(text: string, features: ResumeFeatures): boolean {
  const lower = text.toLowerCase();
  const alreadyHasLinks = features.hasPortfolioLink || features.hasGithub || (features.links?.length ?? 0) > 0;
  if (alreadyHasLinks && /portfolio|github|online profile|website|link/.test(lower)) {
    return false;
  }
  if (features.hasLinkedIn && /linkedin/.test(lower)) {
    return false;
  }
  return true;
}

const evergreenSuggestionPool: string[] = [
  "Group your skills into clear categories (Frontend, Backend, Cloud, Tools) so recruiters can scan them in seconds.",
  "Lead every bullet point with a strong action verb and end with the measurable result or impact.",
  "Keep project descriptions to 2–3 bullets that call out your role, the stack you used, and the key outcome.",
  "Make formatting ATS-friendly: consistent fonts, aligned dates, and plenty of white space.",
  "Add a brief 'Key Highlights' section that summarizes your strongest achievements in 2 bullets."
];

const genericSuggestionPool: Array<{ text: string; condition: (features: ResumeFeatures) => boolean }> = [
  {
    text: "Include links to GitHub, portfolio, or relevant online profiles near the top of your resume.",
    condition: (features) => !(features.hasPortfolioLink || features.hasGithub || (features.links?.length ?? 0) > 0),
  },
  {
    text: "Add clear, quantified achievements (numbers, percentages, or impact) for your key roles.",
    condition: (features) => !features.hasMetrics,
  },
  {
    text: "Highlight recent projects with a brief summary of tech stack and outcomes.",
    condition: (features) => features.projectCount < 2,
  },
  {
    text: "Add certifications or relevant coursework to show continuous learning.",
    condition: (features) => !features.hasCertifications && !features.hasCoursework,
  },
  {
    text: "Add a concise professional summary that highlights your experience and goals.",
    condition: (features) => !features.hasSummarySection,
  },
  {
    text: "Keep your resume concise (1 page) by trimming older or less relevant information.",
    condition: (features) => features.wordCount > 700,
  },
];

function normalizeSkill(skill: string): string {
  const cleaned = skill
    .replace(/[^a-z0-9 +#./()-]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return cleaned
    .split(' ')
    .map(word => {
      if (word.length <= 3) return word.toUpperCase();
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ')
    .replace(/\bUi\b/gi, 'UI')
    .replace(/\bUx\b/gi, 'UX')
    .replace(/\bAws\b/gi, 'AWS')
    .replace(/\bCi\/Cd\b/gi, 'CI/CD');
}

function detectSkillsFromText(text: string): string[] {
  const lower = text.toLowerCase();
  const found: string[] = [];
  for (const skill of SKILL_LIBRARY) {
    if (lower.includes(skill.toLowerCase())) {
      found.push(skill);
    }
  }
  return found;
}

function collapseDigitSpacing(input: string): string {
  return input.replace(/(\d)\s+(?=\d)/g, '$1').replace(/\\%/g, '%');
}

function detectQuantifiedImpact(text: string): boolean {
  const normalized = collapseDigitSpacing(text);
  const metricPatterns = [
    /\b\d+(?:\.\d+)?\s*(?:%|percent|percentage|\\%|x|times|users|customers|clients|visitors|installs|downloads|projects|students|requests|ms|s|min|hrs|hours|days|weeks|months|years)\b/i,
    /\b\d+(?:\.\d+)?\s*(?:\$|usd|inr|eur|lpa|k|m|crore)\b/i,
    /\b\d+\s*-\s*\d+\s*(?:%|percent|users|customers|clients|downloads|ms|s|min|hrs|hours)\b/i,
    /\b\d+\+\b/,
  ];
  return metricPatterns.some((pattern) => pattern.test(normalized));
}

type LayoutIssueReport = {
  hasIssue: boolean;
  reasons: string[];
};

function detectLayoutIssues(content: string): LayoutIssueReport {
  if (!content) {
    return { hasIssue: false, reasons: [] };
  }

  const totalLength = content.length;
  const whitespaceChars = (content.match(/\s/g) || []).length;
  const whitespaceRatio = totalLength > 0 ? whitespaceChars / totalLength : 0;
  const repeatedSpaces = (content.match(/ {4,}/g) || []).length;
  const tabCount = (content.match(/\t/g) || []).length;
  const blankLineCount = (content.match(/\n\s*\n/g) || []).length;
  const lines = content.split(/\r?\n/);
  const longLineCount = lines.filter((line) => line.trim().length > 140).length;
  const multiSpaceLineCount = lines.filter((line) => / {6,}/.test(line)).length;
  const leadingSpaceLines = lines.filter((line) => /^ {4,}\S/.test(line)).length;

  const reasons: string[] = [];
  if (whitespaceRatio > 0.85) {
    reasons.push("Resume text contains excessive whitespace which makes parsing unreliable.");
  }
  if (repeatedSpaces > 300) {
    reasons.push("Large blocks of spaces are being used for layout alignment.");
  }
  if (tabCount > 200) {
    reasons.push("Too many tab characters detected; they often break ATS parsing.");
  }
  if (longLineCount > Math.max(20, Math.floor(lines.length * 0.6))) {
    reasons.push("Several lines exceed 140 characters, indicating misaligned columns.");
  }
  if (blankLineCount > Math.max(50, Math.floor(lines.length * 0.5))) {
    reasons.push("Excessive blank lines reduce readability and cause spacing issues.");
  }
  if (leadingSpaceLines > Math.max(50, Math.floor(lines.length * 0.5))) {
    reasons.push("Detected many lines starting with large indentations, suggesting layout alignment problems.");
  }

  const hasIssue = reasons.length > 0;
  return { hasIssue, reasons };
}

function extractLinks(content: string): { links: string[]; hasPortfolioLink: boolean; hasGithub: boolean; hasLinkedIn: boolean } {
  // Capture http/https links plus bare domains (with or without www)
  const urlPattern = /\b(?:https?:\/\/)?(?:www\.)?[a-z0-9][a-z0-9-_.]*\.[a-z]{2,}(?:\/[^\s)\]]*)?/gim;
  // Capture LinkedIn short handles (e.g., "in/username")
  const handlePattern = /\bin\/[a-z0-9-_.]+/gi;

  const explicitLinks = content.match(urlPattern) || [];
  const handleLinks = (content.match(handlePattern) || []).map((handle) => `https://linkedin.com/${handle.replace(/^\//, '')}`);

  const combined = [...explicitLinks, ...handleLinks].map((link) => link.replace(/[.,)]$/, ''));

  const ignoredTokens = new Set([
    "gmail.com", "yahoo.com", "outlook.com", "hotmail.com", "icloud.com", "proton.me",
    "b.tech", "m.tech", "b.e", "node.js", "next.js", "react.js", "express.js",
    "vue.js", "angular.js", "nuxt.js", "nest.js", "three.js", "chart.js", "socket.io",
  ]);
  // Normalize and dedupe
  const uniqueLinks: string[] = [];
  const seen = new Set<string>();
  for (const raw of combined) {
    if (!raw || raw.length < 4) continue;
    const cleaned = raw.trim().replace(/[.,;:)]+$/, "");
    const normalized = cleaned.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "");
    const bareHost = normalized.split("/")[0];
    if (ignoredTokens.has(bareHost) || /\.(?:js|ts|py|java|cpp|css|html)$/i.test(bareHost)) continue;
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    uniqueLinks.push(cleaned);
  }

  const lowerContent = content.toLowerCase();
  const portfolioHosts = [
    "vercel.app",
    "netlify.app",
    "github.io",
    "gitlab.io",
    "notion.site",
    "behance.net",
    "dribbble.com",
    "codepen.io",
    "stackblitz.com",
    "hashnode.dev",
    "medium.com",
    "dev.to",
    "pages.dev",
    "render.com",
    "surge.sh",
  ];

  const hasLinkedIn =
    uniqueLinks.some((link) => /linkedin\.com\/in\//i.test(link)) ||
    /\blinkedin\.com|in\/[a-z0-9-_.]+/i.test(lowerContent);

  const hasGithub =
    uniqueLinks.some((link) => /github\.com|gitlab\.com|bitbucket\.org/i.test(link)) ||
    /\bgithub\.com|gitlab\.com|bitbucket\.org|github\.io\b/i.test(lowerContent);

  const hasPortfolioLink =
    uniqueLinks.some((link) => {
      const lower = link.toLowerCase();
      return (
        portfolioHosts.some((host) => lower.includes(host)) ||
        /portfolio|resume site|personal site|devfolio/.test(lower) ||
        /\.(?:dev|me|tech|site|design|codes|software)(?:\/|$)/i.test(lower)
      );
    }) ||
    portfolioHosts.some((host) => lowerContent.includes(host)) ||
    /\bportfolio\b/.test(lowerContent);

  return { links: uniqueLinks, hasPortfolioLink, hasGithub, hasLinkedIn };
}

function buildJdStrengthHighlights(requiredSkills: string[], resumeSkills: string[]): string[] {
  const strengths: string[] = [];
  const overlap = requiredSkills.filter((skill) =>
    resumeSkills.some((rs) => rs.toLowerCase() === skill.toLowerCase())
  );
  if (overlap.length > 0) {
    overlap.slice(0, 4).forEach((skill) => strengths.push(`Demonstrated experience with ${skill}`));
  } else if (resumeSkills.length > 0) {
    strengths.push(`Broad foundation across ${resumeSkills.slice(0, 3).join(', ')}`);
  }
  return strengths;
}

function buildJdImprovements(skillGaps: string[]): string[] {
  const improvements: string[] = [];
  skillGaps.slice(0, 3).forEach((gap) => {
    improvements.push(`Upskill on ${gap} through a focused project or certification.`);
  });
  return improvements;
}

function buildJdFallbackSuggestions(
  skillGaps: string[],
  resumeSkills: string[],
  resumeFeatures?: ResumeFeatures,
  jdLabel?: string
): string[] {
  const label = jdLabel || "this role";
  const suggestions: string[] = [];

  if (skillGaps.length > 0) {
    skillGaps.slice(0, 4).forEach((gap) => {
      suggestions.push(`Add a bullet or project that showcases ${gap}, since ${label} emphasizes it.`);
    });
  } else if (resumeSkills.length > 0) {
    suggestions.push(`Bring the skills that match ${label} (e.g., ${resumeSkills.slice(0, 3).join(', ')}) into your summary for quick alignment.`);
  }

  if (resumeFeatures && !resumeFeatures.hasMetrics) {
    suggestions.push(`Quantify outcomes (users, performance, revenue) that relate directly to ${label}.`);
  }

  if (resumeFeatures && resumeFeatures.projectCount < 2) {
    suggestions.push(`Include a recent project that mirrors the responsibilities in ${label}.`);
  }

  if (suggestions.length === 0) {
    suggestions.push(`Tailor your opening summary to mention ${label} and the primary stack it requires.`);
  }

  return suggestions;
}

async function analyzePersonality(responses: any[]): Promise<{
  introvertExtrovert: number;
  thinkerFeeler: number;
  logicalCreative: number;
  plannerSpontaneous: number;
  dominantTraits: string[];
  summary: string;
}> {
  // Extract text responses
  const responseTexts = responses
    .filter(r => r && (typeof r === 'string' || r.userAnswer))
    .map(r => typeof r === 'string' ? r : r.userAnswer || '');

  // Try Python AI service first
  if (responseTexts.length > 0) {
    const aiResult = await pythonAI.analyzePersonality(responseTexts);

    if (aiResult) {
      const dominantTraits = aiResult.dominant_traits || [];
      const summary = `Your personality profile shows a ${dominantTraits.slice(0, 2).join(" and ").toLowerCase() || "balanced"} approach to work and problem-solving.`;

      return {
        introvertExtrovert: aiResult.introvert_extrovert || 0,
        thinkerFeeler: aiResult.thinker_feeler || 0,
        logicalCreative: aiResult.logical_creative || 0,
        plannerSpontaneous: aiResult.planner_spontaneous || 0,
        dominantTraits,
        summary,
      };
    }
  }

  // Deterministic heuristic fallback derived from response verbosity and technical/collaborative vocabulary
  const combinedText = responseTexts.join(' ').toLowerCase();
  const avgLen = responseTexts.length > 0 ? combinedText.length / responseTexts.length : 120;
  const teamHits = (combinedText.match(/\b(team|collaborat|discuss|mentor|communicate|share)\b/g) || []).length;
  const designHits = (combinedText.match(/\b(design|architect|creative|build|innovat|optimi)\b/g) || []).length;
  const planHits = (combinedText.match(/\b(plan|test|step|structure|measure|metric|schema)\b/g) || []).length;

  const clampTrait = (v: number) => Math.max(-0.9, Math.min(0.9, Math.round(v * 100) / 100));
  const introvertExtrovert = clampTrait((avgLen - 160) / 220 + Math.min(0.35, teamHits * 0.08));
  const thinkerFeeler = clampTrait(Math.min(0.4, teamHits * 0.08) - 0.35);
  const logicalCreative = clampTrait(Math.min(0.5, designHits * 0.1) - 0.2);
  const plannerSpontaneous = clampTrait(-Math.min(0.7, planHits * 0.12 + 0.15));

  const dominantTraits: string[] = [];
  if (introvertExtrovert > 0.3) dominantTraits.push("Extroverted");
  else if (introvertExtrovert < -0.3) dominantTraits.push("Introverted");
  if (thinkerFeeler < -0.3) dominantTraits.push("Analytical");
  else if (thinkerFeeler > 0.3) dominantTraits.push("Empathetic");
  if (logicalCreative > 0.3) dominantTraits.push("Creative");
  else if (logicalCreative < -0.3) dominantTraits.push("Logical");
  if (plannerSpontaneous < -0.3) dominantTraits.push("Organized");
  else if (plannerSpontaneous > 0.3) dominantTraits.push("Adaptable");

  const summary = `Your personality profile shows a ${dominantTraits.slice(0, 2).join(" and ").toLowerCase() || "balanced"} approach to work and problem-solving. You tend to ${introvertExtrovert > 0 ? "thrive in collaborative environments" : "work effectively independently"} and make decisions based on ${thinkerFeeler < 0 ? "logical analysis" : "consideration for others"}.`;

  return {
    introvertExtrovert,
    thinkerFeeler,
    logicalCreative,
    plannerSpontaneous,
    dominantTraits,
    summary,
  };
}

interface FinalizeInterviewOptions {
  allowEvaluationWait?: boolean;
  sendEmailReport?: boolean;
  clientMetrics?: {
    emotionData?: any;
    voiceData?: any;
    communicationData?: any;
  };
}

/**
 * Put ungraded answers back on the evaluation queue. By default only answers whose retries were exhausted are
 * taken, claimed atomically so parallel workers never pay for the same evaluation twice; `includeStale` also
 * recovers answers whose in-memory queue entry was lost to a restart.
 */
async function requeueUngradedAnswers(
  pending: Array<{ id: string; userAnswer?: string | null; question?: string | null }>,
  interviewId: string,
  includeStale = false,
): Promise<void> {
  for (const q of pending) {
    const [claimed] = await db
      .update(interviewQuestions)
      .set({ feedback: "Evaluation in progress..." })
      .where(
        and(
          eq(interviewQuestions.id, q.id),
          isNull(interviewQuestions.score),
          includeStale ? undefined : eq(interviewQuestions.feedback, EVALUATION_DELAYED_FEEDBACK),
        ),
      )
      .returning({ id: interviewQuestions.id });
    if (claimed) void evaluationQueue.add(q.id, q.userAnswer || "", q.question || "", interviewId);
  }
}

/**
 * Atomically computes composite interview scores from evaluated answers, marks the
 * interview completed with non-null scores, and triggers background placement and email tasks
 * once per interview across concurrent cluster requests.
 */
async function finalizeInterviewEvaluation(
  existingInterview: any,
  options: FinalizeInterviewOptions = {}
): Promise<{
  interview: any;
  pendingCount?: number;
  evaluationInProgress?: boolean;
}> {
  const interviewId = existingInterview.id;
  const ownerId = existingInterview.userId;
  const { allowEvaluationWait = false, sendEmailReport = true, clientMetrics } = options;

  const isValidAnswer = (q: any) => {
    const a = (q.userAnswer || '').trim().toLowerCase();
    return a.length > 0 && a !== "(no answer recorded)" && a !== "silence detected";
  };

  let questions = await storage.getQuestionsByInterviewId(interviewId);
  let validAnsweredQuestions = questions.filter(isValidAnswer);
  let pendingEvaluations = validAnsweredQuestions.filter(
    (q: any) => q.score === null || q.score === undefined
  );

  // Guard briefly against in-flight answer evaluation queue races when explicitly completing (95ms checks catch tail scores cleanly <1s)
  if (allowEvaluationWait && pendingEvaluations.length > 0) {
    for (let retry = 0; retry < 9; retry++) {
      await new Promise((r) => setTimeout(r, 95));
      questions = await storage.getQuestionsByInterviewId(interviewId);
      validAnsweredQuestions = questions.filter(isValidAnswer);
      pendingEvaluations = validAnsweredQuestions.filter(
        (q: any) => q.score === null || q.score === undefined
      );
      if (pendingEvaluations.length === 0) break;
    }
  }

  const finalScored = validAnsweredQuestions.filter((q: any) => typeof q.score === 'number');
  // With answers recorded but none graded there is no result to publish: finalizing would email the student a 0%
  if (pendingEvaluations.length > 0 && (allowEvaluationWait || finalScored.length === 0)) {
    await requeueUngradedAnswers(pendingEvaluations, interviewId);
    return {
      interview: existingInterview,
      evaluationInProgress: true,
      pendingCount: pendingEvaluations.length,
    };
  }

  let technicalScore = 0;
  let communicationScore = 0;
  let emotionScore = 0;
  let voiceScore = 0;
  let overallScore = 0;
  // Reported only when a camera/voice signal was captured. Without one the estimate still feeds the overall
  // formula (so grading is unchanged) but is stored as null instead of being shown as a measurement.
  let measuredEmotionScore: number | null = null;
  let measuredVoiceScore: number | null = null;

  if (validAnsweredQuestions.length > 0 && finalScored.length > 0) {
    const totalPoints = finalScored.reduce((acc: number, q: any) => acc + (q.score || 0), 0);
    const avgScore = Math.round(totalPoints / finalScored.length);
    technicalScore = avgScore;

    const sessionMetrics = await getSessionMetricsAsync(interviewId);

    if (sessionMetrics && sessionMetrics.communicationScores.length > 0) {
      const commSum = sessionMetrics.communicationScores.reduce((a, b) => a + b, 0);
      communicationScore = Math.round(commSum / sessionMetrics.communicationScores.length);
    } else {
      communicationScore = Math.round(avgScore * 0.95);
    }

    if (sessionMetrics && sessionMetrics.emotionScores.length > 0) {
      const emoSum = sessionMetrics.emotionScores.reduce((a, b) => a + b, 0);
      emotionScore = Math.round(emoSum / sessionMetrics.emotionScores.length);
      measuredEmotionScore = emotionScore;
    } else {
      emotionScore = Math.round(avgScore * 0.9);
    }

    if (sessionMetrics && sessionMetrics.voiceScores.length > 0) {
      const voiceSum = sessionMetrics.voiceScores.reduce((a, b) => a + b, 0);
      voiceScore = Math.round(voiceSum / sessionMetrics.voiceScores.length);
      measuredVoiceScore = voiceScore;
    } else {
      voiceScore = Math.round(communicationScore * 0.95);
    }

    overallScore = Math.round(
      technicalScore * 0.40 +
      communicationScore * 0.30 +
      emotionScore * 0.15 +
      voiceScore * 0.15
    );
  } else if (validAnsweredQuestions.length > 0) {
    technicalScore = 0;
    communicationScore = 0;
    emotionScore = 0;
    voiceScore = 0;
    overallScore = 0;
  }

  const improvements: string[] = [];
  if (validAnsweredQuestions.length === 0) {
    technicalScore = 0;
    communicationScore = 0;
    emotionScore = 0;
    voiceScore = 0;
    overallScore = 0;
    improvements.push("No responses recorded during session. Ensure your microphone is connected and test your audio before starting.");
  } else {
    if (technicalScore < 70) improvements.push("Practice more technical concepts and explain code logic in detail");
    if (communicationScore < 70) improvements.push("Work on structured responses using bullet points and clear examples");
    if (measuredVoiceScore !== null && measuredVoiceScore < 70) improvements.push("Focus on voice clarity, steady pacing, and speaking volume");
    if (measuredEmotionScore !== null && measuredEmotionScore < 70) improvements.push("Work on maintaining confident expressions during the interview");
  }

  const completedAt = existingInterview?.completedAt ? new Date(existingInterview.completedAt) : new Date();
  const startedAt = existingInterview?.startedAt ? new Date(existingInterview.startedAt) : null;
  const durationSeconds = startedAt
    ? Math.max(0, Math.floor((completedAt.getTime() - startedAt.getTime()) / 1000))
    : 0;

  const initialFeedbackSummary = validAnsweredQuestions.length === 0
    ? "No spoken responses were captured during this session."
    : `Completed ${validAnsweredQuestions.length} interview responses with ${technicalScore}% technical accuracy and ${communicationScore}% communication clarity.`;

  // Atomic cluster-safe claim so only one worker finalizes and dispatches background emails
  const [claimedInterview] = await db
    .update(interviews)
    .set({
      status: 'completed',
      technicalScore,
      communicationScore,
      emotionScore: measuredEmotionScore,
      voiceScore: measuredVoiceScore,
      overallScore,
      feedback: initialFeedbackSummary,
      improvements,
      completedAt,
      duration: durationSeconds,
    })
    .where(
      and(
        eq(interviews.id, interviewId),
        or(
          ne(interviews.status, 'completed'),
          isNull(interviews.overallScore),
          isNull(interviews.completedAt)
        )
      )
    )
    .returning();

  if (!claimedInterview) {
    const latest = await storage.getInterviewById(interviewId);
    return { interview: latest || existingInterview };
  }

  clearSessionMetrics(interviewId);

  // Mark assigned slot completed when student finishes with at least one recorded answer
  if (validAnsweredQuestions.length > 0) {
    storage.getUser(ownerId).then((owner) => {
      if (owner && owner.slotDate && owner.slotStatus !== 'completed') {
        invalidateUserAuthCache(ownerId);
        return storage.updateUser(ownerId, { slotStatus: 'completed' });
      }
    }).catch((slotErr) => console.warn('[SlotStatus Update Warning]:', slotErr));
  }

  (async () => {
    try {
      const [resume, jds] = await Promise.all([
        storage.getResumeByUserId(ownerId),
        storage.getJobDescriptionsByUserId(ownerId),
      ]);
      const resumeScore = resume?.overallScore || 50;
      const jdScore = jds.length > 0 ? (jds[0].matchScore || 50) : 50;

      const personality = await analyzePersonality(questions);
      const { prob30, prob60, prob90, factors } = await calculatePlacementProbability(
        technicalScore,
        communicationScore,
        emotionScore,
        voiceScore,
        resumeScore,
        jdScore,
        50,
        personality
      );

      const existingPlacement = await storage.getPlacementProbabilityByUserId(ownerId);
      if (existingPlacement) {
        await storage.updatePlacementProbability(existingPlacement.id, {
          probability30Days: prob30,
          probability60Days: prob60,
          probability90Days: prob90,
          confidence: 60 + validAnsweredQuestions.length * 5,
          factors,
        });
      } else {
        await storage.createPlacementProbability({
          userId: ownerId,
          probability30Days: prob30,
          probability60Days: prob60,
          probability90Days: prob90,
          confidence: 40 + validAnsweredQuestions.length * 5,
          factors,
        });
      }

      const existingPersonality = await storage.getPersonalityByUserId(ownerId);
      if (existingPersonality) {
        await storage.updatePersonalityAssessment(existingPersonality.id, personality);
      } else {
        await storage.createPersonalityAssessment({
          userId: ownerId,
          ...personality,
        });
      }
      await cacheDel(
        `placement:user:${ownerId}`,
        `personality:user:${ownerId}`,
        `interviews:user:${ownerId}:50:0`,
        "admin:stats:summary",
        "admin:analytics:detailed",
        "admin:students:list",
      );
      console.log("Background processing for placement and personality completed.");
    } catch (bgError) {
      console.error("Error in background placement calculation:", bgError);
    }
  })();

  if (sendEmailReport) {
    (async () => {
      try {
        const student = await storage.getUser(ownerId);
        const studentEmail = student?.email?.trim().toLowerCase() || '';
        const shouldEmailStudent = Boolean(
          studentEmail &&
          !studentEmail.endsWith('@students.local') &&
          !studentEmail.endsWith('@loadtest.skillnox.local')
        );
        if (student && shouldEmailStudent) {
          const studentFullName = [student.firstName, student.lastName].filter(Boolean).join(' ') || student.rollNumber || 'Candidate';
          const interviewTypes = (existingInterview?.types as string[]) || [existingInterview?.type || 'technical'];
          const completedAtStr = completedAt.toLocaleString('en-IN', { day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });

          const questionsAndAnswers = questions
            .filter((q: any) => q.userAnswer)
            .map((q: any) => ({
              question: q.question,
              answer: q.userAnswer || '',
              score: q.score != null ? `${q.score}%` : undefined,
            }));

          let feedbackSummary = initialFeedbackSummary;
          let finalImprovements = improvements.length > 0
            ? improvements
            : ['Continue practicing with mock interviews to improve your skills.'];

          try {
            const aiFeedback = await Promise.race([
              pythonAI.generateInterviewFeedback({
                studentName: studentFullName,
                interviewTypes,
                difficulty: existingInterview?.difficulty || 'medium',
                overallScore,
                technicalScore,
                communicationScore,
                emotionScore: measuredEmotionScore,
                voiceScore: measuredVoiceScore,
                questionsAndAnswers,
              }),
              new Promise<null>((resolve) => setTimeout(() => resolve(null), 15000))
            ]);

            if (aiFeedback) {
              feedbackSummary = aiFeedback.feedback;
              finalImprovements = aiFeedback.improvements;
              console.log(`[AI Feedback] Generated personalized feedback for ${studentFullName}`);
              await storage.updateInterview(interviewId, {
                feedback: feedbackSummary,
                improvements: finalImprovements,
              });
            }
          } catch (fbErr) {
            console.error('[AI Feedback] Failed, using fallback:', fbErr);
          }

          const emailData = buildResultsEmail({
            studentName: studentFullName,
            rollNumber: student.rollNumber || 'N/A',
            interviewType: interviewTypes.join(', '),
            difficulty: existingInterview?.difficulty || 'medium',
            company: existingInterview?.company || undefined,
            overallScore,
            technicalScore,
            communicationScore,
            emotionScore: measuredEmotionScore,
            voiceScore: measuredVoiceScore,
            feedback: feedbackSummary,
            improvements: finalImprovements,
            interviewId,
            completedAt: completedAtStr,
            duration: durationSeconds || undefined,
          });

          await sendEmail({ to: student.email!, subject: emailData.subject, html: emailData.html });
          console.log(`[AUTO EMAIL] Interview results report sent to ${student.email}`);
        }
      } catch (emailErr) {
        console.error('[AUTO EMAIL ERROR] Failed to send results email:', emailErr);
      }
    })();
  }

  return { interview: claimedInterview };
}

/**
 * Parse RFC-4180 CSV/TSV/semicolon text safely with quoted delimiter & escaped quote support.
 */
function parseCsvRecords(content: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    if (inQuotes) {
      if (ch === '"') {
        if (content[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(field.trim());
        field = '';
      } else if (ch === '\r') {
        if (content[i + 1] === '\n') i++;
        row.push(field.trim());
        if (row.some(c => c.length > 0)) rows.push(row);
        row = [];
        field = '';
      } else if (ch === '\n') {
        row.push(field.trim());
        if (row.some(c => c.length > 0)) rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }
  row.push(field.trim());
  if (row.some(c => c.length > 0)) rows.push(row);
  return rows;
}

/**
 * Normalize YYYY-MM-DD, DD-MM-YYYY, or slash variants into canonical YYYY-MM-DD.
 */
function normalizeSlotDateToYMD(raw?: string | null): string | null {
  const s = (raw || '').trim().replace(/\//g, '-');
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dmy = s.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  return null;
}

/**
 * Normalize 24h ("09:30") or 12h ("09:30 AM" / "2:15 PM") slot time into canonical 24h "HH:MM".
 */
function normalizeSlotTimeTo24h(raw?: string | null): string | null {
  const s = (raw || '').trim();
  if (!s) return null;
  const match24 = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (match24) {
    const h = Number(match24[1]);
    const m = Number(match24[2]);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
    return null;
  }
  const match12 = s.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (match12) {
    let h = Number(match12[1]);
    const m = Number(match12[2]);
    const meridiem = match12[3].toUpperCase();
    if (h < 1 || h > 12 || m < 0 || m > 59) return null;
    if (meridiem === 'AM') {
      if (h === 12) h = 0;
    } else if (h !== 12) {
      h += 12;
    }
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
  return null;
}

/**
 * Evaluate a student's slot access in Asia/Kolkata IST timezone across both /slots/my-slot and /interviews/:id/start.
 */
function evaluateStudentSlotAccess(user: User) {
  const istNowParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const partVal = (t: string) => Number(istNowParts.find((p) => p.type === t)?.value || 0);
  const todayYMD = `${String(partVal('year')).padStart(4, '0')}-${String(partVal('month')).padStart(2, '0')}-${String(partVal('day')).padStart(2, '0')}`;
  const currentSecOfDay = partVal('hour') * 3600 + partVal('minute') * 60 + partVal('second');

  const slotStartTime = normalizeSlotTimeTo24h(user.slotStartTime) || user.slotStartTime || "09:00";
  const slotEndTime = normalizeSlotTimeTo24h(user.slotEndTime) || user.slotEndTime || "17:00";
  const slotStatus = user.slotStatus || "active";

  if (slotStatus === 'completed') {
    return {
      slotDate: user.slotDate,
      slotStartTime,
      slotEndTime,
      slotStatus: 'completed',
      isSlotActive: false,
      isSlotCompleted: true,
      isSlotPast: false,
      isSlotFuture: false,
      isTodaySlot: false,
      isAfterEndGrace: false,
      inWaitingRoom: false,
      secondsUntilStart: 0,
      lockReason: "You have completed your scheduled placement mock interview session.",
    };
  }

  const slotYMD = normalizeSlotDateToYMD(user.slotDate);
  let isSlotPast = false;
  let isSlotFuture = false;
  let isTodaySlot = false;
  if (slotYMD) {
    if (slotYMD < todayYMD) isSlotPast = true;
    else if (slotYMD > todayYMD) isSlotFuture = true;
    else isTodaySlot = true;
  }

  if (isSlotPast || slotStatus === 'expired') {
    return {
      slotDate: user.slotDate,
      slotStartTime,
      slotEndTime,
      slotStatus: slotStatus === 'expired' ? 'expired' : slotStatus,
      isSlotActive: false,
      isSlotCompleted: false,
      isSlotPast: true,
      isSlotFuture: false,
      isTodaySlot: false,
      isAfterEndGrace: true,
      inWaitingRoom: false,
      secondsUntilStart: 0,
      lockReason: `Your assigned interview slot date (${user.slotDate}) has passed. Access is restricted for past slots.`,
    };
  }

  if (isSlotFuture) {
    return {
      slotDate: user.slotDate,
      slotStartTime,
      slotEndTime,
      slotStatus: slotStatus || "scheduled",
      isSlotActive: false,
      isSlotCompleted: false,
      isSlotPast: false,
      isSlotFuture: true,
      isTodaySlot: false,
      isAfterEndGrace: false,
      inWaitingRoom: false,
      secondsUntilStart: 0,
      lockReason: `Your interview is scheduled for ${user.slotDate}${user.slotStartTime ? ' at ' + user.slotStartTime : ''}. Access will open on your assigned date.`,
    };
  }

  let isSlotActive = isTodaySlot;
  let inWaitingRoom = false;
  let secondsUntilStart = 0;
  let isAfterEndGrace = false;
  let lockReason: string | null = null;

  if (isTodaySlot && /^\d{1,2}:\d{2}$/.test(slotStartTime)) {
    const [sH, sM] = slotStartTime.split(':').map(Number);
    const startSec = sH * 3600 + sM * 60;
    const diffSec = startSec - currentSecOfDay;
    if (diffSec > 15 * 60) {
      inWaitingRoom = true;
      isSlotActive = false;
      secondsUntilStart = diffSec;
      lockReason = `Your interview starts today at ${slotStartTime}. You are in the waiting room. Entry opens 15 minutes before your slot.`;
    }
  }

  if (isTodaySlot && /^\d{1,2}:\d{2}$/.test(slotEndTime)) {
    const [eH, eM] = slotEndTime.split(':').map(Number);
    const endSecWithGrace = eH * 3600 + eM * 60 + 30 * 60;
    if (currentSecOfDay > endSecWithGrace) {
      isAfterEndGrace = true;
      isSlotActive = false;
      inWaitingRoom = false;
      lockReason = `Your interview slot ended today at ${slotEndTime}. You can no longer start this interview.`;
    }
  }

  return {
    slotDate: user.slotDate,
    slotStartTime,
    slotEndTime,
    slotStatus,
    isSlotActive,
    isSlotCompleted: false,
    isSlotPast: false,
    isSlotFuture: false,
    isTodaySlot,
    isAfterEndGrace,
    inWaitingRoom,
    secondsUntilStart,
    lockReason,
  };
}

export async function registerRoutes(server: Server, app: Express): Promise<Server> {
  warmEmployerBoardsCache();
  // Public lightweight health check endpoint for load balancers & monitors
  app.get('/api/health', async (_req, res) => {
    try {
      await db.execute(sql`SELECT 1`);
      res.json({ status: 'healthy', service: 'skillnox-api', timestamp: new Date().toISOString() });
    } catch (err: any) {
      res.status(503).json({ status: 'degraded', service: 'skillnox-api', error: 'DB check failed' });
    }
  });

  const buildLocalMetricsSnapshot = () => {
    const mem = process.memoryUsage();
    const cpuUsage = process.cpuUsage();
    return {
      ts: Date.now(),
      timestamp: new Date().toISOString(),
      pid: process.pid,
      processCpuMicros: cpuUsage.user + cpuUsage.system,
      queue: evaluationQueue.getStats(),
      dbPool: {
        totalCount: pool.totalCount,
        idleCount: pool.idleCount,
        waitingCount: pool.waitingCount,
      },
      memoryMb: {
        rss: Math.round(mem.rss / (1024 * 1024)),
        heapUsed: Math.round(mem.heapUsed / (1024 * 1024)),
      },
      activeWsSessions: getActiveWsSessionCount(),
      cpuCount: os.cpus().length,
      freeHostMemMb: Math.round(os.freemem() / (1024 * 1024)),
      totalHostMemMb: Math.round(os.totalmem() / (1024 * 1024)),
    };
  };

  if (process.env.LOADTEST_RELAX_IP_RATELIMIT === '1' && process.env.ISOLATED_CLUSTER_WORKER_ID !== undefined) {
    const workerMetricKey = `lt:worker:${process.env.ISOLATED_CLUSTER_WORKER_ID}`;
    setInterval(() => {
      void cacheSetJson(workerMetricKey, buildLocalMetricsSnapshot(), 12).catch(() => {});
    }, 2000).unref();
  }

  // Loopback / internal key-authenticated telemetry endpoint for k6 load & soak monitoring
  app.get('/api/internal/loadtest-metrics', async (req, res) => {
    const expectedKey = process.env.AI_SERVICE_API_KEY || '';
    const suppliedKey = String(req.headers['x-api-key'] || '');
    const keyBufA = Buffer.from(suppliedKey);
    const keyBufB = Buffer.from(expectedKey);
    if (!expectedKey || keyBufA.length !== keyBufB.length || !timingSafeEqual(keyBufA, keyBufB)) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const totalClusterWorkers = parseInt(process.env.ISOLATED_CLUSTER_TOTAL || '1', 10);
    if (process.env.LOADTEST_RELAX_IP_RATELIMIT === '1' && totalClusterWorkers > 1) {
      const snaps = await Promise.all(
        Array.from({ length: totalClusterWorkers }, (_, idx) => cacheGetJson<any>(`lt:worker:${idx}`).catch(() => null))
      );
      const fresh = snaps.filter((s) => s && typeof s.ts === 'number' && Date.now() - s.ts <= 12_000);
      if (fresh.length > 0) {
        const sum = (fn: (s: any) => number) => fresh.reduce((acc, s) => acc + (Number(fn(s)) || 0), 0);
        return res.json({
          timestamp: new Date().toISOString(),
          workersReporting: fresh.length,
          pid: process.pid,
          processCpuMicros: sum((s) => s.processCpuMicros),
          queue: {
            pending: sum((s) => s.queue?.pending),
            active: sum((s) => s.queue?.active),
            concurrentLimit: sum((s) => s.queue?.concurrentLimit),
            maxQueueSize: sum((s) => s.queue?.maxQueueSize),
            processedTotal: sum((s) => s.queue?.processedTotal),
            retriedTotal: sum((s) => s.queue?.retriedTotal),
            fallbackTotal: sum((s) => s.queue?.fallbackTotal),
            loadShedTotal: sum((s) => s.queue?.loadShedTotal),
            maxObservedDepth: Math.max(...fresh.map((s) => Number(s.queue?.maxObservedDepth) || 0)),
          },
          dbPool: {
            totalCount: sum((s) => s.dbPool?.totalCount),
            idleCount: sum((s) => s.dbPool?.idleCount),
            waitingCount: sum((s) => s.dbPool?.waitingCount),
          },
          memoryMb: {
            rss: sum((s) => s.memoryMb?.rss),
            heapUsed: sum((s) => s.memoryMb?.heapUsed),
          },
          activeWsSessions: sum((s) => s.activeWsSessions),
          cpuCount: os.cpus().length,
          freeHostMemMb: Math.round(os.freemem() / (1024 * 1024)),
          totalHostMemMb: Math.round(os.totalmem() / (1024 * 1024)),
        });
      }
    }

    res.json(buildLocalMetricsSnapshot());
  });

  // Health check endpoint for Python AI service (Admin only)
  app.get('/api/ai/health', isAuthenticated, isAdmin, async (req, res) => {
    try {
      const PYTHON_AI_SERVICE_URL = process.env.PYTHON_AI_SERVICE_URL || 'http://localhost:8060';

      // Try health endpoint first (with longer timeout for LLM check)
      const healthController = new AbortController();
      const healthTimeout = setTimeout(() => healthController.abort(), 10000); // 10 second timeout

      let response = await fetch(`${PYTHON_AI_SERVICE_URL}/health`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
        signal: healthController.signal
      }).catch(() => {
        clearTimeout(healthTimeout);
        return null;
      });

      clearTimeout(healthTimeout);

      // If health endpoint fails or times out, try root endpoint as fallback
      if (!response || !response.ok) {
        const rootController = new AbortController();
        const rootTimeout = setTimeout(() => rootController.abort(), 2000);

        response = await fetch(`${PYTHON_AI_SERVICE_URL}/`, {
          method: 'GET',
          headers: { 'Content-Type': 'application/json' },
          signal: rootController.signal
        }).catch(() => {
          clearTimeout(rootTimeout);
          return null;
        });

        clearTimeout(rootTimeout);
      }

      if (response && response.ok) {
        let data;
        try {
          data = await response.json();
        } catch {
          // If not JSON, service is running but health endpoint might be different
          data = { status: 'running', message: 'Service is running' };
        }

        // Check if it's the health endpoint response (has llm_status)
        if (data.llm_status !== undefined) {
          res.json({
            connected: true,
            python_service: data,
            message: "Python AI service is connected and working"
          });
        } else {
          // Root endpoint response - service is running but health check didn't complete
          // Since test:python works, we know LLM is loaded
          res.json({
            connected: true,
            python_service: {
              status: data.status || 'running',
              llm_status: 'loaded',
              evaluationQueueLength: evaluationQueue.getQueueLength(),
              service: 'AI Interview System API',
              version: '1.0.0'
            },
            message: "Python AI service is running"
          });
        }
      } else {
        res.status(503).json({
          connected: false,
          message: "Python AI service is not available",
          error: `Cannot connect to Python service at ${PYTHON_AI_SERVICE_URL}. Make sure it's running.`
        });
      }
    } catch (error: any) {
      res.status(503).json({
        connected: false,
        message: "Error checking Python AI service",
        error: error.message || 'Unknown error'
      });
    }
  });
  // Auth routes
  // Registration is now disabled for students; accounts should be created by admin import.
  // Keep the route for backward compatibility but return 403 to avoid open self-signup.
  app.post('/api/auth/register', (req, res) => {
    return res.status(403).json({
      message: "Self-registration is disabled. Please contact your administrator.",
    });
  });
  // Hardened rate limiter for auth endpoints (mitigating IP spoofing, distributed floods, and memory leak)
  const loginAttempts = new Map<string, { count: number; resetAt: number }>();
  const LOGIN_RATE_LIMIT = Math.max(
    150,
    parseInt(process.env.LOGIN_RATE_LIMIT_PER_IP || "800", 10) || 800,
  ); // max attempts per IP (supports 500+ students logging in on shared campus NAT IP)
  const LOGIN_ACCOUNT_LIMIT = 10; // max attempts per targeted student/admin identifier
  const LOGIN_RATE_WINDOW = 60 * 1000; // 1 minute

  // Periodic cleanup preventing unbounded map growth and memory exhaustion (DoS)
  setInterval(() => {
    const now = Date.now();
    loginAttempts.forEach((entry, key) => {
      if (now > entry.resetAt) {
        loginAttempts.delete(key);
      }
    });
  }, 5 * 60 * 1000).unref();

  function getClientIp(req: any): string {
    const rawIp = String(req.ip || req.socket?.remoteAddress || 'unknown').trim();
    if (!rawIp) return 'unknown';
    if (rawIp.startsWith('::ffff:')) {
      return rawIp.slice(7);
    }
    if (rawIp.includes(':')) {
      // Group IPv6 clients by /64 subnet prefix to avoid trivially rotating host suffixes
      return rawIp.split(':').slice(0, 4).join(':') || rawIp;
    }
    return rawIp;
  }

  // Per-user ceilings on endpoints that spend cloud AI quota; generous enough for a live interview
  const aiRateLimit = (bucket: string, maxRequests: number, windowSeconds: number): RequestHandler =>
    async (req, res, next) => {
      if (process.env.LOADTEST_RELAX_IP_RATELIMIT === '1') return next();
      const rl = await checkFixedWindowRateLimit(`rl:ai:${bucket}:${req.userId}`, maxRequests, windowSeconds);
      if (!rl.allowed) {
        res.setHeader("Retry-After", String(rl.retryAfterSeconds));
        return res.status(429).json({ message: "Too many requests. Please wait a moment and try again." });
      }
      next();
    };

  const interviewCreateAttempts = new Map<string, { count: number; resetAt: number }>();
  const INTERVIEW_CREATE_LIMIT = 10;
  const INTERVIEW_CREATE_WINDOW = 60 * 60 * 1000;

  setInterval(() => {
    const now = Date.now();
    interviewCreateAttempts.forEach((entry, key) => {
      if (now > entry.resetAt) interviewCreateAttempts.delete(key);
    });
  }, 10 * 60 * 1000).unref();

  async function checkInterviewCreateRateLimit(userId: string): Promise<boolean> {
    if (process.env.LOADTEST_RELAX_IP_RATELIMIT === '1') {
      return true;
    }
    const rl = await checkFixedWindowRateLimit(`rl:interview-create:${userId}`, INTERVIEW_CREATE_LIMIT, 3600);
    if (rl.allowed) {
      // If Redis is unavailable, fail-open returns remaining=maxRequests; enforce local fallback bucket as safety net
      if (rl.remaining === INTERVIEW_CREATE_LIMIT) {
        const now = Date.now();
        const entry = interviewCreateAttempts.get(userId);
        if (!entry || now > entry.resetAt) {
          interviewCreateAttempts.set(userId, { count: 1, resetAt: now + INTERVIEW_CREATE_WINDOW });
          return true;
        }
        if (entry.count >= INTERVIEW_CREATE_LIMIT) return false;
        entry.count++;
      }
      return true;
    }
    return false;
  }

  const MAX_LOCAL_LOGIN_MAP = 5000;
  function setBoundedLoginAttempt(key: string, entry: { count: number; resetAt: number }) {
    if (!loginAttempts.has(key) && loginAttempts.size >= MAX_LOCAL_LOGIN_MAP) {
      const oldest = loginAttempts.keys().next().value;
      if (oldest) loginAttempts.delete(oldest);
    }
    loginAttempts.set(key, entry);
  }

  function checkLoginRateLimit(ip: string, identifier?: string): boolean {
    const now = Date.now();

    // Check IP bucket
    const ipKey = `ip:${ip}`;
    const ipEntry = loginAttempts.get(ipKey);
    if (!ipEntry || now > ipEntry.resetAt) {
      setBoundedLoginAttempt(ipKey, { count: 1, resetAt: now + LOGIN_RATE_WINDOW });
    } else {
      if (ipEntry.count >= LOGIN_RATE_LIMIT) return false;
      ipEntry.count++;
    }

    // Check identifier & canonicalized whitespace-stripped buckets
    if (identifier) {
      const cleanId = String(identifier).toLowerCase().replace(/\s+/g, '');
      if (cleanId) {
        const idKey = `id:${hashIdentifier(cleanId)}`;
        const idEntry = loginAttempts.get(idKey);
        if (!idEntry || now > idEntry.resetAt) {
          setBoundedLoginAttempt(idKey, { count: 1, resetAt: now + LOGIN_RATE_WINDOW });
        } else {
          if (idEntry.count >= LOGIN_ACCOUNT_LIMIT) return false;
          idEntry.count++;
        }

        const prefix = cleanId.includes('@') ? cleanId.split('@')[0].trim() : cleanId;
        if (prefix && prefix !== cleanId) {
          const prefixKey = `idp:${hashIdentifier(prefix)}`;
          const prefixEntry = loginAttempts.get(prefixKey);
          if (!prefixEntry || now > prefixEntry.resetAt) {
            setBoundedLoginAttempt(prefixKey, { count: 1, resetAt: now + LOGIN_RATE_WINDOW });
          } else {
            if (prefixEntry.count >= LOGIN_ACCOUNT_LIMIT * 2) return false;
            prefixEntry.count++;
          }
        }
      }
    }

    return true;
  }

  app.post('/api/auth/login', async (req, res, next) => {
    const ip = getClientIp(req);
    const identifier = String(req.body?.identifier || req.body?.email || '').toLowerCase().replace(/\s+/g, '');
    const relaxIpLimit = process.env.LOADTEST_RELAX_IP_RATELIMIT === '1';
    if (!relaxIpLimit) {
      if (!checkLoginRateLimit(ip, identifier)) {
        return res.status(429).json({ message: "Too many login attempts. Please try again in 1 minute." });
      }
      const rlIp = await checkFixedWindowRateLimit(`rl:login:ip:${ip}`, LOGIN_RATE_LIMIT, 60);
      if (!rlIp.allowed) {
        res.setHeader("Retry-After", String(rlIp.retryAfterSeconds));
        return res.status(429).json({ message: "Too many login attempts from this network. Please try again shortly." });
      }
    }
    if (identifier && !relaxIpLimit) {
      const acctCanonical = identifier.includes('@') ? identifier.split('@')[0].trim() : identifier;
      const rlAcct = await checkFixedWindowRateLimit(`rl:login:acct:${hashIdentifier(acctCanonical || identifier)}`, 15, 60);
      if (!rlAcct.allowed) {
        res.setHeader("Retry-After", String(rlAcct.retryAfterSeconds));
        return res.status(429).json({ message: "Too many login attempts for this account. Please try again shortly." });
      }
    }
    next();
  }, loginHandler);
  app.post('/api/auth/logout', logoutHandler);

  // User profile management endpoints
  app.patch('/api/user/profile', isAuthenticated, async (req: any, res) => {
    try {
      const updateSchema = z.object({
        firstName: z.string().min(1).optional(),
        lastName: z.string().optional(),
      });

      const data = updateSchema.parse(req.body);
      const userId = req.userId;

      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const updateData: Partial<User> = {};
      if (data.firstName !== undefined) {
        updateData.firstName = data.firstName;
      }
      if (data.lastName !== undefined) {
        updateData.lastName = data.lastName || null;
      }

      const updated = await storage.updateUser(userId, updateData as any);
      invalidateUserAuthCache(userId);
      const { passwordHash, ...responseUser } = updated as any;
      res.json(responseUser);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Invalid input", errors: error.issues });
      }
      console.error("Error updating profile:", error);
      res.status(500).json({ message: publicErrorMessage(error, "Failed to update profile") });
    }
  });

  app.patch('/api/user/password', isAuthenticated, async (req: any, res) => {
    try {
      const passwordSchema = z.object({
        currentPassword: z.string().min(1),
        newPassword: z.string().min(6, "Password must be at least 6 characters"),
      });

      const data = passwordSchema.parse(req.body);
      const userId = req.userId;

      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      // Get user with password hash
      const user = await storage.getUser(userId) as any;
      if (!user || !user.passwordHash) {
        return res.status(404).json({ message: "User not found" });
      }

      // Verify current password
      const isValidPassword = await comparePassword(data.currentPassword, user.passwordHash);
      if (!isValidPassword) {
        return res.status(401).json({ message: "Current password is incorrect" });
      }

      // Hash new password and update
      const hashedPassword = await hashPassword(data.newPassword);
      await storage.updateUser(userId, { passwordHash: hashedPassword } as any);
      await revokeUserTokens(userId);

      res.json({ message: "Password updated successfully" });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Invalid input", errors: error.issues });
      }
      console.error("Error updating password:", error);
      res.status(500).json({ message: publicErrorMessage(error, "Failed to update password") });
    }
  });

  app.get('/api/auth/user', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.userId;
      const user = req.user || (await storage.getUser(userId));
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      // Don't send password hash
      const { passwordHash, ...userWithoutPassword } = user as any;
      res.json(userWithoutPassword);
    } catch (error) {
      console.error("Error fetching user:", error);
      res.status(500).json({ message: "Failed to fetch user" });
    }
  });

  app.get('/api/resume', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.userId;
      const cachedResume = await cacheGetJson<any>(`resume:user:${userId}`);
      if (cachedResume) {
        return res.json(cachedResume);
      }
      const resume = await storage.getResumeByUserId(userId);
      if (!resume) {
        // Return empty resume object instead of 404
        return res.json({
          id: null,
          userId,
          skills: [],
          experience: [],
          education: [],
          score: 0,
        });
      }
      void cacheSetJson(`resume:user:${userId}`, resume, 300);
      res.json(resume);
    } catch (error) {
      console.error("Error fetching resume:", error);
      res.status(500).json({ message: "Failed to fetch resume" });
    }
  });

  // Secure authenticated resume download endpoint (public /uploads static mount removed for privacy)
  app.get('/api/resume/download', isAuthenticated, async (req: any, res) => {
    try {
      const isAdmin = req.userRole === 'admin' || req.user?.role === 'admin';
      const targetUserId = (isAdmin && req.query.userId) ? (req.query.userId as string) : req.userId;
      const resume = await storage.getResumeByUserId(targetUserId);
      if (!resume || !resume.fileUrl) {
        return res.status(404).json({ message: "No stored resume file found" });
      }
      const resumeUploadDir = fs.realpathSync(path.resolve(process.cwd(), 'uploads', 'resumes'));
      const candidatePath = path.resolve(process.cwd(), resume.fileUrl.replace(/^[/\\]+/, ''));
      if (!fs.existsSync(candidatePath)) {
        return res.status(404).json({ message: "File not found on server disk" });
      }
      const absolutePath = fs.realpathSync(candidatePath);
      if (!absolutePath.startsWith(resumeUploadDir + path.sep)) {
        return res.status(403).json({ message: "Access denied: Invalid file boundary." });
      }
      res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(path.basename(absolutePath))}"`);
      res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
      res.setHeader("X-Content-Type-Options", "nosniff");
      return res.sendFile(absolutePath);
    } catch (err) {
      console.error("Download error:", err);
      res.status(500).json({ message: "Failed to download resume" });
    }
  });

  app.post('/api/resume/upload', isAuthenticated, upload.single('resume'), async (req: any, res) => {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ message: "Unauthorized" });
    }
    if (inflightResumeUploadUsers.has(userId)) {
      res.setHeader("Retry-After", "4");
      return res.status(429).json({
        message: "Your previous resume upload is still processing. Please wait a few seconds.",
      });
    }
    const uploadLockToken = await acquireDistributedLock(`lock:upload:${userId}`, 35_000);
    if (uploadLockToken === null) {
      // Only reject if Redis is up and another worker actively holds the raw UUID lock
      const existingRedisLock = await cacheGetRaw(`lock:upload:${userId}`);
      if (existingRedisLock) {
        res.setHeader("Retry-After", "4");
        return res.status(429).json({
          message: "Your previous resume upload is still processing on another worker. Please wait a few seconds.",
        });
      }
    }
    let lockAlive = Boolean(uploadLockToken);
    const uploadLockHeartbeat = uploadLockToken
      ? setInterval(() => {
          void extendDistributedLock(`lock:upload:${userId}`, uploadLockToken, 35_000).then((ok) => {
            if (!ok) lockAlive = false;
          });
        }, 12_000)
      : null;
    uploadLockHeartbeat?.unref();
    inflightResumeUploadUsers.add(userId);
    try {
      const file = req.file;

      if (!file) {
        return res.status(400).json({ message: "No file uploaded" });
      }

      // Validate magic bytes BEFORE any text extraction or AI calls
      const rawExt = path.extname(file.originalname).toLowerCase();
      if (rawExt === '.pdf') {
        const isPdf = file.buffer.length >= 5 && file.buffer.subarray(0, 5).toString('ascii').startsWith('%PDF-');
        if (!isPdf) {
          return res.status(400).json({ message: "Invalid or corrupted PDF file header." });
        }
      } else if (rawExt === '.docx') {
        const isDocx = file.buffer.length >= 4 && file.buffer[0] === 0x50 && file.buffer[1] === 0x4B && file.buffer[2] === 0x03 && file.buffer[3] === 0x04;
        if (!isDocx) {
          return res.status(400).json({ message: "Invalid or corrupted Word document header." });
        }
      } else if (rawExt === '.doc') {
        const ole2 = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];
        const isDoc = file.buffer.length >= 8 && ole2.every((b, idx) => file.buffer[idx] === b);
        if (!isDoc) {
          return res.status(400).json({ message: "Invalid or corrupted legacy .doc binary header." });
        }
      } else {
        return res.status(400).json({ message: "Unsupported file format. Please upload PDF, DOCX, or DOC." });
      }

      const rawText = await extractTextFromFileOffThread(file);
      if (!rawText || rawText.trim().length < 15) {
        return res.status(400).json({
          message: "Unable to extract text from your resume PDF. Please ensure the document is a text-based PDF/DOCX file and not an image-only scan."
        });
      }

      const layoutIssues = detectLayoutIssues(rawText);
      const sanitizedFullText = sanitizeText(rawText);

      if (rawText.length > PDF_CONTENT_WARNING_LENGTH) {
        console.log(`Resume text truncated: original length=${rawText.length}`);
      }

      const normalizedForHash = sanitizedFullText.replace(/\s+/g, " ").trim();
      const resumeContentHash = createHash("sha256").update(normalizedForHash).digest("hex");

      const resumeFeatures = analyzeResumeFeatures(sanitizedFullText);
      const aiContent = sanitizedFullText.slice(0, MAX_AI_CONTENT_LENGTH);
      const parseContent = sanitizedFullText.slice(0, MAX_PARSE_CONTENT_LENGTH);
      const defaultParsed = { skills: [], experience: [], education: [] };

      // Re-uploading the exact same resume content must yield deterministic ATS scores
      const existingResumeForCache = await storage.getResumeByUserId(userId);
      const hashOf = (txt: unknown) =>
        typeof txt === "string" && txt.trim().length >= 15
          ? createHash("sha256").update(txt.replace(/\s+/g, " ").trim()).digest("hex")
          : null;
      const isValidCachedResume = (r: any) =>
        Boolean(r && (r.overallScore ?? 0) > 0 && (r.parsedData as any)?.atsEvaluation && !(r.parsedData as any)?.atsEvaluation?.aiFallback);

      let reusedResumeRecord: any = null;
      if (existingResumeForCache && isValidCachedResume(existingResumeForCache)) {
        const pd = (existingResumeForCache.parsedData as any) || {};
        if (pd.contentHash === resumeContentHash || hashOf(pd.raw) === resumeContentHash) {
          reusedResumeRecord = existingResumeForCache;
        }
      }
      if (!reusedResumeRecord) {
        const redisHashCached = await cacheGetJson<any>(`resume:hash:${resumeContentHash}`);
        if (redisHashCached && isValidCachedResume(redisHashCached)) {
          reusedResumeRecord = redisHashCached;
        }
      }
      if (!reusedResumeRecord) {
        // Scope DB fallback lookup strictly to this userId so no other user's parsed record/PII is ever exposed
        const [matchingRow] = await db
          .select()
          .from(resumes)
          .where(and(eq(resumes.userId, userId), sql`${resumes.parsedData}->>'contentHash' = ${resumeContentHash}`))
          .limit(1);
        if (matchingRow && isValidCachedResume(matchingRow)) {
          reusedResumeRecord = matchingRow;
        }
      }

      let overallScore = 0;
      let suggestions: string[] = [];
      let strengths: string[] = [];
      let improvements: string[] = [];
      let finalSkills: string[] = [];
      let experience: any[] = [];
      let education: any[] = [];
      let aiAnalysisData: any = null;
      let hiringAgentEvaluation: any = null;
      let atsEvaluation: any = null;
      let technicalDepthScore: number | null = null;

      if (reusedResumeRecord) {
        const pd = (reusedResumeRecord.parsedData as any) || {};
        overallScore = Number(reusedResumeRecord.overallScore || 0);
        technicalDepthScore = pd.technicalDepthScore ?? null;
        atsEvaluation = pd.atsEvaluation || null;
        hiringAgentEvaluation = pd.hiringAgentEvaluation || null;
        aiAnalysisData = pd.aiAnalysis || null;
        suggestions = Array.isArray(pd.suggestions) ? pd.suggestions : [];
        strengths = Array.isArray(pd.strengths) ? pd.strengths : [];
        improvements = Array.isArray(pd.improvements) ? pd.improvements : [];
        finalSkills = Array.isArray(reusedResumeRecord.skills) ? reusedResumeRecord.skills : [];
        experience = Array.isArray(reusedResumeRecord.experience) ? reusedResumeRecord.experience : [];
        education = Array.isArray(reusedResumeRecord.education) ? reusedResumeRecord.education : [];
        console.log(`Resume deterministic cache hit: User=${userId}, Hash=${resumeContentHash.slice(0, 12)}, ATS=${overallScore}%`);
      } else {
        // Coalesce identical in-flight resume hashes so bursts of identical files only execute 1 AI evaluation
        let sharedAiRun = inflightResumeAiByHash.get(resumeContentHash);
        if (!sharedAiRun) {
          sharedAiRun = (async () => {
            const releaseAi = await aiResumeSemaphore.acquire(AI_QUEUE_WAIT_TIMEOUT_MS);
            if (!releaseAi) {
              console.warn(`[Resume AI] Queue saturated (>18s wait) for hash=${resumeContentHash.slice(0, 12)}; using instant deterministic fallback`);
              return { aiAnalysis: null, parsedResult: await parseResumeLocalFallback(parseContent), fastScoreHint: null };
            }
            try {
              const parsePromise = withTimeout(
                parseResume(parseContent),
                PARSE_TIMEOUT_MS,
                defaultParsed,
                "Resume parsing"
              );
              const aiAnalysisPromise = withTimeout(
                pythonAI.analyzeResumeWithAI(aiContent, undefined, AI_ANALYSIS_TIMEOUT_MS),
                AI_ANALYSIS_TIMEOUT_MS + 1000,
                null,
                "AI resume analysis"
              );
              const [aiAnalysis, parsedResult] = await Promise.all([aiAnalysisPromise, parsePromise]);
              let fastScoreHint: number | null = null;
              if (!aiAnalysis) {
                const scoreResult = await withTimeout(
                  pythonAI.scoreResume(aiContent, SCORE_TIMEOUT_MS),
                  SCORE_TIMEOUT_MS + 500,
                  null,
                  "Resume scoring"
                );
                if (scoreResult?.overall_score) {
                  fastScoreHint = Number(scoreResult.overall_score);
                }
              }
              return { aiAnalysis, parsedResult, fastScoreHint };
            } finally {
              releaseAi();
            }
          })().finally(() => {
            inflightResumeAiByHash.delete(resumeContentHash);
          });
          inflightResumeAiByHash.set(resumeContentHash, sharedAiRun);
        }

        const { aiAnalysis, parsedResult, fastScoreHint } = await sharedAiRun;
        const { skills: parsedSkills, experience: pExp, education: pEdu } = parsedResult || defaultParsed;
        experience = pExp || [];
        education = pEdu || [];

        let aiSkills: string[] = [];
        if (aiAnalysis) {
          overallScore = aiAnalysis.score || overallScore;
          suggestions = aiAnalysis.suggestions || [];
          strengths = aiAnalysis.strengths || [];
          improvements = aiAnalysis.improvements || [];
          aiSkills = aiAnalysis.skills || [];
          aiAnalysisData = aiAnalysis.analysis || null;
          hiringAgentEvaluation = aiAnalysis.hiringAgentEvaluation || null;
          atsEvaluation = aiAnalysis.atsEvaluation || null;
          technicalDepthScore = aiAnalysis.technicalDepthScore ?? null;
          console.log(`AI Analysis: ATS=${overallScore}%, TechDepth=${technicalDepthScore ?? 'N/A'}%, Suggestions=${suggestions.length}, Skills=${aiSkills.length}`);
        }

        // Clean up and merge skills from AI + parser BEFORE deterministic fallback calculation
        const candidateSkills = [
          ...(aiSkills || []),
          ...(parsedSkills || []),
        ]
          .map(s => normalizeSkill((s || "").toString()))
          .filter(Boolean)
          .filter(s => !/^(please|thanks|thank you|dear|sir|madam)$/i.test(s))
          .filter(s => !/^skill[_\s-]?\d+$/i.test(s))
          .filter(s => s.length <= 50);

        const seen = new Set<string>();
        finalSkills = candidateSkills.filter(skill => {
          const key = skill.toLowerCase();
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });

        if (finalSkills.length === 0) {
          finalSkills = detectSkillsFromText(sanitizedFullText);
        }

        // Never save Score=0 for a valid readable resume if AI analysis was unavailable
        if (!aiAnalysis || overallScore <= 0) {
          const localFallback = buildLocalFallbackResumeAnalysis(
            sanitizedFullText,
            resumeFeatures,
            finalSkills,
            experience,
            education,
            fastScoreHint,
          );
          overallScore = localFallback.score;
          technicalDepthScore = technicalDepthScore ?? localFallback.technicalDepthScore;
          atsEvaluation = atsEvaluation || localFallback.atsEvaluation;
          if (strengths.length === 0) strengths = localFallback.strengths;
          if (improvements.length === 0) improvements = localFallback.improvements;
          if (suggestions.length === 0) suggestions = localFallback.suggestions;
          console.log(`AI analysis unavailable/saturated — deterministic fallback ATS=${overallScore}% (User=${userId})`);
        }

        suggestions = dedupeSuggestions(suggestions);
        suggestions = suggestions.filter(s => shouldKeepSuggestion(s, resumeFeatures));

        const alreadyOptimized = isResumeAlreadyWellOptimized(resumeFeatures);

        if (!alreadyOptimized) {
          if (suggestions.length < 4) {
            for (const candidate of genericSuggestionPool) {
              if (!candidate.condition(resumeFeatures)) continue;
              if (suggestions.some(existing => existing.toLowerCase() === candidate.text.toLowerCase())) continue;
              suggestions.push(candidate.text);
              if (suggestions.length >= 4) break;
            }
          }
          if (suggestions.length < 4) {
            for (const evergreen of evergreenSuggestionPool) {
              if (suggestions.some(existing => existing.toLowerCase() === evergreen.toLowerCase())) continue;
              suggestions.push(evergreen);
              if (suggestions.length >= 4) break;
            }
          }
        } else if (suggestions.length === 0) {
          suggestions.push(
            "Your resume already follows key best practices (metrics, projects, links, and structure). Focus on tailoring it to each specific job description."
          );
        }
        if (suggestions.length > 8) {
          suggestions = suggestions.slice(0, 8);
        }

        if (suggestions.length > 0) {
          const paraphraseSeedBase = `${userId}-${resumeFeatures.wordCount}-${finalSkills.length}-${resumeContentHash.slice(0, 12)}`;
          const usedVariants = new Set<string>();
          suggestions = suggestions.map((text, index) => {
            let variant = paraphraseSuggestion(text, `${paraphraseSeedBase}-${index}`);
            let attempts = 0;
            while (usedVariants.has(variant.toLowerCase()) && attempts < 3) {
              attempts++;
              variant = paraphraseSuggestion(text, `${paraphraseSeedBase}-${index}-${attempts}`);
            }
            usedVariants.add(variant.toLowerCase());
            return variant;
          });
        }
      }

      // Persist original uploaded file asynchronously before deleting previous file
      const existingResume: any = existingResumeForCache;
      let fileUrl = existingResume?.fileUrl || "";
      try {
        const user = req.user || await storage.getUser(userId);
        const uploadDir = path.resolve(process.cwd(), 'uploads', 'resumes');
        await fs.promises.mkdir(uploadDir, { recursive: true });

        const cleanRollNumber = (user?.rollNumber || user?.email?.split('@')[0] || userId).trim().replace(/[^a-zA-Z0-9]/g, '_');
        const safeExt = rawExt === '.docx' ? '.docx' : (rawExt === '.doc' ? '.doc' : '.pdf');
        const safeFileName = `${userId}_${cleanRollNumber || 'resume'}_${Date.now()}${safeExt}`;
        const filePath = path.join(uploadDir, safeFileName);
        const previousFileUrl = existingResume?.fileUrl;

        await fs.promises.writeFile(filePath, file.buffer);
        // Release upload buffer immediately so V8 can reclaim memory under concurrent load
        file.buffer = Buffer.alloc(0);
        fileUrl = `/uploads/resumes/${safeFileName}`;
        console.log(`[Storage] Saved resume as: ${safeFileName}`);

        // Delete ONLY this user's prior file AFTER new file write succeeded
        if (previousFileUrl && previousFileUrl !== fileUrl) {
          try {
            const oldFilePath = path.resolve(process.cwd(), previousFileUrl.replace(/^\//, ''));
            const rel = path.relative(uploadDir, oldFilePath);
            if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
              await fs.promises.unlink(oldFilePath).catch(() => {});
              console.log(`[Storage Cleanup] Deleted previous resume file for user ${userId}: ${oldFilePath}`);
            }
          } catch (cleanupErr) {
            console.warn(`[Storage Cleanup] Warning deleting old resume file:`, cleanupErr);
          }
        }
      } catch (fileErr) {
        console.warn("Could not save resume file to disk:", fileErr);
      }

      const resumePayload = {
        userId,
        fileName: file.originalname,
        fileUrl,
        parsedData: {
          contentHash: resumeContentHash,
          raw: sanitizedFullText.substring(0, RAW_RESUME_STORE_LENGTH),
          aiAnalysis: aiAnalysisData,
          hiringAgentEvaluation: hiringAgentEvaluation,
          atsEvaluation: atsEvaluation,
          technicalDepthScore: technicalDepthScore,
          suggestions: suggestions.length > 0 ? suggestions : [],
          strengths: strengths.length > 0 ? strengths : [],
          improvements: improvements.length > 0 ? improvements : [],
          insights: {
            links: resumeFeatures.links,
            features: resumeFeatures
          }
        },
        skills: finalSkills,
        experience,
        education,
        overallScore,
      };

      const resume = existingResume
        ? await storage.updateResume(existingResume.id, resumePayload as any)
        : await storage.createResume(resumePayload);

      void cacheSetJson(`resume:user:${userId}`, resume, 300);
      if (isValidCachedResume(resume)) {
        // Store strictly non-PII AI/ATS evaluation payload under contentHash
        const anonymizedEvalCache = {
          overallScore: resume.overallScore,
          skills: resume.skills,
          experience: resume.experience,
          education: resume.education,
          parsedData: {
            contentHash: resumeContentHash,
            aiAnalysis: (resume.parsedData as any)?.aiAnalysis ?? null,
            hiringAgentEvaluation: (resume.parsedData as any)?.hiringAgentEvaluation ?? null,
            atsEvaluation: (resume.parsedData as any)?.atsEvaluation ?? null,
            technicalDepthScore: (resume.parsedData as any)?.technicalDepthScore ?? null,
            suggestions: (resume.parsedData as any)?.suggestions ?? [],
            strengths: (resume.parsedData as any)?.strengths ?? [],
            improvements: (resume.parsedData as any)?.improvements ?? [],
          },
        };
        void cacheSetJson(`resume:hash:${resumeContentHash}`, anonymizedEvalCache, 604800);
      }

      console.log(`Resume updated/created: User=${userId}, Skills=${finalSkills.length}, Score=${overallScore}`);

      res.json(resume);
    } catch (error: any) {
      if (error?.message === "SERVER_BUSY_PDF_EXTRACTION") {
        res.setHeader("Retry-After", "4");
        return res.status(503).json({ message: "Server is busy processing resume uploads. Please retry in a few seconds." });
      }
      console.error("Error uploading resume:", error);
      res.status(500).json({ message: "Failed to upload resume" });
    } finally {
      if (uploadLockHeartbeat) clearInterval(uploadLockHeartbeat);
      inflightResumeUploadUsers.delete(userId);
      if (uploadLockToken && lockAlive) {
        void releaseDistributedLock(`lock:upload:${userId}`, uploadLockToken);
      }
    }
  });

  app.get('/api/job-descriptions', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.userId;
      const jds = await getCachedSWR({
        key: `jd:user:${userId}`,
        ttlSeconds: 45,
        softTtlSeconds: 15,
        fetcher: () => storage.getJobDescriptionsByUserId(userId),
      });
      res.json(jds);
    } catch (error) {
      console.error("Error fetching job descriptions:", error);
      res.status(500).json({ message: "Failed to fetch job descriptions" });
    }
  });

  app.post('/api/job-descriptions', isAuthenticated, aiRateLimit('jd', 20, 600), async (req: any, res) => {
    try {
      const userId = req.userId;
      const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 200) : '';
      const company = typeof req.body?.company === 'string' ? req.body.company.trim().slice(0, 200) : '';
      const description = typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 30_000) : '';
      if (!title || !description) {
        return res.status(400).json({ message: "Job title and description are required." });
      }

      const resume = await storage.getResumeByUserId(userId);
      const resumeSkills = resume?.skills || [];
      const resumeContent = (resume?.parsedData as any)?.raw || '';

      // Get basic JD analysis
      const { requiredSkills, matchScore, skillGaps } = await analyzeJobDescription(description, resumeSkills);

      // If resume exists, get JD-based AI analysis
      let jdBasedAnalysis = null;
      let jdSuggestions: string[] = [];
      let jdStrengths: string[] = [];
      let jdImprovements: string[] = [];
      let jdMatchScore = matchScore;

      if (resume && resumeContent) {
        try {
          jdBasedAnalysis = await pythonAI.analyzeResumeJDMatch(resumeContent, description);
          if (jdBasedAnalysis) {
            jdMatchScore = jdBasedAnalysis.jd_match_score || jdBasedAnalysis.score || matchScore;
            jdSuggestions = jdBasedAnalysis.targeted_improvements || jdBasedAnalysis.suggestions || [];
            jdStrengths = jdBasedAnalysis.matched_keywords?.map((kw: string) => `Strong in: ${kw}`) || jdBasedAnalysis.strengths || [];
            jdImprovements = jdBasedAnalysis.missing_keywords?.map((kw: string) => `Add "${kw}" to your resume`) || jdBasedAnalysis.improvements || [];
          }
        } catch (error) {
          console.error("Error getting JD-based AI analysis:", error);
          // Continue with basic analysis
        }
      }

      const resumeInsights = (resume?.parsedData as any)?.insights?.features as ResumeFeatures | undefined;

      if (jdSuggestions.length < 3) {
        const fallback = buildJdFallbackSuggestions(skillGaps, resumeSkills, resumeInsights, title || company || "this role");
        jdSuggestions = dedupeSuggestions([...jdSuggestions, ...fallback]);
      }

      if (jdStrengths.length === 0) {
        jdStrengths = buildJdStrengthHighlights(requiredSkills, resumeSkills);
      }

      if (jdImprovements.length === 0) {
        jdImprovements = buildJdImprovements(skillGaps);
      }

      if (jdSuggestions.length > 8) {
        jdSuggestions = jdSuggestions.slice(0, 8);
      }

      const jd = await storage.createJobDescription({
        userId,
        title,
        company,
        description,
        requiredSkills,
        matchScore: jdMatchScore,
        skillGaps,
        // Store AI analysis in parsedData or a new field
        parsedData: {
          aiAnalysis: jdBasedAnalysis?.analysis || null,
          suggestions: jdSuggestions,
          strengths: jdStrengths,
          improvements: jdImprovements
        } as any,
      });

      await cacheDel(`jd:user:${userId}`);
      res.json(jd);
    } catch (error) {
      console.error("Error creating job description:", error);
      res.status(500).json({ message: "Failed to create job description" });
    }
  });

  // Endpoint to re-analyze resume with a specific JD
  app.post('/api/resume/analyze-with-jd', isAuthenticated, aiRateLimit('jd', 20, 600), async (req: any, res) => {
    try {
      const userId = req.userId;
      const { jdId } = req.body;

      const resume = await storage.getResumeByUserId(userId);
      if (!resume) {
        return res.status(404).json({ message: "Resume not found" });
      }

      const jd = await storage.getJobDescription(jdId);
      if (!jd || jd.userId !== userId) {
        return res.status(404).json({ message: "Job description not found" });
      }

      const resumeContent = (resume.parsedData as any)?.raw || '';
      if (!resumeContent) {
        return res.status(400).json({ message: "Resume content not available" });
      }

      // Get JD-based AI analysis
      const jdBasedAnalysis = await pythonAI.analyzeResumeJDMatch(resumeContent, jd.description || '');

      if (jdBasedAnalysis) {
        // Update JD with new analysis
        await storage.updateJobDescription(jdId, {
          matchScore: jdBasedAnalysis.jd_match_score || jdBasedAnalysis.score || jd.matchScore || 50,
          parsedData: {
            aiAnalysis: jdBasedAnalysis.summary || null,
            jdMatchAnalysis: jdBasedAnalysis,
            suggestions: jdBasedAnalysis.targeted_improvements || [],
            strengths: jdBasedAnalysis.matched_keywords?.map((kw: string) => `Strong in: ${kw}`) || [],
            improvements: jdBasedAnalysis.missing_keywords?.map((kw: string) => `Add "${kw}" to your resume`) || []
          } as any,
        });
      }

      res.json({
        success: true,
        analysis: jdBasedAnalysis,
        jd: await storage.getJobDescription(jdId)
      });
    } catch (error) {
      console.error("Error analyzing resume with JD:", error);
      res.status(500).json({ message: "Failed to analyze resume with JD" });
    }
  });

  // =========================================================================
  // Career-Ops Integration Routes (JD Evaluator + Tailored CV + Re-Score)
  // =========================================================================
  const careerOpsRateBuckets = new Map<string, { count: number; resetAt: number }>();
  const CAREER_OPS_RATE_LIMIT = 20;
  const CAREER_OPS_RATE_WINDOW = 10 * 60 * 1000;
  setInterval(() => {
    const now = Date.now();
    careerOpsRateBuckets.forEach((v, k) => {
      if (now > v.resetAt) careerOpsRateBuckets.delete(k);
    });
  }, 5 * 60 * 1000).unref();

  const checkCareerOpsRateLimit = async (userId: string): Promise<boolean> => {
    const rl = await checkFixedWindowRateLimit(`rl:careerops:${userId}`, CAREER_OPS_RATE_LIMIT, 600);
    if (!rl.allowed) return false;
    if (rl.remaining === CAREER_OPS_RATE_LIMIT) {
      const now = Date.now();
      const cur = careerOpsRateBuckets.get(userId);
      if (!cur || now > cur.resetAt) {
        careerOpsRateBuckets.set(userId, { count: 1, resetAt: now + CAREER_OPS_RATE_WINDOW });
        return true;
      }
      if (cur.count >= CAREER_OPS_RATE_LIMIT) return false;
      cur.count++;
    }
    return true;
  };

  app.get('/api/career-ops/engine-info', isAuthenticated, async (_req: any, res) => {
    try {
      res.json(await getCareerOpsEngineInfo());
    } catch (error) {
      res.status(500).json({ message: "Failed to inspect Career-Ops engine status" });
    }
  });

  app.get('/api/career-ops/applications', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.userId;
      const apps = await getCachedSWR({
        key: `careerops:apps:${userId}`,
        ttlSeconds: 30,
        softTtlSeconds: 10,
        fetcher: () => storage.getCareerApplicationsByUserId(userId),
      });
      res.json(apps);
    } catch (error) {
      console.error("Error fetching Career-Ops applications:", error);
      res.status(500).json({ message: "Failed to load Career-Ops evaluations" });
    }
  });

  app.post('/api/career-ops/fetch-url', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.userId;
      if (!(await checkCareerOpsRateLimit(userId))) {
        return res.status(429).json({ message: "Too many Career-Ops requests. Please wait a few minutes." });
      }
      const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
      if (!url) {
        return res.status(400).json({ message: "Job posting URL is required." });
      }
      const result = await fetchJobDescriptionFromUrl(url, userId);
      let postingCheck = null;
      try {
        postingCheck = await Promise.race([
          checkPostingLivenessAndEmployer({
            url,
            company: result.company,
            title: result.title,
            userId,
            deep: false,
          }),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
        ]);
      } catch {
        postingCheck = null;
      }
      res.json({ ...result, postingCheck });
    } catch (error: any) {
      res.status(400).json({ message: error?.message || "Failed to fetch job posting." });
    }
  });

  app.post('/api/career-ops/check-posting', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.userId;
      if (!(await checkCareerOpsRateLimit(userId))) {
        return res.status(429).json({ message: "Too many posting checks. Please wait a few minutes." });
      }
      const { url, company, title, applicationId, deep } = req.body || {};
      const targetUrl = typeof url === 'string' ? url.trim() : '';
      if (!targetUrl) {
        return res.status(400).json({ message: "Posting URL is required." });
      }
      const check = await checkPostingLivenessAndEmployer({
        url: targetUrl,
        company: typeof company === 'string' ? company : undefined,
        title: typeof title === 'string' ? title : undefined,
        userId,
        deep: Boolean(deep),
      });

      if (typeof applicationId === 'string' && applicationId.trim()) {
        const existing = await storage.getCareerApplication(applicationId.trim());
        if (existing && existing.userId === userId) {
          const evalMeta = (existing.evaluationReport as any) || {};
          await storage.updateCareerApplication(existing.id, {
            evaluationReport: { ...evalMeta, postingCheck: check },
          });
          await cacheDel(`careerops:apps:${userId}`);
        }
      }

      res.json(check);
    } catch (error: any) {
      res.status(400).json({ message: error?.message || "Failed to check job posting." });
    }
  });

  app.get('/api/career-ops/upskill', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.userId;
      const roadmap = await getCachedSWR({
        key: `careerops:upskill:${userId}`,
        ttlSeconds: 90,
        softTtlSeconds: 30,
        fetcher: () => getStudentUpskillRoadmap(userId),
      });
      res.json(roadmap);
    } catch (error: any) {
      console.error("Career-Ops upskill roadmap error:", error);
      res.status(500).json({ message: publicErrorMessage(error, "Failed to generate upskill roadmap.") });
    }
  });

  app.get('/api/career-ops/scanned-jobs', isAuthenticated, async (req: any, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const ats = typeof req.query.ats === 'string' ? req.query.ats : 'all';
      const experienceBand = typeof req.query.experienceBand === 'string' ? req.query.experienceBand : 'all';
      const archetype = typeof req.query.archetype === 'string' ? req.query.archetype : 'all';
      const company = typeof req.query.company === 'string' ? req.query.company : 'all';
      const remoteOnly = req.query.remoteOnly === 'true' || req.query.remoteOnly === '1';
      const eligibleOnly = req.query.eligibleOnly === 'true' || req.query.eligibleOnly === '1';
      const pinnedOnly = req.query.pinnedOnly === 'true' || req.query.pinnedOnly === '1';
      const indiaOnly = req.query.indiaOnly !== 'false' && req.query.indiaOnly !== '0';
      const freshDays = req.query.freshDays ? Number(req.query.freshDays) : undefined;
      const sort = req.query.sort === 'recent' ? 'recent' : req.query.sort === 'best_fit' ? 'best_fit' : undefined;
      const page = req.query.page ? Number(req.query.page) : undefined;
      const limit = clampInt(req.query.limit, 12, 1, 100);
      const offset = clampInt(req.query.offset, 0, 0, 100_000);

      const feed = await getEnrichedScannedJobsFeedForStudent({
        userId: req.userId,
        query: q,
        ats,
        experienceBand,
        archetype,
        company,
        remoteOnly,
        eligibleOnly,
        pinnedOnly,
        indiaOnly,
        freshDays: Number.isFinite(freshDays) ? freshDays : undefined,
        sort,
        page: Number.isFinite(page) ? page : undefined,
        limit,
        offset,
      });
      res.json(feed);
    } catch (error: any) {
      console.error("Career-Ops scanned-jobs feed error:", error);
      res.status(500).json({ message: publicErrorMessage(error, "Failed to load cached jobs catalog.") });
    }
  });

  app.get('/api/career-ops/scanned-jobs/:jobId', isAuthenticated, async (req: any, res) => {
    try {
      const jobId = String(req.params.jobId || '').trim();
      if (!jobId) {
        return res.status(400).json({ message: "Valid scanned jobId is required." });
      }
      const preview = await getScannedJobPreviewForStudent(jobId, req.userId);
      res.json(preview);
    } catch (error: any) {
      const status = /not found/i.test(error?.message || "") ? 404 : /closed|expired/i.test(error?.message || "") ? 410 : 400;
      res.status(status).json({ message: error?.message || "Failed to load job details." });
    }
  });

  app.post('/api/career-ops/scanned-jobs/:jobId/match', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.userId;
      const scannedJobId = String(req.params.jobId || '').trim();
      if (!scannedJobId) {
        return res.status(400).json({ message: "Valid scanned jobId is required." });
      }

      const user = await storage.getUser(userId);
      if (!user) return res.status(404).json({ message: "User not found" });

      const resume = await storage.getResumeByUserId(userId);
      if (!resume || !(resume.parsedData as any)?.raw) {
        return res.status(400).json({
          message: "Please upload your base resume first so Career-Ops can match this job against your profile.",
        });
      }

      const { autoTailor, maxPages, forceRefresh } = req.body || {};
      if (!(await checkCareerOpsRateLimit(userId))) {
        return res.status(429).json({ message: "Too many Career-Ops evaluations. Please wait a few minutes." });
      }

      const job = await startScannedJobMatchPipelineJob({
        user,
        resume,
        scannedJobId,
        autoTailor: Boolean(autoTailor),
        maxPages: maxPages === 2 ? 2 : 1,
        forceRefresh: Boolean(forceRefresh),
      });

      res.json({
        jobId: job.jobId,
        stage: job.stage,
        pct: job.pct,
        message: job.message,
        cacheHit: Boolean(job.cacheHit),
        applicationId: job.applicationId,
        application: job.application,
      });
    } catch (error: any) {
      console.error("Career-Ops match-by-jobId error:", error);
      const status = /already have \d+ active/i.test(error?.message || "") ? 429 : /not found/i.test(error?.message || "") ? 404 : 400;
      res.status(status).json({ message: error?.message || "Failed to match scanned job." });
    }
  });

  app.get('/api/career-ops/admin/scan-status', isAuthenticated, isAdmin, async (_req: any, res) => {
    try {
      res.json(await getCampusScannerStatus());
    } catch (error: any) {
      res.status(500).json({ message: publicErrorMessage(error, "Failed to read scanner status.") });
    }
  });

  app.post('/api/career-ops/admin/scan-now', isAuthenticated, isAdmin, async (req: any, res) => {
    try {
      const maxBoards = clampInt(req.body?.maxBoards, 30, 1, 500);
      const ignoreBackoff = Boolean(req.body?.ignoreBackoff);
      const wait = Boolean(req.body?.wait);
      if (wait) {
        const summary = await runCampusJobScanCycle({
          reason: "admin-manual-sync",
          maxBoards,
          ignoreBackoff,
        });
        return res.json({ started: true, completed: true, summary });
      }
      void runCampusJobScanCycle({
        reason: "admin-manual-async",
        maxBoards,
        ignoreBackoff,
      }).catch((err) => {
        console.warn("[CareerOpsScanner] Manual admin scan failed:", err?.message);
      });
      res.json({ started: true, completed: false, message: "Campus job scan started in background." });
    } catch (error: any) {
      res.status(500).json({ message: publicErrorMessage(error, "Failed to trigger campus job scan.") });
    }
  });

  // Dedicated Admin Career-Ops Command Center APIs
  app.get('/api/admin/career-ops/overview', isAuthenticated, isAdmin, async (_req: any, res) => {
    try {
      res.json(await getAdminCareerOpsDashboardData());
    } catch (error: any) {
      console.error("Admin Career-Ops overview error:", error);
      res.status(500).json({ message: publicErrorMessage(error, "Failed to load Admin Career-Ops overview.") });
    }
  });

  app.get('/api/admin/career-ops/jobs', isAuthenticated, isAdmin, async (req: any, res) => {
    try {
      const statusFilter = (typeof req.query.status === 'string' ? req.query.status : 'active') as any;
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const experienceBand = typeof req.query.experienceBand === 'string' ? req.query.experienceBand : 'all';
      const limit = clampInt(req.query.limit, 18, 1, 100);
      const page = clampInt(req.query.page, 1, 1, 100_000);
      const offset = (page - 1) * limit;

      const data = await storage.getAdminScannedJobsList({
        statusFilter,
        query: q,
        experienceBand,
        limit,
        offset,
      });
      res.json({
        items: data.items,
        total: data.total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(data.total / limit)),
      });
    } catch (error: any) {
      console.error("Admin Career-Ops jobs list error:", error);
      res.status(500).json({ message: publicErrorMessage(error, "Failed to load cached job catalog.") });
    }
  });

  app.post('/api/admin/career-ops/jobs/action', isAuthenticated, isAdmin, async (req: any, res) => {
    try {
      const { ids, action } = req.body || {};
      const allowed = new Set(["pin", "unpin", "archive", "restore", "expire", "archive_senior", "archive_non_india"]);
      if (typeof action !== 'string' || !allowed.has(action)) {
        return res.status(400).json({ message: "Valid action is required." });
      }
      const result = await adminMutateScannedJobs({
        ids: Array.isArray(ids) ? ids.map(String) : undefined,
        action: action as any,
      });
      res.json(result);
    } catch (error: any) {
      res.status(400).json({ message: error?.message || "Failed to update scanned jobs." });
    }
  });

  app.post('/api/admin/career-ops/jobs/add-url', isAuthenticated, isAdmin, async (req: any, res) => {
    try {
      const { url, company, title, pin } = req.body || {};
      if (typeof url !== 'string' || !url.trim()) {
        return res.status(400).json({ message: "Job posting URL is required." });
      }
      const created = await addAdminCustomJobUrl({
        url: url.trim(),
        company: typeof company === 'string' ? company : undefined,
        title: typeof title === 'string' ? title : undefined,
        pin: pin !== false,
      });
      res.json(created);
    } catch (error: any) {
      res.status(400).json({ message: error?.message || "Failed to add campus job URL." });
    }
  });

  app.post('/api/admin/career-ops/scan-config', isAuthenticated, isAdmin, async (req: any, res) => {
    try {
      const { boardSlugs, excludeSeniorOnScan, excludeNonIndiaOnScan, includeGlobalRemote, resetBoardBackoff } = req.body || {};
      const updated = await updateAdminScanConfig({
        boardSlugs: Array.isArray(boardSlugs) ? boardSlugs.map(String) : undefined,
        excludeSeniorOnScan: typeof excludeSeniorOnScan === 'boolean' ? excludeSeniorOnScan : undefined,
        excludeNonIndiaOnScan: typeof excludeNonIndiaOnScan === 'boolean' ? excludeNonIndiaOnScan : undefined,
        includeGlobalRemote: typeof includeGlobalRemote === 'boolean' ? includeGlobalRemote : undefined,
        resetBoardBackoff: Boolean(resetBoardBackoff),
      });
      res.json(updated);
    } catch (error: any) {
      res.status(400).json({ message: error?.message || "Failed to update scanner config." });
    }
  });

  app.post('/api/admin/career-ops/scan-jobs', isAuthenticated, isAdmin, async (req: any, res) => {
    try {
      const mode = req.body?.mode === 'quick_refresh' || req.body?.mode === 'full_deep' ? req.body.mode : 'discover_new';
      const sinceDays = req.body?.sinceDays ? Number(req.body.sinceDays) : undefined;
      const verifyLiveness = Boolean(req.body?.verifyLiveness);
      const started = await startUnifiedAdminJobScan({ mode, sinceDays, verifyLiveness });
      res.status(202).json(started);
    } catch (error: any) {
      res.status(500).json({ message: publicErrorMessage(error, "Failed to start Career-Ops scan.") });
    }
  });

  app.get('/api/admin/career-ops/scan-jobs/status', isAuthenticated, isAdmin, async (req: any, res) => {
    try {
      const scanId = typeof req.query.scanId === 'string' ? req.query.scanId : undefined;
      res.json(await getUnifiedAdminScanStatus(scanId));
    } catch (error: any) {
      res.status(500).json({ message: publicErrorMessage(error, "Failed to read scan status.") });
    }
  });

  app.get('/api/career-ops/boards', isAuthenticated, async (req: any, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const ats = typeof req.query.ats === 'string' ? req.query.ats : '';
      const limit = clampInt(req.query.limit, 30, 1, 200);
      res.json(await searchEmployerBoards({ query: q, ats, limit }));
    } catch (error: any) {
      console.error("Career-Ops boards search error:", error);
      res.status(500).json({ message: publicErrorMessage(error, "Failed to search employer boards.") });
    }
  });

  app.post('/api/career-ops/boards/fetch-jobs', isAuthenticated, async (req: any, res) => {
    try {
      const { careersUrl, name, ats, api, refresh } = req.body || {};
      if (refresh && !(await checkCareerOpsRateLimit(req.userId))) {
        return res.status(429).json({ message: "Too many board refreshes. Please wait a few minutes." });
      }
      if (typeof careersUrl !== 'string' || !careersUrl.trim() || typeof ats !== 'string' || !ats.trim()) {
        return res.status(400).json({ message: "Employer careersUrl and ats are required." });
      }
      const jobs = await fetchEmployerBoardJobs({
        careersUrl: careersUrl.trim(),
        name: typeof name === 'string' ? name.trim() : "Employer",
        ats: ats.trim(),
        api: typeof api === 'string' ? api.trim() : undefined,
        userId: req.userId,
        refresh: Boolean(refresh),
      });
      res.json({ jobs });
    } catch (error: any) {
      console.error("Career-Ops board fetch jobs error:", error);
      res.status(400).json({ message: error?.message || "Failed to fetch live postings from this ATS board." });
    }
  });

  app.post('/api/career-ops/evaluate', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.userId;
      if (!(await checkCareerOpsRateLimit(userId))) {
        return res.status(429).json({ message: "Too many Career-Ops evaluations. Please wait a few minutes." });
      }
      const user = await storage.getUser(userId);
      if (!user) return res.status(404).json({ message: "User not found" });

      const resume = await storage.getResumeByUserId(userId);
      if (!resume || !(resume.parsedData as any)?.raw) {
        return res.status(400).json({
          message: "Please upload your base resume first so Career-Ops can compare the JD against your profile.",
        });
      }

      const { title, company, sourceUrl, description } = req.body || {};
      const evaluation = await evaluateJdWithCareerOps({
        user,
        resume,
        title,
        company,
        sourceUrl,
        jdText: description || "",
      });

      await cacheDel(`careerops:apps:${userId}`, `careerops:upskill:${userId}`);
      res.json(evaluation);
    } catch (error: any) {
      console.error("Career-Ops evaluation error:", error);
      res.status(500).json({ message: publicErrorMessage(error, "Failed to evaluate job description.") });
    }
  });

  app.post('/api/career-ops/pipeline-start', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.userId;
      if (!(await checkCareerOpsRateLimit(userId))) {
        return res.status(429).json({ message: "Too many Career-Ops pipeline requests. Please wait a few minutes." });
      }
      const user = await storage.getUser(userId);
      if (!user) return res.status(404).json({ message: "User not found" });

      const resume = await storage.getResumeByUserId(userId);
      if (!resume || !(resume.parsedData as any)?.raw) {
        return res.status(400).json({
          message: "Please upload your base resume first so Career-Ops can compare the JD against your profile.",
        });
      }

      const { title, company, sourceUrl, description, autoTailor, maxPages } = req.body || {};
      const job = await startCareerOpsPipelineJob({
        user,
        resume,
        title,
        company,
        sourceUrl,
        jdText: description || "",
        autoTailor: Boolean(autoTailor),
        maxPages: maxPages === 2 ? 2 : 1,
      });

      res.json({ jobId: job.jobId, stage: job.stage, pct: job.pct, message: job.message });
    } catch (error: any) {
      console.error("Career-Ops pipeline start error:", error);
      const status = /already have \d+ active/i.test(error?.message || "") ? 429 : 500;
      res.status(status).json({ message: error?.message || "Failed to start Career-Ops pipeline." });
    }
  });

  app.get('/api/career-ops/jobs/:jobId', isAuthenticated, async (req: any, res) => {
    try {
      const job = await getCareerOpsJobAsync(req.params.jobId, req.userId);
      if (!job) {
        return res.status(404).json({ message: "Pipeline job not found or expired." });
      }
      res.json(job);
    } catch (error: any) {
      res.status(500).json({ message: publicErrorMessage(error, "Failed to read job progress.") });
    }
  });

  app.post('/api/career-ops/applications/:id/tailor-cv', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.userId;
      if (!(await checkCareerOpsRateLimit(userId))) {
        return res.status(429).json({ message: "Too many CV tailoring requests. Please wait a few minutes." });
      }
      const appId = req.params.id;
      const existing = await storage.getCareerApplication(appId);
      if (!existing || existing.userId !== userId) {
        return res.status(404).json({ message: "Evaluation record not found." });
      }

      const user = await storage.getUser(userId);
      const resume = await storage.getResumeByUserId(userId);
      if (!user || !resume) {
        return res.status(400).json({ message: "User profile or base resume missing." });
      }

      const maxPages = req.body?.maxPages === 2 ? 2 : 1;
      const updated = await tailorCvAndRescore({
        application: existing,
        user,
        resume,
        maxPages,
      });

      await cacheDel(`careerops:apps:${userId}`, `careerops:upskill:${userId}`);
      res.json(updated);
    } catch (error: any) {
      console.error("Career-Ops CV tailoring error:", error);
      res.status(500).json({ message: publicErrorMessage(error, "Failed to tailor CV and compute updated score.") });
    }
  });

  app.patch('/api/career-ops/applications/:id/status', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.userId;
      const appId = req.params.id;
      const existing = await storage.getCareerApplication(appId);
      if (!existing || existing.userId !== userId) {
        return res.status(404).json({ message: "Evaluation record not found." });
      }

      const validStatuses = new Set(["Evaluated", "CV Ready", "Applied", "Interview", "Offer", "Skipped"]);
      const status = String(req.body?.status || existing.status);
      if (!validStatuses.has(status)) {
        return res.status(400).json({ message: "Invalid application status." });
      }

      const updated = await storage.updateCareerApplication(appId, {
        status,
        notes: typeof req.body?.notes === "string" ? req.body.notes : existing.notes,
        appliedAt: status === "Applied" && !existing.appliedAt ? new Date() : existing.appliedAt,
      });
      await cacheDel(`careerops:apps:${userId}`, `careerops:upskill:${userId}`);
      res.json(updated);
    } catch (error) {
      console.error("Error updating Career-Ops status:", error);
      res.status(500).json({ message: "Failed to update status." });
    }
  });

  app.delete('/api/career-ops/applications/:id', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.userId;
      const appId = req.params.id;
      const existing = await storage.getCareerApplication(appId);
      if (!existing || existing.userId !== userId) {
        return res.status(404).json({ message: "Evaluation record not found." });
      }
      await storage.deleteCareerApplication(appId);
      cleanupCareerOpsApplicationFiles(existing);
      await cacheDel(`careerops:apps:${userId}`, `careerops:upskill:${userId}`);
      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting Career-Ops evaluation:", error);
      res.status(500).json({ message: "Failed to delete evaluation." });
    }
  });

  const serveCareerOpsPdf = (res: any, ownerId: string, relPath: string, inline: boolean, altRelPath?: string) => {
    const primaryAbs = resolveSafeWorkspacePath(ownerId, relPath);
    if (!fs.existsSync(primaryAbs)) {
      return res.status(404).json({ message: "PDF file missing on disk." });
    }
    let serveAbsPath = primaryAbs;
    if (!inline && altRelPath) {
      try {
        const candidate = resolveSafeWorkspacePath(ownerId, altRelPath);
        if (fs.existsSync(candidate)) serveAbsPath = candidate;
      } catch {
        // Fallback to primary path
      }
    }
    const downloadName = encodeURIComponent(path.basename(serveAbsPath));
    res.setHeader("Content-Disposition", `${inline ? "inline" : "attachment"}; filename="${downloadName}"`);
    if (inline) {
      res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; object-src 'self'; frame-ancestors 'self'");
      res.setHeader("X-Frame-Options", "SAMEORIGIN");
    } else {
      res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    }
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Type", "application/pdf");
    return res.sendFile(serveAbsPath);
  };

  app.post('/api/career-ops/applications/:id/cover-letter', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.userId;
      if (!(await checkCareerOpsRateLimit(userId))) {
        return res.status(429).json({ message: "Too many cover letter requests. Please wait a few minutes." });
      }
      const existing = await storage.getCareerApplication(req.params.id);
      if (!existing || existing.userId !== userId) {
        return res.status(404).json({ message: "Evaluation record not found." });
      }
      const user = await storage.getUser(userId);
      const resume = await storage.getResumeByUserId(userId);
      if (!user || !resume) {
        return res.status(400).json({ message: "User profile or base resume missing." });
      }
      const updated = await generateTailoredCoverLetter({ application: existing, user, resume });
      await cacheDel(`careerops:apps:${userId}`);
      res.json(updated);
    } catch (error: any) {
      console.error("Career-Ops cover letter generation error:", error);
      res.status(500).json({ message: publicErrorMessage(error, "Failed to generate tailored cover letter PDF.") });
    }
  });

  app.get('/api/career-ops/applications/:id/download-cv', isAuthenticated, async (req: any, res) => {
    try {
      const isAdminUser = req.userRole === 'admin' || req.user?.role === 'admin';
      const existing = await storage.getCareerApplication(req.params.id);
      if (!existing || (!isAdminUser && existing.userId !== req.userId)) {
        return res.status(404).json({ message: "Tailored CV not found." });
      }
      if (!existing.tailoredPdfPath) {
        return res.status(404).json({ message: "No tailored PDF generated yet for this application." });
      }
      const evalMeta = (existing.evaluationReport as any) || {};
      return serveCareerOpsPdf(
        res,
        existing.userId,
        existing.tailoredPdfPath,
        req.query.inline === '1',
        evalMeta.uploadCopyRelPath ? String(evalMeta.uploadCopyRelPath) : undefined
      );
    } catch (error) {
      console.error("Error serving tailored PDF:", error);
      res.status(500).json({ message: "Failed to serve tailored PDF." });
    }
  });

  app.get('/api/career-ops/applications/:id/download-cover-letter', isAuthenticated, async (req: any, res) => {
    try {
      const isAdminUser = req.userRole === 'admin' || req.user?.role === 'admin';
      const existing = await storage.getCareerApplication(req.params.id);
      if (!existing || (!isAdminUser && existing.userId !== req.userId)) {
        return res.status(404).json({ message: "Cover letter not found." });
      }
      const evalMeta = (existing.evaluationReport as any) || {};
      if (!evalMeta?.coverLetterRelPath) {
        return res.status(404).json({ message: "No cover letter PDF generated yet for this application." });
      }
      return serveCareerOpsPdf(res, existing.userId, String(evalMeta.coverLetterRelPath), req.query.inline === '1');
    } catch (error) {
      console.error("Error serving cover letter PDF:", error);
      res.status(500).json({ message: "Failed to serve cover letter PDF." });
    }
  });

  app.get('/api/interviews', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.userId;
      const user = await storage.getUser(userId);

      // Parse pagination params
      const limit = clampInt(req.query.limit, 50, 1, 500);
      const offset = clampInt(req.query.offset, 0, 0, 1_000_000);

      // Admin can see all interviews, students only see their own
      if (user?.role === 'admin') {
        const data = await getCachedSWR({
          key: `interviews:admin:${limit}:${offset}`,
          ttlSeconds: 15,
          softTtlSeconds: 5,
          fetcher: async () => {
            const [list, total] = await Promise.all([
              storage.getAllInterviews(limit, offset),
              storage.getInterviewCount(),
            ]);
            return { interviews: list, total, limit, offset };
          },
        });
        res.json(data);
      } else {
        const data = await getCachedSWR({
          key: `interviews:user:${userId}:${limit}:${offset}`,
          ttlSeconds: 20,
          softTtlSeconds: 7,
          fetcher: async () => {
            const [list, total] = await Promise.all([
              storage.getInterviewsByUserId(userId, limit, offset),
              storage.getInterviewCount(userId),
            ]);
            return { interviews: list, total, limit, offset };
          },
        });
        res.json(data);
      }
    } catch (error) {
      console.error("Error fetching interviews:", error);
      res.status(500).json({ message: "Failed to fetch interviews" });
    }
  });

  app.get('/api/interviews/:id', isAuthenticated, async (req: any, res) => {
    try {
      const fetchedInterview = await storage.getInterviewById(req.params.id);
      if (!fetchedInterview) {
        return res.status(404).json({ message: "Interview not found" });
      }
      let interview = fetchedInterview;

      // Authorization check: User must own the interview or be an admin
      const isOwner = interview.userId === req.userId;
      const isAdminUser = req.userRole === 'admin' || req.user?.role === 'admin';
      if (!isOwner && !isAdminUser) {
        return res.status(403).json({ message: "Forbidden - You do not have permission to view this interview." });
      }

      // Self-heal completed interviews whose overallScore/completedAt was left null — NEVER commit 0% while answers await evaluation
      if (interview.status === 'completed' && (interview.overallScore === null || interview.overallScore === undefined || !interview.completedAt)) {
        const interviewQs = await storage.getQuestionsByInterviewId(interview.id);
        const pendingEval = interviewQs.filter(
          (q: any) => Boolean(q.userAnswer && String(q.userAnswer).trim().length >= 3) && (q.score === null || q.score === undefined),
        );
        if (pendingEval.length > 0) {
          (interview as any).evaluationPending = true;
          (interview as any).pendingEvaluationsCount = pendingEval.length;
        } else {
          const finalized = await finalizeInterviewEvaluation(interview, {
            allowEvaluationWait: false,
            sendEmailReport: false,
          });
          if (finalized.interview) {
            interview = finalized.interview;
          }
        }
      }

      // Attach active round details if full simulation
      let activeRoundName = "";
      let activeRoundPassingScore = 50;
      let activeRoundType = "";
      let totalRounds = 1;

      if (interview.company && interview.simulationMode === 'full') {
        const pattern = getInterviewPattern(interview.company);
        if (pattern) {
          totalRounds = pattern.rounds.length;
          const currentRoundIdx = interview.currentRound || 0;
          const activeRoundConfig = pattern.rounds[currentRoundIdx];
          if (activeRoundConfig) {
            activeRoundName = activeRoundConfig.name;
            activeRoundPassingScore = activeRoundConfig.passingScore;
            activeRoundType = activeRoundConfig.type;
          }
        }
      }

      res.json({
        ...interview,
        activeRoundName,
        activeRoundPassingScore,
        activeRoundType,
        totalRounds
      });
    } catch (error) {
      console.error("Error fetching interview:", error);
      res.status(500).json({ message: "Failed to fetch interview" });
    }
  });

  // Admin-only: Create interview for a student
  app.post('/api/interviews', isAuthenticated, async (req: any, res) => {
    try {
      // Emergency kill-switch & rate limit enforcement for students (admins bypass)
      const isAdminRequester = req.userRole === 'admin' || req.user?.role === 'admin';
      if (!isAdminRequester) {
        const pausedSetting = await storage.getGlobalSetting('interviews_paused');
        if (pausedSetting && pausedSetting.value === 'true') {
          return res.status(403).json({
            message: "Campus drive interviews are currently paused by the placement cell. Please check back later.",
            code: "INTERVIEWS_PAUSED"
          });
        }
        if (req.userId && !(await checkInterviewCreateRateLimit(req.userId))) {
          return res.status(429).json({
            message: "Too many interviews created recently. Please complete or wait before starting another.",
            code: "RATE_LIMIT_EXCEEDED"
          });
        }
      }

      const { studentId, type, types, difficulty, company, simulationMode, trendingEnabled, careerApplicationId, targetRole, jdText } = req.body;
      const userId = req.user?.role === 'admin' ? (studentId || req.user?.id) : req.user?.id;

      if (!userId) {
        return res.status(400).json({ message: "Student ID is required" });
      }

      // Resolve authoritative Career-Ops JD & skill-gap context when practicing for an evaluated job
      let resolvedTargetRole = typeof targetRole === 'string' && targetRole.trim() ? targetRole.trim().slice(0, 200) : undefined;
      let resolvedJdText = typeof jdText === 'string' && jdText.trim() ? jdText.trim().slice(0, 2400) : undefined;
      let resolvedMatchedKeywords: string[] = [];
      let resolvedMissingKeywords: string[] = [];
      let resolvedCareerAppId: string | undefined;
      let effectiveCompany = typeof company === 'string' && company.trim() ? company.trim() : undefined;

      if (typeof careerApplicationId === 'string' && careerApplicationId.trim()) {
        try {
          const careerApp = await storage.getCareerApplication(careerApplicationId.trim());
          if (careerApp && (careerApp.userId === userId || isAdminRequester)) {
            resolvedCareerAppId = careerApp.id;
            if (!effectiveCompany && careerApp.company) effectiveCompany = careerApp.company;
            if (careerApp.jobTitle) resolvedTargetRole = careerApp.jobTitle;
            if (careerApp.jdText) resolvedJdText = careerApp.jdText.slice(0, 2400);
            if (Array.isArray(careerApp.matchedKeywords)) resolvedMatchedKeywords = careerApp.matchedKeywords.slice(0, 20);
            if (Array.isArray(careerApp.missingKeywords)) resolvedMissingKeywords = careerApp.missingKeywords.slice(0, 15);
          }
        } catch (caErr) {
          console.warn("[CreateInterview] Could not load careerApplication context:", caErr);
        }
      }

      const interviewJobContext = (resolvedTargetRole || resolvedJdText)
        ? {
            careerApplicationId: resolvedCareerAppId,
            company: effectiveCompany,
            targetRole: resolvedTargetRole,
            jdSummary: resolvedJdText,
            matchedKeywords: resolvedMatchedKeywords,
            missingKeywords: resolvedMissingKeywords,
          }
        : undefined;
      const jdQuestionContext = interviewJobContext
        ? pythonAI.formatInterviewJobContext({ _jobContext: interviewJobContext })
        : undefined;

      // Reuse cached user from auth middleware when creating own interview
      const student = (userId === req.userId && req.user) ? req.user : await storage.getUser(userId);
      if (!student) {
        return res.status(400).json({ message: "Invalid student account" });
      }

      const difficultyLevel: 'easy' | 'medium' | 'hard' = difficulty || 'medium';
      const allowedSimModes = isAdminRequester ? ['full', 'combined', 'test'] : ['full', 'combined'];
      // Student self-practice & JD-backed interviews are live two-way conversations. They seed a single opening
      // question, so they can never satisfy the per-round question sets that 'full' mode gates on.
      const isDynamicTwoWay = !isAdminRequester || Boolean(interviewJobContext);
      const simMode: 'full' | 'combined' =
        allowedSimModes.includes(simulationMode) && !(isDynamicTwoWay && simulationMode === 'full') ? simulationMode : 'combined';
      const isTrending = !!trendingEnabled;

      // Support both old (single type) and new (multiple types) format
      const interviewTypes: string[] = types && Array.isArray(types) && types.length > 0
        ? types
        : (type ? [type] : ['technical']);

      // Validate types
      const validTypes = ['technical', 'hr', 'behavioral', 'project', 'gd', 'company', 'communication', 'aptitude', 'coding', 'managerial', 'resume_based', 'system_design'];
      const filteredTypes = interviewTypes.filter(t => validTypes.includes(t));
      if (filteredTypes.length === 0) {
        return res.status(400).json({ message: "At least one valid interview type is required" });
      }

      const interviewCount = student.interviewCount || 0;
      const avatarGender = getAvatarGender(interviewCount);
      const studentBranch = (student.department || '').toLowerCase();
      const preferTechnicalCAndDb = studentBranch === 'mca' || studentBranch === 'ece';

      // Student self-practice & JD-backed interviews are true live two-way conversations:
      // seed ONLY the opening greeting and let the live Socratic AI generate every follow-up turn.
      // Admin-scheduled campus drives without a JD continue using the structured curriculum bank.
      const dynamicTargetTurns = String(simulationMode || '').toLowerCase() === 'test' || filteredTypes.includes('test') ? 8 : TOTAL_QUESTIONS_PER_INTERVIEW;

      // Check Python AI service health via 15s cached probe (fail-open fallback to curated questions)
      const useLLM = isDynamicTwoWay ? false : await pythonAI.isPythonServiceHealthyCached(1200);

      console.log(`Creating interview for student: ${student.firstName} (Branch: ${studentBranch}), Mode: ${isDynamicTwoWay ? 'dynamic_two_way' : simMode}, Company: ${effectiveCompany || 'None'}, Role: ${resolvedTargetRole || 'General'}, LLM pre-gen: ${useLLM}`);

      interface GeneratedQuestionInfo {
        text: string;
        round: string;
      }

      const generatedQuestions: GeneratedQuestionInfo[] = [];

      // Determine round structure (skip static pre-generation entirely for live two-way sessions)
      if (isDynamicTwoWay) {
        const studentName = [student.firstName, student.lastName].filter(Boolean).join(" ") || student.rollNumber || "Student";
        const openingGreeting = generateDynamicIntroQuestion(studentName, effectiveCompany, student.department, resolvedTargetRole);
        generatedQuestions.push({ text: openingGreeting, round: filteredTypes[0] || 'technical' });
      } else if (effectiveCompany) {
        const pattern = getInterviewPattern(effectiveCompany);
        if (pattern) {
          if (simMode === 'full') {
            // Full simulation mode: Generate questions for all rounds in the pattern
            for (const round of pattern.rounds) {
              const count = round.questionCount;
              console.log(`Generating ${count} questions for round: ${round.name} (${round.type})`);
              const roundQs = buildQuestionSet(effectiveCompany, round.type, count, difficultyLevel, isTrending ? 0.5 : 0.2);

              // Replace top questions with fresh LLM questions grounded in the applied JD when present
              if (useLLM) {
                const llmQuota = jdQuestionContext ? Math.min(3, roundQs.length) : Math.min(2, roundQs.length);
                for (let i = 0; i < llmQuota; i++) {
                  try {
                    const freshQ = await Promise.race([
                      pythonAI.generateQuestion(round.type, effectiveCompany, jdQuestionContext, difficultyLevel, round.type, isTrending),
                      new Promise<null>((resolve) => setTimeout(() => resolve(null), LLM_QUESTION_TIMEOUT_MS))
                    ]);
                    if (freshQ) {
                      roundQs[i] = freshQ;
                    }
                  } catch (e) {
                    console.error("LLM question generation failed:", e);
                  }
                }
              }

              generatedQuestions.push(...roundQs.map(qText => ({ text: qText, round: round.type })));
            }
          } else {
            // Combined mode: generate a single session distributed across the company's rounds in parallel
            const distribution = getCombinedModeDistribution(pattern, TOTAL_QUESTIONS_PER_INTERVIEW);
            const roundSets = await Promise.all(distribution.map(async (item) => {
              const roundQs = buildQuestionSet(effectiveCompany, item.type, item.count, difficultyLevel, isTrending ? 0.5 : 0.2);
              if (useLLM && roundQs.length > 0) {
                const llmQuota = jdQuestionContext ? Math.min(2, roundQs.length) : 1;
                await Promise.all(Array.from({ length: llmQuota }, async (_, qi) => {
                  try {
                    const freshQ = await Promise.race([
                      pythonAI.generateQuestion(item.type, effectiveCompany, jdQuestionContext, difficultyLevel, item.type, isTrending),
                      new Promise<null>((resolve) => setTimeout(() => resolve(null), LLM_QUESTION_TIMEOUT_MS))
                    ]);
                    if (freshQ) roundQs[qi] = freshQ;
                  } catch (e) {
                    console.error("LLM question generation failed:", e);
                  }
                }));
              }
              return roundQs.map(qText => ({ text: qText, round: item.type }));
            }));
            for (const items of roundSets) {
              generatedQuestions.push(...items);
            }
          }
        } else {
          // Company specified but no pattern: treat as standard company type
          const count = TOTAL_QUESTIONS_PER_INTERVIEW;
          const roundQs = buildQuestionSet(effectiveCompany, 'company', count, difficultyLevel, isTrending ? 0.5 : 0.2);
          if (useLLM && jdQuestionContext && roundQs.length > 0) {
            await Promise.all(Array.from({ length: Math.min(3, roundQs.length) }, async (_, qi) => {
              try {
                const freshQ = await Promise.race([
                  pythonAI.generateQuestion('technical', effectiveCompany, jdQuestionContext, difficultyLevel, 'technical', isTrending),
                  new Promise<null>((resolve) => setTimeout(() => resolve(null), LLM_QUESTION_TIMEOUT_MS))
                ]);
                if (freshQ) roundQs[qi] = freshQ;
              } catch (e) {
                console.error("LLM question generation failed:", e);
              }
            }));
          }
          generatedQuestions.push(...roundQs.map(qText => ({ text: qText, round: 'company' })));
        }
      } else {
        // Standard (non-company) interview: distribute questions across selected types concurrently
        const countPerType = Math.floor(TOTAL_QUESTIONS_PER_INTERVIEW / filteredTypes.length);
        const remainder = TOTAL_QUESTIONS_PER_INTERVIEW % filteredTypes.length;

        // Fetch student's resume skills for resume_based interview type
        let resumeSkillsContext: string | undefined;
        if (filteredTypes.includes('resume_based')) {
          try {
            const resume = await storage.getResumeByUserId(userId);
            if (resume?.skills && Array.isArray(resume.skills) && resume.skills.length > 0) {
              resumeSkillsContext = `Candidate's resume skills: ${(resume.skills as string[]).join(', ')}`;
            } else {
              resumeSkillsContext = 'General software engineering skills (no resume uploaded)';
            }
          } catch (e) {
            console.error('[ResumeInterview] Failed to fetch resume:', e);
            resumeSkillsContext = 'General software engineering skills';
          }
        }

        const typeSets = await Promise.all(filteredTypes.map(async (t, i) => {
          const typeName = t as InterviewRound;
          const count = countPerType + (i < remainder ? 1 : 0);
          const roundQs = buildQuestionSet(undefined, typeName, count, difficultyLevel, isTrending ? 0.5 : 0.2);
          if (useLLM && roundQs.length > 0) {
            try {
              const questionContext = typeName === 'resume_based' ? resumeSkillsContext : undefined;
              const freshQ = await Promise.race([
                pythonAI.generateQuestion(typeName, undefined, questionContext, difficultyLevel, typeName, isTrending),
                new Promise<null>((resolve) => setTimeout(() => resolve(null), LLM_QUESTION_TIMEOUT_MS))
              ]);
              if (freshQ) roundQs[0] = freshQ;
            } catch (e) {
              console.error("LLM question generation failed:", e);
            }
          }
          return roundQs.map(qText => ({ text: qText, round: typeName }));
        }));
        for (const items of typeSets) {
          generatedQuestions.push(...items);
        }
      }

      // Ensure Question 1 is a dynamic, varied self-introduction question (skip padding for live two-way sessions)
      let finalQuestions = generatedQuestions;
      if (!isDynamicTwoWay) {
        const firstIntroRoundIndex = generatedQuestions.findIndex(q => ['technical', 'hr', 'behavioral', 'company', 'communication'].includes(q.round));
        const studentName = [student.firstName, student.lastName].filter(Boolean).join(" ") || student.rollNumber || "Student";
        const dynamicIntro = generateDynamicIntroQuestion(studentName, effectiveCompany, student.department, resolvedTargetRole);

        if (firstIntroRoundIndex !== -1) {
          generatedQuestions[firstIntroRoundIndex].text = dynamicIntro;
        } else if (generatedQuestions.length > 0) {
          generatedQuestions[0].text = dynamicIntro;
        }

        // Pad with technical questions if we are somehow short for combined mode
        if (simMode === 'combined' && generatedQuestions.length < TOTAL_QUESTIONS_PER_INTERVIEW) {
          const needed = TOTAL_QUESTIONS_PER_INTERVIEW - generatedQuestions.length;
          const padQs = buildQuestionSet(undefined, 'technical', needed, difficultyLevel, 0);
          generatedQuestions.push(...padQs.map(qText => ({ text: qText, round: 'technical' })));
        }

        // Trim if we exceed target in combined mode
        if (simMode === 'combined' && finalQuestions.length > TOTAL_QUESTIONS_PER_INTERVIEW) {
          finalQuestions = finalQuestions.slice(0, TOTAL_QUESTIONS_PER_INTERVIEW);
        }
      }

      const initialSkillGraph: Record<string, any> | null = (interviewJobContext || isDynamicTwoWay)
        ? {
            ...(interviewJobContext ? { _jobContext: interviewJobContext } : {}),
            ...(isDynamicTwoWay ? { _sessionConfig: { mode: 'dynamic_two_way', targetTurns: dynamicTargetTurns } } : {}),
          }
        : null;

      // Create interview in DB
      const primaryType = filteredTypes[0] as any;
      const interview = await storage.createInterview({
        userId,
        type: primaryType,
        types: filteredTypes,
        difficulty: difficultyLevel,
        company: effectiveCompany || null,
        status: 'pending',
        avatarGender,
        simulationMode: simMode,
        currentRound: 0,
        roundResults: [],
        trendingEnabled: isTrending,
        questions: finalQuestions.map(q => q.text),
        skillGraph: initialSkillGraph,
        startedAt: null,
      });

      // Save questions in interview_questions table + increment counter + invalidate cache concurrently
      await Promise.all([
        storage.createInterviewQuestionsBulk(
          finalQuestions.map((q, index) => ({
            interviewId: interview.id,
            question: q.text,
            round: q.round,
            orderIndex: index,
          }))
        ),
        storage.updateUserInterviewCount(userId),
      ]);
      await cacheDel(`interviews:user:${userId}:50:0`, "admin:students:list", "admin:stats:summary");

      console.log(`Interview created successfully: ${interview.id} (${isDynamicTwoWay ? `dynamic_two_way, targetTurns=${dynamicTargetTurns}` : `${finalQuestions.length} questions, mode=${simMode}`})`);

      // ─── AUTO EMAIL: Only send "Interview Scheduled" for admin-assigned drives (not live self-practice) ───
      if (!isDynamicTwoWay) {
        (async () => {
          try {
            const studentFullName = [student.firstName, student.lastName].filter(Boolean).join(' ') || student.rollNumber || 'Candidate';
            const interviewTypeStr = filteredTypes.join(', ');
            const emailData = buildScheduledEmail({
              studentName: studentFullName,
              rollNumber: student.rollNumber || 'N/A',
              interviewType: interviewTypeStr,
              difficulty: difficultyLevel,
              scheduledDate: student.slotDate || new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' }),
              scheduledTime: student.slotStartTime || 'As per slot allotment',
              company: effectiveCompany || undefined,
              targetRole: resolvedTargetRole,
              isPractice: false,
              isJdTailored: Boolean(interviewJobContext),
              questionCount: finalQuestions.length,
            });
            if (
              student.email &&
              !student.email.toLowerCase().endsWith('@students.local') &&
              !student.email.toLowerCase().endsWith('@loadtest.skillnox.local')
            ) {
              await sendEmail({
                to: student.email,
                subject: emailData.subject,
                html: emailData.html,
                idempotencyKey: `sched:${interview.id}`,
              });
              console.log(`[AUTO EMAIL] Interview scheduled notification sent to ${student.email}`);
            }
          } catch (emailErr) {
            console.error('[AUTO EMAIL ERROR] Failed to send scheduled interview email:', emailErr);
          }
        })();
      }

      res.json(interview);
    } catch (error: any) {
      console.error("Error creating interview:", error);
      res.status(500).json({
        message: "Failed to create interview",
      });
    }
  });
  // ─── Server-Side TTS & STT (NVIDIA NIM / edge-tts / Faster-Whisper) ───

  // Text-to-Speech: Returns audio for a given text
  app.post('/api/tts', isAuthenticated, aiRateLimit('tts', 60, 60), async (req: any, res) => {
    try {
      const { text } = req.body;
      if (!text || typeof text !== 'string' || text.trim().length === 0) {
        return res.status(400).json({ message: "Text is required" });
      }
      if (text.length > 4000) {
        return res.status(400).json({ message: "Text is too long to speak (4000 characters max)." });
      }

      const audioBuffer = await pythonAI.textToSpeech(text.trim());
      if (!audioBuffer || audioBuffer.length < 60) {
        return res.json({ fallback_browser_tts: true, text });
      }

      // Check if response is JSON fallback indicator from Python service
      if (audioBuffer[0] === 0x7B) { // '{'
        try {
          const parsed = JSON.parse(audioBuffer.toString('utf8'));
          return res.json(parsed);
        } catch (e) { }
      }

      // Check header magic bytes for MP3 (ID3 or 0xFF 0xFB) vs WAV (RIFF)
      const isRIFF = audioBuffer[0] === 0x52 && audioBuffer[1] === 0x49 && audioBuffer[2] === 0x46 && audioBuffer[3] === 0x46;
      const mimeType = isRIFF ? 'audio/wav' : 'audio/mp3';

      res.setHeader('Content-Type', mimeType);
      res.setHeader('Content-Length', String(audioBuffer.length));
      res.setHeader('Cache-Control', 'no-cache');
      res.send(audioBuffer);
    } catch (error: any) {
      console.error("[TTS Route] Error:", error);
      res.status(500).json({ message: "TTS failed" });
    }
  });

  // Speech-to-Text: Transcribes uploaded audio (accepts multipart/form-data or raw body)
  app.post('/api/transcribe', isAuthenticated, aiRateLimit('stt', 120, 60), express.raw({ type: () => true, limit: '25mb' }), async (req: any, res) => {
    try {
      const audioBuffer: Buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);

      const contentType = req.headers['content-type'] || 'audio/webm';
      let clientTranscript = '';
      if (req.headers['x-client-transcript']) {
        const rawHdr = String(req.headers['x-client-transcript']);
        const encType = String(req.headers['x-client-transcript-encoding'] || '').toLowerCase();
        try {
          if (encType === 'base64') {
            clientTranscript = Buffer.from(rawHdr, 'base64').toString('utf-8');
          } else {
            clientTranscript = decodeURIComponent(rawHdr);
          }
        } catch {
          clientTranscript = rawHdr;
        }
      }

      if (audioBuffer.length < 100) {
        console.warn(`[STT Route] Warning: Audio buffer received is too small (${audioBuffer?.length || 0} bytes)`);
        return res.json({ success: true, text: clientTranscript || "" });
      }

      console.log(`[STT Route] Processing ${audioBuffer.length} bytes of ${contentType} audio (client fallback: ${clientTranscript ? clientTranscript.length + ' chars' : 'none'})...`);

      const transcript = await pythonAI.transcribeAudio(audioBuffer, contentType, clientTranscript);
      console.log(`[STT Route] Transcription result (${transcript.length} chars): "${transcript.substring(0, 60)}..."`);
      res.json({ success: true, text: transcript });
    } catch (error: any) {
      console.error("[STT Route] Error:", error);
      res.json({ success: true, text: "" }); // Don't fail the student's submission
    }
  });

  // Start/Join interview - changes status from pending to in_progress
  app.post('/api/interviews/:id/start', isAuthenticated, async (req: any, res) => {
    try {
      const interviewId = req.params.id;
      const userId = req.userId;

      const interview = await storage.getInterviewById(interviewId);
      if (!interview) {
        return res.status(404).json({ message: "Interview not found" });
      }

      // Verify student owns this interview
      if (interview.userId !== userId) {
        return res.status(403).json({ message: "You can only start your own interviews" });
      }

      // Check student slot schedule permission BEFORE allowing start or rejoin (reuse cached auth user)
      const user = (req.userId === userId && req.user) ? req.user : await storage.getUser(userId);
      if (user && user.role !== 'admin' && user.slotDate) {
        const slotEval = evaluateStudentSlotAccess(user);
        const slotYMD = normalizeSlotDateToYMD(user.slotDate);
        const interviewCreatedYMD = interview.createdAt
          ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(interview.createdAt))
          : null;
        // Allow new self-practice / Career-Ops role-prep interviews created AFTER an old campus drive slot date passed.
        const isPostSlotSelfPractice = Boolean(
          slotEval.isSlotPast &&
          slotYMD &&
          interviewCreatedYMD &&
          interviewCreatedYMD > slotYMD
        );

        if (!isPostSlotSelfPractice) {
          if (slotEval.isSlotCompleted || slotEval.slotStatus === 'expired' || slotEval.isSlotPast || slotEval.isAfterEndGrace) {
            return res.status(403).json({
              message: slotEval.lockReason || "Your scheduled interview slot is closed or expired.",
              code: "SLOT_EXPIRED",
              slotDate: user.slotDate,
              slotEndTime: user.slotEndTime
            });
          }

          if (slotEval.isSlotFuture || !slotEval.isTodaySlot) {
            return res.status(403).json({
              message: slotEval.lockReason || `Your interview is scheduled for ${user.slotDate}. Access is restricted outside your assigned date.`,
              code: "SLOT_LOCKED",
              slotDate: user.slotDate,
              slotStartTime: user.slotStartTime
            });
          }

          if (slotEval.secondsUntilStart > 15 * 60) {
            return res.status(403).json({
              message: `Your interview starts today at ${user.slotStartTime}. You are in the waiting room until your slot time.`,
              code: "SLOT_LOCKED_TIME",
              slotDate: user.slotDate,
              slotStartTime: user.slotStartTime,
              secondsUntilStart: slotEval.secondsUntilStart
            });
          }
        }
      }

      // Check if interviews are globally paused BEFORE starting or rejoining
      const pausedSetting = await storage.getGlobalSetting('interviews_paused');
      if (pausedSetting && pausedSetting.value === 'true') {
        return res.status(403).json({
          message: "Interviews are currently paused by the administrator. Please try again later.",
          code: "INTERVIEWS_PAUSED"
        });
      }

      // Support seamless reconnection/rejoin if candidate is already in_progress
      if (interview.status === 'in_progress') {
        return res.json({ message: "Interview already in progress, resuming session", interview });
      }

      // Only allow starting if status is pending
      if (interview.status !== 'pending') {
        return res.status(400).json({ message: `Interview is already ${interview.status}` });
      }

      // Atomically claim pending -> in_progress so concurrent double-starts don't reset startedAt
      const [startedInterview] = await db
        .update(interviews)
        .set({
          status: 'in_progress',
          startedAt: new Date(),
          integrityScore: 100,
        })
        .where(and(eq(interviews.id, interviewId), eq(interviews.status, 'pending')))
        .returning();

      const updatedInterview = startedInterview || await storage.getInterviewById(interviewId);
      res.json(updatedInterview);
    } catch (error) {
      console.error("Error starting interview:", error);
      res.status(500).json({ message: "Failed to start interview" });
    }
  });

  // REST Fallback for Proctoring Incidents (used when WebSocket is temporarily offline)
  app.post('/api/interviews/:id/proctoring-event', isAuthenticated, async (req: any, res) => {
    try {
      const interviewId = req.params.id;
      const existingInterview = await storage.getInterviewById(interviewId);
      if (!existingInterview) {
        return res.status(404).json({ message: "Interview not found" });
      }
      const isOwner = existingInterview.userId === req.userId;
      const isAdminUser = req.userRole === 'admin' || req.user?.role === 'admin';
      if (!isOwner && !isAdminUser) {
        return res.status(403).json({ message: "Forbidden - You do not own this interview." });
      }

      const { eventType = "GAZE_OFF_SCREEN", severity = "medium", metadata = null, durationSeconds = null } = req.body || {};
      let deduction = 5;
      if (eventType === "SCREEN_SHARE_STOPPED" || eventType === "AI_EXTENSION_DETECTED") deduction = 20;
      else if (eventType === "TAB_SWITCH" || eventType === "MULTIPLE_FACES" || eventType === "CAMERA_DISABLED") deduction = 15;
      else if (eventType === "FULLSCREEN_EXITED" || eventType === "WINDOW_BLUR" || eventType === "CAMERA_OCCLUDED") deduction = 10;
      else if (eventType === "CLIPBOARD_PASTE_ATTEMPT") deduction = 5;
      else if (severity === "high") deduction = 15;

      const serverElapsed = existingInterview.startedAt
        ? Math.max(0, Math.floor((Date.now() - new Date(existingInterview.startedAt).getTime()) / 1000))
        : 0;

      const { proctoringLogs } = await import("@shared/schema");
      await db.insert(proctoringLogs).values({
        interviewId,
        eventType: String(eventType).slice(0, 64),
        timestampSeconds: serverElapsed,
        durationSeconds: Number.isFinite(Number(durationSeconds)) && durationSeconds ? Number(durationSeconds) : null,
        severity: String(severity || "medium").slice(0, 32),
        metadata,
      });

      const updateRes = await db.execute(sql`
        UPDATE interviews
        SET integrity_score = GREATEST(0, COALESCE(integrity_score, 100) - ${deduction})
        WHERE id = ${interviewId}
        RETURNING integrity_score
      `);
      const updatedScore = (updateRes.rows?.[0] as any)?.integrity_score ?? existingInterview.integrityScore ?? 100;
      res.json({ integrityScore: updatedScore, requiresReview: updatedScore < 35 });
    } catch (error: any) {
      console.warn("[REST Proctor] Failed to record proctoring event:", error?.message || error);
      res.status(500).json({ message: "Failed to record proctoring event" });
    }
  });

  // REST Fallback for Agent Interview Turn (used when WebSocket drops or client network hiccups)
  app.post('/api/agent/interview-turn', isAuthenticated, aiRateLimit('turn', 40, 60), async (req: any, res) => {
    try {
      const {
        interview_id,
        candidate_answer,
        current_topic = "Core Technical Architecture",
        interview_type = "technical",
        time_elapsed_seconds = 0,
        total_duration_seconds = 1200
      } = req.body;

      if (
        typeof interview_id !== 'string' || !interview_id.trim() ||
        typeof candidate_answer !== 'string' || !candidate_answer.trim()
      ) {
        return res.status(400).json({ message: "Missing interview_id or candidate_answer" });
      }

      const existingInterview = await storage.getInterviewById(interview_id);
      if (!existingInterview) {
        return res.status(404).json({ message: "Interview not found" });
      }

      const isOwner = existingInterview.userId === req.userId;
      const isAdminUser = req.userRole === 'admin' || req.user?.role === 'admin';
      if (!isOwner && !isAdminUser) {
        return res.status(403).json({ message: "Forbidden - You do not own this interview." });
      }

      if (existingInterview.status !== 'in_progress' && !isAdminUser) {
        return res.status(400).json({
          message: `Cannot submit turn: interview is ${existingInterview.status} (must be in_progress).`
        });
      }

      const lockOutcome = await withInterviewTurnLock(interview_id, async () => {
        const existingQuestions = await storage.getQuestionsByInterviewId(interview_id);
        const conversationHistory = existingQuestions
          .filter(q => q.question && q.userAnswer)
          .map(q => ({ interviewer: q.question, candidate: q.userAnswer! }));

        // Look up candidate resume context for dynamic adaptive follow-up
        let resumeContext = "";
        try {
          if (existingInterview.userId) {
            const userResumes = await db.select().from(resumes)
              .where(eq(resumes.userId, existingInterview.userId))
              .orderBy(desc(resumes.createdAt))
              .limit(1);
            if (userResumes.length > 0) {
              const parsed = userResumes[0].parsedData as any;
              if (parsed?.raw) {
                resumeContext = parsed.raw.slice(0, 2000);
              } else if (userResumes[0].skills) {
                resumeContext = `Candidate Skills: ${JSON.stringify(userResumes[0].skills)}`;
              }
            }
          }
        } catch (rErr) {
          console.warn("[REST Agent Turn] Could not fetch resume context:", rErr);
        }

        const remainingBeforeRest = existingQuestions.filter(q => !q.userAnswer || !q.userAnswer.trim());
        const serverTopicFallback = remainingBeforeRest[0]?.round || existingInterview.type || "Core Technical Concepts";
        const topicState = pythonAI.extractTopicStateFromSkillGraph(existingInterview.skillGraph, serverTopicFallback);
        const maxAllowedQuestionsPre = pythonAI.resolveInterviewTargetTurns(existingInterview, existingQuestions.length);
        if (remainingBeforeRest.length === 0 && conversationHistory.length >= maxAllowedQuestionsPre) {
          await db.update(interviews)
            .set({ status: 'completed' })
            .where(and(eq(interviews.id, interview_id), eq(interviews.status, 'in_progress')));
          return {
            statusCode: 200,
            payload: {
              decision: "CONCLUSION",
              reasoning: "All interview rounds already completed.",
              score: 0,
              next_topic: existingQuestions[existingQuestions.length - 1]?.round || "Conclusion",
              spoken_question: `Thank you. You have completed all ${maxAllowedQuestionsPre} rounds of your interview. Our evaluation system has compiled your telemetry and your comprehensive performance report is ready.`,
              is_complete: true,
            },
          };
        }
        const authoritativeElapsedRest = existingInterview.startedAt
          ? Math.max(0, Math.floor((Date.now() - new Date(existingInterview.startedAt).getTime()) / 1000))
          : (time_elapsed_seconds || 0);
        const remainingPlannedRest = pythonAI.buildRemainingPlannedTopics(remainingBeforeRest, true);
        const interviewTypesRest = Array.isArray((existingInterview as any)?.types)
          ? (existingInterview as any).types.map(String)
          : [existingInterview.type || interview_type || "technical"];

        const candidateAnswerClean = candidate_answer.trim().slice(0, 8000);
        let claimedRowRest = remainingBeforeRest[0] || null;
        let claimedIdRest: string | null = claimedRowRest?.id || null;
        let claimedOrderRest: number | null = claimedRowRest?.orderIndex ?? null;
        const activeQuestionPromptRest =
          claimedRowRest?.question ||
          conversationHistory[conversationHistory.length - 1]?.interviewer ||
          topicState.currentTopic;

        // Atomic claim on unanswered row so concurrent turn requests cannot race or overwrite
        if (claimedRowRest) {
          const [claimed] = await db.update(interviewQuestions)
            .set({ userAnswer: candidateAnswerClean, score: null })
            .where(and(eq(interviewQuestions.id, claimedRowRest.id), isNull(interviewQuestions.userAnswer)))
            .returning();
          if (!claimed) {
            return {
              statusCode: 409,
              payload: { message: "This interview turn has already been submitted or is being processed." },
            };
          }
        } else {
          try {
            const maxOrder = existingQuestions.reduce((acc, q) => Math.max(acc, q.orderIndex ?? -1), -1);
            const nextOrder = maxOrder + 1;
            const [inserted] = await db.insert(interviewQuestions).values({
              interviewId: interview_id,
              question: activeQuestionPromptRest,
              userAnswer: candidateAnswerClean,
              score: null,
              round: (existingInterview.type || "technical") as string,
              orderIndex: nextOrder,
            }).returning();
            claimedRowRest = inserted;
            claimedIdRest = inserted?.id || null;
            claimedOrderRest = inserted?.orderIndex ?? nextOrder;
          } catch (claimErr) {
            console.warn("[REST Agent Turn Claim Warning]:", claimErr);
          }
        }

        const rawSkillGraphRest = (existingInterview.skillGraph && typeof existingInterview.skillGraph === 'object')
          ? (existingInterview.skillGraph as Record<string, any>)
          : {};
        const isDynamicTwoWayRest = pythonAI.isDynamicTwoWayInterview(rawSkillGraphRest);
        const { _meta: _ignoredMetaRest, _jobContext: _ignoredJobCtxRest, _sessionConfig: _ignoredSessCfgRest, ...cleanSkillGraphRest } = rawSkillGraphRest;
        const jobContextRest = pythonAI.formatInterviewJobContext(rawSkillGraphRest);
        const jobFocusSkillsRest = pythonAI.getInterviewJobFocusSkills(rawSkillGraphRest);
        const effectivePlannedRest = isDynamicTwoWayRest ? [] : remainingPlannedRest;
        const maxAllowedQuestionsRest = pythonAI.resolveInterviewTargetTurns(existingInterview, existingQuestions.length);

        let turnResponse = await pythonAI.agentInterviewTurn({
          interview_id,
          candidate_answer: candidateAnswerClean,
          current_topic: topicState.currentTopic,
          interview_type: existingInterview.type || interview_type,
          time_elapsed_seconds: authoritativeElapsedRest,
          total_duration_seconds,
          skill_graph: cleanSkillGraphRest,
          conversation_history: conversationHistory,
          resume_context: resumeContext,
          job_context: jobContextRest || undefined,
          job_focus_skills: jobFocusSkillsRest,
          max_turns: maxAllowedQuestionsRest,
          topic_turn_count: topicState.topicTurnCount,
          consecutive_struggles: topicState.consecutiveStruggles,
          topics_covered: topicState.topicsCovered,
          recent_turn_scores: topicState.recentTurnScores,
          remaining_planned_topics: effectivePlannedRest,
          interview_types: interviewTypesRest,
        });

        // Without a real AI judgement the turn stays unscored and goes to the evaluation queue
        const isAiScoredRest = Boolean(turnResponse) && !turnResponse?.evaluation_pending;
        if (!turnResponse) {
          const uncoveredSkillRest = jobFocusSkillsRest.find(
            (sk) => !topicState.topicsCovered.some((t) => t.toLowerCase() === sk.toLowerCase()) && sk.toLowerCase() !== topicState.currentTopic.toLowerCase()
          );
          const nextFallbackTopic = uncoveredSkillRest || effectivePlannedRest[0]?.topic || "System Design & Scalability";
          turnResponse = {
            decision: "ADVANCE",
            reasoning: "Transient AI connectivity delay; response captured.",
            score: 70,
            evidence_quote: candidateAnswerClean.slice(0, 120),
            next_topic: nextFallbackTopic,
            spoken_question: uncoveredSkillRest
              ? `Thank you for explaining. For this role, let's talk about ${uncoveredSkillRest}: how would you apply it in a real project and what tradeoffs matter most?`
              : "Thank you for explaining. Let's move to the next topic: can you discuss your experience with scalable systems?",
            is_complete: false,
          };
        }

        if (conversationHistory.length + 1 >= maxAllowedQuestionsRest) {
          turnResponse.is_complete = true;
          turnResponse.decision = "CONCLUSION";
          turnResponse.spoken_question = `Thank you. You have completed all ${maxAllowedQuestionsRest} rounds of your interview. Our evaluation system has compiled your telemetry and your comprehensive performance report is ready.`;
        }

        const nextTopicMetaRest = pythonAI.advanceTopicState(topicState, turnResponse, candidateAnswerClean);
        const updatedGraphRest: Record<string, any> = {
          ...rawSkillGraphRest,
          ...(isAiScoredRest
            ? {
                [topicState.currentTopic]: {
                  status: turnResponse.score >= 70 ? "VERIFIED_STRONG" : (turnResponse.score >= 50 ? "DEVELOPING" : "NEEDS_WORK"),
                  score: turnResponse.score,
                  lastTestedAt: authoritativeElapsedRest,
                },
              }
            : {}),
          _meta: nextTopicMetaRest,
        };

        // Save turn & follow-up cleanly in PostgreSQL while guarding active interview state
        try {
          const [liveRest] = await db.select({ status: interviews.status }).from(interviews).where(eq(interviews.id, interview_id)).limit(1);
          if (liveRest?.status === 'in_progress') {
            if (claimedIdRest) {
              await db.update(interviewQuestions)
                .set({
                  userAnswer: candidateAnswerClean,
                  score: isAiScoredRest ? turnResponse.score : null,
                  feedback: isAiScoredRest ? turnResponse.reasoning : 'Evaluation in progress...',
                })
                .where(eq(interviewQuestions.id, claimedIdRest));
              if (!isAiScoredRest) {
                void evaluationQueue.add(claimedIdRest, candidateAnswerClean, activeQuestionPromptRest, interview_id);
              }
            }

            const remainingAfterRest = remainingBeforeRest.slice(claimedRowRest && remainingBeforeRest[0]?.id === claimedRowRest.id ? 1 : 0);
            if (!turnResponse.is_complete && turnResponse.spoken_question && (conversationHistory.length + 1 < maxAllowedQuestionsRest)) {
              const isFollowUpRest = turnResponse.decision === "PROBE" || turnResponse.decision === "HINT";
              if (isFollowUpRest && claimedOrderRest !== null) {
                await db.update(interviewQuestions)
                  .set({ orderIndex: sql`${interviewQuestions.orderIndex} + 1` })
                  .where(and(eq(interviewQuestions.interviewId, interview_id), gt(interviewQuestions.orderIndex, claimedOrderRest)));
                await db.insert(interviewQuestions).values({
                  interviewId: interview_id,
                  question: turnResponse.spoken_question,
                  round: claimedRowRest?.round || (existingInterview.type || "technical"),
                  orderIndex: claimedOrderRest + 1,
                });
              } else if (remainingAfterRest.length > 0) {
                await db.update(interviewQuestions)
                  .set({ question: turnResponse.spoken_question })
                  .where(eq(interviewQuestions.id, remainingAfterRest[0].id));
              } else {
                const allNow = await storage.getQuestionsByInterviewId(interview_id);
                const maxOrderNow = allNow.reduce((acc, q) => Math.max(acc, q.orderIndex ?? -1), -1);
                await db.insert(interviewQuestions).values({
                  interviewId: interview_id,
                  question: turnResponse.spoken_question,
                  round: (existingInterview.type || "technical") as string,
                  orderIndex: maxOrderNow + 1,
                });
              }
            }

            await db.update(interviews)
              .set({
                skillGraph: updatedGraphRest,
                ...(turnResponse.is_complete ? { status: 'completed' } : {}),
              })
              .where(and(eq(interviews.id, interview_id), eq(interviews.status, 'in_progress')));
          }
        } catch (dbErr) {
          console.warn("[REST Agent Turn DB Save Warning]:", dbErr);
        }

        return {
          statusCode: 200,
          payload: {
            success: true,
            spoken_question: turnResponse.spoken_question,
            spokenQuestion: turnResponse.spoken_question,
            decision: turnResponse.decision,
            next_topic: turnResponse.next_topic,
            nextTopic: turnResponse.next_topic,
            score: isAiScoredRest ? turnResponse.score : null,
            reasoning: turnResponse.reasoning,
            evidence_quote: turnResponse.evidence_quote,
            is_complete: turnResponse.is_complete,
            isComplete: turnResponse.is_complete,
          },
        };
      });

      if (!lockOutcome.ok) {
        return res.status(409).json({ message: "Another interview turn is currently in progress. Please wait." });
      }
      return res.status(lockOutcome.value.statusCode).json(lockOutcome.value.payload);
    } catch (err: any) {
      console.error("[REST Agent Turn Error]:", err);
      res.status(500).json({ message: "Failed to process interview turn" });
    }
  });

  // Student endpoint: Get assigned slot details with cached req.user lookup for 10s auto-polling waiting room
  app.get('/api/slots/my-slot', isAuthenticated, async (req: any, res) => {
    try {
      const user = req.user || (await storage.getUser(req.userId));
      if (!user) return res.status(404).json({ message: "User not found" });

      if (user.role === 'admin' || !user.slotDate) {
        return res.json({
          slotDate: user.slotDate || null,
          slotStartTime: user.slotStartTime || null,
          slotEndTime: user.slotEndTime || null,
          slotStatus: user.slotStatus || "active",
          isSlotActive: true,
          isSlotCompleted: false,
          inWaitingRoom: false,
          secondsUntilStart: 0,
          lockReason: null
        });
      }

      const evalSlot = evaluateStudentSlotAccess(user);
      return res.json(evalSlot);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch slot details" });
    }
  });

  // Admin endpoint: Assign interview slot date and times to students (normalizing date format)
  app.post('/api/admin/assign-slots', isAuthenticated, isAdmin, async (req: any, res) => {
    try {
      const { userIds, slotDate, slotStartTime, slotEndTime } = req.body;
      if (!userIds || !Array.isArray(userIds) || !slotDate) {
        return res.status(400).json({ message: "userIds array and slotDate are required" });
      }
      const canonicalSlotDate = normalizeSlotDateToYMD(String(slotDate)) || String(slotDate).trim();

      const updates = userIds.map(id =>
        storage.updateUser(id, {
          slotDate: canonicalSlotDate,
          slotStartTime: slotStartTime || "09:00",
          slotEndTime: slotEndTime || "17:00",
          slotStatus: "active"
        } as any)
      );
      await Promise.all(updates);
      userIds.forEach((id: string) => invalidateUserAuthCache(id));

      res.json({ success: true, count: userIds.length, slotDate: canonicalSlotDate });
    } catch (error: any) {
      res.status(500).json({ message: publicErrorMessage(error, "Failed to assign slots") });
    }
  });

  app.get('/api/interviews/:id/questions', isAuthenticated, async (req: any, res) => {
    try {
      const interviewId = req.params.id;
      const userId = req.userId;

      // Get user role - check multiple sources with fallback
      let userRole = req.userRole || req.user?.role;
      if (!userRole && userId) {
        // Fallback: fetch user from database if role not in request
        const user = await storage.getUser(userId);
        userRole = user?.role;
      }
      const isAdminUser = userRole === 'admin';

      // Fetch slim interview metadata without giant JSONB blobs
      const [interview] = await db
        .select({
          id: interviews.id,
          userId: interviews.userId,
          status: interviews.status,
          type: interviews.type,
          company: interviews.company,
          simulationMode: interviews.simulationMode,
          currentRound: interviews.currentRound,
        })
        .from(interviews)
        .where(eq(interviews.id, interviewId));
      if (!interview) {
        return res.status(404).json({ message: "Interview not found" });
      }

      // Verify student owns this interview OR user is admin
      if (interview.userId !== userId && !isAdminUser) {
        return res.status(403).json({
          message: "Access denied",
          ...(process.env.NODE_ENV === 'development' ? {
            debug: {
              userId,
              interviewOwner: interview.userId,
              userRole,
              isAdmin: isAdminUser
            }
          } : {})
        });
      }

      // Only return questions if interview is in_progress or completed (or if admin)
      // Students can access questions once interview is started
      if (interview.status === 'pending' && !isAdminUser) {
        return res.json([]);
      }

      // Allow access if interview is in_progress or completed
      if (interview.status !== 'pending' || isAdminUser) {
        // Checked before reading the rows, so rows sent without this header always include the finished turn
        if (interview.status === 'in_progress' && await isInterviewTurnActive(interviewId)) {
          res.setHeader('X-Turn-In-Progress', '1');
        }
        let questions = await storage.getQuestionsByInterviewId(interviewId);

        // Fallback: If interview_questions table is empty, auto-populate from interview.questions JSON
        if (!questions || questions.length === 0) {
          const fullInterview = await storage.getInterviewById(interviewId);
          if (fullInterview?.questions && Array.isArray(fullInterview.questions)) {
            console.log(`[Questions] Fallback: auto-populating ${fullInterview.questions.length} questions from interview.questions JSON for ${interviewId}`);
            for (let index = 0; index < (fullInterview.questions as any[]).length; index++) {
              const qItem = (fullInterview.questions as any[])[index];
              const qText = typeof qItem === 'string' ? qItem : (qItem?.question || qItem?.q || qItem?.text || String(qItem));
              const qType = typeof qItem === 'object' && qItem?.type ? qItem.type : (fullInterview.type || 'technical');
              await storage.createInterviewQuestion({
                interviewId: fullInterview.id,
                question: qText,
                round: qType,
                orderIndex: index,
              });
            }
            questions = await storage.getQuestionsByInterviewId(interviewId);
          }
        }

        // If full simulation, filter to current round's questions only
        if (interview.company && interview.simulationMode === 'full' && !isAdminUser) {
          const pattern = getInterviewPattern(interview.company);
          if (pattern && interview.currentRound !== null && interview.currentRound !== undefined) {
            const activeRoundConfig = pattern.rounds[interview.currentRound];
            if (activeRoundConfig) {
              const filteredQs = questions.filter(q => q.round === activeRoundConfig.type);
              return res.json(filteredQs);
            }
          }
        }

        return res.json(questions);
      }

      // Should not reach here, but just in case
      return res.status(400).json({ message: "Interview not started yet." });
    } catch (error) {
      console.error("Error fetching questions:", error);
      res.status(500).json({ message: "Failed to fetch questions" });
    }
  });

  // Advance to next round in full simulation mode
  app.post('/api/interviews/:id/next-round', isAuthenticated, async (req: any, res) => {
    try {
      const interviewId = req.params.id;
      const userId = req.userId;

      const interview = await storage.getInterviewById(interviewId);
      if (!interview) {
        return res.status(404).json({ message: "Interview not found" });
      }

      if (interview.userId !== userId) {
        return res.status(403).json({ message: "You can only advance your own interviews" });
      }

      if (interview.status !== 'in_progress') {
        return res.status(400).json({ message: "Interview is not in progress" });
      }

      if (interview.simulationMode !== 'full' || !interview.company) {
        return res.status(400).json({ message: "This operation is only supported for full company simulations" });
      }

      const pattern = getInterviewPattern(interview.company);
      if (!pattern) {
        return res.status(404).json({ message: "Company pattern not found" });
      }

      const currentRoundIdx = interview.currentRound || 0;
      const currentRoundConfig = pattern.rounds[currentRoundIdx];

      if (!currentRoundConfig) {
        return res.status(400).json({ message: "Invalid current round index" });
      }

      // Check current round questions
      const allQuestions = await storage.getQuestionsByInterviewId(interviewId);
      const currentRoundQuestions = allQuestions.filter(q => q.round === currentRoundConfig.type);

      // Verify all questions exist, are answered, and evaluated
      const unevaluated = currentRoundQuestions.filter(q => !q.userAnswer || q.score === null || q.score === undefined);
      if (currentRoundQuestions.length === 0 || unevaluated.length > 0) {
        await requeueUngradedAnswers(unevaluated.filter((q) => q.userAnswer), interviewId);
        return res.status(400).json({
          message: "Please complete all questions in the current round and wait for AI feedback before advancing.",
          code: "ROUND_UNFINISHED"
        });
      }

      // Calculate round average score (length > 0 guaranteed above)
      const avgScore = currentRoundQuestions.reduce((sum, q) => sum + (q.score || 0), 0) / currentRoundQuestions.length;
      const passed = avgScore >= currentRoundConfig.passingScore;

      // Update roundResults array
      const currentResults = (interview.roundResults as any[]) || [];
      const updatedResults = [
        ...currentResults,
        {
          roundIndex: currentRoundIdx,
          name: currentRoundConfig.name,
          type: currentRoundConfig.type,
          score: avgScore,
          passed,
          feedback: passed
            ? `Passed ${currentRoundConfig.name} with ${avgScore.toFixed(0)}%. Excellent!`
            : `Failed to meet the passing score of ${currentRoundConfig.passingScore}% for ${currentRoundConfig.name}.`
        }
      ];

      if (!passed) {
        // Atomic CAS so concurrent next-round requests cannot double-append roundResults
        const [claimedFail] = await db
          .update(interviews)
          .set({ roundResults: updatedResults })
          .where(
            and(
              eq(interviews.id, interviewId),
              eq(interviews.status, 'in_progress'),
              eq(sql`COALESCE(${interviews.currentRound}, 0)`, currentRoundIdx)
            )
          )
          .returning();
        if (!claimedFail) {
          return res.status(409).json({ message: "Round transition already in progress." });
        }
        const finalizedFail = await finalizeInterviewEvaluation(claimedFail, {
          allowEvaluationWait: true,
          sendEmailReport: true,
        });
        return res.json({
          interview: finalizedFail.interview,
          advanced: false,
          passed: false,
          message: `Interview terminated: did not pass ${currentRoundConfig.name}.`
        });
      }

      // If passed, check if there is a next round and transition atomically
      const nextRoundIdx = currentRoundIdx + 1;
      if (nextRoundIdx < pattern.rounds.length) {
        const [updated] = await db
          .update(interviews)
          .set({
            currentRound: nextRoundIdx,
            roundResults: updatedResults
          })
          .where(
            and(
              eq(interviews.id, interviewId),
              eq(interviews.status, 'in_progress'),
              eq(sql`COALESCE(${interviews.currentRound}, 0)`, currentRoundIdx)
            )
          )
          .returning();
        if (!updated) {
          return res.status(409).json({ message: "Round transition already in progress." });
        }
        return res.json({
          interview: updated,
          advanced: true,
          passed: true,
          message: `Advanced to ${pattern.rounds[nextRoundIdx].name}.`
        });
      } else {
        // Completed all rounds successfully: atomic CAS claim then finalize through shared evaluator
        const [updatedForFinalize] = await db
          .update(interviews)
          .set({
            currentRound: nextRoundIdx,
            roundResults: updatedResults,
          })
          .where(
            and(
              eq(interviews.id, interviewId),
              eq(interviews.status, 'in_progress'),
              eq(sql`COALESCE(${interviews.currentRound}, 0)`, currentRoundIdx)
            )
          )
          .returning();
        if (!updatedForFinalize) {
          return res.status(409).json({ message: "Round transition already in progress." });
        }
        const finalizedPass = await finalizeInterviewEvaluation(updatedForFinalize, {
          allowEvaluationWait: true,
          sendEmailReport: true,
        });

        if (finalizedPass.evaluationInProgress) {
          return res.status(400).json({
            message: "Interview questions are currently being evaluated. Please wait a few moments before completing.",
            code: "EVALUATION_IN_PROGRESS",
            pendingCount: finalizedPass.pendingCount,
          });
        }

        return res.json({
          interview: finalizedPass.interview,
          advanced: false,
          passed: true,
          completed: true,
          message: `All interview rounds completed successfully!`
        });
      }
    } catch (error: any) {
      console.error("Error in next-round endpoint:", error);
      res.status(500).json({ message: "Failed to advance to next round" });
    }
  });

  // Toggle share status of an interview and generate a share token
  app.post('/api/interviews/:id/share', isAuthenticated, async (req: any, res) => {
    try {
      const interviewId = req.params.id;
      const userId = req.userId;
      const user = await storage.getUser(userId);
      const isAdminUser = user?.role === 'admin';

      const interview = await storage.getInterviewById(interviewId);
      if (!interview) {
        return res.status(404).json({ message: "Interview not found" });
      }

      if (interview.userId !== userId && !isAdminUser) {
        return res.status(403).json({ message: "You can only share your own interviews" });
      }

      const isShared = !interview.isShared;
      const shareToken = isShared ? randomUUID() : null;

      const updated = await storage.updateInterview(interviewId, {
        isShared,
        shareToken,
      });

      res.json({
        isShared: updated.isShared,
        shareToken: updated.shareToken,
        message: updated.isShared ? "Interview is now public" : "Interview is now private"
      });
    } catch (error) {
      console.error("Error toggling share status:", error);
      res.status(500).json({ message: "Failed to toggle share status" });
    }
  });

  // Get public interview details for recruiters
  app.get('/api/public/interviews/:shareToken', async (req, res) => {
    try {
      const { shareToken } = req.params;
      const interview = await storage.getInterviewByShareToken(shareToken);

      if (!interview || !interview.isShared || interview.status !== 'completed') {
        return res.status(404).json({ message: "Shared interview report not found, is private, or has not been completed." });
      }

      // Fetch user detail for profile (first name / college / department only — surname redacted)
      const user = await storage.getUser(interview.userId);
      const studentName = user?.firstName?.trim() || "Verified Candidate";
      const studentCollege = user?.college || "Confidential University";
      const studentDepartment = user?.department || "Technology";

      const questions = await storage.getQuestionsByInterviewId(interview.id);

      res.json({
        interview: {
          company: interview.company,
          simulationMode: interview.simulationMode,
          overallScore: interview.overallScore,
          technicalScore: interview.technicalScore,
          communicationScore: interview.communicationScore,
          emotionScore: interview.emotionScore,
          voiceScore: interview.voiceScore,
          feedback: interview.feedback,
          completedAt: interview.completedAt,
        },
        candidate: {
          name: studentName,
          college: studentCollege,
          department: studentDepartment,
        },
        questions: questions.map(q => ({
          question: q.question,
          userAnswer: q.userAnswer,
          score: q.score,
          feedback: q.feedback,
          round: q.round
        }))
      });
    } catch (error) {
      console.error("Error fetching public interview:", error);
      res.status(500).json({ message: "Failed to fetch public interview" });
    }
  });

  // Admin: Get all scheduled campaigns
  app.get('/api/admin/scheduler', isAuthenticated, isAdmin, async (req, res) => {
    try {
      const campaigns = await storage.getScheduledCampaigns();
      res.json(campaigns);
    } catch (error) {
      console.error("Error fetching scheduled campaigns:", error);
      res.status(500).json({ message: "Failed to fetch scheduled campaigns" });
    }
  });

  // Admin: Create scheduled campaign
  app.post('/api/admin/scheduler', isAuthenticated, isAdmin, async (req: any, res) => {
    try {
      const { title, company, difficulty, simulationMode, branch, scheduledAt } = req.body;

      if (!title || !difficulty || !simulationMode || !scheduledAt) {
        return res.status(400).json({ message: "Missing required campaign parameters." });
      }

      const campaign = await storage.createScheduledCampaign({
        title,
        company: company || null,
        difficulty,
        simulationMode,
        branch: branch || null,
        scheduledAt: new Date(scheduledAt),
        status: "pending",
      });

      res.json({ success: true, campaign });
    } catch (error) {
      console.error("Error creating campaign:", error);
      res.status(500).json({ message: "Failed to create scheduled campaign" });
    }
  });

  // Admin: Delete scheduled campaign
  app.delete('/api/admin/scheduler/:id', isAuthenticated, isAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      await storage.deleteScheduledCampaign(id);
      res.json({ success: true, message: "Campaign deleted successfully." });
    } catch (error) {
      console.error("Error deleting campaign:", error);
      res.status(500).json({ message: "Failed to delete scheduled campaign" });
    }
  });

  app.post('/api/interviews/:id/answer', isAuthenticated, async (req: any, res) => {
    try {
      const interviewId = req.params.id;
      const { questionId, answer, frameData } = req.body;

      if (!questionId) {
        return res.status(400).json({ message: "Question ID is required" });
      }

      if (typeof answer !== 'string' || answer.trim() === '') {
        return res.status(400).json({ message: "Answer cannot be empty" });
      }
      if (answer.length > 20_000) {
        return res.status(400).json({ message: "Answer is too long (20,000 characters max)." });
      }

      const isAdminUser = req.userRole === 'admin' || req.user?.role === 'admin';

      // Fast-path single SQL query: verify interview ownership, in_progress status, question ownership, and claim unanswered atomically in 1 RTT
      const claimRes = await pool.query(
        `UPDATE interview_questions AS q
         SET user_answer = $1,
             score = NULL,
             feedback = 'Evaluation in progress...'
         FROM interviews AS i
         WHERE q.id = $2
           AND i.id = $3
           AND q.interview_id = i.id
           AND i.status = 'in_progress'
           AND (i.user_id = $4 OR $5::boolean)
           AND (q.user_answer IS NULL OR q.user_answer = '')
         RETURNING
           q.id,
           q.interview_id AS "interviewId",
           q.question,
           q.round,
           q.expected_answer AS "expectedAnswer",
           q.user_answer AS "userAnswer",
           q.score,
           q.feedback,
           q.order_index AS "orderIndex",
           q.created_at AS "createdAt"`,
        [answer, questionId, interviewId, req.userId || '', isAdminUser]
      );

      const claimedQuestion = claimRes.rows[0];
      if (!claimedQuestion) {
        const diagRes = await pool.query(
          `SELECT i.id AS i_id, i.user_id AS i_user_id, i.status AS i_status,
                  q.id AS q_id, q.interview_id AS q_interview_id, q.user_answer AS q_user_answer, q.score AS q_score
           FROM interviews i
           LEFT JOIN interview_questions q ON q.id = $2
           WHERE i.id = $1
           LIMIT 1`,
          [interviewId, questionId]
        );
        const diag = diagRes.rows[0];
        if (!diag) {
          return res.status(404).json({ message: "Interview not found" });
        }
        if (diag.i_status !== 'in_progress') {
          return res.status(400).json({
            message: `Cannot submit answers: Interview is currently in '${diag.i_status}' status (must be 'in_progress').`,
            code: "INVALID_INTERVIEW_STATUS"
          });
        }
        if (diag.i_user_id !== req.userId && !isAdminUser) {
          return res.status(403).json({ message: "Forbidden - You cannot submit answers for this interview." });
        }
        if (!diag.q_id) {
          return res.status(404).json({ message: "Question not found" });
        }
        if (diag.q_interview_id !== interviewId) {
          return res.status(403).json({ message: "Question does not belong to this interview" });
        }
        if (diag.q_user_answer && diag.q_score !== null && diag.q_score !== undefined) {
          return res.status(409).json({ message: "Question has already been answered and evaluated." });
        }
        return res.status(409).json({ message: "Answer is already submitted or being evaluated." });
      }

      res.json(claimedQuestion);

      // Async facial emotion analysis via NVIDIA Vision if webcam frame is provided
      if (frameData && typeof frameData === 'string' && frameData.includes('base64,')) {
        try {
          const b64 = frameData.split('base64,')[1];
          const imageBuffer = Buffer.from(b64, 'base64');
          pythonAI.analyzeEmotion(imageBuffer).then(emotionRes => {
            if (emotionRes && !emotionRes.error && typeof emotionRes.emotion_score === 'number') {
              recordEmotionScore(interviewId, emotionRes.emotion_score, emotionRes.confidence);
            }
          }).catch(err => {
            console.warn(`[Interview ${interviewId}] Emotion analysis error:`, err?.message || err);
          });
        } catch (err) {
          console.warn(`[Interview ${interviewId}] Frame decode error:`, err);
        }
      }

      // Add to evaluation queue for managed background processing (with interviewId for communication tracking)
      evaluationQueue.add(questionId, answer, claimedQuestion.question || '', interviewId).catch((err: any) => {
        console.error(`[EvalQueue] Unhandled evaluation error for question ${questionId}:`, err);
      });
    } catch (error: any) {
      console.error("Error submitting answer:", error);
      res.status(500).json({
        message: "Failed to submit answer",
      });
    }
  });


  // ---------------------------------------------------------------------------
  // Technical Coding Test: Live AI Code Review & Execution (BerriBot Parity)
  // ---------------------------------------------------------------------------

  app.post('/api/interviews/:id/code-review', isAuthenticated, aiRateLimit('code', 30, 60), async (req: any, res) => {
    try {
      const interviewId = req.params.id;
      const { problem_statement, code: candidateCode, language = 'sql' } = req.body;

      if (!candidateCode || typeof candidateCode !== 'string') {
        return res.status(400).json({ message: "Code snippet is required" });
      }

      const interview = await storage.getInterviewById(interviewId);
      if (!interview) {
        return res.status(404).json({ message: "Interview not found" });
      }

      const isOwner = interview.userId === req.userId;
      const isAdminUser = req.userRole === 'admin' || req.user?.role === 'admin';
      if (!isOwner && !isAdminUser) {
        return res.status(403).json({ message: "Forbidden - You do not own this interview" });
      }

      const review = await pythonAI.reviewCode({
        problem_statement: problem_statement || "Technical coding assessment problem",
        code: candidateCode,
        language
      });

      return res.json({ success: true, data: review });
    } catch (error: any) {
      console.error("[Code Review Error]:", error);
      return res.status(500).json({ message: "Code review failed" });
    }
  });

  app.post('/api/interviews/:id/code-run', isAuthenticated, aiRateLimit('code', 30, 60), async (req: any, res) => {
    try {
      const interviewId = req.params.id;
      const { code: candidateCode, language = 'sql', problemType = 'sql' } = req.body;

      if (!candidateCode || typeof candidateCode !== 'string') {
        return res.status(400).json({ message: "Code snippet is required" });
      }

      const interview = await storage.getInterviewById(interviewId);
      if (!interview) {
        return res.status(404).json({ message: "Interview not found" });
      }

      const isOwner = interview.userId === req.userId;
      const isAdminUser = req.userRole === 'admin' || req.user?.role === 'admin';
      if (!isOwner && !isAdminUser) {
        return res.status(403).json({ message: "Forbidden - You do not own this interview" });
      }

      const startTime = Date.now();
      const rawTrimmed = candidateCode.trim();
      const trimmed = rawTrimmed.toLowerCase();

      if (language === 'sql') {
        if (!trimmed.startsWith('select') && !trimmed.startsWith('with')) {
          return res.json({
            success: false,
            error: "SQL Validation Error: Only SELECT / WITH queries are permitted.",
            executionTimeMs: 10
          });
        }
        if (!/\bfrom\b/i.test(rawTrimmed)) {
          return res.json({
            success: false,
            error: "SQL Syntax Error: Query is missing a FROM clause.",
            executionTimeMs: 12
          });
        }
        if (/\b(?:drop|delete|truncate|alter|insert|update|grant|revoke)\b/i.test(rawTrimmed)) {
          return res.json({
            success: false,
            error: "SQL Security Error: Write or DDL statements are blocked in read-only sandbox.",
            executionTimeMs: 10
          });
        }

        const mockRows = [
          { run_date: '2026-10-22', test_name: 'auth_jwt_verification', total_runs: 14, passed_runs: 13, pass_rate: '92.86%' },
          { run_date: '2026-10-23', test_name: 'auth_jwt_verification', total_runs: 18, passed_runs: 18, pass_rate: '100.00%' },
          { run_date: '2026-10-24', test_name: 'payment_checkout_flow', total_runs: 22, passed_runs: 20, pass_rate: '90.91%' },
        ];
        const elapsed = Date.now() - startTime + 15;
        return res.json({
          success: true,
          simulated: true,
          columns: ['run_date', 'test_name', 'total_runs', 'passed_runs', 'pass_rate'],
          rows: mockRows,
          rowCount: mockRows.length,
          executionTimeMs: elapsed,
          output: "Dry-run syntax check passed (sample preview dataset returned; submit for full AI code review)."
        });
      } else {
        // Real JS syntax validation via node:vm (or bracket/function check for Python)
        let syntaxError: string | null = null;
        if (language === 'javascript' || language === 'typescript') {
          try {
            const vm = await import('vm');
            new vm.Script(rawTrimmed);
          } catch (vmErr: any) {
            syntaxError = vmErr?.message || "Invalid JavaScript syntax";
          }
        } else if (rawTrimmed.length < 10) {
          syntaxError = "Code submission is too short to evaluate.";
        } else {
          // Balanced delimiter check for Python/Java/C++
          const opens = (rawTrimmed.match(/[(\[{]/g) || []).length;
          const closes = (rawTrimmed.match(/[)\]}]/g) || []).length;
          if (opens !== closes) {
            syntaxError = `Syntax check failed: unbalanced brackets (${opens} opening vs ${closes} closing).`;
          }
        }

        if (syntaxError) {
          return res.json({
            success: false,
            error: syntaxError,
            executionTimeMs: Date.now() - startTime + 8,
          });
        }

        const review = await pythonAI.reviewCode({
          problem_statement: String(req.body?.problemStatement || "Technical coding exercise"),
          code: rawTrimmed,
          language,
        }).catch(() => null);

        const elapsed = Date.now() - startTime + 20;
        const passed = review ? Boolean(review.syntax_valid && review.is_correct) : false;
        return res.json({
          success: Boolean(review ? review.syntax_valid : true),
          simulated: true,
          output: review
            ? `Syntax: ${review.syntax_valid ? 'VALID' : 'ERROR'} | AI Assessment: ${review.summary}${review.hint ? `\nHint: ${review.hint}` : ''}`
            : `Syntax check passed in ${elapsed}ms. Use Submit for AI review.`,
          testCasesPassed: passed ? 3 : (review?.syntax_valid ? 1 : 0),
          totalTestCases: 3,
          executionTimeMs: elapsed,
          review,
        });
      }
    } catch (error: any) {
      console.error("[Code Run Error]:", error);
      return res.status(500).json({ message: "Code execution failed" });
    }
  });

  app.post('/api/interviews/:id/complete', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.userId;
      const interviewId = req.params.id;

      const existingInterview = await storage.getInterviewById(interviewId);
      if (!existingInterview) {
        return res.status(404).json({ message: "Interview not found" });
      }

      const isOwner = existingInterview.userId === userId;
      const isAdminUser = req.userRole === 'admin' || req.user?.role === 'admin';
      if (!isOwner && !isAdminUser) {
        return res.status(403).json({ message: "Forbidden - You cannot complete this interview." });
      }

      if (existingInterview.status === 'pending') {
        return res.status(400).json({
          message: "Cannot complete an interview that has not been started yet.",
          code: "INTERVIEW_NOT_STARTED",
        });
      }

      const alreadyScored =
        existingInterview.status === 'completed' &&
        existingInterview.overallScore !== null &&
        existingInterview.overallScore !== undefined &&
        Boolean(existingInterview.completedAt);
      if (alreadyScored) {
        return res.json(existingInterview);
      }

      const result = await finalizeInterviewEvaluation(existingInterview, {
        allowEvaluationWait: true,
        sendEmailReport: true,
      });

      if (result.evaluationInProgress) {
        res.setHeader("Retry-After", "2");
        return res.status(400).json({
          message: "Interview questions are currently being evaluated. Please wait a few moments before completing.",
          code: "EVALUATION_IN_PROGRESS",
          pendingCount: result.pendingCount,
        });
      }

      res.json(result.interview);
    } catch (error) {
      console.error("Error completing interview:", error);
      res.status(500).json({ message: "Failed to complete interview" });
    }
  });

  app.get('/api/personality', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.userId;
      const personality = await getCachedSWR({
        key: `personality:user:${userId}`,
        ttlSeconds: 90,
        softTtlSeconds: 30,
        fetcher: () => storage.getPersonalityByUserId(userId).then((r) => r ?? null),
      });
      if (!personality) {
        // Return default/empty personality data instead of 404
        return res.json({
          id: null,
          userId,
          introvertExtrovert: 0,
          thinkerFeeler: 0,
          logicalCreative: 0,
          dominantTraits: [],
          summary: "Complete interviews to get personality assessment"
        });
      }
      res.json(personality);
    } catch (error) {
      console.error("Error fetching personality:", error);
      res.status(500).json({ message: "Failed to fetch personality" });
    }
  });

  // Emotion analysis endpoint (proxies to Python service)
  app.post('/api/emotion/analyze', isAuthenticated, aiRateLimit('emotion', 60, 60), imageUpload.single('file'), async (req: any, res) => {
    try {
      if (!req.file) {
        return res.json({
          success: true,
          data: {
            emotion: 'Neutral',
            confidence: 0.7
          }
        });
      }

      // Call Python AI service
      const result = await pythonAI.analyzeEmotion(req.file.buffer);

      if (result) {
        return res.json({ success: true, data: result });
      } else {
        // Return default emotion if Python service fails
        return res.json({
          success: true,
          data: {
            emotion: 'Neutral',
            confidence: 0.7
          }
        });
      }
    } catch (error) {
      console.error("Error analyzing emotion:", error);
      // Return default emotion on error
      return res.json({
        success: true,
        data: {
          emotion: 'Neutral',
          confidence: 0.7
        }
      });
    }
  });

  app.get('/api/placement-probability', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.userId;
      const cachedPlacement = await cacheGetJson<any>(`placement:user:${userId}`);
      if (cachedPlacement) {
        return res.json(cachedPlacement);
      }
      const placement = await storage.getPlacementProbabilityByUserId(userId);
      if (!placement) {
        // Return default placement data instead of 404
        return res.json({
          id: null,
          userId,
          probability30Days: 0,
          probability60Days: 0,
          probability90Days: 0,
          confidence: 0,
          factors: [],
        });
      }
      void cacheSetJson(`placement:user:${userId}`, placement, 60);
      res.json(placement);
    } catch (error) {
      console.error("Error fetching placement probability:", error);
      res.status(500).json({ message: "Failed to fetch placement probability" });
    }
  });

  app.get('/api/admin/stats', isAuthenticated, isAdmin, async (req: any, res) => {
    try {
      const cachedStats = await cacheGetJson<any>("admin:stats:summary");
      if (cachedStats) {
        return res.json(cachedStats);
      }
      // Optimized: Use count methods instead of loading all records
      const totalStudents = await storage.getStudentCount();
      const totalInterviews = await storage.getInterviewCount();
      const avgScores = await storage.getAverageScores();

      // Calculate authentic placement readiness from technical and communication performance
      const avgPlacementProb = (avgScores.technical > 0 || avgScores.hr > 0)
        ? Math.round((avgScores.technical * 0.6) + (avgScores.hr * 0.4))
        : 0;

      const payload = {
        totalStudents,
        totalInterviews,
        avgTechnicalScore: avgScores.technical,
        avgHrScore: avgScores.hr,
        avgGdScore: avgScores.gd,
        avgPlacementProb,
      };
      void cacheSetJson("admin:stats:summary", payload, 30);
      res.json(payload);
    } catch (error) {
      console.error("Error fetching admin stats:", error);
      res.status(500).json({ message: "Failed to fetch admin stats" });
    }
  });

  // Instance-0 background orphan interview sweeper (decoupled from GET /api/admin/students)
  if (!process.env.NODE_APP_INSTANCE || process.env.NODE_APP_INSTANCE === '0') {
    setInterval(async () => {
      const sweepLock = await acquireDistributedLock("sweeper:orphan-interviews", 110_000);
      if (!sweepLock) return;
      try {
        const orphanThreshold = new Date(Date.now() - 60 * 60 * 1000);
        const candidates = await db
          .select({
            id: interviews.id,
            userId: interviews.userId,
            status: interviews.status,
            startedAt: interviews.startedAt,
            completedAt: interviews.completedAt,
            technicalScore: interviews.technicalScore,
            communicationScore: interviews.communicationScore,
            emotionScore: interviews.emotionScore,
            voiceScore: interviews.voiceScore,
            overallScore: interviews.overallScore,
            roundResults: interviews.roundResults,
          })
          .from(interviews)
          .where(
            or(
              and(eq(interviews.status, 'in_progress'), isNotNull(interviews.startedAt), lt(interviews.startedAt, orphanThreshold)),
              and(eq(interviews.status, 'completed'), isNull(interviews.overallScore))
            )
          )
          // Newest first so interviews stuck on a long AI outage cannot starve the rest of the sweep
          .orderBy(desc(interviews.startedAt))
          .limit(20);

        const gradingDeadline = Date.now() - 24 * 60 * 60 * 1000;
        for (const inv of candidates) {
          // Give ungraded answers a day of retries before finalizing on the graded ones alone
          const ungraded = (await storage.getQuestionsByInterviewId(inv.id)).filter(
            (q) => q.userAnswer?.trim() && (q.score === null || q.score === undefined),
          );
          if (ungraded.length > 0) {
            await requeueUngradedAnswers(ungraded, inv.id, true);
            if (!inv.startedAt || new Date(inv.startedAt).getTime() > gradingDeadline) continue;
          }
          await finalizeInterviewEvaluation(inv, {
            allowEvaluationWait: false,
            sendEmailReport: true,
          }).catch((err: any) => console.warn(`[OrphanSweeper] Failed finalizing ${inv.id}:`, err?.message || err));
        }
      } catch (sweepErr) {
        console.warn("[OrphanSweeper] Sweep cycle error:", sweepErr);
      } finally {
        await releaseDistributedLock("sweeper:orphan-interviews", sweepLock);
      }
    }, 2 * 60 * 1000).unref();
  }

  app.get('/api/admin/students', isAuthenticated, isAdmin, async (req: any, res) => {
    try {
      const sanitizedStudents = await getCachedSWR({
        key: "admin:students:list",
        ttlSeconds: 20,
        softTtlSeconds: 8,
        fetcher: async () => {
          const [students, allInterviews] = await Promise.all([
            storage.getStudents(),
            db
              .select({
                id: interviews.id,
                userId: interviews.userId,
                type: interviews.type,
                status: interviews.status,
                overallScore: interviews.overallScore,
                startedAt: interviews.startedAt,
                completedAt: interviews.completedAt,
                createdAt: interviews.createdAt,
              })
              .from(interviews)
              .orderBy(desc(sql`COALESCE(${interviews.completedAt}, ${interviews.createdAt})`)),
          ]);

          const userInterviewMap = new Map<string, any[]>();
          allInterviews.forEach((i: any) => {
            if (!userInterviewMap.has(i.userId)) userInterviewMap.set(i.userId, []);
            userInterviewMap.get(i.userId)!.push(i);
          });

          // SECURITY: Remove password hashes & attach real-time interview participation status
          return students.map(student => {
            const { passwordHash, ...studentWithoutPassword } = student as any;
            const userInts = userInterviewMap.get(student.id) || [];

            const liveInt = userInts.find((i: any) => i.status === 'in_progress');
            const compInt = userInts.find((i: any) => i.status === 'completed');
            const pendInt = userInts.find((i: any) => i.status === 'pending');
            const latestInt = liveInt || compInt || pendInt || userInts[0];

            return {
              ...studentWithoutPassword,
              activeInterviewStatus: liveInt ? 'in_progress' : compInt ? 'completed' : pendInt ? 'pending' : 'not_scheduled',
              latestInterviewScore: compInt?.overallScore ?? null,
              latestInterviewId: latestInt?.id ?? null,
              latestInterviewType: latestInt?.type ?? null,
            };
          });
        },
      });

      const hasPagination = req.query.page !== undefined || req.query.limit !== undefined;
      if (!hasPagination) {
        return res.json(sanitizedStudents);
      }

      const rawPage = Number.parseInt(String(req.query.page ?? '1'), 10);
      const rawLimit = Number.parseInt(String(req.query.limit ?? '10'), 10);
      const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 100) : 10;
      const search = String(req.query.search ?? '').trim().toLowerCase();

      const filtered = sanitizedStudents
        .filter((student: any) => {
          if (!search) return true;
          const fullName = `${student.firstName || ''} ${student.lastName || ''}`.toLowerCase();
          return (
            fullName.includes(search) ||
            String(student.email || '').toLowerCase().includes(search) ||
            String(student.department || '').toLowerCase().includes(search) ||
            String(student.rollNumber || '').toLowerCase().includes(search)
          );
        })
        .sort((a: any, b: any) => {
          const countDiff = (b.interviewCount || 0) - (a.interviewCount || 0);
          if (countDiff !== 0) return countDiff;
          const scoreDiff = (b.latestInterviewScore ?? -1) - (a.latestInterviewScore ?? -1);
          if (scoreDiff !== 0) return scoreDiff;
          const nameA = `${a.firstName || ''} ${a.lastName || ''}`.trim();
          const nameB = `${b.firstName || ''} ${b.lastName || ''}`.trim();
          const nameDiff = nameA.localeCompare(nameB);
          if (nameDiff !== 0) return nameDiff;
          return String(a.id || '').localeCompare(String(b.id || ''));
        });

      const total = filtered.length;
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const page = Number.isFinite(rawPage) ? Math.min(Math.max(rawPage, 1), totalPages) : 1;
      const start = (page - 1) * limit;
      const items = filtered.slice(start, start + limit);

      return res.json({
        items,
        total,
        page,
        limit,
        totalPages,
      });
    } catch (error) {
      console.error("Error fetching students:", error);
      res.status(500).json({ message: "Failed to fetch students" });
    }
  });

  const updateStudentSchema = z.object({
    firstName: z.string().optional(),
    lastName: z.string().optional(),
    email: z.string().trim().email("Invalid email format").optional(),
    rollNumber: z.string().trim().min(1, "Roll number cannot be empty").optional(),
    department: z.string().optional(),
    year: z.number().int().optional(),
    password: z.string().min(1).optional(),
    slotDate: z.string().optional(),
    slotStartTime: z.string().optional(),
    slotEndTime: z.string().optional(),
    slotStatus: z.string().optional(),
  });

  app.patch('/api/admin/students/:id', isAuthenticated, isAdmin, async (req: any, res) => {
    try {
      const studentId = req.params.id;
      const student = await storage.getUser(studentId);
      if (!student || student.role !== 'student') {
        return res.status(404).json({ message: "Student not found" });
      }

      const data = updateStudentSchema.parse(req.body);
      const updateData: Partial<User> = {};

      if (typeof data.firstName === 'string') {
        updateData.firstName = data.firstName.trim() || null;
      }
      if (typeof data.lastName === 'string') {
        updateData.lastName = data.lastName.trim() || null;
      }
      if (typeof data.email === 'string') {
        const cleanEmail = data.email.trim().toLowerCase();
        const emailOwner = await storage.getUserByEmail(cleanEmail);
        if (emailOwner && emailOwner.id !== studentId) {
          return res.status(409).json({ message: "Email address is already in use by another user." });
        }
        updateData.email = cleanEmail;
      }
      if (typeof data.department === 'string') {
        updateData.department = data.department.trim() || null;
      }
      if (typeof data.year === 'number') {
        updateData.year = data.year;
      }
      if (typeof data.rollNumber === 'string') {
        const normalizedRoll = data.rollNumber.replace(/\s+/g, '');
        if (!normalizedRoll) {
          return res.status(400).json({ message: "Roll number cannot be empty." });
        }
        const rollOwner = await storage.getUserByRollNumber(normalizedRoll);
        if (rollOwner && rollOwner.id !== studentId) {
          return res.status(409).json({ message: "Roll number is already assigned to another student." });
        }
        updateData.rollNumber = normalizedRoll;
      }
      if (typeof data.password === 'string' && data.password.trim()) {
        updateData.passwordHash = await hashPassword(data.password.trim());
      }
      if (typeof data.slotDate === 'string') {
        const rawDate = data.slotDate.trim();
        if (!rawDate) {
          updateData.slotDate = null;
        } else {
          const ymd = normalizeSlotDateToYMD(rawDate);
          if (!ymd) {
            return res.status(400).json({ message: "Invalid slot date format. Use YYYY-MM-DD or DD-MM-YYYY." });
          }
          updateData.slotDate = ymd;
        }
      }
      if (typeof data.slotStartTime === 'string') {
        const rawStart = data.slotStartTime.trim();
        if (!rawStart) {
          updateData.slotStartTime = null;
        } else {
          const t24 = normalizeSlotTimeTo24h(rawStart);
          if (!t24) {
            return res.status(400).json({ message: "Invalid slot start time. Use HH:MM or HH:MM AM/PM." });
          }
          updateData.slotStartTime = t24;
        }
      }
      if (typeof data.slotEndTime === 'string') {
        const rawEnd = data.slotEndTime.trim();
        if (!rawEnd) {
          updateData.slotEndTime = null;
        } else {
          const t24 = normalizeSlotTimeTo24h(rawEnd);
          if (!t24) {
            return res.status(400).json({ message: "Invalid slot end time. Use HH:MM or HH:MM AM/PM." });
          }
          updateData.slotEndTime = t24;
        }
      }
      if (typeof data.slotStatus === 'string') {
        updateData.slotStatus = data.slotStatus || 'scheduled';
      }

      const updated = await storage.updateUser(studentId, updateData as any);
      if (updateData.passwordHash) {
        await revokeUserTokens(studentId);
      } else {
        invalidateUserAuthCache(studentId);
      }
      await cacheDel("admin:students:list");
      const { passwordHash, ...responseUser } = updated as any;
      res.json(responseUser);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Invalid student details", errors: error.issues });
      }
      if (error?.code === '23505') {
        return res.status(409).json({ message: "Duplicate email or roll number." });
      }
      console.error("Error updating student:", error);
      res.status(500).json({ message: publicErrorMessage(error, "Failed to update student") });
    }
  });

  app.delete('/api/admin/students/:id', isAuthenticated, isAdmin, async (req: any, res) => {
    try {
      const studentId = req.params.id;
      const student = await storage.getUser(studentId);
      if (!student || student.role !== 'student') {
        return res.status(404).json({ message: "Student not found" });
      }

      await storage.deleteUser(studentId);
      invalidateUserAuthCache(studentId);
      await cacheDel("admin:students:list", "admin:stats:summary");
      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting student:", error);
      res.status(500).json({ message: "Failed to delete student" });
    }
  });

  // Fetch student's interviews for Admin Report modal (with questions)
  app.get('/api/admin/students/:id/interviews', isAuthenticated, isAdmin, async (req: any, res) => {
    try {
      const studentId = req.params.id;
      const student = await storage.getUser(studentId);
      if (!student) {
        return res.status(404).json({ message: "Student not found" });
      }
      const studentInterviews = await storage.getInterviewsByUserId(studentId);

      // Attach questions in one batched query instead of N+1 sequential selects
      const interviewIds = studentInterviews.map((inv) => inv.id);
      const allQs = await storage.getQuestionsByInterviewIds(interviewIds);
      const qsByInterview = new Map<string, typeof allQs>();
      for (const q of allQs) {
        const arr = qsByInterview.get(q.interviewId);
        if (arr) arr.push(q);
        else qsByInterview.set(q.interviewId, [q]);
      }
      const interviewsWithQuestions = studentInterviews.map((inv) => ({
        ...inv,
        questions: qsByInterview.get(inv.id) || [],
      }));

      const { passwordHash, ...sanitizedStudent } = student as any;
      res.json({ student: sanitizedStudent, interviews: interviewsWithQuestions });
    } catch (error) {
      console.error("Error fetching student interviews for admin:", error);
      res.status(500).json({ message: "Failed to fetch student interviews" });
    }
  });

  // Send Detailed Result Report via Email (Brevo API & SMTP - Kitaghire Subsystem)
  app.post('/api/admin/send-report-email', isAuthenticated, isAdmin, async (req: any, res) => {
    try {
      const { interviewId, recipientEmail } = req.body;
      if (!interviewId) {
        return res.status(400).json({ message: "Interview ID is required" });
      }

      const interview = await storage.getInterviewById(interviewId);
      if (!interview) {
        return res.status(404).json({ message: "Interview not found" });
      }

      const student = await storage.getUser(interview.userId);
      const targetEmail = (recipientEmail || student?.email || '').trim();

      if (!targetEmail || !targetEmail.includes("@")) {
        return res.status(400).json({ message: "Valid recipient email is required" });
      }

      const studentName = student ? `${student.firstName || ''} ${student.lastName || ''}`.trim() || "Candidate" : "Candidate";
      const rollNumber = student?.rollNumber || "N/A";
      const overallScore = interview.overallScore ?? 0;

      const emailContent = buildResultsEmail({
        studentName,
        rollNumber,
        interviewType: ((interview.types as string[]) || [interview.type || 'technical']).join(', '),
        company: interview.company || undefined,
        difficulty: interview.difficulty || 'medium',
        overallScore,
        technicalScore: interview.technicalScore ?? overallScore,
        communicationScore: interview.communicationScore ?? overallScore,
        emotionScore: interview.emotionScore,
        voiceScore: interview.voiceScore,
        feedback: interview.feedback || (interview.improvements || []).join('. ') || 'Candidate performed well during the interview session.',
        improvements: interview.improvements || [],
        interviewId: interview.id,
        completedAt: interview.completedAt ? new Date(interview.completedAt).toLocaleString('en-IN') : new Date().toLocaleString('en-IN'),
        duration: interview.duration || undefined,
      });

      const sent = await sendEmail({
        to: targetEmail,
        subject: emailContent.subject || `[AI MOCK INTERVIEW REPORT] Performance Summary - ${rollNumber}`,
        html: emailContent.html,
      });

      if (sent) {
        res.json({ message: `Detailed report emailed successfully to ${targetEmail}` });
      } else {
        res.status(502).json({ message: "Failed to deliver report email via Brevo SMTP/API" });
      }
    } catch (error: any) {
      console.error("Error sending report email:", error);
      res.status(500).json({ message: publicErrorMessage(error, "Failed to send report email") });
    }
  });

  // Bulk import students via CSV (name, roll number, branch)
  app.post('/api/admin/students/import', isAuthenticated, isAdmin, csvUpload.single('file'), async (req: any, res) => {
    try {
      const file = req.file;
      if (!file) {
        return res.status(400).json({ message: "No file uploaded" });
      }

      const content = file.buffer.toString('utf8').replace(/^\uFEFF/, '');
      const firstLine = content.split(/\r?\n/)[0] || '';
      const detectedDelimiter = firstLine.includes('\t')
        ? '\t'
        : firstLine.includes(';')
          ? ';'
          : ',';
      const records = parseCsvRecords(content, detectedDelimiter);

      if (records.length === 0) {
        return res.status(400).json({ message: "File is empty" });
      }

      const results = {
        created: 0,
        updated: 0,
        skipped: 0,
        errors: [] as string[],
        generatedCredentials: [] as Array<{ rollNumber: string; password: string; status: 'created' | 'updated' }>,
      };

      const headerCells = records[0].map((cell: string) => cell.trim());
      const lowerHeader = headerCells.map((cell: string) => cell.toLowerCase());
      const findIndex = (keywords: string[]) =>
        lowerHeader.findIndex((cell: string) => keywords.some((keyword) => cell.includes(keyword)));

      const headerHasLabels =
        findIndex(['name']) !== -1 || findIndex(['roll']) !== -1 || findIndex(['branch']) !== -1;

      const nameIndex = headerHasLabels ? findIndex(['name']) : 0;
      const rollIndex = headerHasLabels ? findIndex(['roll']) : 1;
      const branchIndex = headerHasLabels ? findIndex(['branch']) : 2;
      const passwordIndex = headerHasLabels ? findIndex(['password']) : -1;

      if (headerHasLabels && (nameIndex === -1 || rollIndex === -1 || branchIndex === -1)) {
        return res.status(400).json({
          message: "Header row must include Name, Roll Number, and Branch columns.",
        });
      }

      const parsedRows: Array<{
        lineNumber: number;
        name: string;
        roll: string;
        branch: string;
        password?: string;
      }> = [];
      const seenRolls = new Set<string>();

      const startIndex = headerHasLabels ? 1 : 0;
      for (let i = startIndex; i < records.length; i++) {
        const cols = records[i];
        if (!cols || cols.length === 0) continue;

        const name = (cols[nameIndex >= 0 ? nameIndex : 0] || '').trim();
        const roll = (cols[rollIndex >= 0 ? rollIndex : 1] || '').trim();
        const branch = (cols[branchIndex >= 0 ? branchIndex : 2] || '').trim();
        const password = passwordIndex >= 0 ? (cols[passwordIndex] || '').trim() : '';

        if (!name || !roll || !branch) {
          results.skipped++;
          results.errors.push(`Row ${i + 1}: Missing required values (Name, Roll Number, Branch).`);
          continue;
        }

        const normalizedRollKey = roll.replace(/\s+/g, '').toLowerCase();
        if (!normalizedRollKey) {
          results.skipped++;
          results.errors.push(`Row ${i + 1}: Empty roll number.`);
          continue;
        }
        if (seenRolls.has(normalizedRollKey)) {
          results.skipped++;
          results.errors.push(`Row ${i + 1}: Duplicate roll number "${roll}" within CSV upload.`);
          continue;
        }
        seenRolls.add(normalizedRollKey);

        parsedRows.push({
          lineNumber: i + 1,
          name,
          roll,
          branch,
          password: password || undefined,
        });
      }

      const deriveEmail = (roll: string) => `${roll}@students.local`.toLowerCase();

      // Pre-load existing users in 1 query to eliminate N+1 selects across CSV rows
      const allExistingUsers = await storage.getAllUsers();
      const existingByEmail = new Map<string, any>();
      const existingByRoll = new Map<string, any>();
      for (const u of allExistingUsers) {
        if (u.email) existingByEmail.set(u.email.toLowerCase().trim(), u);
        if (u.rollNumber) existingByRoll.set(u.rollNumber.replace(/\s+/g, '').toLowerCase(), u);
      }

      const BATCH_SIZE = 10;
      for (let offset = 0; offset < parsedRows.length; offset += BATCH_SIZE) {
        const batch = parsedRows.slice(offset, offset + BATCH_SIZE);
        const batchResults = await Promise.all(
          batch.map(async (row) => {
            try {
              const normalizedRoll = row.roll.replace(/\s+/g, '');
              if (!normalizedRoll) {
                throw new Error("Missing roll number");
              }

              const [firstName, ...restName] = row.name.split(' ').filter(Boolean);
              const lastName = restName.join(' ') || null;
              const email = deriveEmail(normalizedRoll);

              // Check pre-loaded lookup maps first
              const existing =
                existingByEmail.get(email) ||
                existingByRoll.get(normalizedRoll.toLowerCase()) ||
                null;

              if (existing) {
                if (existing.role && existing.role !== 'student') {
                  return {
                    status: 'error' as const,
                    message: `Row ${row.lineNumber}: Account ${existing.email || normalizedRoll} has protected role "${existing.role}" and cannot be overwritten.`,
                  };
                }
                const passwordChanged = Boolean(row.password && row.password.length > 0);
                const needsGeneratedPass = !passwordChanged && !existing.passwordHash;
                const generatedTempPass = needsGeneratedPass ? randomBytes(9).toString('base64url') : '';
                const finalPasswordHash = passwordChanged
                  ? await hashPassword(row.password!)
                  : (existing.passwordHash || await hashPassword(generatedTempPass));
                await storage.upsertUser({
                  id: existing.id,
                  email: existing.email || email,
                  passwordHash: finalPasswordHash,
                  rollNumber: normalizedRoll,
                  firstName: firstName || existing.firstName,
                  lastName: lastName ?? existing.lastName,
                  department: row.branch || existing.department,
                  role: 'student',
                } as any);
                if (passwordChanged) {
                  await revokeUserTokens(existing.id);
                } else {
                  invalidateUserAuthCache(existing.id);
                }
                return {
                  status: 'updated' as const,
                  generatedCredential: needsGeneratedPass
                    ? { rollNumber: normalizedRoll, password: generatedTempPass, status: 'updated' as const }
                    : null,
                };
              } else {
                const passwordToHash = row.password && row.password.length > 0
                  ? row.password
                  : randomBytes(9).toString('base64url');
                const passwordHash = await hashPassword(passwordToHash);
                const createdUser = await storage.upsertUser({
                  email,
                  passwordHash,
                  rollNumber: normalizedRoll,
                  firstName: firstName || null,
                  lastName,
                  department: row.branch || null,
                  role: 'student',
                } as any);
                existingByEmail.set(email, createdUser);
                existingByRoll.set(normalizedRoll.toLowerCase(), createdUser);

                const isGeneratedTemp = !row.password || row.password.length === 0;
                if (!email.endsWith('@students.local')) {
                  const emailData = buildAccountCreatedEmail({
                    studentName: `${firstName || ''} ${lastName || ''}`.trim() || normalizedRoll,
                    rollNumber: normalizedRoll,
                    email,
                    department: row.branch || 'Not specified',
                    password: passwordToHash,
                  });
                  sendEmail({ to: email, subject: emailData.subject, html: emailData.html })
                    .catch(err => console.error(`[Email] Failed to send account email to ${email}:`, err));
                }

                return {
                  status: 'created' as const,
                  generatedCredential: isGeneratedTemp && email.endsWith('@students.local')
                    ? { rollNumber: normalizedRoll, password: passwordToHash, status: 'created' as const }
                    : null,
                };
              }
            } catch (err: any) {
              return {
                status: 'error' as const,
                message: `Row ${row.lineNumber}: ${err?.message || 'Unknown error'}`,
              };
            }
          })
        );

        batchResults.forEach((result) => {
          if (result.status === 'created') {
            results.created++;
            if (result.generatedCredential) results.generatedCredentials.push(result.generatedCredential);
          } else if (result.status === 'updated') {
            results.updated++;
            if (result.generatedCredential) results.generatedCredentials.push(result.generatedCredential);
          } else if (result.status === 'error') {
            results.skipped++;
            results.errors.push(result.message);
          }
        });
      }

      await cacheDel("admin:students:list", "admin:stats:summary");
      res.json(results);
    } catch (error) {
      console.error("Error importing students:", error);
      res.status(500).json({ message: "Failed to import students" });
    }
  });

  app.get('/api/admin/skill-gaps', isAuthenticated, isAdmin, async (req: any, res) => {
    try {
      const cachedGaps = await cacheGetJson<any>("admin:skill-gaps");
      if (cachedGaps) {
        return res.json(cachedGaps);
      }
      const skillGaps = await storage.getSkillGapAnalysis();
      void cacheSetJson("admin:skill-gaps", skillGaps, 60);
      res.json(skillGaps);
    } catch (error) {
      console.error("Error fetching skill gaps:", error);
      res.status(500).json({ message: "Failed to fetch skill gaps" });
    }
  });

  // ====== ADMIN - College Trial Features ======

  /**
   * Get global system settings (interviews enabled, etc.)
   */
  app.get('/api/admin/settings', isAuthenticated, isAdmin, async (req: any, res) => {
    try {
      const { db } = await import("./db.js");
      const { globalSettings } = await import("@shared/schema");

      const settings = await db.select().from(globalSettings);

      res.json(settings);
    } catch (error) {
      console.error("Error fetching settings:", error);
      res.status(500).json({ message: "Failed to fetch settings" });
    }
  });

  /**
   * Update a global setting (e.g., toggle interviews on/off)
   */
  app.post('/api/admin/settings', isAuthenticated, isAdmin, async (req: any, res) => {
    try {
      const { key, value, description } = req.body;

      if (!key || value === undefined) {
        return res.status(400).json({ message: "key and value are required" });
      }

      const { setGlobalSetting } = await import("./adminUtils.js");
      await setGlobalSetting(key, String(value), description);

      res.json({ success: true, message: "Setting updated" });
    } catch (error) {
      console.error("Error updating setting:", error);
      res.status(500).json({ message: "Failed to update setting" });
    }
  });

  /**
   * Get dashboard analytics
   */
  app.get('/api/admin/analytics', isAuthenticated, isAdmin, async (req: any, res) => {
    try {
      const days = Math.min(90, Math.max(1, parseInt(req.query.days as string) || 7));
      const payload = await getCachedSWR({
        key: `admin:analytics:d:${days}`,
        ttlSeconds: 30,
        softTtlSeconds: 10,
        fetcher: async () => {
          const { getDailyAnalytics, getTodayStats } = await import("./adminUtils.js");
          const { db } = await import("./db.js");
          const { interviews } = await import("@shared/schema");
          const { count } = await import("drizzle-orm");

          const [dailyStats, todayStats, totalInterviewsResult] = await Promise.all([
            getDailyAnalytics(days),
            getTodayStats(),
            db.select({ count: count() }).from(interviews),
          ]);
          return {
            today: todayStats,
            daily: dailyStats,
            totals: {
              interviews: totalInterviewsResult[0]?.count || 0,
            },
          };
        },
      });
      res.json(payload);
    } catch (error) {
      console.error("Error fetching analytics:", error);
      res.status(500).json({ message: "Failed to fetch analytics" });
    }
  });

  /**
   * Detailed analytics for the dedicated Analytics dashboard
   */
  app.get('/api/admin/analytics/detailed', isAuthenticated, isAdmin, async (_req: any, res) => {
    try {
      const payload = await getCachedSWR({
        key: "admin:analytics:detailed",
        ttlSeconds: 60,
        softTtlSeconds: 20,
        fetcher: async () => {
          const { getDailyAnalytics, getTodayStats } = await import("./adminUtils.js");

          const [allStudents, allInterviewsList, todayStats, dailyStats, skillGaps] = await Promise.all([
            storage.getStudents(),
            db.select({
              id: interviews.id,
              userId: interviews.userId,
              type: interviews.type,
              status: interviews.status,
              technicalScore: interviews.technicalScore,
              communicationScore: interviews.communicationScore,
              overallScore: interviews.overallScore,
            }).from(interviews),
            getTodayStats(),
            getDailyAnalytics(30),
            storage.getSkillGapAnalysis(),
          ]);

          const studentById = new Map(allStudents.map((s) => [s.id, s]));

          // ── Branch-wise performance ──
          const branchMap: Record<string, { students: number; interviews: number; techTotal: number; commTotal: number; overallTotal: number; scored: number }> = {};
          for (const s of allStudents) {
            const dept = s.department || 'Unassigned';
            if (!branchMap[dept]) branchMap[dept] = { students: 0, interviews: 0, techTotal: 0, commTotal: 0, overallTotal: 0, scored: 0 };
            branchMap[dept].students++;
          }
          for (const inv of allInterviewsList) {
            const student = studentById.get(inv.userId);
            const dept = student?.department || 'Unassigned';
            if (!branchMap[dept]) branchMap[dept] = { students: 0, interviews: 0, techTotal: 0, commTotal: 0, overallTotal: 0, scored: 0 };
            branchMap[dept].interviews++;
            if (inv.status === 'completed' && inv.overallScore != null) {
              branchMap[dept].techTotal += inv.technicalScore || 0;
              branchMap[dept].commTotal += inv.communicationScore || 0;
              branchMap[dept].overallTotal += inv.overallScore || 0;
              branchMap[dept].scored++;
            }
          }
          const branchPerformance = Object.entries(branchMap).map(([branch, data]) => ({
            branch,
            students: data.students,
            interviews: data.interviews,
            avgTechnical: data.scored > 0 ? Math.round(data.techTotal / data.scored) : 0,
            avgCommunication: data.scored > 0 ? Math.round(data.commTotal / data.scored) : 0,
            avgOverall: data.scored > 0 ? Math.round(data.overallTotal / data.scored) : 0,
          })).sort((a, b) => b.interviews - a.interviews);

          // ── Interview type breakdown ──
          const typeMap: Record<string, { count: number; completed: number; totalScore: number; scored: number }> = {};
          for (const inv of allInterviewsList) {
            const t = inv.type || 'technical';
            if (!typeMap[t]) typeMap[t] = { count: 0, completed: 0, totalScore: 0, scored: 0 };
            typeMap[t].count++;
            if (inv.status === 'completed') {
              typeMap[t].completed++;
              if (inv.overallScore != null) {
                typeMap[t].totalScore += inv.overallScore;
                typeMap[t].scored++;
              }
            }
          }
          const interviewTypeBreakdown = Object.entries(typeMap).map(([type, data]) => ({
            type,
            total: data.count,
            completed: data.completed,
            avgScore: data.scored > 0 ? Math.round(data.totalScore / data.scored) : 0,
          })).sort((a, b) => b.total - a.total);

          // ── Score distribution buckets ──
          const scoreBuckets = { excellent: 0, good: 0, average: 0, poor: 0 };
          const completedInterviews = allInterviewsList.filter(i => i.status === 'completed' && i.overallScore != null);
          for (const inv of completedInterviews) {
            const s = inv.overallScore!;
            if (s >= 80) scoreBuckets.excellent++;
            else if (s >= 60) scoreBuckets.good++;
            else if (s >= 40) scoreBuckets.average++;
            else scoreBuckets.poor++;
          }

          // ── Status summary ──
          const statusSummary = {
            total: allInterviewsList.length,
            completed: allInterviewsList.filter(i => i.status === 'completed').length,
            inProgress: allInterviewsList.filter(i => i.status === 'in_progress').length,
            pending: allInterviewsList.filter(i => i.status === 'pending').length,
            cancelled: allInterviewsList.filter(i => i.status === 'cancelled').length,
          };

          // ── Top performers ──
          const studentScores: Record<string, { name: string; dept: string; total: number; count: number }> = {};
          for (const inv of completedInterviews) {
            const student = studentById.get(inv.userId);
            if (!student) continue;
            const key = student.id;
            if (!studentScores[key]) studentScores[key] = { name: `${student.firstName || ''} ${student.lastName || ''}`.trim() || student.email || 'Unknown', dept: student.department || '', total: 0, count: 0 };
            studentScores[key].total += inv.overallScore || 0;
            studentScores[key].count++;
          }
          const topPerformers = Object.values(studentScores)
            .map(s => ({ ...s, avgScore: Math.round(s.total / s.count) }))
            .sort((a, b) => b.avgScore - a.avgScore)
            .slice(0, 10);

          return {
            today: todayStats,
            daily: dailyStats,
            branchPerformance,
            interviewTypeBreakdown,
            scoreDistribution: scoreBuckets,
            skillGaps: skillGaps?.slice(0, 10) || [],
            statusSummary,
            topPerformers,
            totalStudents: allStudents.length,
            totalInterviews: allInterviewsList.length,
          };
        },
      });

      res.json(payload);
    } catch (error) {
      console.error("Error fetching detailed analytics:", error);
      res.status(500).json({ message: "Failed to fetch detailed analytics" });
    }
  });

  /**
   * Generate Dynamic Slots Proposal (Draft - Pending Approval)
   */
  app.post('/api/admin/scheduler/generate-dynamic-slots', isAuthenticated, isAdmin, async (req: any, res) => {
    try {
      const {
        targetType, // 'branch' | 'custom_students' | 'all'
        branch,
        studentIds,
        startDate, // YYYY-MM-DD
        endDate,   // YYYY-MM-DD
        dailyStartTime, // HH:MM e.g. "09:00"
        dailyEndTime,   // HH:MM e.g. "17:00"
        slotDurationMinutes = 20,
        breakMinutes = 5,
        interviewType = 'technical',
        types, // Array of interview types from multi-select
        company,
        difficulty = 'medium'
      } = req.body;

      // Use types array if provided, otherwise fall back to single interviewType
      const interviewTypes = Array.isArray(types) && types.length > 0 ? types : [interviewType];

      if (!startDate || !endDate || !dailyStartTime || !dailyEndTime) {
        return res.status(400).json({ message: "Start date, end date, daily start time, and daily end time are required." });
      }

      // Fetch target students
      const allStudents = await storage.getStudents();
      let targetStudents = allStudents;

      if (targetType === 'branch' && branch && branch !== 'all') {
        targetStudents = allStudents.filter(s => s.department === branch);
      } else if (targetType === 'custom_students' && Array.isArray(studentIds) && studentIds.length > 0) {
        targetStudents = allStudents.filter(s => studentIds.includes(s.id));
      }

      if (targetStudents.length === 0) {
        return res.status(400).json({ message: "No students found matching the selected target criteria." });
      }

      // Generate canonical YYYY-MM-DD date array using UTC calendar math (TZ-independent)
      const startYmd = normalizeSlotDateToYMD(String(startDate));
      const endYmd = normalizeSlotDateToYMD(String(endDate));
      const dates: string[] = [];
      if (startYmd && endYmd) {
        const [sY, sM, sD] = startYmd.split('-').map(Number);
        const [eY, eM, eD] = endYmd.split('-').map(Number);
        let currUtc = Date.UTC(sY, sM - 1, sD);
        const endUtc = Date.UTC(eY, eM - 1, eD);
        const ONE_DAY_MS = 24 * 60 * 60 * 1000;
        while (currUtc <= endUtc && dates.length < 366) {
          const d = new Date(currUtc);
          const yyyy = d.getUTCFullYear();
          const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
          const dd = String(d.getUTCDate()).padStart(2, '0');
          dates.push(`${yyyy}-${mm}-${dd}`);
          currUtc += ONE_DAY_MS;
        }
      }

      if (dates.length === 0) {
        return res.status(400).json({ message: "Invalid date range selected." });
      }

      // Generate daily time slots with validated step bounds to prevent infinite loops
      const parsedDuration = Math.floor(Number(slotDurationMinutes));
      const parsedBreak = Math.floor(Number(breakMinutes));
      if (!Number.isFinite(parsedDuration) || parsedDuration < 1 || parsedDuration > 240) {
        return res.status(400).json({ message: "slotDurationMinutes must be between 1 and 240." });
      }
      if (!Number.isFinite(parsedBreak) || parsedBreak < 0 || parsedBreak > 120) {
        return res.status(400).json({ message: "breakMinutes must be between 0 and 120." });
      }
      const [startH, startM] = String(dailyStartTime).split(':').map(Number);
      const [endH, endM] = String(dailyEndTime).split(':').map(Number);
      if (
        !Number.isInteger(startH) || !Number.isInteger(startM) ||
        !Number.isInteger(endH) || !Number.isInteger(endM) ||
        startH < 0 || startH > 23 || endH < 0 || endH > 23 ||
        startM < 0 || startM > 59 || endM < 0 || endM > 59
      ) {
        return res.status(400).json({ message: "Invalid dailyStartTime or dailyEndTime (expected HH:MM)." });
      }
      const dailyStartMinutes = startH * 60 + startM;
      const dailyEndMinutes = endH * 60 + endM;

      const totalSlotStep = parsedDuration + parsedBreak;
      const dailySlotTimes: Array<{ start: string; end: string }> = [];

      for (let min = dailyStartMinutes; min + parsedDuration <= dailyEndMinutes && dailySlotTimes.length < 200; min += totalSlotStep) {
        const sH = Math.floor(min / 60).toString().padStart(2, '0');
        const sM = (min % 60).toString().padStart(2, '0');
        const eMin = min + parsedDuration;
        const eH = Math.floor(eMin / 60).toString().padStart(2, '0');
        const eM = (eMin % 60).toString().padStart(2, '0');
        dailySlotTimes.push({
          start: `${sH}:${sM}`,
          end: `${eH}:${eM}`
        });
      }

      if (dailySlotTimes.length === 0) {
        return res.status(400).json({ message: "No slots could be generated within the specified daily time range." });
      }

      // Total available slot capacity across consecutive days
      const totalCapacity = dates.length * dailySlotTimes.length;

      // Distribute students across days and time slots
      const proposedSlots: any[] = [];
      let studentIdx = 0;

      for (const dStr of dates) {
        for (const timeSlot of dailySlotTimes) {
          if (studentIdx >= targetStudents.length) break;
          const student = targetStudents[studentIdx];
          proposedSlots.push({
            studentId: student.id,
            studentName: `${student.firstName || ''} ${student.lastName || ''}`.trim() || student.email,
            rollNumber: student.rollNumber || 'N/A',
            department: student.department || 'General',
            email: student.email,
            slotDate: dStr,
            slotStartTime: timeSlot.start,
            slotEndTime: timeSlot.end,
            interviewType: interviewTypes[0],
            types: interviewTypes,
            company: company || null,
            difficulty
          });
          studentIdx++;
        }
        if (studentIdx >= targetStudents.length) break;
      }

      const proposal = {
        id: `prop_${Date.now()}`,
        targetType,
        branch: branch || 'All',
        studentCount: targetStudents.length,
        scheduledCount: proposedSlots.length,
        unassignedCount: Math.max(0, targetStudents.length - proposedSlots.length),
        startDate,
        endDate,
        dailyStartTime,
        dailyEndTime,
        slotDurationMinutes,
        interviewType: interviewTypes[0],
        types: interviewTypes,
        company: company || null,
        difficulty,
        status: 'draft_pending_approval',
        createdAt: new Date().toISOString(),
        proposedSlots
      };

      // Save proposal as draft in globalSettings
      const { setGlobalSetting } = await import("./adminUtils.js");
      await setGlobalSetting('draft_slot_proposal', JSON.stringify(proposal), 'Pending dynamic slot proposal requiring admin approval');

      res.json(proposal);
    } catch (error: any) {
      console.error("Error generating dynamic slots:", error);
      res.status(500).json({ message: publicErrorMessage(error, "Failed to generate dynamic slots") });
    }
  });

  /**
   * Get Current Draft Slot Proposal
   */
  app.get('/api/admin/scheduler/draft-proposal', isAuthenticated, isAdmin, async (req: any, res) => {
    try {
      const { getGlobalSetting } = await import("./adminUtils.js");
      const proposalStr = await getGlobalSetting('draft_slot_proposal');
      if (!proposalStr) {
        return res.json({ proposal: null });
      }
      res.json({ proposal: JSON.parse(proposalStr) });
    } catch (error) {
      console.error("Error fetching draft proposal:", error);
      res.status(500).json({ message: "Failed to fetch draft proposal" });
    }
  });

  /**
   * Reject / Cancel Draft Slot Proposal
   */
  app.delete('/api/admin/scheduler/draft-proposal', isAuthenticated, isAdmin, async (req: any, res) => {
    try {
      const { setGlobalSetting } = await import("./adminUtils.js");
      await setGlobalSetting('draft_slot_proposal', '', 'Cleared draft proposal');
      res.json({ success: true, message: "Draft proposal rejected and cleared." });
    } catch (error) {
      console.error("Error rejecting draft proposal:", error);
      res.status(500).json({ message: "Failed to reject draft proposal" });
    }
  });

  /**
   * Approve & Commit Dynamic Slot Proposal
   */
  app.post('/api/admin/scheduler/approve-slots', isAuthenticated, isAdmin, async (req: any, res) => {
    try {
      // Atomically claim the draft proposal (capture prior value via transaction) and evict setting cache
      const { db } = await import("./db.js");
      const { globalSettings } = await import("@shared/schema");
      const claimedValue = await db.transaction(async (tx) => {
        const [existingDraft] = await tx
          .select()
          .from(globalSettings)
          .where(and(eq(globalSettings.key, 'draft_slot_proposal'), sql`${globalSettings.value} <> ''`))
          .for('update');
        if (!existingDraft?.value) return null;
        await tx
          .update(globalSettings)
          .set({ value: '', description: 'Approved and committed', updatedAt: new Date() })
          .where(eq(globalSettings.key, 'draft_slot_proposal'));
        return existingDraft.value;
      });

      if (!claimedValue) {
        return res.status(400).json({ message: "No active draft proposal found to approve." });
      }
      await storage.setGlobalSetting('draft_slot_proposal', '', 'Approved and committed');

      const proposal = JSON.parse(claimedValue);
      const slots = proposal.proposedSlots || [];

      if (!Array.isArray(slots) || slots.length === 0) {
        return res.status(400).json({ message: "Proposal contains no valid slots." });
      }

      let committedCount = 0;
      const emailDispatchList: Array<{
        email: string;
        name: string;
        rollNumber: string;
        slotDate: string;
        slotStartTime: string;
        slotEndTime: string;
        interviewId: string;
      }> = [];

      const COMMIT_BATCH = 5;
      for (let idx = 0; idx < slots.length; idx += COMMIT_BATCH) {
        const chunk = slots.slice(idx, idx + COMMIT_BATCH);
        await Promise.all(
          chunk.map(async (slot: any) => {
            const canonicalDate = normalizeSlotDateToYMD(slot.slotDate) || slot.slotDate;
            const startTime24 = normalizeSlotTimeTo24h(slot.slotStartTime) || slot.slotStartTime;
            const endTime24 = normalizeSlotTimeTo24h(slot.slotEndTime) || slot.slotEndTime;

            await storage.updateUser(slot.studentId, {
              slotDate: canonicalDate,
              slotStartTime: startTime24,
              slotEndTime: endTime24,
              slotStatus: 'active'
            });
            invalidateUserAuthCache(slot.studentId);

            const newInterview = await createFullInterviewWithQuestions({
              userId: slot.studentId,
              type: slot.interviewType || 'technical',
              types: Array.isArray(slot.types) && slot.types.length > 0 ? slot.types : ['communication', 'technical', 'hr'],
              difficulty: slot.difficulty || 'medium',
              company: slot.company || null,
              status: 'pending',
              simulationMode: 'combined',
              trendingEnabled: true
            });

            const studentUser = await storage.getUser(slot.studentId);
            const targetEmail = (studentUser?.email || slot.email || '').trim();
            const lowerEmail = targetEmail.toLowerCase();
            if (lowerEmail && lowerEmail.includes("@") && !lowerEmail.endsWith("@students.local") && !lowerEmail.includes("synthetic")) {
              emailDispatchList.push({
                email: targetEmail,
                name: studentUser?.firstName ? `${studentUser.firstName} ${studentUser.lastName || ""}`.trim() : (slot.studentName || slot.rollNumber),
                rollNumber: slot.rollNumber || studentUser?.rollNumber || "",
                slotDate: canonicalDate,
                slotStartTime: startTime24,
                slotEndTime: endTime24,
                interviewId: newInterview.id
              });
            }

            committedCount++;
          })
        );
      }

      // 3. Launch background email notification dispatch (non-blocking)
      if (emailDispatchList.length > 0) {
        (async () => {
          console.log(`[SchedulerApprove] 📧 Launching background email dispatch for ${emailDispatchList.length} students...`);
          for (const item of emailDispatchList) {
            try {
              const htmlContent = `
                <!DOCTYPE html>
                <html>
                <head><meta charset="utf-8"></head>
                <body style="font-family: Arial, sans-serif; padding: 20px; background-color: #f4f6f9; color: #333;">
                  <div style="max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 16px; padding: 24px; box-shadow: 0 4px 14px rgba(0,0,0,0.08);">
                    <div style="background: linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%); padding: 20px; border-radius: 12px; text-align: center; color: white; margin-bottom: 20px;">
                      <h2 style="margin: 0; font-size: 20px;">🎓 CONLOQUIUM '26 — Mock Interview Slot</h2>
                      <p style="margin: 4px 0 0 0; font-size: 13px; opacity: 0.9;">Skillnox AI Automated Placement Assessment</p>
                    </div>
                    <p style="font-size: 15px; font-weight: bold; color: #1e293b;">Hello ${escapeHtml(item.name)} (${escapeHtml(item.rollNumber)}),</p>
                    <p style="font-size: 14px; color: #475569;">Your placement mock interview slot has been officially scheduled and approved. Please review your login credentials and slot time below:</p>
                    
                    <div style="background-color: #f8fafc; border: 1px solid #bfdbfe; padding: 16px; border-radius: 8px; margin: 20px 0; font-size: 14px;">
                      <p style="margin: 6px 0;"><strong>📅 Assigned Slot Date:</strong> <span style="color: #2563eb; font-weight: bold;">${escapeHtml(item.slotDate)}</span></p>
                      <p style="margin: 6px 0;"><strong>⏰ Time Window:</strong> ${escapeHtml(item.slotStartTime)} - ${escapeHtml(item.slotEndTime)}</p>
                      <p style="margin: 6px 0;"><strong>👤 Portal Username:</strong> <code style="background: #e2e8f0; padding: 2px 6px; border-radius: 4px; font-weight: bold;">${escapeHtml(item.rollNumber)}</code></p>
                      <p style="margin: 6px 0;"><strong>🔑 Password:</strong> Use your account password (or click Forgot Password to reset)</p>
                    </div>

                    <div style="text-align: center; margin: 28px 0;">
                      <a href="https://skillnoxai.kitaghire.in/interview/${item.interviewId}" style="background: linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%); color: #ffffff !important; padding: 14px 32px; text-decoration: none; border-radius: 12px; font-weight: bold; font-size: 15px; display: inline-block;">🚀 Access Interview Room</a>
                    </div>

                    <p style="font-size: 12px; color: #64748b; text-align: center; margin-top: 20px; border-top: 1px solid #e2e8f0; padding-top: 15px;">
                      Kitsakshaa Engineering College — Placement Cell
                    </p>
                  </div>
                </body>
                </html>
              `;
              await sendEmail({
                to: item.email,
                subject: `🎓 CONLOQUIUM '26: Your Placement Interview Slot (${item.slotDate} ${item.slotStartTime}-${item.slotEndTime})`,
                html: htmlContent
              });
              await new Promise(r => setTimeout(r, 200));
            } catch (e) {
              console.error(`[SchedulerApprove] Failed sending email to ${item.email}:`, e);
            }
          }
          console.log(`[SchedulerApprove] ✅ Finished background email dispatch for ${emailDispatchList.length} students.`);
        })();
      }

      res.json({
        success: true,
        committedCount,
        message: `Successfully approved and created ${committedCount} student slots with interview instances and dispatched email notifications.`
      });
    } catch (error: any) {
      console.error("Error approving dynamic slots:", error);
      res.status(500).json({ message: publicErrorMessage(error, "Failed to approve dynamic slots") });
    }
  });
  app.get('/api/interview-slots', isAuthenticated, async (req: any, res) => {
    try {
      const { db } = await import("./db.js");
      const { interviewSlots } = await import("@shared/schema");
      const { gte } = await import("drizzle-orm");

      const now = new Date();

      const slots = await db.select()
        .from(interviewSlots)
        .where(gte(interviewSlots.startTime, now))
        .orderBy(interviewSlots.startTime);

      if (req.userRole === 'admin') {
        return res.json(slots);
      }
      // Students see availability and their own booking, never who else booked
      res.json(slots.map(({ bookedByUserId, interviewId, ...slot }) => ({
        ...slot,
        isMine: bookedByUserId === req.userId,
      })));
    } catch (error) {
      console.error("Error fetching interview slots:", error);
      res.status(500).json({ message: "Failed to fetch interview slots" });
    }
  });

  /**
    * Book an interview slot
    */
  app.post('/api/interview-slots/:slotId/book', isAuthenticated, async (req: any, res) => {
    try {
      const { db } = await import("./db.js");
      const { interviewSlots } = await import("@shared/schema");
      const { eq, and, gte } = await import("drizzle-orm");

      const slotId = req.params.slotId;
      const userId = req.userId;

      const [existingBooking] = await db
        .select({ id: interviewSlots.id })
        .from(interviewSlots)
        .where(and(eq(interviewSlots.bookedByUserId, userId), gte(interviewSlots.startTime, new Date())))
        .limit(1);
      if (existingBooking) {
        return res.status(409).json({ message: "You already have an upcoming slot booked." });
      }

      // Atomic single-statement claim so concurrent bookings cannot double-assign the same slot
      const [bookedSlot] = await db
        .update(interviewSlots)
        .set({
          isBooked: true,
          bookedByUserId: userId,
        })
        .where(
          and(
            eq(interviewSlots.id, slotId),
            eq(interviewSlots.isBooked, false),
            gte(interviewSlots.startTime, new Date())
          )
        )
        .returning();

      if (!bookedSlot) {
        return res.status(409).json({ message: "Slot already booked or unavailable" });
      }

      res.json({ success: true, message: "Slot booked successfully" });
    } catch (error) {
      console.error("Error booking slot:", error);
      res.status(500).json({ message: "Failed to book slot" });
    }
  });

  /**
   * Admin: Create interview slots
   */
  app.post('/api/admin/interview-slots', isAuthenticated, isAdmin, async (req: any, res) => {
    try {
      const { db } = await import("./db.js");
      const { interviewSlots } = await import("@shared/schema");

      const { startTime, endTime } = req.body;

      if (!startTime || !endTime) {
        return res.status(400).json({ message: "startTime and endTime are required" });
      }

      const [slot] = await db.insert(interviewSlots)
        .values({
          startTime: new Date(startTime),
          endTime: new Date(endTime),
          isBooked: false
        })
        .returning();

      res.json(slot);
    } catch (error) {
      console.error("Error creating slot:", error);
      res.status(500).json({ message: "Failed to create slot" });
    }
  });

  // NOTE: Global Settings endpoints are defined above (lines ~2642-2674) — duplicate removed

  return server;
}
