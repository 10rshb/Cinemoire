import { jsonResponse, errorResponse, readJson } from "../_lib/http.js";
import { checkRateLimit, clientIp } from "../_lib/rateLimit.js";

export async function onRequestPost({ request, env }) {
  try {
    const db = env.DB;
    const rl = await checkRateLimit(db, `rep:${clientIp(request)}`, 10, 3600);
    if (!rl.allowed) return errorResponse(429, "Too many reports. Please try again later.");

    const body = await readJson(request);
    const filmId = body?.filmId ? String(body.filmId).trim() : null;
    const viewingLinkId = body?.viewingLinkId ? String(body.viewingLinkId).trim() : null;
    const issueType = String(body?.issueType || "").trim();
    const details = body?.details ? String(body.details).trim().slice(0, 1000) : null;

    if (!issueType) return errorResponse(400, "Issue type is required.");
    const id = `rep-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    await db.prepare(
      "INSERT INTO broken_link_reports (id, film_id, viewing_link_id, issue_type, details) VALUES (?, ?, ?, ?, ?)"
    ).bind(id, filmId, viewingLinkId, issueType, details).run();

    return jsonResponse({ id, status: "open" }, 201);
  } catch (err) {
    console.error("POST /api/reports error:", err);
    return errorResponse(500, "Unable to submit report.");
  }
}
