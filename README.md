# Cinémoire — Independent Digital Cinema Archive (Cloudflare Pages + D1)

> **Cinema worth remembering.**

Cinémoire is a curated independent cinema discovery platform built on **Cloudflare Pages**, **Cloudflare Pages Functions**, and **Cloudflare D1** (100% free tier, single dashboard, zero external database account required).

## Quick Deployment to Cloudflare Pages + D1

1. **Unzip** this repository into your local clone of `https://github.com/10rshb/Cinemoire` and install Wrangler:
   ```bash
   npm install
   npx wrangler login
   ```
2. **Create your Cloudflare D1 database:**
   ```bash
   npx wrangler d1 create cinemoire-db
   ```
   Copy the returned `database_id` into `wrangler.toml` (replacing `REPLACE_WITH_YOUR_D1_DATABASE_ID`).
3. **Run migrations & seed the 135-film catalogue + 15 editorial collections:**
   ```bash
   npm run db:migrate:remote
   npm run db:seed:remote
   ```
4. **Create your first administrator account (PBKDF2-SHA256 hashed):**
   ```bash
   node scripts/hash-password.mjs curator "YourStrongPassphraseHere!"
   ```
   Run the printed `npx wrangler d1 execute ...` command.
5. **Push to GitHub & connect to Cloudflare Pages:**
   - In Cloudflare Dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git** → select `10rshb/Cinemoire`.
   - Build command: *(leave empty)* | Build output directory: `public`.
   - Under **Settings → Bindings**, bind your D1 database `cinemoire-db` with variable name **`DB`**.
   - Under **Settings → Variables and Secrets**, add:
     - `SESSION_SECRET` (Secret — generate a random 32+ byte hex string)
     - `SITE_URL` (e.g., `https://cinemoire.pages.dev`)

## Automated Tests

```bash
npm test
```
