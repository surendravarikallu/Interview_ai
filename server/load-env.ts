/**
 * Load environment variables - must be imported first
 */
import { config } from "dotenv";
import { resolve } from "path";

// Load .env from root directory
config({ path: resolve(process.cwd(), ".env") });

// Verify DATABASE_URL is loaded
if (!process.env.DATABASE_URL) {
  console.error("❌ DATABASE_URL not found in .env file!");
  console.error("Please ensure .env file exists and contains DATABASE_URL");
  process.exit(1);
}

// Verify JWT_SECRET is loaded and secure
const jwtSecret = process.env.JWT_SECRET?.trim();
if (!jwtSecret || jwtSecret === "your-secret-key-change-in-production" || jwtSecret.length < 32) {
  console.error("❌ FATAL: JWT_SECRET must be at least 32 characters and cannot be empty or a default placeholder!");
  console.error("Please configure a strong, unique JWT_SECRET in your .env file.");
  process.exit(1);
}
