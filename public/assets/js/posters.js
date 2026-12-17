const CACHE_KEY = "cinemoire_poster_cache_v1";
const cache = (() => { try { return JSON.parse(localStorage.getItem(CACHE_KEY) || "{}"); } catch { return {}; } })();
const inFlight = new Set();
const queue = [];
let active = 0;

function saveCache() {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); } catch {}
}

function fetchItunesJsonp(term) {
  return new Promise((resolve) => {
    const cb = "__cm_it_" + Math.random().toString(36).slice(2, 10);
    let done = false;
    const s = document.createElement("script");
    const clean = () => { if (s.parentNode) s.parentNode.removeChild(s); try { delete window[cb]; } catch {} };
    const t = setTimeout(() => { if (!done) { done = true; clean(); resolve(null); } }, 5000);
    window[cb] = (d) => { if (!done) { done = true; clearTimeout(t); clean(); resolve(d); } };
    s.onerror = () => { if (!done) { done = true; clearTimeout(t); clean(); resolve(null); } };
    s.src = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=movie&entity=movie&limit=5&callback=${cb}`;
    document.head.appendChild(s);
  });
}

async function resolvePoster(id, title, year) {
  if (cache[id]) return cache[id];
  try {
    const data = await fetchItunesJsonp(`${title} ${year}`);
    const list = data?.results || [];
    const nt = title.toLowerCase().replace(/[^a-z0-9]/g, "");
    const m = list.find((r) => String(r.trackName || "").toLowerCase().replace(/[^a-z0-9]/g, "").includes(nt));
    if (m?.artworkUrl100) {
      const hi = m.artworkUrl100.replace(/^http:/, "https:").replace(/\d+x\d+bb/, "600x900bb");
      cache[id] = hi; saveCache(); return hi;
    }
  } catch {}
  try {
    const url = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(`${title} ${year} film`)}&gsrlimit=3&prop=pageimages&piprop=thumbnail&pithumbsize=500&pilicense=any&format=json&origin=*`;
    const res = await fetch(url);
    if (res.ok) {
      const data = await res.json();
      const pages = Object.values(data?.query?.pages || {}).sort((a, b) => (a.index || 99) - (b.index || 99));
      const hit = pages.find((p) => p.thumbnail?.source && !/\.svg$/i.test(p.thumbnail.source));
      if (hit) { cache[id] = hit.thumbnail.source; saveCache(); return hit.thumbnail.source; }
    }
  } catch {}
  return null;
}

function apply(id, url) {
  if (!url) return;
  document.querySelectorAll(`[data-poster-slot="${id}"]`).forEach((slot) => {
    if (slot.dataset.loaded === "1") return;
    const img = document.createElement("img");
    img.referrerPolicy = "no-referrer";
    img.src = url;
    img.alt = `${slot.dataset.title || "Film"} official poster`;
    img.loading = "lazy";
    img.className = "poster-art absolute inset-0 z-[5] w-full h-full object-cover opacity-0";
    img.onload = () => { img.classList.remove("opacity-0"); slot.dataset.loaded = "1"; };
    img.onerror = () => img.remove();
    slot.appendChild(img);
  });
}

function pump() {
  while (active < 4 && queue.length) {
    const item = queue.shift();
    if (inFlight.has(item.id)) continue;
    inFlight.add(item.id); active++;
    resolvePoster(item.id, item.title, item.year).then((u) => apply(item.id, u)).finally(() => {
      inFlight.delete(item.id); active--; pump();
    });
  }
}

export function getCachedPoster(id) { return cache[id] || ""; }

export function hydratePosters() {
  const slots = document.querySelectorAll("[data-poster-slot]");
  if (!slots.length) return;
  const obs = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      obs.unobserve(e.target);
      const { posterSlot: id, title, year, loaded } = e.target.dataset;
      if (!id || loaded === "1") return;
      if (cache[id]) apply(id, cache[id]);
      else { queue.push({ id, title, year }); pump(); }
    });
  }, { rootMargin: "240px 0px" });
  slots.forEach((s) => {
    if (s.dataset.loaded === "1") return;
    if (cache[s.dataset.posterSlot]) apply(s.dataset.posterSlot, cache[s.dataset.posterSlot]);
    else obs.observe(s);
  });
}
