import { jsonResponse, errorResponse, readJson } from "../../_lib/http.js";
import { verifyPassword, signSessionToken, buildSessionCookie, verifyOrigin, logAdminActivity } from "../../_lib/auth.js";
import { checkRateLimit, clientIp } from "../../_lib/rateLimit.js";

export async function onRequestPost({ request, env }) {
  try {
    if (!verifyOrigin(request)) return errorResponse(403, "Invalid request origin.");
    const secret = env?.SESSION_SECRET;
    if (!secret || secret.length < 16) return errorResponse(500, "SESSION_SECRET is not configured.");

    const db = env.DB;
    const rl = await checkRateLimit(db, `login:${clientIp(request)}`, 10, 900);
    if (!rl.allowed) return errorResponse(429, "Too many login attempts. Please wait 15 minutes.");

    const body = await readJson(request);
    const username = String(body?.username || "").trim().toLowerCase();
    const password = String(body?.password || "");
    if (!username || !password) return errorResponse(400, "Username and password are required.");

    const admin = await db.prepare(
      "SELECT id, username, email, password_hash, role, is_active FROM admin_accounts WHERE LOWER(username) = ? LIMIT 1"
    ).bind(username).first();

    if (!admin || !admin.is_active) return errorResponse(401, "Invalid credentials.");
    const valid = await verifyPassword(password, admin.password_hash);
    if (!valid) return errorResponse(401, "Invalid credentials.");

    const token = await signSessionToken(admin, secret);
    await db.prepare("UPDATE admin_accounts SET last_login_at = datetime('now') WHERE id = ?").bind(admin.id).run();
    await logAdminActivity(db, admin.id, "login", "admin_account", admin.id, {});

    const isHttps = new URL(request.url).protocol === "https:";
    return jsonResponse(
      { authenticated: true, admin: { id: admin.id, username: admin.username, role: admin.role } },
      200,
      { "Set-Cookie": buildSessionCookie(token, isHttps) }
    );
  } catch (err) {
    console.error("POST /api/admin/login error:", err);
    return errorResponse(500, "Unable to sign in.");
  }
}
