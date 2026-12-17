import { jsonResponse, errorResponse, readJson } from "../../_lib/http.js";
import { requireAdmin, logAdminActivity } from "../../_lib/auth.js";

export async function onRequestGet({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (!auth.ok) return errorResponse(auth.status, auth.error);
  const res = await env.DB.prepare("SELECT * FROM community_submissions ORDER BY created_at DESC LIMIT 100").all();
  return jsonResponse({ items: res.results || [] });
}

export async function onRequestPatch({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (!auth.ok) return errorResponse(auth.status, auth.error);
  const body = await readJson(request);
  const id = String(body?.id || "").trim();
  const status = body?.status === "approved" ? "approved" : "rejected";
  if (!id) return errorResponse(400, "Submission ID is required.");
  await env.DB.prepare(
    "UPDATE community_submissions SET status = ?, reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?"
  ).bind(status, auth.admin.sub, id).run();
  await logAdminActivity(env.DB, auth.admin.sub, `submission_${status}`, "community_submission", id, {});
  return jsonResponse({ ok: true, id, status });
}
