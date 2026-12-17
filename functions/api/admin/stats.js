import { jsonResponse, errorResponse } from "../../_lib/http.js";
import { requireAdmin } from "../../_lib/auth.js";

export async function onRequestGet({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (!auth.ok) return errorResponse(auth.status, auth.error);
  const db = env.DB;
  const [films, cols, subs, reps, links] = await Promise.all([
    db.prepare("SELECT COUNT(*) AS c FROM films WHERE status = 'published'").first(),
    db.prepare("SELECT COUNT(*) AS c FROM collections").first(),
    db.prepare("SELECT COUNT(*) AS c FROM community_submissions WHERE status = 'pending'").first(),
    db.prepare("SELECT COUNT(*) AS c FROM broken_link_reports WHERE status = 'open'").first(),
    db.prepare("SELECT COUNT(*) AS c FROM viewing_links").first(),
  ]);
  return jsonResponse({
    publishedFilms: Number(films?.c || 0),
    collections: Number(cols?.c || 0),
    pendingSubmissions: Number(subs?.c || 0),
    openReports: Number(reps?.c || 0),
    viewingLinks: Number(links?.c || 0),
  });
}
