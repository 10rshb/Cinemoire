import { jsonResponse, errorResponse } from "../../_lib/http.js";

export async function onRequestGet({ env }) {
  try {
    const res = await env.DB.prepare(`
      SELECT c.*, COUNT(cf.film_id) AS film_count
      FROM collections c
      LEFT JOIN collection_films cf ON cf.collection_id = c.id
      LEFT JOIN films f ON f.id = cf.film_id AND f.status = 'published'
      GROUP BY c.id
      ORDER BY c.display_order ASC, c.title ASC
    `).all();
    return jsonResponse({
      items: (res.results || []).map((c) => ({
        id: c.id,
        slug: c.slug,
        title: c.title,
        subtitle: c.subtitle,
        description: c.description,
        accentColor: c.accent_color,
        filmCount: Number(c.film_count || 0),
      })),
    }, 200, { "Cache-Control": "public, max-age=60" });
  } catch (err) {
    console.error("GET /api/collections error:", err);
    return errorResponse(500, "Unable to load collections.");
  }
}
