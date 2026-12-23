import net from "net";

/**
 * Dependency-free security helpers shared by the HTTP server, WebSocket gateway and
 * Career-Ops fetchers. Kept free of DB/Redis imports so they can be unit tested directly.
 */

// ─── Secrets ──────────────────────────────────────────

/** True when a secret looks like a documentation placeholder (env.template is public on GitHub). */
export function isPlaceholderSecret(secret: string | undefined | null): boolean {
  const value = (secret || "").trim();
  if (!value) return true;
  return /change[-_ ]?(this|me|in)|^your[-_ ]|placeholder|example[-_ ]?secret/i.test(value);
}

// ─── Trusted browser origins ──────────────────────────

const BASE_ORIGIN_HOSTS = [
  "localhost",
  "127.0.0.1",
  "kitaghire.in",
  "skillnoxai.kitaghire.in",
  "www.kitaghire.in",
];

let cachedHosts: { raw: string; hosts: Set<string> } | null = null;

function allowedOriginHosts(): Set<string> {
  const raw = process.env.CORS_ORIGINS || "";
  if (cachedHosts?.raw === raw) return cachedHosts.hosts;
  const configured = raw
    .split(",")
    .map((entry) => {
      try {
        return new URL(entry.trim()).hostname.toLowerCase();
      } catch {
        return entry.trim().toLowerCase();
      }
    })
    .filter(Boolean);
  cachedHosts = { raw, hosts: new Set([...BASE_ORIGIN_HOSTS, ...configured]) };
  return cachedHosts.hosts;
}

export function isTrustedOriginUrl(rawUrl: string | undefined): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    return allowedOriginHosts().has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

// ─── SSRF address policy ──────────────────────────────

// Separate lists: a shared one matches plain IPv4 input against the IPv4-mapped IPv6 rule and blocks everything
const blockedV4 = new net.BlockList();
const blockedV6 = new net.BlockList();
for (const [addr, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as Array<[string, number]>) {
  blockedV4.addSubnet(addr, prefix, "ipv4");
}
for (const [addr, prefix] of [
  ["::", 96], // unspecified, loopback and deprecated IPv4-compatible
  ["::ffff:0:0", 96], // IPv4-mapped
  ["64:ff9b::", 96], // NAT64
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001::", 32], // Teredo
  ["2001:db8::", 32],
  ["2002::", 16], // 6to4
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
] as Array<[string, number]>) {
  blockedV6.addSubnet(addr, prefix, "ipv6");
}

/** Throws when `addr` is an IP literal outside globally routable space. Hostnames pass through. */
export function assertPublicIpAddress(addr: string): void {
  const host = addr.toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  if (net.isIPv4(host)) {
    if (blockedV4.check(host, "ipv4")) throw new Error("Private IPv4 addresses are not permitted.");
  } else if (net.isIPv6(host)) {
    if (blockedV6.check(host, "ipv6")) throw new Error("Private/reserved IPv6 addresses are not permitted.");
  }
}

// ─── Request parsing ──────────────────────────────────

/** Parse an untrusted integer query/body value, falling back and clamping instead of yielding NaN. */
export function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(parsed, min), max);
}

// ─── Rate limiting ────────────────────────────────────

/** In-process fixed-window limiter with a bounded key set. */
export function createLocalRateLimiter(maxKeys = 20_000) {
  const windows = new Map<string, { count: number; resetAt: number }>();
  return (key: string, maxRequests: number, windowSeconds: number, now = Date.now()) => {
    let entry = windows.get(key);
    if (!entry || now >= entry.resetAt) {
      if (windows.size >= maxKeys) {
        windows.forEach((value, k) => {
          if (now >= value.resetAt) windows.delete(k);
        });
        // Still full of live windows: evict the oldest so memory stays bounded
        if (windows.size >= maxKeys) windows.delete(windows.keys().next().value as string);
      }
      entry = { count: 0, resetAt: now + Math.max(1, windowSeconds) * 1000 };
      windows.delete(key);
      windows.set(key, entry);
    }
    entry.count++;
    const allowed = entry.count <= maxRequests;
    return {
      allowed,
      remaining: Math.max(0, maxRequests - entry.count),
      retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  };
}

// ─── Error disclosure ─────────────────────────────────

/**
 * Message safe to return with a 5xx. Deliberate, human-written errors pass through; driver, SQL and
 * system errors (which carry queries, hosts or paths) collapse to the fallback.
 */
export function publicErrorMessage(error: unknown, fallback: string): string {
  const err = error as { message?: unknown; code?: unknown; query?: unknown } | null | undefined;
  const message = typeof err?.message === "string" ? err.message.trim() : "";
  if (!message || message.length > 300 || err?.code !== undefined || err?.query !== undefined) return fallback;
  if (error instanceof TypeError || error instanceof ReferenceError || error instanceof SyntaxError) return fallback;
  if (/failed query|ECONN|ENOENT|EACCES|EPERM|[A-Za-z]:\\|\/(home|usr|var|app)\/|command failed/i.test(message)) return fallback;
  return message;
}
