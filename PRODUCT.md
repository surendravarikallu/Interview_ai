# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Primary Users — B.Tech & Engineering Students:** Preparing for technical, coding, HR/behavioral, and company-specific campus placement drives. Using the app across laptop/desktop study sessions and live audio/video/IDE interview simulations.
- **Secondary Users — Training & Placement (T&P) Officers / Admins:** Managing student readiness cohorts, scheduling campus mock interviews, assigning drive tracks, analyzing placement analytics, and verifying AI evaluation throughput.

## Product Purpose

Skillnox AI is a unified Campus Placement Preparation & Career Operations platform that guides engineering students from base resume upload -> ATS & JD gap diagnostics -> 1-page Career-Ops CV tailoring -> live voice/coding/behavioral mock interviews -> actionable rubric reports and T&P placement readiness tracking.

## Positioning

- **Zero-Fabrication Evidence Loop:** Career-Ops evaluations and tailored Jake-style 1-page ATS PDFs are strictly grounded in the student's verified CV facts (`verify-cv-facts.mjs` + Career-Ops 5-dimension rubric) — never inventing metrics, companies, or skills.
- **Integrated Execution Engine:** Bridges JD evaluation and Block H draft application answers directly into Skillnox's live Socratic Voice + Monaco Coding + Proctoring interview room for targeted role rehearsal.

## Operating Context

- Students run asynchronous JD evaluations (via URL or pasted JD), inspect gap coverage and Block H draft answers, download clean employer-named 1-page ATS PDFs (`First-Last-Role-CV.pdf`), and launch role-seeded mock interviews.
- Live interview sessions require continuous microphone/VAD turn-taking, optional Monaco IDE execution, webcam/gaze proctoring checks, and real-time transcript streaming.
- T&P admins monitor cohort scores, schedule drives, assign company interviews, and track LLM/STT health (`/ai-status`).

## Capabilities and Constraints

- **Confirmed Capabilities:** React + Vite + Tailwind CSS (`client/src`), Express API (`server/routes.ts`), PostgreSQL/Drizzle persistence, Python FastAPI AI microservice (`port 8060`), Career-Ops CLI toolchain (`career-ops`), PM2 production cluster (`port 5070`).
- **Confirmed Constraint:** Automated portal job-feed discovery (`scan.mjs` external portal scraping) is intentionally excluded until approved by the Training & Placement Officer.
- **Inferred Accessibility & Readability Floor:** WCAG AA contrast (>= 4.5:1 body, >= 3:1 large text), keyboard-accessible controls, visible focus states, and `tabular-nums` alignment across telemetry and scoreboards.

## Brand Commitments

- Name: **Skillnox AI** ("Campus Placement OS").
- Authoritative, focused, placement-grade voice: precise technical telemetry without decorative fluff or fabricated urgency.

## Evidence on Hand

- 20 implemented route views (`client/src/App.tsx`), active Career-Ops pipeline (`server/careerOpsService.ts`), live voice/coding room (`client/src/pages/interview-room.tsx`), and working admin analytics endpoints.
- All UI metrics, scores, transcripts, and interview counts render live backend data only (no fabricated testimonials or customer claims).

## Product Principles

1. **Precision Over Ornament:** Every badge, score readout, and status pill reflects computed backend or evaluation telemetry — never decorative filler.
2. **Operate vs. Persuade Clarity:** Marketing surfaces (`/landing`, `/login`) establish authority and product clarity; authenticated workspaces strip visual chrome in favor of clarity, density, and fast task completion.
3. **Preserve Session Continuity:** UI upgrades across live interviews, audio VAD controls, and Career-Ops async pipelines must never interrupt active media streams or state machines.
4. **Honest Progression:** Score gains, keyword matches, and remaining gaps present verified before/after deltas cleanly without hiding gaps.
