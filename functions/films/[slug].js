import { escapeHtml } from "../_lib/validation.js";

export async function onRequestGet({ request, env, params }) {
  const siteUrl = (env.SITE_URL || new URL(request.url).origin).replace(/\/$/, "");
  const assetRes = await env.ASSETS.fetch(new Request(new URL("/index.html", request.url)));
  let html = await assetRes.text();

  try {
    const slug = String(params?.slug || "").trim();
    const f = await env.DB.prepare("SELECT * FROM films WHERE slug = ? AND status = 'published' LIMIT 1").bind(slug).first();
    if (f) {
      const dirsRes = await env.DB.prepare(
        "SELECT p.name FROM film_people fp JOIN people p ON p.id = fp.person_id WHERE fp.film_id = ? AND fp.role = 'director'"
      ).bind(f.id).all();
      const directors = (dirsRes.results || []).map((d) => d.name);
      const pageTitle = `${f.title} (${f.release_year}) — Cinémoire`;
      const desc = (f.synopsis || "An independent digital cinema archive.").slice(0, 160);
      const canonical = `${siteUrl}/films/${encodeURIComponent(f.slug)}`;
      const jsonLd = {
        "@context": "https://schema.org",
        "@type": "Movie",
        name: f.title,
        datePublished: String(f.release_year),
        duration: `PT${f.runtime_minutes}M`,
        inLanguage: f.language,
        countryOfOrigin: f.country,
        description: f.synopsis,
        url: canonical,
        ...(f.poster_url ? { image: f.poster_url } : {}),
        ...(directors.length ? { director: directors.map((name) => ({ "@type": "Person", name })) } : {}),
      };
      const headTags = `
        <title>${escapeHtml(pageTitle)}</title>
        <meta name="description" content="${escapeHtml(desc)}" />
        <link rel="canonical" href="${escapeHtml(canonical)}" />
        <meta property="og:title" content="${escapeHtml(pageTitle)}" />
        <meta property="og:description" content="${escapeHtml(desc)}" />
        <meta property="og:type" content="video.movie" />
        <meta property="og:url" content="${escapeHtml(canonical)}" />
        ${f.poster_url ? `<meta property="og:image" content="${escapeHtml(f.poster_url)}" />` : ""}
        <meta name="twitter:card" content="summary_large_image" />
        <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
      `;
      html = html.replace(/<!-- SEO_HEAD_START -->[\s\S]*?<!-- SEO_HEAD_END -->/, headTags);
    }
  } catch (err) {
    console.error("SSR /films/[slug] fallback:", err);
  }

  return new Response(html, {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=60" },
  });
}
