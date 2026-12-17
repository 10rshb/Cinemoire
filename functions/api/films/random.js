import { jsonResponse, errorResponse } from "../../_lib/http.js";

export async function onRequestGet({ env }) {
  try {
    const row = await env.DB.prepare("SELECT slug, title FROM films WHERE status = 'published' ORDER BY RANDOM() LIMIT 1").first();
    if (!row) return errorResponse(404, "No published films available.");
    return jsonResponse(row, 200, { "Cache-Control": "no-store" });
  } catch (err) {
    console.error("GET /api/films/random error:", err);
    return errorResponse(500, "Unable to pick a random film.");
  }
}
