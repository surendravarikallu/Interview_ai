import fs from "node:fs";

const csv = process.argv[2] || "load-tests/results/telemetry_mock_45m.csv";
const lines = fs.readFileSync(csv, "utf8").trim().split(/\r?\n/);
const header = lines[0].split(",");
const allRows = lines.slice(1).map((l) => {
  const c = l.split(",");
  const o = {};
  header.forEach((h, i) => (o[h] = i === 0 ? c[i] : Number(c[i])));
  return o;
});
// Rows with node_rss_mb == 0 are sampler timeouts (metrics endpoint unreachable while the
// event loop was saturated), not a restart; exclude them from counter deltas and averages.
const rows = allRows.filter((r) => r.node_rss_mb > 0);
const timeoutRows = allRows.length - rows.length;
console.log(`Samples total=${allRows.length}, metrics-endpoint timeouts excluded=${timeoutRows}`);

const is50m = csv.includes("50m") || process.argv[3] === "50m";
const is45m = !is50m && (csv.includes("45m") || process.argv[3] === "45m");
// k6 stage hold windows (seconds)
const tiers = is50m
  ? [
      { label: "50 VUs", min: 90, max: 420 },
      { label: "300 VUs", min: 540, max: 1020 },
      { label: "700 VUs", min: 1140, max: 1620 },
      { label: "1000 VUs", min: 1740, max: 2700 },
    ]
  : is45m
    ? [
        { label: "50 VUs", min: 90, max: 420 },
        { label: "300 VUs", min: 540, max: 1020 },
        { label: "700 VUs", min: 1140, max: 1620 },
        { label: "1000 VUs", min: 1740, max: 2580 },
      ]
    : [
        { label: "50 VUs", min: 60, max: 300 },
        { label: "300 VUs", min: 390, max: 690 },
        { label: "700 VUs", min: 780, max: 1080 },
        { label: "1000 VUs", min: 1170, max: 1710 },
      ];

const out = [];
let prev = null;
for (const t of tiers) {
  const s = rows.filter((r) => r.elapsed_s >= t.min && r.elapsed_s <= t.max);
  if (!s.length) continue;
  const avg = (k) => Number((s.reduce((a, b) => a + b[k], 0) / s.length).toFixed(1));
  const mx = (k) => Math.max(...s.map((r) => r[k]));
  const first = s[0];
  const last = s[s.length - 1];
  out.push({
    tier: t.label,
    samples: s.length,
    avg_node_cpu_pct: avg("node_cpu_pct"),
    max_node_cpu_pct: mx("node_cpu_pct"),
    avg_host_cpu_pct: avg("host_cpu_pct"),
    max_node_rss_mb: mx("node_rss_mb"),
    max_queue_pending: mx("queue_pending"),
    max_queue_active: mx("queue_active"),
    max_pool_waiting: mx("node_pool_waiting"),
    max_pg_total_conns: mx("pg_total_conns"),
    answers_processed_in_tier: last.queue_processed - first.queue_processed,
    retries_in_tier: last.queue_retried - first.queue_retried,
    fallbacks_in_tier: last.queue_fallbacks - first.queue_fallbacks,
  });
}
console.table(out);
const outFile = process.argv[4] || (is50m ? "load-tests/results/tier_breakdown_50m.json" : is45m ? "load-tests/results/tier_breakdown_45m.json" : "load-tests/results/tier_breakdown.json");
fs.writeFileSync(outFile, JSON.stringify(out, null, 2));
