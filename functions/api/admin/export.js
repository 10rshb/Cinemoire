import { jsonResponse, errorResponse } from "../../_lib/http.js";
import { requireAdmin } from "../../_lib/auth.js";

export async function onRequestGet({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (!auth.ok) return errorResponse(auth.status, auth.error);
  const db = env.DB;
  const [films, collections, links] = await Promise.all([
    db.prepare("SELECT * FROM films ORDER BY spine_number ASC").all(),
    db.prepare("SELECT * FROM collections ORDER BY display_order ASC").all(),
    db.prepare("SELECT * FROM viewing_links").all(),
  ]);
  return jsonResponse({
    exportedAt: new Date().toISOString(),
    films: films.results || [],
    collections: collections.results || [],
    viewingLinks: links.results || [],
  });
}
