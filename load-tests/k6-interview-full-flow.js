import http from "k6/http";
import { check, sleep } from "k6";
import exec from "k6/execution";
import { Counter, Rate, Trend } from "k6/metrics";

// ─── Custom Telemetry Metrics ────────────────────────────────────────────────
const loginLatency = new Trend("login_latency_ms", true);
const startLatency = new Trend("start_interview_latency_ms", true);
const ackLatency = new Trend("ack_latency_ms", true);
const scorecardWaitLatency = new Trend("e2e_time_to_scorecard_ms", true);
const fullFlowDuration = new Trend("full_interview_flow_ms", true);

const http429Total = new Counter("http_429_total");
const http429Rate = new Rate("http_429_rate");
const flowErrorRate = new Rate("flow_error_rate");
const answersSubmitted = new Counter("answers_submitted_total");
const scorecardsReceived = new Counter("scorecards_received_total");
const completePollRetries = new Counter("scorecard_poll_retries_total");

// ─── Parameterized Load Profiles ─────────────────────────────────────────────
const BASE_URL = __ENV.BASE_URL || "http://127.0.0.1:5071";
const PROFILE = (__ENV.PROFILE || "mock_30m").toLowerCase();
const USER_POOL_SIZE = parseInt(__ENV.USER_POOL_SIZE || "2500", 10);
const PASSWORD = __ENV.LOADTEST_PASSWORD || "LoadTest123!";
const QUESTIONS_PER_SESSION = parseInt(__ENV.QUESTIONS_PER_SESSION || "4", 10);
const THINK_MIN_SEC = parseFloat(__ENV.THINK_MIN_SEC || (PROFILE === "smoke" ? "2" : "20"));
const THINK_MAX_SEC = parseFloat(__ENV.THINK_MAX_SEC || (PROFILE === "smoke" ? "4" : "40"));

const PROFILES = {
  // Fast 1-minute functional verification before long runs
  smoke: {
    executor: "ramping-vus",
    startVUs: 1,
    stages: [
      { duration: "15s", target: 5 },
      { duration: "35s", target: 5 },
      { duration: "10s", target: 0 },
    ],
    gracefulRampDown: "15s",
    gracefulStop: "20s",
  },
  // Approved 30-Minute Multi-Tier Stress & Peak Soak Profile (50 -> 300 -> 700 -> 1,000 VUs)
  mock_30m: {
    executor: "ramping-vus",
    startVUs: 5,
    stages: [
      { duration: "1m", target: 50 },       // Ramp to daily load (50 VUs)
      { duration: "4m", target: 50 },       // Hold 50 VUs
      { duration: "1m30s", target: 300 },   // Ramp to placement-drive peak (300 VUs)
      { duration: "5m", target: 300 },      // Hold 300 VUs
      { duration: "1m30s", target: 700 },   // Ramp to high-concurrency tier (700 VUs)
      { duration: "5m", target: 700 },      // Hold 700 VUs
      { duration: "1m30s", target: 1000 },  // Ramp to 1,000+ VU stress ceiling
      { duration: "9m", target: 1000 },     // Peak soak at 1,000 concurrent VUs
      { duration: "1m30s", target: 0 },     // Graceful drain
    ],
    gracefulRampDown: "30s",
    gracefulStop: "45s",
  },
  // Full 50-Minute Test: 45m active ramp & peak soak (up to 1,000 VUs) + 5m clean self-drain (zero force stops)
  mock_50m: {
    executor: "ramping-vus",
    startVUs: 5,
    stages: [
      { duration: "1m30s", target: 50 },    // Ramp to daily load (50 VUs)
      { duration: "5m30s", target: 50 },    // Hold 50 VUs (7m)
      { duration: "2m", target: 300 },      // Ramp to placement-drive peak (300 VUs)
      { duration: "8m", target: 300 },      // Hold 300 VUs (17m)
      { duration: "2m", target: 700 },      // Ramp to high-concurrency tier (700 VUs)
      { duration: "8m", target: 700 },      // Hold 700 VUs (27m)
      { duration: "2m", target: 1000 },     // Ramp to 1,000 VU stress ceiling (29m)
      { duration: "16m", target: 1000 },    // Sustained 16m soak at 1,000 VUs until 45m00s
      { duration: "1s", target: 0 },        // Stop spawning new iterations at 45m00s; 5m self-drain follows
    ],
    gracefulRampDown: "5m0s",
    gracefulStop: "5m0s",
  },
  // Live Groq + NVIDIA NIM Cloud Validation at Small VU Count (quota-safe)
  real_cloud_small: {
    executor: "ramping-vus",
    startVUs: 1,
    stages: [
      { duration: "20s", target: 8 },
      { duration: "2m20s", target: 8 },
      { duration: "20s", target: 0 },
    ],
    gracefulRampDown: "20s",
    gracefulStop: "35s",
  },
  // Optional offline multi-hour lab soak (10-15m per level + 30m soak)
  extended_soak: {
    executor: "ramping-vus",
    startVUs: 10,
    stages: [
      { duration: "2m", target: 50 },
      { duration: "12m", target: 50 },
      { duration: "2m", target: 300 },
      { duration: "12m", target: 300 },
      { duration: "2m", target: 700 },
      { duration: "12m", target: 700 },
      { duration: "2m", target: 1000 },
      { duration: "30m", target: 1000 },
      { duration: "2m", target: 0 },
    ],
    gracefulRampDown: "45s",
    gracefulStop: "60s",
  },
};

export const options = {
  scenarios: {
    interview_flow: PROFILES[PROFILE] || PROFILES.mock_30m,
  },
  summaryTrendStats: ["min", "avg", "med", "p(90)", "p(95)", "p(99)", "max"],
  thresholds:
    PROFILE === "mock_50m"
      ? {
          ack_latency_ms: ["p(99)<1000"],
          login_latency_ms: ["p(99)<1000"],
          start_interview_latency_ms: ["p(99)<1000"],
          e2e_time_to_scorecard_ms: ["p(99)<1000"],
          flow_error_rate: ["rate==0"],
        }
      : {
          ack_latency_ms: ["p(95)<3000"],
          flow_error_rate: ["rate<0.10"],
        },
};

const SAMPLE_ANSWERS = [
  "In PostgreSQL, Multi-Version Concurrency Control isolates concurrent transactions using tuple xmin and xmax snapshots so readers never block writers while indexes accelerate predicate lookups in O(log n) time.",
  "To prevent Redis cache stampedes during hot key expiration, I combine stale-while-revalidate soft TTLs with a distributed single-flight mutex lock so one worker refreshes PostgreSQL while peers serve warm data.",
  "For a fault-tolerant job queue, I use priority ordering, bounded worker concurrency, exponential retry backoff on transient 429 or 503 errors, and an idempotent database claim guard.",
  "In a production team project, I diagnosed p95 latency spikes caused by synchronous PDF parsing on the Node event loop, moved parsing into worker_threads, and reduced tail response times under concurrent uploads.",
  "Storing JWT session tokens inside httpOnly, SameSite, Secure cookies blocks JavaScript access during XSS attacks, whereas localStorage tokens are immediately exfiltrated by any injected script.",
];

function recordStatusTelemetry(res) {
  const is429 = res.status === 429;
  http429Rate.add(is429);
  if (is429) {
    http429Total.add(1);
  }
}

function randomThinkSeconds() {
  return THINK_MIN_SEC + Math.random() * Math.max(0.1, THINK_MAX_SEC - THINK_MIN_SEC);
}

export default function () {
  const vuId = exec.vu.idInTest;
  const iter = exec.vu.iterationInScenario;
  // Rotate across the 2,500-student pool per (VU, iteration) so each session uses a distinct student account
  const accountIdx = ((vuId - 1 + iter * 1009) % USER_POOL_SIZE) + 1;
  const email = `lt${String(accountIdx).padStart(4, "0")}@loadtest.skillnox.local`;

  const jar = http.cookieJar();
  jar.clear(BASE_URL);
  const headers = { "Content-Type": "application/json" };
  const flowStartMs = Date.now();

  // 1. Login
  const tLogin0 = Date.now();
  const loginRes = http.post(
    `${BASE_URL}/api/auth/login`,
    JSON.stringify({ identifier: email, password: PASSWORD }),
    { headers, tags: { step: "1_login" } }
  );
  loginLatency.add(Date.now() - tLogin0);
  recordStatusTelemetry(loginRes);

  const loginOk = check(loginRes, {
    "login HTTP 200": (r) => r.status === 200,
  });
  if (!loginOk) {
    flowErrorRate.add(true);
    sleep(3 + Math.random() * 5);
    return;
  }

  // 2. Create Interview
  const createRes = http.post(
    `${BASE_URL}/api/interviews`,
    JSON.stringify({
      types: ["technical", "hr"],
      difficulty: "medium",
      simulationMode: "combined",
      trendingEnabled: false,
    }),
    { headers, tags: { step: "2_create_interview" } }
  );
  recordStatusTelemetry(createRes);

  let interviewId = null;
  try {
    interviewId = createRes.json("id");
  } catch (_) {}

  if (!check(createRes, { "create interview 200 & id": (r) => r.status === 200 && Boolean(interviewId) })) {
    flowErrorRate.add(true);
    sleep(3 + Math.random() * 5);
    return;
  }

  // 3. Start Interview + Fetch Questions
  const tStart0 = Date.now();
  const startRes = http.post(`${BASE_URL}/api/interviews/${interviewId}/start`, JSON.stringify({}), {
    headers,
    tags: { step: "3_start_interview" },
  });
  const qRes = http.get(`${BASE_URL}/api/interviews/${interviewId}/questions`, {
    headers,
    tags: { step: "3b_fetch_questions" },
  });
  startLatency.add(Date.now() - tStart0);
  recordStatusTelemetry(startRes);
  recordStatusTelemetry(qRes);

  let questions = [];
  try {
    questions = qRes.json();
  } catch (_) {}

  if (
    !check(qRes, {
      "start & questions ready": () =>
        startRes.status === 200 && qRes.status === 200 && Array.isArray(questions) && questions.length > 0,
    })
  ) {
    flowErrorRate.add(true);
    sleep(3 + Math.random() * 5);
    return;
  }

  // 4. Submit Answers with Realistic Think Time (20-40s per turn)
  const turnsToAnswer = Math.min(QUESTIONS_PER_SESSION, questions.length);
  for (let i = 0; i < turnsToAnswer; i++) {
    sleep(randomThinkSeconds());

    const q = questions[i];
    const answerText = `${SAMPLE_ANSWERS[i % SAMPLE_ANSWERS.length]} (Session ${interviewId.slice(0, 8)} turn ${i + 1})`;
    const tAck0 = Date.now();
    const ansRes = http.post(
      `${BASE_URL}/api/interviews/${interviewId}/answer`,
      JSON.stringify({ questionId: q.id, answer: answerText }),
      { headers, tags: { step: "4_submit_answer" } }
    );
    ackLatency.add(Date.now() - tAck0);
    recordStatusTelemetry(ansRes);

    const ansOk = check(ansRes, {
      "answer ack 200": (r) => r.status === 200,
    });
    if (ansOk) {
      answersSubmitted.add(1);
    } else {
      console.error(`[VU ${vuId} iter ${iter} turn ${i}] Answer failed: HTTP ${ansRes.status} body=${String(ansRes.body).slice(0, 200)}`);
      flowErrorRate.add(true);
      sleep(3 + Math.random() * 5); // client-side backoff so failures do not amplify into a retry storm
      return;
    }
  }

  // 5. Complete Interview & Receive Scorecard (poll cleanly while EvaluationQueue finishes)
  const tScore0 = Date.now();
  let scorecardOk = false;
  for (let attempt = 0; attempt < 25; attempt++) {
    const compRes = http.post(`${BASE_URL}/api/interviews/${interviewId}/complete`, JSON.stringify({}), {
      headers,
      tags: { step: "5_complete_scorecard" },
    });
    recordStatusTelemetry(compRes);

    if (compRes.status === 200) {
      let overallScore = null;
      try {
        overallScore = compRes.json("overallScore");
      } catch (_) {}
      if (overallScore !== null && overallScore !== undefined) {
        scorecardOk = true;
        scorecardWaitLatency.add(Date.now() - tScore0);
        fullFlowDuration.add(Date.now() - flowStartMs);
        scorecardsReceived.add(1);
        break;
      }
    } else if (compRes.status === 400) {
      // EVALUATION_IN_PROGRESS while background queue finishes scoring
      completePollRetries.add(1);
      sleep(0.3 + Math.random() * 0.25);
      continue;
    } else if (compRes.status === 0 || compRes.status >= 500) {
      // Transient timeout / 5xx backoff before re-checking
      completePollRetries.add(1);
      sleep(2.5 + Math.random() * 2.0);
      continue;
    } else {
      break;
    }
    sleep(1.0);
  }

  check(scorecardOk, {
    "scorecard generated with overallScore": (ok) => ok === true,
  });
  flowErrorRate.add(!scorecardOk);
  if (!scorecardOk) sleep(3 + Math.random() * 5);
}

function fmtMetric(data, name, key) {
  const m = data.metrics[name];
  if (!m || !m.values || m.values[key] === undefined) return "N/A";
  return Number(m.values[key]).toFixed(1);
}

export function handleSummary(data) {
  const outPrefix = __ENV.SUMMARY_PREFIX || `load-tests/results/k6_${PROFILE}`;
  const md = `# Skillnox AI k6 Stress Test Summary (\`${PROFILE}\`)

- **Target Base URL:** \`${BASE_URL}\`
- **Think Time Window:** \`${THINK_MIN_SEC}s – ${THINK_MAX_SEC}s\` per answer (\`${QUESTIONS_PER_SESSION}\` questions/session)
- **Total HTTP Requests:** \`${data.metrics.http_reqs?.values?.count || 0}\` (\`${Number(data.metrics.http_reqs?.values?.rate || 0).toFixed(2)} req/s\`)
- **Peak Concurrent VUs:** \`${data.metrics.vus_max?.values?.max || 0}\`
- **Answers Acknowledged:** \`${data.metrics.answers_submitted_total?.values?.count || 0}\`
- **Scorecards Completed:** \`${data.metrics.scorecards_received_total?.values?.count || 0}\`
- **HTTP 429 Count / Rate:** \`${data.metrics.http_429_total?.values?.count || 0}\` (\`${(Number(data.metrics.http_429_rate?.values?.rate || 0) * 100).toFixed(3)}%\`)
- **Flow Error Rate:** \`${(Number(data.metrics.flow_error_rate?.values?.rate || 0) * 100).toFixed(3)}%\`
- **Scorecard Queue Poll Retries:** \`${data.metrics.scorecard_poll_retries_total?.values?.count || 0}\`

## Latency Percentiles (ms)

| Metric | Min | Median (p50) | p95 | p99 | Max |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Answer Ack Latency (\`ack_latency_ms\`)** | ${fmtMetric(data, "ack_latency_ms", "min")} | ${fmtMetric(data, "ack_latency_ms", "med")} | ${fmtMetric(data, "ack_latency_ms", "p(95)")} | ${fmtMetric(data, "ack_latency_ms", "p(99)")} | ${fmtMetric(data, "ack_latency_ms", "max")} |
| **Login Latency (\`login_latency_ms\`)** | ${fmtMetric(data, "login_latency_ms", "min")} | ${fmtMetric(data, "login_latency_ms", "med")} | ${fmtMetric(data, "login_latency_ms", "p(95)")} | ${fmtMetric(data, "login_latency_ms", "p(99)")} | ${fmtMetric(data, "login_latency_ms", "max")} |
| **Start Interview (\`start_interview_latency_ms\`)** | ${fmtMetric(data, "start_interview_latency_ms", "min")} | ${fmtMetric(data, "start_interview_latency_ms", "med")} | ${fmtMetric(data, "start_interview_latency_ms", "p(95)")} | ${fmtMetric(data, "start_interview_latency_ms", "p(99)")} | ${fmtMetric(data, "start_interview_latency_ms", "max")} |
| **Time to Scorecard After Last Answer (\`e2e_time_to_scorecard_ms\`)** | ${fmtMetric(data, "e2e_time_to_scorecard_ms", "min")} | ${fmtMetric(data, "e2e_time_to_scorecard_ms", "med")} | ${fmtMetric(data, "e2e_time_to_scorecard_ms", "p(95)")} | ${fmtMetric(data, "e2e_time_to_scorecard_ms", "p(99)")} | ${fmtMetric(data, "e2e_time_to_scorecard_ms", "max")} |
| **Full Session Duration (\`full_interview_flow_ms\`)** | ${fmtMetric(data, "full_interview_flow_ms", "min")} | ${fmtMetric(data, "full_interview_flow_ms", "med")} | ${fmtMetric(data, "full_interview_flow_ms", "p(95)")} | ${fmtMetric(data, "full_interview_flow_ms", "p(99)")} | ${fmtMetric(data, "full_interview_flow_ms", "max")} |
`;

  return {
    [`${outPrefix}_summary.json`]: JSON.stringify(data, null, 2),
    [`${outPrefix}_summary.md`]: md,
  };
}
