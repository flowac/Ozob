# Justice For Bozo !

Green phosphor cyberpunk live chat board built with vanilla HTML/CSS/JS, Cloudflare Pages Functions, and D1. Requests to `justiceforozob` redirect (`301`) to `justiceforbozo`.

## Features

- Green phosphor terminal UI with light/dark toggle and Media Inspector lightbox
- `justiceforozob` → `justiceforbozo` path and hostname redirects (`functions/_middleware.js`, `public/_redirects`)
- Live chat with 140-char limit, server-side link & profanity filtering, and atomic rate limiting
- Randomized handles with `[ REROLL ]` (persisted in `localStorage`)
- `[ ELEVATE ACCESS ]` Breach Protocol minigame
- 77Net relay links to Sunset Motel and Justice For Steve !

## Local Dev

Requires Node.js >= 22.5 (`node:sqlite`).

```bash
npm run dev    # http://127.0.0.1:8788
npm test       # unit, API & redirect tests
npm run check  # syntax check
```

## Deploy (Cloudflare Pages)

1. Connect the repo with **Framework preset:** `None`, **Build command:** *(empty)*, **Build output directory:** `public`.
2. Create a D1 database and run `migrations/0001_init.sql` in its Console tab.
3. In **Settings (Production)**, bind the database as `DB` and set secret `RATE_LIMIT_SALT`.
4. Redeploy.
