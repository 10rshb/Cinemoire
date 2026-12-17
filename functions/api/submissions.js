import { jsonResponse, errorResponse, readJson } from "../_lib/http.js";
import { isValidHttpsUrl } from "../_lib/validation.js";
import { checkRateLimit, clientIp } from "../_lib/rateLimit.js";

export async function onRequestPost({ request, env }) {
  try {
    const db = env.DB;
    const rl = await checkRateLimit(db, `sub:${clientIp(request)}`, 5, 3600);
    if (!rl.allowed) return errorResponse(429, "Too many suggestions. Please try again later.");

    const body = await readJson(request);
    const title = String(body?.title || "").trim();
    const releaseYear = body?.releaseYear ? Number(body.releaseYear) : null;
    const director = body?.director ? String(body.director).trim() : null;
    const country = body?.country ? String(body.country).trim() : null;
    const language = body?.language ? String(body.language).trim() : null;
    const reason = String(body?.reason || "").trim();
    const suggestedViewingUrl = body?.suggestedViewingUrl ? String(body.suggestedViewingUrl).trim() : null;
    const submitterName = body?.submitterName ? String(body.submitterName).trim() : null;

    if (title.length < 1 || title.length > 200) return errorResponse(400, "Film title is required.");
    if (reason.length < 10 || reason.length > 1200) return errorResponse(400, "Please share a brief note (10–1200 characters) on why this film belongs in Cinémoire.");
    if (suggestedViewingUrl && !isValidHttpsUrl(suggestedViewingUrl)) return errorResponse(400, "Suggested viewing URL must be a valid https:// URL.");

    const dup = await db.prepare("SELECT id FROM films WHERE LOWER(title) = LOWER(?) LIMIT 1").bind(title).first();
    if (dup) return errorResponse(409, "This film is already in the Cinémoire catalogue.");

    const id = `sub-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    await db.prepare(
      "INSERT INTO community_submissions (id, title, release_year, director, country, language, reason, suggested_viewing_url, submitter_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(id, title, releaseYear, director, country, language, reason, suggestedViewingUrl, submitterName).run();

    return jsonResponse({ id, status: "pending" }, 201);
  } catch (err) {
    console.error("POST /api/submissions error:", err);
    return errorResponse(500, "Unable to save suggestion.");
  }
}
