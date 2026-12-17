import { escapeHtml } from "../_lib/validation.js";

export async function onRequestGet({ request, env, params }) {
  const siteUrl = (env.SITE_URL || new URL(request.url).origin).replace(/\/$/, "");
  const assetRes = await env.ASSETS.fetch(new Request(new URL("/index.html", request.url)));
  let html = await assetRes.text();

  try {
    const slug = String(params?.slug || "").trim();
    const c = await env.DB.prepare("SELECT * FROM collections WHERE slug = ? LIMIT 1").bind(slug).first();
    if (c) {
      const pageTitle = `${c.title} — Cinémoire Curated Collection`;
      const desc = (c.description || c.subtitle || "Curated cinema collection on Cinémoire.").slice(0, 160);
      const canonical = `${siteUrl}/collections/${encodeURIComponent(c.slug)}`;
      const headTags = `
        <title>${escapeHtml(pageTitle)}</title>
        <meta name="description" content="${escapeHtml(desc)}" />
        <link rel="canonical" href="${escapeHtml(canonical)}" />
        <meta property="og:title" content="${escapeHtml(pageTitle)}" />
        <meta property="og:description" content="${escapeHtml(desc)}" />
        <meta property="og:type" content="website" />
        <meta property="og:url" content="${escapeHtml(canonical)}" />
      `;
      html = html.replace(/<!-- SEO_HEAD_START -->[\s\S]*?<!-- SEO_HEAD_END -->/, headTags);
    }
  } catch (err) {
    console.error("SSR /collections/[slug] fallback:", err);
  }

  return new Response(html, {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=60" },
  });
}
