import { build as esbuild } from "esbuild";
import { build as viteBuild } from "vite";
import { rm, readFile, mkdir, cp, rename, readdir, stat, unlink } from "fs/promises";
import path from "path";

// server deps to bundle to reduce openat(2) syscalls
// which helps cold start times
const allowlist = [
  "@google/generative-ai",
  "@neondatabase/serverless",
  "axios",
  "connect-pg-simple",
  "cors",
  "date-fns",
  "drizzle-orm",
  "drizzle-zod",
  "express",
  "express-rate-limit",
  "express-session",
  "jsonwebtoken",
  "memorystore",
  "multer",
  "nanoid",
  "nodemailer",
  "openai",
  "passport",
  "passport-local",
  "stripe",
  "uuid",
  "ws",
  "xlsx",
  "zod",
  "zod-validation-error",
];

async function safeSwapFile(tmpPath: string, targetPath: string) {
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      await rename(tmpPath, targetPath);
      return;
    } catch (err: any) {
      if ((err?.code === "EPERM" || err?.code === "EBUSY") && attempt < 5) {
        await new Promise((r) => setTimeout(r, 50 * (attempt + 1)));
        continue;
      }
      await cp(tmpPath, targetPath, { force: true });
      await unlink(tmpPath).catch(() => {});
      return;
    }
  }
}

async function buildAll() {
  const stagingDir = path.resolve("dist_staging");
  const stagingPublic = path.join(stagingDir, "public");
  const targetDir = path.resolve("dist");
  const targetPublic = path.join(targetDir, "public");

  await rm(stagingDir, { recursive: true, force: true });
  await mkdir(stagingPublic, { recursive: true });

  console.log("building client (staging without interrupting live dist/)...");
  await viteBuild({
    build: {
      outDir: stagingPublic,
      emptyOutDir: true,
    },
  });

  console.log("building server (staging)...");
  const pkg = JSON.parse(await readFile("package.json", "utf-8"));
  const allDeps = [
    ...Object.keys(pkg.dependencies || {}),
    ...Object.keys(pkg.devDependencies || {}),
  ];
  const externals = allDeps.filter((dep) => !allowlist.includes(dep));

  await esbuild({
    entryPoints: ["server/index.ts"],
    platform: "node",
    bundle: true,
    format: "cjs",
    outfile: path.join(stagingDir, "index.cjs"),
    define: {
      "process.env.NODE_ENV": '"production"',
    },
    minify: true,
    external: externals,
    logLevel: "info",
  });

  // Zero-downtime deploy copy order:
  // 1) Copy all hashed assets & non-index static files first so no index.html ever references missing chunks
  await mkdir(targetPublic, { recursive: true });
  const stagedEntries = await readdir(stagingPublic, { withFileTypes: true });
  for (const entry of stagedEntries) {
    if (entry.name === "index.html") continue;
    await cp(path.join(stagingPublic, entry.name), path.join(targetPublic, entry.name), {
      recursive: true,
      force: true,
    });
  }

  // 2) Atomically swap index.html last after all hashed chunks are already on disk
  const tmpIndex = path.join(targetPublic, "index.html.next");
  await cp(path.join(stagingPublic, "index.html"), tmpIndex, { force: true });
  await safeSwapFile(tmpIndex, path.join(targetPublic, "index.html"));

  // 3) Prune orphaned hashed assets older than 7 days while keeping recent active-tab assets intact
  const targetAssetsDir = path.join(targetPublic, "assets");
  const stagedAssetsDir = path.join(stagingPublic, "assets");
  try {
    const newAssetSet = new Set(await readdir(stagedAssetsDir));
    const oldAssetEntries = await readdir(targetAssetsDir);
    const cutoffMs = Date.now() - 7 * 24 * 60 * 60 * 1000;
    for (const fname of oldAssetEntries) {
      if (newAssetSet.has(fname)) continue;
      try {
        const fpath = path.join(targetAssetsDir, fname);
        const st = await stat(fpath);
        if (st.mtimeMs < cutoffMs) {
          await unlink(fpath);
        }
      } catch {}
    }
  } catch {}

  const tmpServerFile = path.join(targetDir, "index.cjs.next");
  await cp(path.join(stagingDir, "index.cjs"), tmpServerFile, { force: true });
  await safeSwapFile(tmpServerFile, path.join(targetDir, "index.cjs"));

  await rm(stagingDir, { recursive: true, force: true });
}

buildAll().catch((err) => {
  console.error(err);
  process.exit(1);
});
