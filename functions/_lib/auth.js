const COOKIE_NAME = "cinemoire_session";
const PBKDF2_ITERATIONS = 100000;
const SESSION_TTL_SEC = 60 * 60 * 24 * 7;

const enc = new TextEncoder();
const dec = new TextDecoder();

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex) {
  const arr = new Uint8Array(hex.length / 2);
  for (let i = 0; i < arr.length; i++) arr[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return arr;
}

function base64UrlEncode(str) {
  const bytes = enc.encode(str);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(b64) {
  const padded = b64.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64.length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return dec.decode(bytes);
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function hashPassword(password) {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" }, key, 256);
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(bits))}`;
}

export async function verifyPassword(password, stored) {
  if (!stored || typeof stored !== "string") return false;
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2_sha256") return false;
  const iterations = Number(parts[1]);
  const salt = hexToBytes(parts[2]);
  const expectedHex = parts[3];
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations, hash: "SHA-256" }, key, 256);
  return timingSafeEqual(bytesToHex(new Uint8Array(bits)), expectedHex);
}

async function hmacSign(data, secret) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(data));
  return bytesToHex(new Uint8Array(sig));
}

export async function signSessionToken(admin, secret) {
  const payload = {
    sub: admin.id,
    username: admin.username,
    role: admin.role || "curator",
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SEC,
  };
  const body = base64UrlEncode(JSON.stringify(payload));
  const sig = await hmacSign(body, secret);
  return `${body}.${sig}`;
}

export async function verifySessionToken(token, secret) {
  if (!token || !secret || !token.includes(".")) return null;
  const [body, sig] = token.split(".");
  const expected = await hmacSign(body, secret);
  if (!timingSafeEqual(sig, expected)) return null;
  try {
    const payload = JSON.parse(base64UrlDecode(body));
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function parseCookies(request) {
  const header = request.headers.get("cookie") || "";
  const out = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

export function buildSessionCookie(token, isHttps = true) {
  const flags = [`${COOKIE_NAME}=${encodeURIComponent(token)}`, "Path=/", "HttpOnly", "SameSite=Strict", `Max-Age=${SESSION_TTL_SEC}`];
  if (isHttps) flags.push("Secure");
  return flags.join("; ");
}

export function buildClearSessionCookie(isHttps = true) {
  const flags = [`${COOKIE_NAME}=`, "Path=/", "HttpOnly", "SameSite=Strict", "Max-Age=0"];
  if (isHttps) flags.push("Secure");
  return flags.join("; ");
}

export function verifyOrigin(request) {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method.toUpperCase())) return true;
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const reqUrl = new URL(request.url);
    const origUrl = new URL(origin);
    return origUrl.host === reqUrl.host;
  } catch {
    return false;
  }
}

export async function requireAdmin(request, env) {
  if (!verifyOrigin(request)) return { ok: false, status: 403, error: "Invalid request origin." };
  const secret = env?.SESSION_SECRET;
  if (!secret || secret.length < 16) return { ok: false, status: 500, error: "SESSION_SECRET is not configured." };
  const cookies = parseCookies(request);
  const session = await verifySessionToken(cookies[COOKIE_NAME], secret);
  if (!session) return { ok: false, status: 401, error: "Administrator authentication required." };
  return { ok: true, admin: session };
}

export async function logAdminActivity(db, adminId, action, entityType, entityId, details = {}) {
  const id = `log-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await db.prepare(
    "INSERT INTO admin_activity_logs (id, admin_id, action, entity_type, entity_id, details_json) VALUES (?, ?, ?, ?, ?, ?)"
  ).bind(id, adminId || null, action, entityType, entityId || null, JSON.stringify(details)).run();
}
