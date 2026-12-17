import { jsonResponse, errorResponse } from "../../_lib/http.js";

export async function onRequestGet({ env, params }) {
  try {
    const db = env.DB;
    const slug = String(params?.slug || "").trim();
    const c = await db.prepare("SELECT * FROM collections WHERE slug = ? LIMIT 1").bind(slug).first();
    if (!c) return errorResponse(404, "Collection not found.");

    const filmsRes = await db.prepare(`
      SELECT f.*
      FROM films f
      JOIN collection_films cf ON cf.film_id = f.id
      WHERE cf.collection_id = ? AND f.status = 'published'
      ORDER BY cf.sort_order ASC, f.spine_number ASC
    `).bind(c.id).all();

    return jsonResponse({
      id: c.id,
      slug: c.slug,
      title: c.title,
      subtitle: c.subtitle,
      description: c.description,
      accentColor: c.accent_color,
      films: (filmsRes.results || []).map((f) => ({
        id: f.id,
        spineNumber: f.spine_number,
        slug: f.slug,
        title: f.title,
        releaseYear: f.release_year,
        country: f.country,
        language: f.language,
        runtimeMinutes: f.runtime_minutes,
        synopsis: f.synopsis,
        posterUrl: f.poster_url,
        directors: [],
      })),
    });
  } catch (err) {
    console.error("GET /api/collections/[slug] error:", err);
    return errorResponse(500, "Unable to load collection.");
  }
}
