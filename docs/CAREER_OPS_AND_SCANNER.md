# Career-Ops Job Intelligence & Admin Scanner Guide

## Overview

Skillnox AI integrates the upstream Career-Ops Node CLI toolkit ([services/career-ops/](file:///C:/Users/Admin/Documents/skillnox_ai/services/career-ops)) into a multi-tenant campus placement & job discovery platform ([server/careerOpsService.ts](file:///C:/Users/Admin/Documents/skillnox_ai/server/careerOpsService.ts)).

---

## Key Student Workflows (`/career-ops` — [career-ops.tsx](file:///C:/Users/Admin/Documents/skillnox_ai/client/src/pages/career-ops.tsx))

1. **India-First Cached Job Feed (`GET /api/career-ops/scanned-jobs`):**
   - Filters `scanned_jobs` through `evaluateIndiaJobEligibility` (`providers/_country.mjs`), experience-band matching (`intern`, `fresher_entry`, `mid`, `senior`), archetype filtering, and student resume skills pre-scoring.
   - Displays direct **Apply** links (`canonicalUrl`) alongside one-click **Match & Tailor CV**.
2. **Async Evaluation & Chrome Headless PDF CV Tailoring:**
   - `POST /api/career-ops/scanned-jobs/:jobId/match` hydrates the JD if missing, matches against the student's resume via Python AI, and optionally executes `generate-pdf.mjs` (`MAX_BROWSER_CONCURRENCY = 1` per Node worker) to export a tailored 1-page or 2-page PDF CV.
   - Live stage updates write to Redis (`careerops:job:{jobId}`) and poll cleanly (`3000ms`, paused on background tabs) via `GET /api/career-ops/jobs/:jobId`.

---

## Dedicated Admin Dashboard Job Scanner (`Scan & Refresh Jobs`)

Admins can search newly posted jobs and refresh existing boards directly from **either**:
- **Main Admin Dashboard (`/admin`):** [admin.tsx](file:///C:/Users/Admin/Documents/skillnox_ai/client/src/pages/admin.tsx) header action bar
- **Admin Career-Ops Command Center (`/admin/career-ops`):** [admin-career-ops.tsx](file:///C:/Users/Admin/Documents/skillnox_ai/client/src/pages/admin-career-ops.tsx) header (with live Redis telemetry badge)

Implemented via shared component [AdminJobScanButton.tsx](file:///C:/Users/Admin/Documents/skillnox_ai/client/src/components/AdminJobScanButton.tsx):

### Scan Modes (`POST /api/admin/career-ops/scan-jobs`)
1. **`quick_refresh` (Quick Board Refresh):** Runs curated ATS API delta sync (`runCampusJobScanCycle`, up to 30 boards) + `scan.mjs --json --since 2 --quiet`.
2. **`discover_new` (Default — Search New Posted Last 3d):** Runs curated ATS sync (up to 50 boards) + `scan.mjs --json --since 3 --quiet` + `scan-ats-full.mjs --since 3 --limit 120` to surface newly posted roles from public ATS directories.
3. **`full_deep` (Deep Discovery + Liveness Verify):** Runs `--since 7 --verify` on `scan.mjs` + `--limit 250` on `scan-ats-full.mjs` with portal liveness verification.

### Execution & Accuracy Pipeline (`startUnifiedAdminJobScan`)
1. Acquires distributed Redis lock `lock:admin-job-scan` (`300s` TTL with `30s` heartbeat extension) so parallel admin clicks attach to the same active scan (`alreadyRunning: true`).
2. Syncs `tracked_companies`, `title_filter`, `location_filter`, and `workplace_policy: { country: IN }` dynamically into `uploads/career-ops-workspaces/_admin-cli-scanner/portals.yml`.
3. Streams live stage telemetry (`queued` -> `curated_boards` -> `scan_cli` -> `discover_ats` -> `ingesting` -> `warming_cache` -> `completed`) to Redis `careerops:scan:{scanId}` (`GET /api/admin/career-ops/scan-jobs/status`).
4. Applies `evaluateIndiaJobEligibility`, `isCampusRelevantTechOrProductRole`, safe `Math.round()` integer bounds on `minYearsRequired`/`maxYearsRequired`, and `25`-row batched upserts into `scanned_jobs`.
5. Pre-warms `catalog:snapshot:v{ver}` and `getScannedJobsStats()` in Redis and broadcasts `cache:catalog:evict` across all 4 Node cluster workers.
