const cluster = require("node:cluster");
const path = require("node:path");

const WORKER_COUNT = Math.max(1, parseInt(process.env.CLUSTER_WORKERS || "4", 10));

if (cluster.isPrimary) {
  cluster.schedulingPolicy = cluster.SCHED_RR;
  console.log(`[IsolatedCluster] Starting ${WORKER_COUNT} isolated workers on PORT=${process.env.PORT || 5071}`);

  for (let i = 0; i < WORKER_COUNT; i++) {
    cluster.fork({
      ...process.env,
      ISOLATED_CLUSTER_WORKER_ID: String(i),
      ISOLATED_CLUSTER_TOTAL: String(WORKER_COUNT),
    });
  }

  let shuttingDown = false;
  const stopAll = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    for (const id of Object.keys(cluster.workers || {})) {
      try {
        cluster.workers[id]?.kill("SIGTERM");
      } catch {}
    }
    setTimeout(() => process.exit(0), 2000).unref();
  };

  process.on("SIGTERM", stopAll);
  process.on("SIGINT", stopAll);

  cluster.on("exit", (worker, code, signal) => {
    if (!shuttingDown) {
      console.error(`[IsolatedCluster] Worker ${worker.process.pid} exited (${code}/${signal})`);
    }
  });
} else {
  require(path.resolve(__dirname, "..", "dist", "index.cjs"));
}
