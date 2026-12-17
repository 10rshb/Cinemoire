import { jsonResponse, errorResponse, readJson } from "../../_lib/http.js";
import { requireAdmin, logAdminActivity } from "../../_lib/auth.js";
import { slugify } from "../../_lib/validation.js";

export async function onRequestGet({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (!auth.ok) return errorResponse(auth.status, auth.error);
  const res = await env.DB.prepare("SELECT * FROM collections ORDER BY display_order ASC").all();
  return jsonResponse({ items: res.results || [] });
}

export async function onRequestPost({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (!auth.ok) return errorResponse(auth.status, auth.error);
  const body = await readJson(request);
  const title = String(body?.title || "").trim();
  if (!title) return errorResponse(400, "Collection title is required.");
  const slug = slugify(body?.slug || title);
  const id = `col-${slug}`;
  await env.DB.prepare(
    "INSERT INTO collections (id, slug, title, subtitle, description, accent_color) VALUES (?, ?, ?, ?, ?, ?)"
  ).bind(id, slug, title, body?.subtitle || null, body?.description || null, body?.accentColor || "#C2A267").run();
  await logAdminActivity(env.DB, auth.admin.sub, "create_collection", "collection", id, { title });
  return jsonResponse({ id, slug }, 201);
}
