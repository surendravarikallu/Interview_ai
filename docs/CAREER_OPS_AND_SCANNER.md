# Career-Ops Job Intelligence & Admin Scanner Guide

## Overview

Skillnox AI embeds and extends the open-source Career-Ops engine ([`services/career-ops/`](file:///c:/Users/Admin/Documents/skillnox_ai/services/career-ops), synced to upstream [`career-ops-hq/career-ops`](https://github.com/career-ops-hq/career-ops) commit `9ad70a476`) inside a multi-tenant campus placement & India job discovery service ([`server/careerOpsService.ts`](file:///c:/Users/Admin/Documents/skillnox_ai/server/careerOpsService.ts) & [`server/careerOpsModules.ts`](file:///c:/Users/Admin/Documents/skillnox_ai/server/careerOpsModules.ts)).

---

## Curated India-Only Target Scope (67 Enterprise & Startup Boards)

To guarantee high-signal campus and early-career opportunities without unrelated foreign small-company noise:
- **Global public ATS directory crawling (`scan-ats-full.mjs`) is disabled.**
- **Third-party scrapers `internshala.mjs` and `instahyre.mjs` are removed.**
- All scanning targets **67 curated boards** across four India-focused tiers:
  1. **Indian IT Giants & Global Delivery Hubs:** Deloitte India (`southasiacareers.deloitte.com`), Wipro, HCLTech, Capgemini + Capgemini Financial Services, Genpact, Accenture + Accenture India, Cognizant, Tech Mahindra, Tata Consulting Engineers, Tata Electronics, Tata Power.
  2. **Banking & Financial Services:** Goldman Sachs (`higher.gs.com`), JPMorgan Chase (`oraclecloud`), DBS Bank, Citi, Barclays, Standard Chartered, Wells Fargo, Morgan Stanley, BNY Mellon, Visa, Mastercard, PayPal.
  3. **Top Global Tech MNCs (India Centers):** Google India (`feed.xml`), Microsoft AI, NVIDIA (Workday with multi-location India resolution), Amazon India (`IND`), IBM India, Oracle, Adobe, Cisco, Salesforce, Intel, Broadcom, ServiceNow, Zscaler, Stripe, Databricks, Cloudflare, MongoDB, GitLab, Elastic, Intuit, Bosch, Twilio.
  4. **Wellfound India Startups & Indian Unicorns:** `wellfound:india-startups` (`software-engineer`, `full-stack-engineer`, `backend-engineer`, `data-scientist` across `india`, `bangalore`, `hyderabad`, `pune`, `mumbai`, `remote: false`) plus direct ATS boards for Razorpay, Groww, CRED, Meesho, Paytm, Paytm Payments, Zomato, Freshworks, BrowserStack, Atlan, Druva, Zenoti, HighRadius, HackerRank, Sprinto, Mindtickle, Cars24, Shipsy, and Innovaccer Analytics.

---

## Cloud LLM Model Config Wiring (`OpenAI-Compatible Bridge`)

Career-Ops scripts and in-process evaluators do not require separate third-party API keys on student workspaces. Instead, [`server/careerOpsService.ts`](file:///c:/Users/Admin/Documents/skillnox_ai/server/careerOpsService.ts) wires Career-Ops directly into Skillnox AI's dual FastAPI Cloud pool:

1. **Subprocess CLI Environment (`buildCareerOpsEnv`):**
   - Sets `OPENAI_BASE_URL` -> `http://127.0.0.1:8060/v1`
   - Sets `OPENAI_API_KEY` -> `process.env.AI_SERVICE_API_KEY`
   - Sets `OPENAI_MODEL` -> `process.env.GROQ_LLM_MODEL` (`openai/gpt-oss-20b`)
   - Configures headless Chrome via `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` (`PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`) for 1-page / 2-page PDF CV rendering (`generate-pdf.mjs`).
2. **In-Process Evaluation Bridge (`callCloudLlmBridge`):**
   - Calls `POST /v1/chat/completions` on FastAPI, which routes through Groq Cloud (`openai/gpt-oss-20b`) with automatic failover to NVIDIA NIM (`nvidia/nemotron-3.5-bolt-e4b`) and shared Redis `429` key cooldown tracking.

---

## Student & Admin Workflows

### Student Portal (`/career-ops` — [`career-ops.tsx`](file:///c:/Users/Admin/Documents/skillnox_ai/client/src/pages/career-ops.tsx))
1. **Instant Cached India Job Feed (`GET /api/career-ops/scanned-jobs`):** Served from Redis SWR snapshot (`catalog:snapshot:v{ver}`) filtered by `evaluateIndiaJobEligibility`, experience band, role archetype, and deterministic resume skill pre-match.
2. **A–F Job Evaluation & 1-Page Tailored PDF CV (`POST /api/career-ops/scanned-jobs/:jobId/match`):** Hydrates JD on demand, computes structured fit report & ATS keyword deltas, renders tailored PDF CV via headless Chrome (`MAX_BROWSER_CONCURRENCY=1` per worker), and tracks progress in Redis (`careerops:job:{jobId}`).

### Admin Command Center (`/admin` & `/admin/career-ops` — [`AdminJobScanButton.tsx`](file:///c:/Users/Admin/Documents/skillnox_ai/client/src/components/AdminJobScanButton.tsx))
- **`quick_refresh`:** 35-board fast API delta sync + `scan.mjs --since 3`.
- **`discover_new`:** 67-board India enterprise + Wellfound delta sync (concurrency 5) + `scan.mjs` fast-board pass.
- **`full_deep`:** Deepened enterprise pagination (`max_pages: 4–8`, `160` roles/board cap) + `scan.mjs --since 14 --verify` liveness validation.
- Syncs and validates [`services/career-ops/portals.yml`](file:///c:/Users/Admin/Documents/skillnox_ai/services/career-ops/portals.yml) (`node services/career-ops/validate-portals.mjs` -> `0 errors, 0 warnings`) with strict `location_filter.allow` (India cities), `location_filter.block` (US/EU/UK/CA/SG/AU), and `workplace_policy` (`IN`).
