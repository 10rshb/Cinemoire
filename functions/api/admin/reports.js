import { jsonResponse, errorResponse, readJson } from "../../_lib/http.js";
import { requireAdmin, logAdminActivity } from "../../_lib/auth.js";

export async function onRequestGet({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (!auth.ok) return errorResponse(auth.status, auth.error);
  const res = await env.DB.prepare("SELECT * FROM broken_link_reports ORDER BY created_at DESC LIMIT 100").all();
  return jsonResponse({ items: res.results || [] });
}

export async function onRequestPatch({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (!auth.ok) return errorResponse(auth.status, auth.error);
  const body = await readJson(request);
  const id = String(body?.id || "").trim();
  const status = body?.status === "dismissed" ? "dismissed" : "resolved";
  if (!id) return errorResponse(400, "Report ID is required.");
  await env.DB.prepare(
    "UPDATE broken_link_reports SET status = ?, resolved_by = ?, resolved_at = datetime('now') WHERE id = ?"
  ).bind(status, auth.admin.sub, id).run();
  await logAdminActivity(env.DB, auth.admin.sub, `report_${status}`, "broken_link_report", id, {});
  return jsonResponse({ ok: true, id, status });
}
