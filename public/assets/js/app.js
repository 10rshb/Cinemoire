import { setupTitles } from "./tmdb-bundle.js";
import { apiRequest } from "./api.js";
import { hydratePosters, getCachedPoster } from "./posters.js";

const WL_KEY = "cinemoire_guest_watchlist_v1";
const state = {
  watchlist: (() => { try { return JSON.parse(localStorage.getItem(WL_KEY) || "[]"); } catch { return []; } })(),
  filters: { q: "", genre: "", language: "", country: "", collection: "", viewingType: "", maxRuntime: "", sort: "spine-asc", page: 1 },
  admin: null,
  adminTab: "overview",
};

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fmtTime = (m) => { const n = Number(m); return n ? (Math.floor(n / 60) ? `${Math.floor(n / 60)}h ${n % 60}m` : `${n}m`) : "—"; };

function toast(msg, type = "info") {
  const c = document.getElementById("toast-container");
  if (!c) return;
  const el = document.createElement("div");
  el.className = `pointer-events-auto bg-slatepaper border ${type === "error" ? "border-vermilion" : "border-brass"} px-4 py-3 text-xs text-bone shadow-xl`;
  el.textContent = msg;
  c.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

function saveWatchlist() {
  try { localStorage.setItem(WL_KEY, JSON.stringify(state.watchlist)); } catch {}
  const el = document.getElementById("nav-watchlist-count");
  if (el) el.textContent = String(state.watchlist.length);
}

function toggleWatchlist(film) {
  const exists = state.watchlist.some((x) => x.slug === film.slug);
  state.watchlist = exists ? state.watchlist.filter((x) => x.slug !== film.slug) : [film, ...state.watchlist];
  saveWatchlist();
  toast(exists ? "Removed from guest watchlist" : "Saved to guest watchlist");
  render();
}

function navigate(path) {
  if (window.location.pathname !== path) window.history.pushState({}, "", path);
  render();
  window.scrollTo({ top: 0, behavior: "instant" });
}

function posterHtml(f) {
  const src = f.posterUrl || getCachedPoster(f.id);
  return `
    <div class="poster-frame w-full" data-poster-slot="${esc(f.id)}" data-title="${esc(f.title)}" data-year="${esc(f.releaseYear)}" ${src ? 'data-loaded="1"' : ""}>
      <div class="absolute top-2 left-2 z-10 px-1.5 py-0.5 bg-obsidian/85 border hairline mono-meta text-[9px] text-bone">NO. ${esc(f.spineNumber || "000")}</div>
      ${src
        ? `<img src="${esc(src)}" alt="${esc(f.title)} official poster" referrerpolicy="no-referrer" loading="lazy" class="poster-art w-full h-full object-cover" />`
        : `<div class="w-full h-full flex flex-col justify-between p-4 bg-slatepaper">
             <div class="mt-6 mono-meta text-[9px] text-dim text-center">${esc((f.directors || []).join(", ").toUpperCase())}</div>
             <div class="editorial-serif text-xl text-center text-bone">${esc(f.title)}</div>
             <div class="mono-meta text-[9px] text-brass text-center">${esc(f.releaseYear)} · ${esc(f.country)}</div>
           </div>`}
    </div>`;
}

function readCollections(data) {
  const collections = data?.items ?? data?.collections;
  if (!Array.isArray(collections)) throw new Error("Unexpected collections response.");
  return collections;
}

function filmCard(f) {
  const saved = state.watchlist.some((x) => x.slug === f.slug);
  return `
    <article class="poster-card group flex flex-col">
      <a href="/films/${esc(f.slug)}" data-link class="block">${posterHtml(f)}</a>
      <div class="pt-3 flex-1 flex flex-col justify-between gap-2">
        <div>
          <div class="mono-meta text-[10px] text-dim flex justify-between">
            <span>${esc(f.releaseYear)} · ${esc(String(f.language || "—").split("/")[0].trim().toUpperCase())}</span>
            <span>${esc(f.runtimeMinutes)}M</span>
          </div>
          <a href="/films/${esc(f.slug)}" data-link class="block mt-1 editorial-serif text-xl leading-tight text-bone group-hover:text-brass">${esc(f.title)}</a>
          <div class="text-xs text-ash mt-0.5">${esc((f.directors || []).join(", "))}</div>
        </div>
        <div class="pt-2 border-t hairline flex justify-between items-center text-[10px] mono-meta">
          <span class="text-dim truncate">${esc((f.genres || [])[0] || "Cinema")}</span>
          <button type="button" data-wl-slug="${esc(f.slug)}" data-wl-title="${esc(f.title)}" data-wl-year="${esc(f.releaseYear)}" data-wl-id="${esc(f.id)}" class="${saved ? "text-brass" : "text-dim hover:text-bone"}">${saved ? "★ SAVED" : "+ LIST"}</button>
        </div>
      </div>
    </article>`;
}

function publicSearchBar(label) {
  return `<form role="search" aria-label="${label}" class="archive-find">
    <div class="archive-line">
      <input type="search" aria-label="Search movies, directors, actors or genres" placeholder="Search movies, directors, actors, genres…" maxlength="180" autocomplete="off">
      <button type="submit" aria-label="Search catalogue"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10" cy="10" r="7.5"/><path d="M16 16l6 6"/></svg></button>
    </div>
    <div class="archive-hits" aria-live="polite"></div>
  </form>`;
}

function bindPublicSearch(form, close) {
  if (!form) return;
  const input = form.querySelector("input");
  const hits = form.querySelector(".archive-hits");
  let timer, controller;
  function reset() {
    clearTimeout(timer);
    controller?.abort();
    hits.innerHTML = "";
  }
  function submit() {
    const q = input.value.trim();
    if (!q) return input.focus();
    reset();
    state.filters = { q, page:1, sort:"spine-asc" };
    navigate("/films");
  }
  form.onsubmit = e => { e.preventDefault(); submit(); };
  form.onkeydown = e => {
    if (e.key === "Escape") {
      e.preventDefault();
      reset();
      if (close) close();
      else { input.value = ""; input.focus(); }
    }
  };
  input.oninput = () => {
    reset();
    const q = input.value.trim();
    if (!q) return;
    controller = new AbortController();
    const signal = controller.signal;
    timer = setTimeout(async () => {
      hits.textContent = "Searching…";
      try {
        const data = await apiRequest("/api/films?limit=5&q=" + encodeURIComponent(q), {signal});
        if (signal.aborted || !form.isConnected) return;
        if (!data.items.length) {
          hits.textContent = "No films found. Try another title, actor or director.";
          return;
        }
        hits.innerHTML = data.items.map(f => `<a data-link href="/films/${encodeURIComponent(f.slug)}">
          <span><strong class="editorial-serif">${esc(f.title)}</strong> <small class="mono-meta text-brass">${esc(f.releaseYear)}</small>
          <span class="block text-ash">${esc((f.directors || []).join(", "))}</span></span><span aria-hidden="true" class="text-brass">↗</span></a>`).join("") +
          `<button type="submit" class="text-brass py-3">View all results (${Number(data.total)}) →</button>`;
      } catch {
        if (!signal.aborted) hits.textContent = "Suggestions unavailable. Press Enter to search the catalogue.";
      }
    }, 250);
  };
  return reset;
}

async function renderHome(root) {
  root.innerHTML = `<div class="max-w-[1440px] mx-auto px-4 sm:px-8 py-20 mono-meta text-xs text-dim">LOADING ARCHIVE...</div>`;
  try {
    const [filmsRes, colsRes] = await Promise.all([
      apiRequest("/api/films?limit=12&sort=recent"),
      apiRequest("/api/collections"),
    ]);
    const films = filmsRes.items || [];
    const featured = films.find((f) => f.isFeatured) || films[0];
    const collections = readCollections(colsRes);

    root.innerHTML = `
      ${featured ? `
        <section class="relative border-b hairline overflow-hidden">
          <div class="absolute inset-0">
            <img src="/assets/img/hero-zone.jpg" alt="Cinémoire featured cinema still" class="w-full h-full object-cover opacity-45" />
            <div class="absolute inset-0 bg-gradient-to-t from-obsidian via-obsidian/70 to-obsidian/35"></div>
          </div>
          <div class="relative max-w-[1440px] mx-auto px-4 sm:px-8 py-16 sm:py-24 max-w-4xl space-y-5">
            <div class="mono-meta text-[11px] text-brass">FEATURED SCREENING · SPINE NO. ${esc(featured.spineNumber)} · ${esc(featured.releaseYear)}</div>
            <h1 class="editorial-serif text-5xl sm:text-7xl text-bone leading-none">${esc(featured.title)}</h1>
            <p class="text-sm text-ash">${esc((featured.directors || []).join(", "))} · ${esc(featured.country)} · ${fmtTime(featured.runtimeMinutes)}</p>
            <p class="text-base text-bone/85 max-w-2xl leading-relaxed">${esc(featured.editorialNote || featured.synopsis)}</p>
            <div class="flex flex-wrap gap-3 pt-2">
              <a href="/films/${esc(featured.slug)}" data-link class="px-6 py-3 bg-bone text-obsidian mono-meta text-xs hover:bg-brass">OPEN FILM DOSSIER →</a>
              <a href="/films" data-link class="px-5 py-3 border hairline text-bone mono-meta text-xs hover:border-brass">BROWSE ALL (${filmsRes.total})</a>
            </div>
          </div>
        </section>` : ""}

      <div class="border-b hairline" id="home-search">${publicSearchBar("Homepage catalogue search")}</div>
      <section class="max-w-[1440px] mx-auto px-4 sm:px-8 py-14 border-b hairline">
        <div class="flex justify-between items-end mb-8">
          <div>
            <div class="mono-meta text-[10px] text-brass">RECENTLY ADDED</div>
            <h2 class="editorial-serif text-4xl text-bone">Latest in the Archive</h2>
          </div>
          <a href="/films" data-link class="mono-meta text-xs text-ash hover:text-bone">VIEW CATALOGUE →</a>
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-5">${films.slice(0, 6).map(filmCard).join("")}</div>
      </section>

      <section class="max-w-[1440px] mx-auto px-4 sm:px-8 py-16">
        <div class="mono-meta text-[10px] text-brass mb-1">EDITORIAL DISCOVERY</div>
        <h2 class="editorial-serif text-4xl text-bone mb-8">Curated Collections</h2>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 border-t border-l hairline">
          ${collections.map((c, i) => `
            <a href="/collections/${esc(c.slug)}" data-link class="p-6 border-r border-b hairline hover:bg-slatepaper transition-colors flex flex-col justify-between gap-4">
              <div>
                <div class="mono-meta text-[10px] text-dim flex justify-between mb-2">
                  <span>INDEX ${String(i + 1).padStart(2, "0")}</span>
                  <span class="text-brass">${c.filmCount} FILMS</span>
                </div>
                <h3 class="editorial-serif text-2xl text-bone">${esc(c.title)}</h3>
                <p class="text-xs text-ash mt-2">${esc(c.subtitle)}</p>
              </div>
              <span class="mono-meta text-[10px] text-dim">EXPLORE →</span>
            </a>`).join("")}
        </div>
      </section>`;
    bindPublicSearch(root.querySelector("#home-search form"));
    hydratePosters();
  } catch (err) {
    root.innerHTML = `<div class="max-w-xl mx-auto px-4 py-24 text-center space-y-3"><div class="mono-meta text-xs text-vermilion">DATABASE CONNECTION ERROR</div><p class="text-sm text-ash">${esc(err.message)}</p></div>`;
  }
}

async function renderCatalogue(root) {
  root.innerHTML = `<div class="max-w-[1440px] mx-auto px-4 sm:px-8 py-16 mono-meta text-xs text-dim">QUERYING CATALOGUE...</div>`;
  const f = state.filters;
  const params = new URLSearchParams();
  Object.entries(f).forEach(([k, v]) => { if (v) params.set(k, String(v)); });
  params.set("limit", "24");

  try {
    const [res, colsRes] = await Promise.all([apiRequest(`/api/films?${params}`), apiRequest("/api/collections")]);
    root.innerHTML = `
      <div class="max-w-[1440px] mx-auto px-4 sm:px-8 py-12 space-y-8">
        <div class="flex flex-wrap justify-between items-end gap-4 pb-6 border-b hairline">
          <div>
            <div class="mono-meta text-[10px] text-brass">COMPLETE CATALOGUE</div>
            <h1 class="editorial-serif text-5xl text-bone">Film Archive</h1>
          </div>
          <div class="mono-meta text-xs text-ash">${res.total} MATCHING FILMS · PAGE ${res.page} OF ${res.totalPages}</div>
        </div>

        <form id="cat-filter-form" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 pb-6 border-b hairline">
          <input name="q" value="${esc(f.q)}" placeholder="Title, director, cast, language..." class="lg:col-span-2 px-3 py-2 text-sm" />
          <select name="genre" class="px-3 py-2 text-xs">
            <option value="">Genre: All</option>
            ${(res.facets?.genres || []).map((g) => `<option value="${esc(g)}" ${f.genre === g ? "selected" : ""}>${esc(g)}</option>`).join("")}
          </select>
          <select name="collection" class="px-3 py-2 text-xs">
            <option value="">Collection: All</option>
            ${readCollections(colsRes).map((c) => `<option value="${esc(c.slug)}" ${f.collection === c.slug ? "selected" : ""}>${esc(c.title)}</option>`).join("")}
          </select>
          <select name="viewingType" class="px-3 py-2 text-xs">
            <option value="">Viewing: All</option>
            <option value="free" ${f.viewingType === "free" ? "selected" : ""}>Free</option>
            <option value="subscription" ${f.viewingType === "subscription" ? "selected" : ""}>Subscription</option>
            <option value="rental" ${f.viewingType === "rental" ? "selected" : ""}>Rental</option>
            <option value="purchase" ${f.viewingType === "purchase" ? "selected" : ""}>Purchase</option>
          </select>
           
          ${[["language","Language","languages"],["country","Country","countries"],["theme","Theme","themes"]].map(([key,label,facet])=>`<select name="${key}" aria-label="${label}" class="px-3 py-2 text-xs"><option value="">${label}: All</option>${(res.facets?.[facet]||[]).filter(Boolean).map(v=>`<option value="${esc(v)}" ${f[key]===v?"selected":""}>${esc(v)}</option>`).join("")}</select>`).join("")}
          <input name="yearMin" type="number" min="1888" max="2100" aria-label="From year" placeholder="From year" value="${esc(f.yearMin||"")}" class="px-3 py-2 text-xs"/>
          <input name="yearMax" type="number" min="1888" max="2100" aria-label="To year" placeholder="To year" value="${esc(f.yearMax||"")}" class="px-3 py-2 text-xs"/>
          <input name="maxRuntime" type="number" min="1" max="1200" aria-label="Maximum runtime in minutes" placeholder="Max runtime (min)" value="${esc(f.maxRuntime||"")}" class="px-3 py-2 text-xs"/>
          <select name="sort" aria-label="Sort films" class="px-3 py-2 text-xs">${[["spine-asc","Archive order"],["title-asc","Title A–Z"],["year-desc","Newest releases"],["year-asc","Oldest releases"],["runtime-asc","Shortest runtime"],["recent","Recently added"]].map(([v,label])=>`<option value="${v}" ${f.sort===v?"selected":""}>${label}</option>`).join("")}</select>
          <button type="button" id="clear-catalogue-filters" class="px-3 py-2 border hairline text-xs">CLEAR FILTERS</button>
          <button type="submit" class="px-4 py-2 bg-bone text-obsidian mono-meta text-xs hover:bg-brass">APPLY</button>
        </form>

        ${res.items.length
          ? `<div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-6">${res.items.map(filmCard).join("")}</div>`
          : `<div class="p-16 border hairline bg-slatepaper text-center text-sm text-ash">No films matched your filters.</div>`}

        <div class="flex justify-center gap-3 pt-4">
          ${res.page > 1 ? `<button type="button" data-page="${res.page - 1}" class="px-4 py-2 border hairline mono-meta text-xs">← PREV</button>` : ""}
          ${res.page < res.totalPages ? `<button type="button" data-page="${res.page + 1}" class="px-4 py-2 border hairline mono-meta text-xs">NEXT →</button>` : ""}
        </div>
      </div>`;

    document.getElementById("cat-filter-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      state.filters = { ...Object.fromEntries(fd.entries()), page: 1 };
      renderCatalogue(root);
    });
    root.querySelector("#clear-catalogue-filters")?.addEventListener("click",()=>{state.filters={q:"",genre:"",collection:"",viewingType:"",page:1};renderCatalogue(root);});
    root.querySelectorAll("[data-page]").forEach((btn) => btn.addEventListener("click", () => {
      state.filters.page = Number(btn.dataset.page);
      renderCatalogue(root);
    }));
    hydratePosters();
  } catch (err) {
    root.innerHTML = `<div class="max-w-xl mx-auto p-16 text-center text-sm text-vermilion">${esc(err.message)}</div>`;
  }
}

async function renderFilmDetail(root, slug) {
  root.innerHTML = `<div class="max-w-[1440px] mx-auto px-4 sm:px-8 py-20 mono-meta text-xs text-dim">LOADING FILM DOSSIER...</div>`;
  try {
    const preview = new URLSearchParams(window.location.search).get("preview") === "1" ? "?preview=1" : "";
    const data = await apiRequest(`/api/films/${encodeURIComponent(slug)}${preview}`);
    const record = data?.film ?? data;
    if (!record || typeof record.title !== "string" || typeof record.slug !== "string") {
      throw new Error("Unexpected film response. Please try again.");
    }
    const f = { ...record };
    const websites = await apiRequest("/api/viewing-websites").catch(()=>({items:[]}));
    for (const key of ["directors", "cast", "genres", "viewingLinks"]) {
      if (!Array.isArray(f[key])) f[key] = [];
    }
    const related = Array.isArray(data?.related) ? data.related : Array.isArray(record.related) ? record.related : [];
    document.title = `${f.title} (${f.releaseYear}) — Cinémoire`;

    root.innerHTML = `
      <div class="max-w-[1440px] mx-auto px-4 sm:px-8 py-12 grid grid-cols-1 lg:grid-cols-12 gap-12">
        <div class="lg:col-span-4 space-y-5">
          ${posterHtml(f)}
          ${f.trailerUrl ? `<a href="${esc(f.trailerUrl)}" target="_blank" rel="noopener noreferrer" class="block w-full text-center py-3 border hairline bg-slatepaper mono-meta text-xs hover:border-brass">WATCH TRAILER ↗</a>` : ""}
          <div class="border hairline bg-slatepaper p-4 space-y-2 text-xs">
            <div class="flex justify-between py-1 border-b hairline"><span class="text-dim">Director</span><span>${esc(f.directors.join(", "))}</span></div>
            ${f.cast.length ? `<div class="flex justify-between py-1 border-b hairline"><span class="text-dim">Cast</span><span class="text-right">${esc(f.cast.join(", "))}</span></div>` : ""}
            <div class="flex justify-between py-1 border-b hairline"><span class="text-dim">Country</span><span>${esc(f.country)}</span></div>
            <div class="flex justify-between py-1 border-b hairline"><span class="text-dim">Language</span><span>${esc(f.language)}</span></div>
            <div class="flex justify-between py-1"><span class="text-dim">Runtime</span><span>${f.runtimeMinutes} min (${fmtTime(f.runtimeMinutes)})</span></div>
          </div>
        </div>

        <div class="lg:col-span-8 space-y-8">
          <div class="border-b hairline pb-6 space-y-2">
            ${f.status === "draft" ? `<div class="mono-meta text-[10px] text-vermilion">UNPUBLISHED DRAFT PREVIEW</div>` : ""}
            <h1 class="editorial-serif text-5xl sm:text-6xl text-bone">${esc(f.title)}</h1>
            ${f.originalTitle ? `<div class="text-sm text-dim italic">${esc(f.originalTitle)}</div>` : ""}
            <div class="text-sm text-ash">${f.releaseYear} · ${esc(f.genres.join(" / "))}</div>
          </div>
          <p class="text-base text-bone/90 leading-relaxed">${esc(f.synopsis)}</p>
          ${f.editorialNote ? `<blockquote class="border-l-2 border-brass bg-slatepaper p-6 editorial-serif text-2xl italic text-bone">“${esc(f.editorialNote)}”</blockquote>` : ""}

          <div class="space-y-4 pt-4 border-t hairline">
            <h2 class="editorial-serif text-3xl text-bone">Where to Watch</h2>
            ${(websites.items || []).length ? `<div class="border hairline p-4 space-y-3"><h3 class="editorial-serif text-xl">Viewing websites</h3><p class="text-xs text-ash">Search these authorized services for this title. Availability varies by region. External sites may display browsing advertisements; Brave or Opera may help reduce intrusive ads.</p>${websites.items.map(w=>`<a class="block text-brass" href="${esc(w.url)}" target="_blank" rel="noopener noreferrer">${esc(w.name)} ↗</a>`).join("")}</div>` : ""}
            ${f.viewingLinks.length ? `
              <div class="border hairline divide-y divide-white/10 bg-slatepaper">
                <p class="text-xs text-ash">External websites may display advertisements. Brave or Opera may help reduce intrusive browsing ads.</p>
                ${f.viewingLinks.map((l) => `
                  <div class="p-4 flex flex-wrap justify-between items-center gap-4">
                    <div>
                      <div class="text-sm text-bone font-medium">${esc(l.platformName)} <span class="mono-meta text-[10px] text-brass ml-2 uppercase">${esc(l.viewingType)}</span></div>
                      <div class="mono-meta text-[10px] text-dim">REGION: ${esc(l.regionalAvailability)} · VERIFIED: ${esc(l.lastVerifiedAt)}</div>
                    </div>
                    <div class="flex items-center gap-3">
                      <button type="button" data-report-link="${esc(l.id)}" data-report-film="${esc(f.id)}" data-report-platform="${esc(l.platformName)}" data-report-url="${esc(l.url)}" class="mono-meta text-[10px] text-dim hover:text-vermilion">REPORT BROKEN</button>
                      <a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer" class="px-4 py-2 bg-bone text-obsidian mono-meta text-[11px] hover:bg-brass">OPEN SOURCE ↗</a>
                    </div>
                  </div>`).join("")}
              </div>` : `<div class="p-5 border hairline bg-slatepaper text-sm text-ash">No film-specific viewing link has been added yet.</div>`}
            <div class="border hairline p-4 space-y-3">
              <h3 class="editorial-serif text-xl">Request a viewing link</h3>
              <p class="text-xs text-ash">Ask the curator to find an authorized viewing source for ${esc(f.title)}. Your email is optional and visible only to administrators.</p>
              <form id="viewing-request" class="space-y-2">
                <input type="email" name="email" maxlength="254" placeholder="Email (optional)" class="w-full p-2"/>
                <textarea name="message" maxlength="1000" placeholder="Message or region (optional)" class="w-full p-2"></textarea>
                <input name="website" tabindex="-1" autocomplete="off" class="hidden" aria-hidden="true"/>
                <button class="px-4 py-2 bg-bone text-obsidian">Request viewing link</button>
                <p id="viewing-request-result" role="status" class="text-xs"></p>
              </form>
            </div>
          </div>
        </div>
      </div>
      ${related.length ? `<section class="max-w-[1440px] mx-auto px-4 sm:px-8 py-12 border-t hairline"><h2 class="editorial-serif text-3xl mb-6">Related Films</h2><div class="grid grid-cols-2 sm:grid-cols-4 gap-6">${related.map(filmCard).join("")}</div></section>` : ""}`;
    hydratePosters();
    root.querySelector("#viewing-request")?.addEventListener("submit",async e=>{
      e.preventDefault();const form=e.target,button=form.querySelector("button"),result=form.querySelector("#viewing-request-result");button.disabled=true;
      try{const r=await apiRequest("/api/viewing-requests",{method:"POST",body:JSON.stringify({...Object.fromEntries(new FormData(form)),filmId:f.id})});result.textContent="Request received. Reference: "+r.reference;form.reset();}catch(err){result.textContent=err.message;}finally{button.disabled=false;}
    });
  } catch (err) {
    const message = err.status === 404 ? "This film is not available in the public archive." : "Unable to load film details. Please try again.";
    root.innerHTML = `<div role="alert" class="max-w-xl mx-auto p-20 text-center text-sm text-ash"><p>${esc(message)}</p><div class="mt-5 flex flex-wrap justify-center gap-4">${err.status !== 404 ? '<button type="button" id="retry-film" class="px-4 py-2 border hairline text-bone">Try again</button>' : ""}<a href="/catalogue" data-link class="px-4 py-2 border hairline text-bone">Back to catalogue</a></div></div>`;
    root.querySelector("#retry-film")?.addEventListener("click", () => renderFilmDetail(root, slug));
  }
}

async function renderCollections(root, slug = null) {
  root.innerHTML = `<div role="status" class="p-20 text-center text-sm text-ash">Loading ${slug ? "collection" : "collections"}…</div>`;
  try {
    if (!slug) {
      const collections = readCollections(await apiRequest("/api/collections"));
      root.innerHTML = `
        <div class="max-w-[1440px] mx-auto px-4 sm:px-8 py-12 space-y-8">
          <h1 class="editorial-serif text-5xl text-bone">Editorial Collections</h1><form id="collection-search" class="flex gap-2"><input name="q" type="search" aria-label="Search all movies" placeholder="Search movies by title, director or cast..." class="flex-1 min-w-0 px-3 py-2 text-sm"/><button class="px-4 py-2 bg-bone text-obsidian">Search</button></form>
          <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
            ${collections.length ? collections.map((c) => `
              <a href="/collections/${esc(c.slug)}" data-link class="p-6 border hairline bg-slatepaper hover:border-brass space-y-3">
                <div class="mono-meta text-[10px] text-brass">${c.filmCount} FILMS</div>
                <h2 class="editorial-serif text-3xl text-bone">${esc(c.title)}</h2>
                <p class="text-xs text-ash">${esc(c.description || c.subtitle)}</p>
              </a>`).join("") : `<p class="md:col-span-3 p-8 border hairline text-ash">No editorial collections are available yet.</p>`}
          </div>
        </div>`;
    } else {
      const data = await apiRequest(`/api/collections/${encodeURIComponent(slug)}`);
      const c = data?.collection ?? data;
      const films = data?.films;
      if (!c || typeof c.title !== "string" || !Array.isArray(films)) throw new Error("Unexpected collection response.");
      root.innerHTML = `
        <div class="max-w-[1440px] mx-auto px-4 sm:px-8 py-12 space-y-8">
          <a href="/collections" data-link class="mono-meta text-xs text-ash">← ALL COLLECTIONS</a>
          <div class="border-b hairline pb-8">
            <h1 class="editorial-serif text-5xl text-bone">${esc(c.title)}</h1>
            <p class="text-sm text-ash mt-3 max-w-2xl">${esc(c.description || c.subtitle)}</p>
          </div>
          <form id="collection-search" class="flex gap-2"><input name="q" type="search" aria-label="Search all movies" placeholder="Search movies by title, director or cast..." class="flex-1 min-w-0 px-3 py-2 text-sm"/><button class="px-4 py-2 bg-bone text-obsidian">Search</button></form>
          ${films.length
            ? `<div class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-6">${films.map(filmCard).join("")}</div>`
            : `<div class="p-12 border hairline bg-slatepaper text-sm text-ash">No films are currently filed under this collection yet.</div>`}
        </div>`;
      hydratePosters();
    }
    root.querySelector("#collection-search")?.addEventListener("submit",e=>{e.preventDefault();state.filters={q:e.target.elements.q.value.trim(),page:1};history.pushState({},"","/films");renderCatalogue(root);});
  } catch (err) {
    root.innerHTML = `<div role="alert" class="p-20 text-center text-sm text-vermilion"><p>${esc(err.message)}</p><button type="button" id="retry-collections" class="mt-4 px-4 py-2 border hairline text-bone">Try again</button></div>`;
    root.querySelector("#retry-collections")?.addEventListener("click", () => renderCollections(root, slug));
  }
}

function renderWatchlist(root) {
  root.innerHTML = `
    <div class="max-w-[1440px] mx-auto px-4 sm:px-8 py-12 space-y-8">
      <div class="border-b hairline pb-6">
        <div class="mono-meta text-[10px] text-brass">STORED ON THIS DEVICE</div>
        <h1 class="editorial-serif text-5xl text-bone">Guest Watchlist</h1>
      </div>
      ${state.watchlist.length
        ? `<div class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-6">${state.watchlist.map((f) => filmCard({ ...f, language: "Saved", country: "", runtimeMinutes: "", directors: [], genres: [] })).join("")}</div>`
        : `<div class="p-12 border hairline bg-slatepaper text-sm text-ash">Your guest watchlist is empty. Browse the <a href="/films" data-link class="text-brass underline">catalogue</a> to save films.</div>`}
    </div>`;
  hydratePosters();
}

function renderSuggest(root) {
  root.innerHTML = `
    <div class="max-w-2xl mx-auto px-4 sm:px-8 py-12 space-y-8">
      <div class="border-b hairline pb-6">
        <div class="mono-meta text-[10px] text-brass">COMMUNITY CONTRIBUTION</div>
        <h1 class="editorial-serif text-5xl text-bone">Suggest a Film</h1>
        <p class="text-sm text-ash mt-2">Suggestions are stored securely and reviewed by a curator before publication.</p>
      </div>
      <form id="suggest-form" class="space-y-4">
        <input name="website" class="hidden" tabindex="-1" autocomplete="off" />
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <input name="title" required placeholder="Film title *" class="sm:col-span-2 px-3 py-2.5 text-sm" />
          <input name="releaseYear" type="number" required min="1888" max="2100" placeholder="Year *" class="px-3 py-2.5 text-sm" />
        </div>
        <input name="director" placeholder="Director (optional)" class="w-full px-3 py-2.5 text-sm" />
        <input name="viewingLink" type="url" placeholder="Authorized viewing link https://... (optional)" class="w-full px-3 py-2.5 text-sm" />
        <textarea name="reason" required minlength="20" rows="4" placeholder="Why is this film worth remembering? (min 20 chars) *" class="w-full px-3 py-2.5 text-sm"></textarea>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <input name="contributorName" placeholder="Your name (optional)" class="px-3 py-2.5 text-sm" />
          <input name="contributorEmail" type="email" placeholder="Email (optional, private)" class="px-3 py-2.5 text-sm" />
        </div>
        <button type="submit" class="px-6 py-3 bg-bone text-obsidian mono-meta text-xs hover:bg-brass">SUBMIT TO MODERATION QUEUE →</button>
      </form>
    </div>`;
  document.getElementById("suggest-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target).entries());
    try {
      await apiRequest("/api/submissions", { method: "POST", body: JSON.stringify(body) });
      e.target.reset();
      toast("Recommendation saved to curator moderation queue.");
    } catch (err) {
      toast(err.message, "error");
    }
  });
}

async function renderAdmin(root) {
  if (!state.admin) {
    try {
      const me = await apiRequest("/api/admin/me");
      if (!me?.authenticated || !me.admin) throw new Error("Sign in required");
      state.admin = me.admin;
    } catch {
      root.innerHTML = `
        <div class="max-w-md mx-auto px-4 py-20">
          <form id="admin-login-form" class="border hairline bg-slatepaper p-8 space-y-5">
            <div class="mono-meta text-[10px] text-brass">RESTRICTED CURATOR ACCESS</div>
            <h1 class="editorial-serif text-4xl text-bone">Cinémoire Admin</h1>
            <input name="username" required placeholder="Admin username" value="curator" class="w-full px-3 py-2.5 text-sm" />
            <input name="password" type="password" required placeholder="Passphrase" class="w-full px-3 py-2.5 text-sm" />
            <button type="submit" class="w-full py-3 bg-bone text-obsidian mono-meta text-xs hover:bg-brass">SIGN IN</button>
          </form>
        </div>`;
      document.getElementById("admin-login-form")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const body = Object.fromEntries(new FormData(e.target).entries());
        try {
          const res = await apiRequest("/api/admin/login", { method: "POST", body: JSON.stringify(body) });
          state.admin = res.admin;
          toast("Signed in securely.");
          renderAdmin(root);
        } catch (err) {
          toast(err.message, "error");
        }
      });
      return;
    }
  }

  try {
    const [statsRes, filmsRes, subsRes, repsRes] = await Promise.all([
      apiRequest("/api/admin/stats"),
      apiRequest("/api/admin/films"),
      apiRequest("/api/admin/submissions"),
      apiRequest("/api/admin/reports"),
    ]);
    const websites = await apiRequest("/api/viewing-websites").catch(()=>({items:[],unavailable:true}));
    const requests = await apiRequest("/api/viewing-requests").catch(()=>({items:[],unavailable:true}));
    const st = { ...statsRes, draftFilms: filmsRes.items.filter(f => f.status === 'draft').length };
    root.innerHTML = `
      <div class="max-w-[1440px] mx-auto px-4 sm:px-8 py-12 space-y-8">
        <div class="flex justify-between items-end border-b hairline pb-6">
          <div>
            <div class="mono-meta text-[10px] text-brass">AUTHENTICATED AS ${esc(state.admin.username.toUpperCase())}</div>
            <h1 class="editorial-serif text-4xl text-bone">Administrator Dashboard</h1>
          </div>
          <div class="flex gap-3">
            <a href="/api/admin/export?format=csv" class="px-4 py-2 border hairline mono-meta text-xs">EXPORT CSV</a>
            <a href="/api/admin/export?format=json" class="px-4 py-2 border hairline mono-meta text-xs">EXPORT JSON</a>
            <button id="btn-logout" type="button" class="px-4 py-2 border border-vermilion text-vermilion mono-meta text-xs">SIGN OUT</button>
          </div>
        </div>

        <div class="grid grid-cols-2 lg:grid-cols-6 gap-4">
          <div class="p-4 border hairline bg-slatepaper"><div class="mono-meta text-[10px] text-dim">PUBLISHED</div><div class="editorial-serif text-3xl">${st.publishedFilms}</div></div>
          <div class="p-4 border hairline bg-slatepaper"><div class="mono-meta text-[10px] text-dim">DRAFTS</div><div class="editorial-serif text-3xl">${st.draftFilms}</div></div>
          <div class="p-4 border hairline bg-slatepaper"><div class="mono-meta text-[10px] text-dim">COLLECTIONS</div><div class="editorial-serif text-3xl">${st.collections}</div></div>
          <div class="p-4 border hairline bg-slatepaper"><div class="mono-meta text-[10px] text-dim">VIEWING LINKS</div><div class="editorial-serif text-3xl">${st.viewingLinks}</div></div>
          <div class="p-4 border hairline bg-slatepaper"><div class="mono-meta text-[10px] text-dim">SUBMISSIONS</div><div class="editorial-serif text-3xl text-brass">${st.pendingSubmissions}</div></div>
          <div class="p-4 border hairline bg-slatepaper"><div class="mono-meta text-[10px] text-dim">OPEN REPORTS</div><div class="editorial-serif text-3xl text-vermilion">${st.openReports}</div></div>
        </div>

        <section class="border hairline bg-slatepaper p-6 space-y-4" id="titles-section">
          <div class="mono-meta text-[10px] text-brass">QUICK IMPORT · TMDB</div>
          <h2 class="editorial-serif text-3xl">Paste movie names</h2>
          <p class="text-sm text-ash">One film per line, up to 200. Add a year in brackets to narrow the search. Review posters and details before importing.</p>
          <textarea id="titles-input" aria-label="Movie names" rows="5" placeholder="Interstellar&#10;Dune (2021)&#10;Parasite" class="w-full p-3 text-sm bg-obsidian border hairline"></textarea>
          <button type="button" id="titles-find" class="px-4 py-3 bg-bone text-obsidian mono-meta text-xs hover:bg-brass">Find movies on TMDB</button>
          <p id="titles-info" aria-live="polite" class="text-xs text-brass"></p>
          <div id="titles-result" class="text-xs space-y-2 overflow-y-auto" style="max-height:26rem"></div>
          <div class="flex flex-wrap items-center gap-3">
            <label class="text-xs">Import as <select id="titles-status" class="p-2"><option value="published">Published</option><option value="draft">Draft</option></select></label>
            <button type="button" id="titles-ready" disabled class="px-4 py-3 border hairline text-xs hover:border-brass disabled:opacity-50">Preview matches</button>
          </div>
          <p class="text-xs text-ash">Preview fills the bundle below. Only Import Bundle saves films. This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
        </section>

        <section class="border hairline bg-slatepaper p-6 space-y-4" id="bulk-import-section">
          <div class="flex flex-wrap items-end justify-between gap-3">
            <div>
              <div class="mono-meta text-[10px] text-brass">BULK IMPORT BUNDLE</div>
              <h2 class="editorial-serif text-3xl">Import films in bulk</h2>
              <p class="text-xs text-ash">Paste or upload up to 200 films as CSV or JSON. Start with title and year. Separate multiple names with semicolons. Use JSON for viewing links. Duplicates and invalid rows are skipped.</p><p class="text-xs text-brass">Films publish immediately unless you set status to draft. Preview first to check every row.</p>
            </div>
            <div class="flex flex-wrap gap-2">
              <button type="button" id="bulk-sample-csv" class="px-3 py-2 border hairline mono-meta text-[10px] hover:border-brass">SAMPLE CSV</button>
              <button type="button" id="bulk-sample-json" class="px-3 py-2 border hairline mono-meta text-[10px] hover:border-brass">SAMPLE JSON</button>
              <label class="px-3 py-2 border hairline mono-meta text-[10px] cursor-pointer hover:border-brass">
                UPLOAD FILE
                <input id="bulk-file" type="file" accept=".csv,.json,text/csv,application/json" class="hidden" />
              </label>
            </div>
          </div>
          <div class="flex gap-2 items-center">
            <label for="bulk-format" class="mono-meta text-[10px] text-ash">FORMAT</label>
            <select id="bulk-format" class="px-3 py-2 text-xs">
              <option value="csv">CSV</option>
              <option value="json">JSON array</option>
            </select>
          </div>
          <textarea aria-label="Film bundle" id="bulk-input" rows="7" placeholder="title,year,director,country,language,runtime,genres,themes,collections,synopsis" class="w-full p-3 text-xs mono-meta bg-obsidian border hairline"></textarea>
          <div class="flex flex-wrap gap-3">
            <button type="button" id="bulk-preview-btn" class="px-4 py-2 border hairline mono-meta text-xs hover:border-brass">PREVIEW (DRY RUN)</button>
            <button type="button" id="bulk-import-btn" class="px-5 py-2 bg-bone text-obsidian mono-meta text-xs hover:bg-brass">IMPORT BUNDLE</button>
          </div>
          <div id="bulk-result" aria-live="polite" class="text-xs space-y-2 max-h-96 overflow-y-auto"></div>
        </section>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <form id="admin-add-film" class="border hairline bg-slatepaper p-6 space-y-3">
            <div class="mono-meta text-[10px] text-brass">ADD FILM TO ARCHIVE</div><button type="button" id="tmdb-search" class="px-3 py-2 border hairline text-xs">FIND MOVIE METADATA</button><select id="tmdb-results" aria-label="Select matching movie" class="hidden w-full px-3 py-2 text-xs"></select><p class="text-xs text-ash">This product uses the TMDB API but is not endorsed or certified by TMDB. <a href="https://www.themoviedb.org/" target="_blank" rel="noopener">TMDB</a></p>
            <div class="grid grid-cols-3 gap-2">
              <input name="title" required placeholder="Title *" class="col-span-2 px-3 py-2 text-xs" />
              <input name="releaseYear" type="number" placeholder="Year" class="px-3 py-2 text-xs" />
            </div>
            <div class="grid grid-cols-3 gap-2">
              <input name="director" placeholder="Director" class="px-3 py-2 text-xs" />
              <input name="country" placeholder="Country" class="px-3 py-2 text-xs" />
              <input name="language" placeholder="Language" class="px-3 py-2 text-xs" />
            </div>
            <div class="grid grid-cols-3 gap-2">
              <input name="runtimeMinutes" type="number" placeholder="Runtime (min)" class="px-3 py-2 text-xs" />
              <input name="genre" placeholder="Genres (comma)" class="px-3 py-2 text-xs" />
              <select name="status" class="px-3 py-2 text-xs"><option value="published">Published</option><option value="draft">Draft (Preview)</option></select>
            </div>
            <input name="posterUrl" type="url" placeholder="Permitted Poster URL https://... (optional)" class="w-full px-3 py-2 text-xs" />
            <textarea name="synopsis" rows="2" placeholder="Synopsis" class="w-full px-3 py-2 text-xs"></textarea>
            <button type="submit" class="px-5 py-2 bg-bone text-obsidian mono-meta text-xs hover:bg-brass">SAVE FILM</button>
          </form>

          <div class="border hairline bg-slatepaper p-6 space-y-4">
            <div class="mono-meta text-[10px] text-brass">MODERATION QUEUE (${subsRes.items.length})</div>
            <div class="space-y-3 max-h-72 overflow-y-auto">
              ${subsRes.items.map((s) => `
                <div class="p-3 border hairline bg-obsidian text-xs space-y-2">
                  <div class="flex justify-between"><strong>${esc(s.title)} (${s.release_year})</strong><span class="mono-meta text-[10px] text-brass">${esc(s.status)}</span></div>
                  <p class="text-ash">${esc(s.reason)}</p>
                  ${s.status === "pending" ? `<div class="flex gap-2">
                    <button type="button" data-sub-act="approve" data-sub-id="${esc(s.id)}" class="px-3 py-1 bg-bone text-obsidian mono-meta text-[10px]">APPROVE</button>
                    <button type="button" data-sub-act="reject" data-sub-id="${esc(s.id)}" class="px-3 py-1 border border-vermilion text-vermilion mono-meta text-[10px]">REJECT</button>
                  </div>` : ""}
                </div>`).join("") || `<div class="text-xs text-dim">No submissions yet.</div>`}
            </div>
          </div>
        </div>

        <section class="border hairline bg-slatepaper p-6 space-y-4"><h2 class="editorial-serif text-3xl">Viewing requests</h2><div class="space-y-2">${requests.unavailable?"Database setup required.":requests.items.map(r=>`<div class="border hairline p-3 text-sm"><strong>${esc(r.film_title)}</strong> · ${esc(r.status)}<p>${esc(r.email||"Anonymous")}</p><p>${esc(r.message)}</p><p class="text-xs">${esc(r.created_at)}</p><button data-request-id="${esc(r.id)}" data-request-status="${r.status==="pending"?"resolved":"pending"}" class="text-brass">${r.status==="pending"?"Mark resolved":"Reopen"}</button></div>`).join("")||"No requests yet."}</div></section>
        <section class="border hairline bg-slatepaper p-6 space-y-4"><h2 class="editorial-serif text-3xl">Viewing Websites</h2><p class="text-xs">Shared across all movie pages. Authorized services only.</p>${websites.unavailable ? `<p>Database setup required.</p>` : `<div>${websites.items.map(w=>`<div class="p-2 border hairline">${esc(w.name)} · ${esc(w.url)} <button data-global-remove="${esc(w.id)}" class="text-vermilion">Remove</button></div>`).join("")}</div><form id="global-website" class="space-y-2"><input required name="name" placeholder="Website name" class="w-full p-2"/><input required name="url" type="url" placeholder="HTTPS website URL" class="w-full p-2"/><label class="block text-xs"><input required type="checkbox" name="authorized"/> Authorized viewing service</label><button class="px-4 py-2 bg-bone text-obsidian">Save website</button></form>`}</section>


        <section class="border hairline bg-slatepaper p-6 space-y-4">
          <h2 class="editorial-serif text-3xl">Manage archive</h2>
          <input id="manage-search" placeholder="Search films by title or year" class="w-full px-3 py-2 text-sm" />
          <label class="text-xs"><input type="checkbox" id="missing-only"/> Show films missing poster or summary</label><div id="manage-list" class="max-h-72 overflow-y-auto space-y-1"></div>
          <div id="manage-editor"></div>
        </section>
        <div class="border hairline bg-slatepaper p-6 space-y-3">
          <div class="mono-meta text-[10px] text-brass">RECENT ACTIVITY LOGS</div>
          <div class="space-y-1 text-xs mono-meta text-ash">
            ${(statsRes.activityLogs || []).slice(0, 8).map((l) => `<div>${esc(l.created_at)} · ${esc(l.admin_username)} · ${esc(l.action)} ${esc(l.entity_type)} ${esc(l.entity_id || "")}</div>`).join("") || `<div class="text-dim">No activity recorded yet.</div>`}
          </div>
        </div>
      </div>`;


    root.querySelector("#global-website")?.addEventListener("submit",async e=>{e.preventDefault();try{await apiRequest("/api/viewing-websites",{method:"POST",body:JSON.stringify({...Object.fromEntries(new FormData(e.target)),authorized:e.target.elements.authorized.checked})});renderAdmin(root);}catch(err){toast(err.message,"error");}});
    root.querySelectorAll("[data-global-remove]").forEach(b=>b.addEventListener("click",async()=>{if(!confirm("Remove website from all films?"))return;try{await apiRequest("/api/viewing-websites?id="+encodeURIComponent(b.dataset.globalRemove),{method:"DELETE"});renderAdmin(root);}catch(err){toast(err.message,"error");}}));
    root.querySelectorAll("[data-request-id]").forEach(b=>b.addEventListener("click",async()=>{try{await apiRequest("/api/viewing-requests",{method:"PATCH",body:JSON.stringify({id:b.dataset.requestId,status:b.dataset.requestStatus})});renderAdmin(root);}catch(err){toast(err.message,"error");}}));
    setupTitles(root.querySelector("#titles-section"), apiRequest, async films => {
      if (previewButton.disabled) return;
      if (bulkInput.value.trim() && !confirm("Replace the text in the CSV/JSON box with these matches? Saved films will stay unchanged.")) return;
      bulkFormat.value = "json";
      bulkInput.value = JSON.stringify(films,null,2);
      await submitBundle(true);
      bulkResult.scrollIntoView({block:"center"});
    });

    // Bulk Import Bundle handlers
    const bulkFormat = root.querySelector("#bulk-format");
    const bulkInput = root.querySelector("#bulk-input");
    const bulkResult = root.querySelector("#bulk-result");
    const SAMPLE_CSV = `title,year,director,country,language,runtime,genres,themes,collections,synopsis,status
Persona,1966,Ingmar Bergman,Sweden,Swedish,83,"Drama;Psychological","Identity;Silence",,"A nurse and her mute patient begin to blur identities at a seaside cottage.",published
Chungking Express,1994,Wong Kar-wai,Hong Kong,Cantonese,102,"Drama;Romance","Longing;Urban Nights",,"Two melancholic Hong Kong policemen fall in love with women passing through their nights.",published`;
    const SAMPLE_JSON = JSON.stringify([
      {
        title: "Persona",
        year: 1966,
        directors: ["Ingmar Bergman"],
        country: "Sweden",
        language: "Swedish",
        runtimeMinutes: 83,
        genres: ["Drama", "Psychological"],
        themes: ["Identity", "Silence"],
        synopsis: "A nurse and her mute patient begin to blur identities at a seaside cottage.",
        status: "published"
      }
    ], null, 2);

    root.querySelector("#bulk-sample-csv")?.addEventListener("click", () => {
      bulkFormat.value = "csv";
      bulkInput.value = SAMPLE_CSV;
    });
    root.querySelector("#bulk-sample-json")?.addEventListener("click", () => {
      bulkFormat.value = "json";
      bulkInput.value = SAMPLE_JSON;
    });
    root.querySelector("#bulk-file")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      let content;
      try { content = await file.text(); } catch { bulkResult.textContent = "Could not read file."; return; }
      bulkInput.value = content;
      if (file.name.toLowerCase().endsWith(".json")) bulkFormat.value = "json";
      else bulkFormat.value = "csv";
      toast(`Loaded ${file.name}`);
    });

    function buildBulkPayload(dryRun) {
      const raw = (bulkInput?.value || "").trim();
      if (!raw) throw new Error("Paste CSV/JSON or upload a file first.");
      if (bulkFormat.value === "json") {
        let parsed;
        try { parsed = JSON.parse(raw); } catch { throw new Error("Invalid JSON syntax."); }
        const films = Array.isArray(parsed) ? parsed : parsed?.films ?? parsed?.json;
        if (!Array.isArray(films) || !films.length) throw new Error("JSON must be an array of film objects.");
        return { films, dryRun };
      }
      return { csv: raw, dryRun };
    }

    function renderBulkSummary(res, isDry) {
      if (!bulkResult) return;
      const errs = (res.errors || []).map((e) => `<div class="text-vermilion">Row ${e.row}: ${esc(e.error)}</div>`).join("");
      const skips = (res.skippedItems || []).map((s) => `<div class="text-dim">Skipped row ${s.row}: ${esc(s.title)} (${s.year}) — ${esc(s.reason)}</div>`).join("");
      const items = (isDry ? res.preview : res.importedItems) || [];
      const preview = items.length
        ? `<div class="border hairline bg-obsidian p-3 space-y-1 max-h-48 overflow-y-auto">${items.map((f) => `<div>Row ${f.row} · <strong>${esc(f.title)}</strong> (${f.year}) · ${isDry ? esc((f.directors || []).join(", ") || "No director") : "Imported"} · ${esc(f.status)}</div>`).join("")}</div>`
        : "";
      const head = isDry
        ? `Preview: <strong>${res.toImport}</strong> to import · <strong>${res.skipped}</strong> duplicate(s) skipped · <strong>${(res.errors || []).length}</strong> error(s)`
        : `Done: <strong>${res.imported}</strong> imported · <strong>${res.skipped}</strong> duplicate(s) skipped · <strong>${(res.errors || []).length}</strong> error(s)`;
      bulkResult.innerHTML = `<div class="p-3 border hairline bg-obsidian mono-meta text-brass">${head}</div>${preview}${skips}${errs}`;
    }

    const section = root.querySelector("#bulk-import-section");
    const previewButton = section.querySelector("#bulk-preview-btn");
    const importButton = section.querySelector("#bulk-import-btn");
    function clearSummary() { bulkResult.textContent = ""; }
    section.addEventListener("input", clearSummary);
    section.querySelectorAll("#bulk-sample-json,#bulk-sample-csv").forEach(btn => btn.addEventListener("click", clearSummary));
    async function submitBundle(dryRun) {
      try {
        const payload = buildBulkPayload(dryRun);
        section.querySelectorAll("button,input,textarea,select").forEach(el => el.disabled = true);
        bulkResult.textContent = dryRun ? "Checking films…" : "Saving films…";
        const res = await apiRequest("/api/admin/import", { method:"POST", body:JSON.stringify(payload) });
        renderBulkSummary(res, dryRun);
        if (!dryRun && res.imported > 0) {
          const summary = bulkResult.innerHTML;
          const input = bulkInput.value, format = bulkFormat.value;
          await renderAdmin(root);
          const refreshed = root.querySelector("#bulk-result");
          if (refreshed) {
            refreshed.innerHTML = summary;
            root.querySelector("#bulk-input").value = input;
            root.querySelector("#bulk-format").value = format;
          }
          toast("Imported " + res.imported + " film(s).");
        }
      } catch (err) {
        bulkResult.textContent = err.message;
      } finally {
        section.querySelectorAll("button,input,textarea,select").forEach(el => el.disabled = false);
      }
    }
    previewButton.addEventListener("click", () => submitBundle(true));
    importButton.addEventListener("click", () => submitBundle(false));

    const manageList = root.querySelector("#manage-list");
    const editor = root.querySelector("#manage-editor");
    const films = filmsRes.items;
    function showList(q = "") {
      manageList.innerHTML = films.filter(f => (!root.querySelector("#missing-only").checked || !f.poster_url?.trim() || !f.synopsis?.trim()) && (f.title + " " + f.release_year).toLowerCase().includes(q.toLowerCase())).map(f => `<button type="button" data-manage-id="${esc(f.id)}" class="w-full text-left border hairline px-3 py-2 text-sm hover:border-brass">${esc(f.title)} (${esc(f.release_year)}) · ${esc(f.status)}</button>`).join("") || "No matching films.";
    }
    showList();
    root.querySelector("#missing-only").addEventListener("change",()=>showList(root.querySelector("#manage-search").value));
    root.querySelector("#manage-search").addEventListener("input", e => showList(e.target.value));
    manageList.addEventListener("click", e => {
      const btn = e.target.closest("[data-manage-id]");
      if (!btn) return;
      const f = films.find(x => x.id === btn.dataset.manageId);
      if (!f) return;
      const links = (filmsRes.links || []).filter(l => l.film_id === f.id);
      editor.innerHTML = `
        <div class="border hairline p-4 space-y-3"><button type="button" id="fetch-existing" class="px-4 py-2 border hairline">Fetch Missing Metadata</button><select id="existing-matches" class="hidden w-full p-2" aria-label="Matching films"></select><div id="existing-preview"></div></div><form id="manage-edit" class="space-y-3 border hairline p-4">
          <h3 class="editorial-serif text-2xl">Edit ${esc(f.title)}</h3>
          ${[["title","Title",f.title],["releaseYear","Year",f.release_year],["runtimeMinutes","Runtime",f.runtime_minutes],["country","Country",f.country],["language","Language",f.language]].map(([n,label,v]) => `<label class="block text-xs">${label}<input required name="${n}" value="${esc(v)}" class="block w-full px-3 py-2"/></label>`).join("")}
          <label class="block text-xs">Synopsis<textarea required name="synopsis" class="block w-full p-2">${esc(f.synopsis)}</textarea></label>
          <select name="status" class="w-full p-2"><option value="published" ${f.status === "published" ? "selected" : ""}>Published</option><option value="draft" ${f.status === "draft" ? "selected" : ""}>Draft (hidden from public)</option></select>
          <button class="px-4 py-2 bg-bone text-obsidian">Save changes</button>
          <button type="button" id="manage-delete" class="px-4 py-2 border border-vermilion text-vermilion">Delete film</button>
        </form>
        <div class="border hairline p-4 mt-4 space-y-3">
          <h3 class="editorial-serif text-2xl">Where to watch</h3>
          ${links.map(l => `<div class="border hairline p-2 text-xs break-all">${esc(l.platform_name)} · ${esc(l.regional_availability)} · ${esc(l.viewing_type)}<div>${esc(l.url)}</div><button type="button" data-remove-link="${esc(l.id)}" class="text-vermilion">Remove link</button></div>`).join("") || "<p class='text-xs'>No viewing links yet.</p>"}
          <form id="manage-link" class="space-y-2">
            <input required name="platformName" placeholder="Platform name" class="w-full p-2"/>
            <input required type="url" name="url" placeholder="Official HTTPS viewing URL" class="w-full p-2"/>
            <input required name="region" placeholder="Region (e.g. India)" class="w-full p-2"/>
            <select name="viewingType" class="w-full p-2"><option value="subscription">Subscription</option><option value="free">Free</option><option value="rental">Rental</option><option value="purchase">Purchase</option></select>
            <label class="block text-xs"><input required type="checkbox" name="authorized"/> I verified this is an authorized viewing source for the stated region.</label>
            <button class="px-4 py-2 bg-bone text-obsidian">Save viewing link</button>
          </form>
        </div>`;
      async function patch(data) {
        try { await apiRequest("/api/admin/films",{method:"PATCH",body:JSON.stringify({id:f.id,...data})}); toast("Archive updated"); await renderAdmin(root); } catch(err) { toast(err.message,"error"); }
      }
      const picker=editor.querySelector("#existing-matches"), preview=editor.querySelector("#existing-preview");
      editor.querySelector("#fetch-existing").addEventListener("click",async()=>{
        try{preview.replaceChildren();const d=await apiRequest("/api/admin/metadata?q="+encodeURIComponent(f.title));picker.replaceChildren(new Option("Select correct movie",""));for(const m of d.items||[])picker.add(new Option(m.title+" ("+m.year+")",m.id));picker.classList.remove("hidden");if(!d.items?.length)toast("No matching movies found.");}catch(err){toast(err.message,"error");}
      });
      picker.addEventListener("change",async()=>{
        preview.replaceChildren();const selected=picker.value;if(!selected)return;
        try{const d=await apiRequest("/api/admin/metadata?id="+encodeURIComponent(selected));if(picker.value!==selected||!preview.isConnected)return;
        const poster=f.poster_url?.trim()?"":d.posterUrl||"", synopsis=f.synopsis?.trim()?"":d.synopsis||"";
        const title=document.createElement("p");title.textContent=d.title+" ("+d.releaseYear+")";preview.append(title);
        if(poster){const img=document.createElement("img");img.src=poster;img.alt="Proposed poster";img.width=120;preview.append(img);}
        if(synopsis){const p=document.createElement("p");p.textContent=synopsis;preview.append(p);}
        if(!poster&&!synopsis){preview.append("No missing metadata available. Existing information preserved.");return;}
        const save=document.createElement("button");save.type="button";save.className="px-4 py-2 bg-bone text-obsidian";save.textContent="Save missing metadata";save.addEventListener("click",()=>patch({action:"fill_metadata",posterUrl:poster,synopsis}));preview.append(save);
        }catch(err){toast(err.message,"error");}
      });
      editor.querySelector("#manage-edit").addEventListener("submit", e => {e.preventDefault(); patch({action:"edit",...Object.fromEntries(new FormData(e.target))});});
      editor.querySelector("#manage-link").addEventListener("submit", e => {e.preventDefault(); patch({action:"add_link",...Object.fromEntries(new FormData(e.target)),authorized:e.target.elements.authorized.checked});});
      editor.querySelectorAll("[data-remove-link]").forEach(b => b.addEventListener("click",()=>{if(confirm("Remove this viewing link?")) patch({action:"remove_link",linkId:b.dataset.removeLink});}));
      editor.querySelector("#manage-delete").addEventListener("click",async()=>{if(!confirm("Permanently delete "+f.title+" and its archive associations? Use Draft instead to hide it.")) return; try {await apiRequest("/api/admin/films?id="+encodeURIComponent(f.id),{method:"DELETE"});toast("Film deleted");await renderAdmin(root);}catch(err){toast(err.message,"error");}});
    });

    document.getElementById("btn-logout")?.addEventListener("click", async () => {
      await apiRequest("/api/admin/logout", { method: "POST" });
      state.admin = null;
      toast("Signed out.");
      renderAdmin(root);
    });
    const movieForm=document.getElementById("admin-add-film");
    const matches=document.getElementById("tmdb-results");
    document.getElementById("tmdb-search")?.addEventListener("click",async()=>{
      try{
        const q=movieForm.elements.title.value.trim();if(!q)throw new Error("Enter a movie title first.");
        const data=await apiRequest("/api/admin/metadata?q="+encodeURIComponent(q));
        matches.replaceChildren(new Option("Select matching movie",""));
        for(const item of data.items||[])matches.add(new Option(item.title+" ("+item.year+")",item.id));
        matches.classList.remove("hidden");if(!data.items?.length)toast("No matching movies found.");
      }catch(err){toast(err.message,"error");}
    });
    matches?.addEventListener("change",async()=>{
      if(!matches.value)return;
      try{const d=await apiRequest("/api/admin/metadata?id="+encodeURIComponent(matches.value));for(const [k,v] of Object.entries(d)){if(movieForm.elements.namedItem(k)&&v!=="")movieForm.elements.namedItem(k).value=v;}toast("Metadata loaded. Review before saving.");}catch(err){toast(err.message,"error");}
    });
    document.getElementById("admin-add-film")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target).entries());
      try {
        body.genres=body.genre;
        const created = await apiRequest("/api/admin/films", { method: "POST", body: JSON.stringify(body) });
        toast(`Saved "${body.title}" (${created.status})`);
        renderAdmin(root);
      } catch (err) { toast(err.message, "error"); }
    });
    root.querySelectorAll("[data-sub-act]").forEach((btn) => btn.addEventListener("click", async () => {
      try {
        await apiRequest("/api/admin/submissions", { method: "PATCH", body: JSON.stringify({ id: btn.dataset.subId, status: btn.dataset.subAct === 'approve' ? 'approved' : 'rejected' }) });
        toast(`Submission ${btn.dataset.subAct}d.`);
        renderAdmin(root);
      } catch (err) { toast(err.message, "error"); }
    }));
  } catch (err) {
    root.innerHTML = `<div class="p-16 text-center text-sm text-vermilion">${esc(err.message)}</div>`;
  }
}

function render() {
  const root = document.getElementById("app-root");
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  document.getElementById("mobile-drawer")?.classList.add("hidden");
  closeQuick();
  searchToggle.hidden = path !== "/" && path !== "/index.html";
  if (path === "/" || path === "/index.html") renderHome(root);
  else if (path === "/films") renderCatalogue(root);
  else if (path.startsWith("/films/")) renderFilmDetail(root, decodeURIComponent(path.slice(7)));
  else if (path === "/collections") renderCollections(root, null);
  else if (path.startsWith("/collections/")) renderCollections(root, decodeURIComponent(path.slice(13)));
  else if (path === "/watchlist") renderWatchlist(root);
  else if (path === "/suggest") renderSuggest(root);
  else if (path === "/admin") renderAdmin(root);
  else renderHome(root);
}

document.addEventListener("click", async (e) => {
  const link = e.target.closest("a[data-link]");
  if (link) { e.preventDefault(); navigate(link.getAttribute("href")); return; }
  const wl = e.target.closest("[data-wl-slug]");
  if (wl) { toggleWatchlist({ id: wl.dataset.wlId, slug: wl.dataset.wlSlug, title: wl.dataset.wlTitle, releaseYear: wl.dataset.wlYear }); return; }
  const rep = e.target.closest("[data-report-link]");
  if (rep) {
    try {
      await apiRequest("/api/reports", {
        method: "POST",
        body: JSON.stringify({ filmId: rep.dataset.reportFilm, viewingLinkId: rep.dataset.reportLink, platformName: rep.dataset.reportPlatform, reportedUrl: rep.dataset.reportUrl, issueType: "Broken or unavailable link" }),
      });
      toast("Broken-link report sent to administrator.");
    } catch (err) { toast(err.message, "error"); }
  }
});

const searchToggle = document.getElementById("archive-toggle");
const searchPanel = document.getElementById("archive-panel");
searchPanel.innerHTML = publicSearchBar("Quick search");
const quickForm = searchPanel.querySelector("form");
const clearQuick = bindPublicSearch(quickForm, () => {
  closeQuick();
  searchToggle.focus();
});
function closeQuick() {
  clearQuick();
  quickForm.reset();
  searchPanel.hidden = true;
  searchToggle.setAttribute("aria-expanded","false");
  searchToggle.setAttribute("aria-label","Search films");
}
searchToggle.onclick = () => {
  if (!searchPanel.hidden) return closeQuick();
  document.getElementById("mobile-drawer").classList.add("hidden");
  searchPanel.hidden = false;
  searchToggle.setAttribute("aria-expanded","true");
  searchToggle.setAttribute("aria-label","Close search");
  quickForm.querySelector("input").focus();
};
document.addEventListener("click", e => {
  if (!searchPanel.hidden && !searchPanel.contains(e.target) && !searchToggle.contains(e.target)) closeQuick();
});
document.addEventListener("focusin", e => {
  if (!searchPanel.hidden && !searchPanel.contains(e.target) && !searchToggle.contains(e.target)) closeQuick();
});

document.getElementById("btn-random-top")?.addEventListener("click", async () => {
  try {
    const r = await apiRequest("/api/films/random");
    navigate(`/films/${r.slug}`);
  } catch (err) { toast(err.message, "error"); }
});
document.getElementById("btn-mobile-menu")?.addEventListener("click", () => {
  document.getElementById("mobile-drawer")?.classList.toggle("hidden");
});
window.addEventListener("popstate", render);
saveWatchlist();
render();
