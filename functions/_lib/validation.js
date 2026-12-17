export const VALID_VIEWING_TYPES = new Set(["free", "subscription", "rental", "purchase"]);

export function slugify(input) {
  return String(input || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "item";
}

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function isValidHttpsUrl(url) {
  if (!url) return false;
  try {
    const u = new URL(String(url).trim());
    return u.protocol === "https:";
  } catch {
    return false;
  }
}

export function parseList(val) {
  if (Array.isArray(val)) return val.map((x) => String(x).trim()).filter(Boolean);
  if (typeof val === "string") return val.split(",").map((x) => x.trim()).filter(Boolean);
  return [];
}

export function validateFilmPayload(body) {
  const title = String(body?.title || "").trim();
  const originalTitle = body?.originalTitle ? String(body.originalTitle).trim() : null;
  const releaseYear = Number(body?.releaseYear);
  const country = String(body?.country || "").trim();
  const language = String(body?.language || "").trim();
  const runtimeMinutes = Number(body?.runtimeMinutes);
  const synopsis = String(body?.synopsis || "").trim();
  const editorialNote = body?.editorialNote ? String(body.editorialNote).trim() : null;
  const posterUrl = body?.posterUrl ? String(body.posterUrl).trim() : null;
  const trailerUrl = body?.trailerUrl ? String(body.trailerUrl).trim() : null;
  const status = body?.status === "draft" ? "draft" : "published";

  if (title.length < 1 || title.length > 200) return { ok: false, error: "Title must be 1–200 characters." };
  if (!Number.isInteger(releaseYear) || releaseYear < 1888 || releaseYear > 2100) return { ok: false, error: "Release year must be between 1888 and 2100." };
  if (country.length < 1 || country.length > 100) return { ok: false, error: "Country is required." };
  if (language.length < 1 || language.length > 100) return { ok: false, error: "Language is required." };
  if (!Number.isInteger(runtimeMinutes) || runtimeMinutes < 1 || runtimeMinutes > 1200) return { ok: false, error: "Runtime must be between 1 and 1200 minutes." };
  if (synopsis.length < 10 || synopsis.length > 2000) return { ok: false, error: "Synopsis must be 10–2000 characters." };
  if (posterUrl && !isValidHttpsUrl(posterUrl)) return { ok: false, error: "Poster URL must be a valid https:// URL." };
  if (trailerUrl && !isValidHttpsUrl(trailerUrl)) return { ok: false, error: "Trailer URL must be a valid https:// URL." };

  const directors = parseList(body?.directors || body?.director);
  if (!directors.length) return { ok: false, error: "At least one director is required." };

  const viewingLinks = [];
  if (Array.isArray(body?.viewingLinks)) {
    for (const l of body.viewingLinks) {
      const platformName = String(l?.platformName || "").trim();
      const url = String(l?.url || "").trim();
      const viewingType = String(l?.viewingType || "").trim().toLowerCase();
      const region = String(l?.regionalAvailability || l?.region || "Global").trim();
      if (!platformName || !isValidHttpsUrl(url)) return { ok: false, error: "Each viewing link requires a platform name and valid https:// URL." };
      if (!VALID_VIEWING_TYPES.has(viewingType)) return { ok: false, error: `Invalid viewing type: ${viewingType}` };
      viewingLinks.push({
        id: l?.id || null,
        platformName,
        url,
        viewingType,
        region,
        lastVerified: l?.lastVerifiedAt || new Date().toISOString(),
      });
    }
  }

  return {
    ok: true,
    data: {
      title,
      originalTitle,
      releaseYear,
      country,
      language,
      runtimeMinutes,
      synopsis,
      editorialNote,
      posterUrl,
      trailerUrl,
      isFeatured: Boolean(body?.isFeatured),
      isUnderrated: Boolean(body?.isUnderrated),
      status,
      directors,
      cast: parseList(body?.cast),
      genres: parseList(body?.genres),
      themes: parseList(body?.themes),
      collections: parseList(body?.collections),
      viewingLinks,
    },
  };
}

export function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i], next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') { cell += '"'; i++; }
      else if (ch === '"') { inQuotes = false; }
      else { cell += ch; }
    } else {
      if (ch === '"') inQuotes = true;
      else if (ch === ",") { row.push(cell.trim()); cell = ""; }
      else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && next === "\n") i++;
        row.push(cell.trim()); cell = "";
        if (row.some(Boolean)) rows.push(row);
        row = [];
      } else { cell += ch; }
    }
  }
  if (cell.length || row.length) {
    row.push(cell.trim());
    if (row.some(Boolean)) rows.push(row);
  }
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.toLowerCase().trim());
  return rows.slice(1).map((r) => {
    const obj = {};
    headers.forEach((h, idx) => { obj[h] = r[idx] || ""; });
    return obj;
  });
}
