import { webcrypto } from "node:crypto";
if (!globalThis.crypto) globalThis.crypto = webcrypto;
import { hashPassword } from "../functions/_lib/auth.js";

const username = (process.argv[2] || "curator").trim().toLowerCase();
const password = process.argv[3];
if (!password || password.length < 10) {
  console.error("Usage: node scripts/hash-password.mjs <username> <password-min-10-chars>");
  process.exit(1);
}

const hash = await hashPassword(password);
const id = `adm-${username}`;
const sql = `INSERT INTO admin_accounts (id, username, password_hash, role, is_active) VALUES ('${id}', '${username}', '${hash}', 'owner', 1) ON CONFLICT(username) DO UPDATE SET password_hash = excluded.password_hash;`;

console.log("\nGenerated PBKDF2-SHA256 hash. Run this command to create/update your curator account in Cloudflare D1:\n");
console.log(`npx wrangler d1 execute cinemoire-db --remote --command "${sql}"`);
console.log("\n(Use --local instead of --remote for local testing.)\n");
