import { jsonResponse, errorResponse } from "../../_lib/http.js";

export async function onRequestGet({ env, params }) {
  try {
    const db = env.DB;
    const slug = String(params?.slug || "").trim();
    const f = await db.prepare("SELECT * FROM films WHERE slug = ? AND status = 'published' LIMIT 1").bind(slug).first();
    if (!f) return errorResponse(404, "Film not found.");

    const [peopleRes, genresRes, themesRes, colsRes, linksRes, relatedRes] = await Promise.all([
      db.prepare("SELECT fp.role, p.name FROM film_people fp JOIN people p ON p.id = fp.person_id WHERE fp.film_id = ? ORDER BY fp.billing_order ASC").bind(f.id).all(),
      db.prepare("SELECT g.name FROM film_genres fg JOIN genres g ON g.id = fg.genre_id WHERE fg.film_id = ?").bind(f.id).all(),
      db.prepare("SELECT t.name FROM film_themes ft JOIN themes t ON t.id = ft.theme_id WHERE ft.film_id = ?").bind(f.id).all(),
      db.prepare("SELECT c.slug, c.title FROM collection_films cf JOIN collections c ON c.id = cf.collection_id WHERE cf.film_id = ?").bind(f.id).all(),
      db.prepare("SELECT id, platform_name, url, viewing_type, regional_availability, last_verified_at FROM viewing_links WHERE film_id = ? ORDER BY created_at ASC").bind(f.id).all(),
      db.prepare(`
        SELECT DISTINCT f2.id, f2.spine_number, f2.slug, f2.title, f2.release_year, f2.country, f2.language, f2.runtime_minutes, f2.poster_url
        FROM films f2
        JOIN film_genres fg2 ON fg2.film_id = f2.id
        WHERE f2.status = 'published' AND f2.id != ?
          AND fg2.genre_id IN (SELECT genre_id FROM film_genres WHERE film_id = ?)
        ORDER BY f2.spine_number ASC
        LIMIT 6
      `).bind(f.id, f.id).all(),
    ]);

    const people = peopleRes.results || [];
    return jsonResponse({
      id: f.id,
      spineNumber: f.spine_number,
      slug: f.slug,
      title: f.title,
      originalTitle: f.original_title,
      releaseYear: f.release_year,
      country: f.country,
      language: f.language,
      runtimeMinutes: f.runtime_minutes,
      synopsis: f.synopsis,
      editorialNote: f.editorial_note,
      posterUrl: f.poster_url,
      trailerUrl: f.trailer_url,
      isFeatured: Boolean(f.is_featured),
      isUnderrated: Boolean(f.is_underrated),
      dateAdded: f.date_added,
      directors: people.filter((p) => p.role === "director").map((p) => p.name),
      cast: people.filter((p) => p.role === "cast").map((p) => p.name),
      genres: (genresRes.results || []).map((g) => g.name),
      themes: (themesRes.results || []).map((t) => t.name),
      collections: (colsRes.results || []).map((c) => c.slug),
      viewingLinks: (linksRes.results || []).map((l) => ({
        id: l.id,
        platformName: l.platform_name,
        url: l.url,
        viewingType: l.viewing_type,
        regionalAvailability: l.regional_availability,
        lastVerifiedAt: l.last_verified_at,
      })),
      related: (relatedRes.results || []).map((r) => ({
        id: r.id,
        spineNumber: r.spine_number,
        slug: r.slug,
        title: r.title,
        releaseYear: r.release_year,
        country: r.country,
        language: r.language,
        runtimeMinutes: r.runtime_minutes,
        posterUrl: r.poster_url,
        directors: [],
      })),
    });
  } catch (err) {
    console.error("GET /api/films/[slug] error:", err);
    return errorResponse(500, "Unable to load film details.");
  }
}
