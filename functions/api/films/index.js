import { jsonResponse, errorResponse } from "../../_lib/http.js";

export async function onRequestGet({ request, env }) {
  try {
    const db = env.DB;
    const url = new URL(request.url);
    const q = (url.searchParams.get("q") || "").trim().toLowerCase();
    const genre = (url.searchParams.get("genre") || "").trim().toLowerCase();
    const language = (url.searchParams.get("language") || "").trim().toLowerCase();
    const country = (url.searchParams.get("country") || "").trim().toLowerCase();
    const collection = (url.searchParams.get("collection") || "").trim().toLowerCase();
    const theme = (url.searchParams.get("theme") || "").trim().toLowerCase();
    const viewingType = (url.searchParams.get("viewingType") || "").trim().toLowerCase();
    const yearMin = url.searchParams.get("yearMin") ? Number(url.searchParams.get("yearMin")) : null;
    const yearMax = url.searchParams.get("yearMax") ? Number(url.searchParams.get("yearMax")) : null;
    const maxRuntime = url.searchParams.get("maxRuntime") ? Number(url.searchParams.get("maxRuntime")) : null;
    const sort = url.searchParams.get("sort") || "spine-asc";
    const page = Math.max(1, Number(url.searchParams.get("page") || 1));
    const limit = Math.min(60, Math.max(1, Number(url.searchParams.get("limit") || 24)));

    const [filmsRes, peopleRes, genresRes, themesRes, colsRes, linksRes] = await Promise.all([
      db.prepare("SELECT * FROM films WHERE status = 'published' ORDER BY spine_number ASC").all(),
      db.prepare("SELECT fp.film_id, fp.role, p.name FROM film_people fp JOIN people p ON p.id = fp.person_id ORDER BY fp.billing_order ASC").all(),
      db.prepare("SELECT fg.film_id, g.name FROM film_genres fg JOIN genres g ON g.id = fg.genre_id").all(),
      db.prepare("SELECT ft.film_id, t.name FROM film_themes ft JOIN themes t ON t.id = ft.theme_id").all(),
      db.prepare("SELECT cf.film_id, c.slug FROM collection_films cf JOIN collections c ON c.id = cf.collection_id").all(),
      db.prepare("SELECT film_id, viewing_type FROM viewing_links").all(),
    ]);

    const dirs = new Map(), castMap = new Map(), gMap = new Map(), tMap = new Map(), cMap = new Map(), vMap = new Map();
    for (const r of peopleRes.results || []) {
      const m = r.role === "director" ? dirs : castMap;
      m.set(r.film_id, [...(m.get(r.film_id) || []), r.name]);
    }
    for (const r of genresRes.results || []) gMap.set(r.film_id, [...(gMap.get(r.film_id) || []), r.name]);
    for (const r of themesRes.results || []) tMap.set(r.film_id, [...(tMap.get(r.film_id) || []), r.name]);
    for (const r of colsRes.results || []) cMap.set(r.film_id, [...(cMap.get(r.film_id) || []), r.slug]);
    for (const r of linksRes.results || []) vMap.set(r.film_id, [...(vMap.get(r.film_id) || []), r.viewing_type]);

    const allEnriched = (filmsRes.results || []).map((f) => ({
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
      isFeatured: Boolean(f.is_featured),
      isUnderrated: Boolean(f.is_underrated),
      dateAdded: f.date_added,
      directors: dirs.get(f.id) || [],
      cast: castMap.get(f.id) || [],
      genres: gMap.get(f.id) || [],
      themes: tMap.get(f.id) || [],
      collections: cMap.get(f.id) || [],
      viewingTypes: [...new Set(vMap.get(f.id) || [])],
    }));

    const facets = {
      genres: [...new Set(allEnriched.flatMap((f) => f.genres))].sort(),
      languages: [...new Set(allEnriched.map((f) => f.language))].sort(),
      countries: [...new Set(allEnriched.map((f) => f.country))].sort(),
      themes: [...new Set(allEnriched.flatMap((f) => f.themes))].sort(),
    };

    let filtered = allEnriched;
    if (q) {
      filtered = filtered.filter((f) =>
        f.title.toLowerCase().includes(q) ||
        (f.originalTitle || "").toLowerCase().includes(q) ||
        f.directors.some((d) => d.toLowerCase().includes(q)) ||
        f.cast.some((c) => c.toLowerCase().includes(q)) ||
        f.genres.some((g) => g.toLowerCase().includes(q)) ||
        f.themes.some((t) => t.toLowerCase().includes(q)) ||
        f.language.toLowerCase().includes(q) ||
        f.country.toLowerCase().includes(q)
      );
    }
    if (genre) filtered = filtered.filter((f) => f.genres.some((g) => g.toLowerCase() === genre));
    if (language) filtered = filtered.filter((f) => f.language.toLowerCase() === language);
    if (country) filtered = filtered.filter((f) => f.country.toLowerCase() === country);
    if (collection) filtered = filtered.filter((f) => f.collections.includes(collection));
    if (theme) filtered = filtered.filter((f) => f.themes.some((t) => t.toLowerCase() === theme));
    if (viewingType) filtered = filtered.filter((f) => f.viewingTypes.includes(viewingType));
    if (yearMin) filtered = filtered.filter((f) => f.releaseYear >= yearMin);
    if (yearMax) filtered = filtered.filter((f) => f.releaseYear <= yearMax);
    if (maxRuntime) filtered = filtered.filter((f) => f.runtimeMinutes <= maxRuntime);

    if (sort === "year-desc") filtered.sort((a, b) => b.releaseYear - a.releaseYear);
    else if (sort === "year-asc") filtered.sort((a, b) => a.releaseYear - b.releaseYear);
    else if (sort === "title-asc") filtered.sort((a, b) => a.title.localeCompare(b.title));
    else if (sort === "runtime-asc") filtered.sort((a, b) => a.runtimeMinutes - b.runtimeMinutes);
    else if (sort === "recent") filtered.sort((a, b) => String(b.dateAdded).localeCompare(String(a.dateAdded)) || b.spineNumber - a.spineNumber);
    else filtered.sort((a, b) => a.spineNumber - b.spineNumber);

    const total = filtered.length;
    const start = (page - 1) * limit;
    return jsonResponse(
      { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)), items: filtered.slice(start, start + limit), facets },
      200,
      { "Cache-Control": "public, max-age=30, s-maxage=60" }
    );
  } catch (err) {
    console.error("GET /api/films error:", err);
    return errorResponse(500, "Unable to load film catalogue.");
  }
}
