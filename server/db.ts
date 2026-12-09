import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from "@shared/schema";

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL must be set. Did you forget to provision a database?",
  );
}

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: parseInt(process.env.DB_POOL_MAX || "20", 10),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
  keepAlive: true,
  keepAliveInitialDelayMillis: 10000,
  statement_timeout: parseInt(process.env.DB_STATEMENT_TIMEOUT_MS || "20000", 10),
  query_timeout: parseInt(process.env.DB_QUERY_TIMEOUT_MS || "25000", 10),
});

pool.on('error', (err) => {
  console.error('⚠️ Unexpected idle client error in PostgreSQL pool:', err?.message || err);
  // Do NOT process.exit(-1) here — allow pool to handle client reconnection gracefully
});

export const db = drizzle(pool, { schema });
