import fs from "fs";
import os from "os";
import path from "path";
import pg from "pg";

const NODE_URL = process.env.LOADTEST_NODE_URL || "http://127.0.0.1:5071";
const PYTHON_URLS = [
  process.env.LOADTEST_PYTHON_URL || "http://127.0.0.1:8062",
  process.env.LOADTEST_PYTHON_STANDBY_URL || "",
].filter(Boolean);
const API_KEY = process.env.AI_SERVICE_API_KEY || "";
const OUT_PREFIX = process.argv[2] || "load-tests/results/telemetry_mock_30m";
const INTERVAL_MS = parseInt(process.env.SAMPLE_INTERVAL_MS || "3000", 10);
const STOP_FILE = `${OUT_PREFIX}.stop`;

function snapshotCpuTimes() {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    for (const type of Object.keys(cpu.times) as Array<keyof typeof cpu.times>) {
      total += cpu.times[type];
    }
    idle += cpu.times.idle;
  }
  return { idle, total };
}

async function main() {
  const outDir = path.dirname(OUT_PREFIX);
  fs.mkdirSync(outDir, { recursive: true });
  if (fs.existsSync(STOP_FILE)) fs.unlinkSync(STOP_FILE);

  const csvPath = `${OUT_PREFIX}.csv`;
  const summaryPath = `${OUT_PREFIX}_summary.json`;
  fs.writeFileSync(
    csvPath,
    "timestamp,elapsed_s,node_cpu_pct,host_cpu_pct,host_used_ram_mb,node_rss_mb,queue_pending,queue_active,queue_processed,queue_retried,queue_fallbacks,queue_max_depth,node_pool_total,node_pool_waiting,pg_active_conns,pg_total_conns,ai_requests_total,ai_429s\n",
    "utf-8"
  );

  const pgPool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  const tStart = Date.now();
  let prevCpu = snapshotCpuTimes();
  let prevNodeCpuMicros: number | null = null;
  let prevNodeSampleMs = Date.now();

  let maxNodeCpuPct = 0;
  let sumNodeCpuPct = 0;
  let maxCpuPct = 0;
  let sumCpuPct = 0;
  let samples = 0;
  let maxHostUsedRamMb = 0;
  let maxNodeRssMb = 0;
  let maxQueuePending = 0;
  let maxQueueActive = 0;
  let maxPgActive = 0;
  let maxPgTotal = 0;
  let maxNodePoolWaiting = 0;
  let lastQueueStats: any = {};
  let lastAiTelemetry: any = {};

  while (!fs.existsSync(STOP_FILE)) {
    await new Promise((r) => setTimeout(r, INTERVAL_MS));
    const curCpu = snapshotCpuTimes();
    const idleDelta = curCpu.idle - prevCpu.idle;
    const totalDelta = Math.max(1, curCpu.total - prevCpu.total);
    const cpuPct = Number(((1 - idleDelta / totalDelta) * 100).toFixed(1));
    prevCpu = curCpu;

    const hostTotalMb = Math.round(os.totalmem() / (1024 * 1024));
    const hostUsedMb = hostTotalMb - Math.round(os.freemem() / (1024 * 1024));

    let nodeData: any = null;
    try {
      const r = await fetch(`${NODE_URL}/api/internal/loadtest-metrics`, {
        headers: { "X-API-Key": API_KEY },
        signal: AbortSignal.timeout(2500),
      });
      if (r.ok) nodeData = await r.json();
    } catch {}

    let pyData: any = null;
    try {
      const pyResponses = await Promise.all(
        PYTHON_URLS.map(async (u) => {
          try {
            const r = await fetch(`${u}/health`, { signal: AbortSignal.timeout(2500) });
            return r.ok ? await r.json() : null;
          } catch {
            return null;
          }
        })
      );
      const tels = pyResponses.map((p) => p?.telemetry).filter(Boolean);
      if (tels.length > 0) {
        pyData = {
          telemetry: {
            requests_total: tels.reduce((a, t) => a + (Number(t.requests_total) || 0), 0),
            rate_limit_429s: tels.reduce((a, t) => a + (Number(t.rate_limit_429s) || 0), 0),
            errors_total: tels.reduce((a, t) => a + (Number(t.errors_total) || 0), 0),
            mock_calls: tels.reduce((a, t) => a + (Number(t.mock_calls) || 0), 0),
            mock_mode: Boolean(tels[0].mock_mode),
            concurrency_limit: tels.reduce((a, t) => a + (Number(t.concurrency_limit) || 0), 0),
          },
        };
      }
    } catch {}

    let pgActive = 0;
    let pgTotal = 0;
    try {
      const r = await pgPool.query(
        "SELECT count(*)::int AS total, count(*) FILTER (WHERE state = 'active')::int AS active FROM pg_stat_activity WHERE datname = current_database()"
      );
      pgTotal = r.rows[0]?.total || 0;
      pgActive = r.rows[0]?.active || 0;
    } catch {}

    const nowSampleMs = Date.now();
    let nodeCpuPct = 0;
    if (typeof nodeData?.processCpuMicros === "number") {
      if (prevNodeCpuMicros !== null && nowSampleMs > prevNodeSampleMs) {
        const deltaMicros = Math.max(0, nodeData.processCpuMicros - prevNodeCpuMicros);
        const wallMicros = (nowSampleMs - prevNodeSampleMs) * 1000;
        nodeCpuPct = Number(((deltaMicros / wallMicros) * 100).toFixed(1));
      }
      prevNodeCpuMicros = nodeData.processCpuMicros;
      prevNodeSampleMs = nowSampleMs;
    }

    const q = nodeData?.queue || {};
    const dbP = nodeData?.dbPool || {};
    const nodeRss = nodeData?.memoryMb?.rss || 0;
    const aiTel = pyData?.telemetry || {};

    samples++;
    sumNodeCpuPct += nodeCpuPct;
    if (nodeCpuPct > maxNodeCpuPct) maxNodeCpuPct = nodeCpuPct;
    sumCpuPct += cpuPct;
    if (cpuPct > maxCpuPct) maxCpuPct = cpuPct;
    if (hostUsedMb > maxHostUsedRamMb) maxHostUsedRamMb = hostUsedMb;
    if (nodeRss > maxNodeRssMb) maxNodeRssMb = nodeRss;
    if ((q.pending || 0) > maxQueuePending) maxQueuePending = q.pending || 0;
    if ((q.active || 0) > maxQueueActive) maxQueueActive = q.active || 0;
    if (pgActive > maxPgActive) maxPgActive = pgActive;
    if (pgTotal > maxPgTotal) maxPgTotal = pgTotal;
    if ((dbP.waitingCount || 0) > maxNodePoolWaiting) maxNodePoolWaiting = dbP.waitingCount || 0;
    if (nodeData?.queue) lastQueueStats = nodeData.queue;
    if (pyData?.telemetry) lastAiTelemetry = pyData.telemetry;

    const elapsedS = Math.round((Date.now() - tStart) / 1000);
    const row = [
      new Date().toISOString(),
      elapsedS,
      nodeCpuPct,
      cpuPct,
      hostUsedMb,
      nodeRss,
      q.pending ?? 0,
      q.active ?? 0,
      q.processedTotal ?? 0,
      q.retriedTotal ?? 0,
      q.fallbackTotal ?? 0,
      q.maxObservedDepth ?? 0,
      dbP.totalCount ?? 0,
      dbP.waitingCount ?? 0,
      pgActive,
      pgTotal,
      aiTel.requests_total ?? 0,
      aiTel.rate_limit_429s ?? 0,
    ].join(",");
    fs.appendFileSync(csvPath, row + "\n", "utf-8");
  }

  const summary = {
    samples,
    avgNodeCpuPct: samples > 0 ? Number((sumNodeCpuPct / samples).toFixed(1)) : 0,
    maxNodeCpuPct,
    avgHostCpuPct: samples > 0 ? Number((sumCpuPct / samples).toFixed(1)) : 0,
    maxHostCpuPct: maxCpuPct,
    maxHostUsedRamMb,
    maxNodeRssMb,
    maxQueuePending,
    maxQueueActive,
    maxPgActiveConns: maxPgActive,
    maxPgTotalConns: maxPgTotal,
    maxNodePoolWaiting,
    finalQueueStats: lastQueueStats,
    finalAiTelemetry: lastAiTelemetry,
  };
  fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2), "utf-8");
  if (fs.existsSync(STOP_FILE)) fs.unlinkSync(STOP_FILE);
  await pgPool.end();
  console.log("[TelemetrySampler] Saved summary:", JSON.stringify(summary));
}

main().catch((e) => {
  console.error("[TelemetrySampler] Error:", e);
  process.exit(1);
});
