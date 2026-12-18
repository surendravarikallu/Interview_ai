import bcrypt from "bcryptjs";
import pg from "pg";

const DOMAIN = "@loadtest.skillnox.local";
const DEFAULT_COUNT = 2500;
const PASSWORD = process.env.LOADTEST_PASSWORD || "LoadTest123!";

async function main() {
  const action = (process.argv[2] || "seed").toLowerCase();
  const count = parseInt(process.argv[3] || String(DEFAULT_COUNT), 10);

  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required");
  }

  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4 });

  try {
    if (action === "cleanup") {
      const idsRes = await pool.query<{ id: string }>(
        "SELECT id FROM users WHERE email LIKE $1",
        [`%${DOMAIN}`]
      );
      const ids = idsRes.rows.map((r) => r.id);
      if (ids.length > 0) {
        await pool.query("DELETE FROM placement_probabilities WHERE user_id = ANY($1::varchar[])", [ids]).catch(() => {});
        await pool.query("DELETE FROM personality_assessments WHERE user_id = ANY($1::varchar[])", [ids]).catch(() => {});
        await pool.query("DELETE FROM career_applications WHERE user_id = ANY($1::varchar[])", [ids]).catch(() => {});
        await pool.query("DELETE FROM resumes WHERE user_id = ANY($1::varchar[])", [ids]).catch(() => {});
        await pool.query("DELETE FROM interviews WHERE user_id = ANY($1::varchar[])", [ids]);
        const delUsers = await pool.query("DELETE FROM users WHERE id = ANY($1::varchar[])", [ids]);
        console.log(`[Cleanup] Removed ${delUsers.rowCount} synthetic ${DOMAIN} users and all cascaded interviews/questions.`);
      } else {
        console.log(`[Cleanup] 0 synthetic ${DOMAIN} users present.`);
      }
      const verify = await pool.query("SELECT count(*)::int AS rem FROM users WHERE email LIKE $1", [`%${DOMAIN}`]);
      console.log(`[Cleanup] Verified remaining synthetic users: ${verify.rows[0].rem}`);
      return;
    }

    if (action === "seed") {
      console.log(`[Seed] Hashing shared load-test password (bcrypt cost=8) and seeding ${count} isolated ${DOMAIN} accounts...`);
      const passwordHash = await bcrypt.hash(PASSWORD, 8);
      const BATCH = 250;
      let inserted = 0;

      for (let offset = 0; offset < count; offset += BATCH) {
        const limit = Math.min(BATCH, count - offset);
        const values: any[] = [];
        const placeholders: string[] = [];
        for (let i = 0; i < limit; i++) {
          const idx = offset + i + 1;
          const pad = String(idx).padStart(4, "0");
          const email = `lt${pad}${DOMAIN}`;
          const roll = `LT26CS${pad}`;
          const base = i * 7;
          placeholders.push(`($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, 'student', 4, $${base + 6}, $${base + 7})`);
          values.push(email, passwordHash, roll, `LoadTest`, `Student${pad}`, "CSE", "KITS Guntur");
        }

        const res = await pool.query(
          `INSERT INTO users (email, password_hash, roll_number, first_name, last_name, role, year, department, college)
           VALUES ${placeholders.join(", ")}
           ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, slot_date = NULL, slot_status = 'active'`,
          values
        );
        inserted += res.rowCount || 0;
      }
      console.log(`[Seed] Ready: ${inserted} isolated load-test student accounts available.`);
      return;
    }

    throw new Error(`Unknown action '${action}'. Expected 'seed' or 'cleanup'.`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("[seed-and-cleanup] Fatal:", err);
  process.exit(1);
});
