import 'dotenv/config';
import { db } from '../server/db';
import { users } from '../shared/schema';
import { eq } from 'drizzle-orm';
import { hashPassword } from '../server/auth';

/**
 * Set the password of one existing or new account. Credentials come from the environment so they never
 * land in git:
 *
 *   ACCOUNT=<email or roll number>   account to update
 *   NEW_PASSWORD=<12+ characters>    password to set
 *   ROLE=admin|student               only used when the account has to be created (default: student)
 *   CREATE=1                         create the account when it does not exist
 */
async function main() {
  const account = process.env.ACCOUNT?.trim();
  const newPassword = process.env.NEW_PASSWORD;
  const role = process.env.ROLE === 'admin' ? 'admin' : 'student';

  if (!account || !newPassword) {
    throw new Error('Set ACCOUNT and NEW_PASSWORD in the environment. See the comment at the top of this script.');
  }
  if (newPassword.length < 12) {
    throw new Error('NEW_PASSWORD must be at least 12 characters.');
  }

  const isEmail = account.includes('@');
  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(isEmail ? eq(users.email, account.toLowerCase()) : eq(users.rollNumber, account.toUpperCase()));

  const passwordHash = await hashPassword(newPassword);

  if (existing) {
    await db.update(users).set({ passwordHash }).where(eq(users.id, existing.id));
    console.log(`Password updated for ${account}. Existing sessions are now signed out.`);
  } else if (process.env.CREATE === '1') {
    await db.insert(users).values({
      email: isEmail ? account.toLowerCase() : `${account.toUpperCase()}@students.local`,
      rollNumber: isEmail ? null : account.toUpperCase(),
      passwordHash,
      role,
    });
    console.log(`Created ${role} account ${account}.`);
  } else {
    throw new Error(`No account matches ${account}. Set CREATE=1 to create it.`);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('Error:', err instanceof Error ? err.message : err);
  process.exit(1);
});
