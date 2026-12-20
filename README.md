# Justice For Bozo !

Retro phosphor-green live chat terminal built for **Cloudflare Pages + Cloudflare D1** with zero runtime npm dependencies and zero bundler, including automatic `justiceforozob` -> `justiceforbozo` redirects.

## Features

- **77Net/Chat Phosphor Terminal UI**: Double-rail crossing-corner frames, system monospace typography, high-contrast `LIGHT / DARK` toggle (`ozob_theme_v1`), randomized netrunner + early-2000s handles with `[ REROLL ]` (`ozob_handle_v1`), a `Media Inspector` lightbox for Ozob's portrait, and a compact 77Net sponsor/relay strip linking sibling boards.
- **Breach Protocol Local Purge (`public/js/breach.js`)**: Hidden behind `[ ELEVATE ACCESS ]` in the composer footer, launches a Cyberpunk 2077-style 5x5 hex matrix minigame (`30.0s` timer starting on first pick, alternating Row/Col rules, 5-slot buffer, guaranteed-solvable 3-byte daemon). Winning grants `+1` client-side local purge token (`ozob_purge_token_v1`) to hide 1 message locally in `localStorage` (`ozob_hidden_v1`) with `[ RESTORE (N) ]` undo — zero server/DB mutation.
- **Canonical Redirects (`functions/_middleware.js` + `public/_redirects`)**:
  - `301` redirects `justiceforozob.*` hostnames to `https://justiceforbozo.*` in a single hop (collapsing `/justiceforozob(/*)` to `/justiceforbozo` and setting `from=justiceforozob` on HTML navigations only).
  - `301` redirects `/justiceforozob` and `/justiceforozob/*` (case-insensitive) to `/justiceforbozo?from=justiceforozob`.
  - Serves `index.html` cleanly at both `/` and `/justiceforbozo`, showing a subtle terminal redirect notice when arriving from `justiceforozob`.
- **Isomorphic Moderation (`public/js/moderation.js`)**: Shared pure-ESM validation running in both browser and Cloudflare Pages Functions — 140 Unicode code-point limit, anti-bypass link blocker, and profanity/slur filter.
- **Atomic D1 Rate Limiting (`functions/_lib/db.js`)**: Single-statement atomic `INSERT ... SELECT ... RETURNING` enforcing 3s cooldown, 8 messages / 60s rolling window, and 30s duplicate guard using salted SHA-256 IP hashes (IPv6 normalized to `/64`).
- **Adaptive Free-Tier Polling (`public/js/chat-client.js`)**: Polls `/api/messages?after=<id>` every `3s`, backing off `3s -> 6s -> 12s -> 20s` on quiet periods (`204 No Content`), resetting on send/focus, and pausing completely when `document.hidden`.

## Local Development (Zero Dependencies)

Requires Node.js >= 22.5 (built-in `node:sqlite`).

```bash
# Run local dev server (default http://127.0.0.1:8788, in-memory SQLite)
npm run dev

# Optional: run on a custom port and/or persist local SQLite database
PORT=18790 DB_PATH=./.local-ozob.sqlite npm run dev

# Run unit, API, and redirect integration tests
npm test

# Run syntax checks across all JS/MJS modules
npm run check
```

## Cloudflare Pages + D1 Deployment

This repository intentionally omits `wrangler.toml` so D1 bindings and secrets are managed cleanly in the Cloudflare Pages Dashboard.

1. **Create the D1 database:**
   ```bash
   npx wrangler d1 create justice-for-bozo-db
   ```
2. **Apply the schema migration to D1:**
   ```bash
   npx wrangler d1 execute justice-for-bozo-db --remote --file=migrations/0001_init.sql
   ```
3. **Configure Cloudflare Pages Dashboard (Settings -> Bindings & Environment Variables):**
   - Add a **D1 database binding** named `DB` pointing to `justice-for-bozo-db` (for Production and Preview).
   - Add a **Secret** named `RATE_LIMIT_SALT` with a strong random string (at least 32 characters).
   *(Production fails closed with HTTP `500` if `RATE_LIMIT_SALT` is unset.)*
4. **Connect GitHub or deploy directly:**
   - Connect the repository in Cloudflare Pages with build output directory `public` (no build command needed), or deploy with:
     ```bash
     npx wrangler pages deploy public --project-name justiceforbozo
     ```

## 77Net Relay Links

The sponsor/relay strip under the left-pane portrait in `public/index.html` links to:

- **Sunset Motel**: `https://sunsetmotel.pages.dev`
- **Justice For Steve !**: `https://justiceforsteve.pages.dev`

Update the `href` values inside `<nav class="relay-strip">` in `public/index.html` if any Cloudflare Pages project URL changes.
