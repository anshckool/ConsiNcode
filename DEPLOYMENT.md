# Deployment Guide — consiNcode (Student YouTube Playlist Learning Tracker)

This project runs a **Vite + React** SPA on **Cloudflare Pages**, backed by **Cloudflare Pages Functions** (`/functions/api/*`) and **Supabase** (Postgres + RLS + Google OAuth).

---

## 1. Run the Supabase SQL Migration

1. Create a new project in the [Supabase Dashboard](https://supabase.com/dashboard).
2. Open **SQL Editor** (or use the Supabase CLI with `supabase db push` after linking).
3. Copy and run the entire migration in [`supabase/migrations/001_initial_schema.sql`](supabase/migrations/001_initial_schema.sql).
4. Verify in **Table Editor** that `profiles`, `playlists`, `playlist_videos`, `user_playlists`, `user_checkpoints`, and `tasks` exist with Row Level Security (RLS) enabled, along with the `handle_new_user` trigger and `record_daily_activity` RPC function.

---

## 2. Enable Google Auth & Configure Redirect URLs in Supabase

1. In [Google Cloud Console](https://console.cloud.google.com/), open **APIs & Services > Credentials** (or **Google Auth Platform > Clients**) and create an **OAuth 2.0 Client ID** (**Web application**).
   - Add your Supabase Auth callback URL under **Authorized redirect URIs**:
     ```text
     https://<your-project-ref>.supabase.co/auth/v1/callback
     ```
   - *(Also enable **YouTube Data API v3** in Google Cloud Console and create an API Key for `YOUTUBE_API_KEY`.)*
2. In your **Supabase Dashboard**, go to **Authentication > Sign In / Providers > Google**, toggle it **Enabled**, and paste your Google **Client ID** and **Client Secret**.
3. Go to **Authentication > URL Configuration**:
   - **Site URL:** set to your production URL (`https://consincode.pages.dev`).
   - **Redirect URLs:** add both local development and production/preview URLs:
     ```text
     http://localhost:5173/**
     http://localhost:8788/**
     https://consincode.pages.dev/**
     https://*.consincode.pages.dev/**
     https://*.tracktube-playlist-tracker.pages.dev/**
     ```
   *(Keep the legacy Cloudflare Pages project `tracktube-playlist-tracker` intact as a 301 redirect target to `https://consincode.pages.dev`.)*

---

## 3. Connect Git Repo to Cloudflare Pages & Add Secrets

1. In the **Cloudflare Dashboard**, go to **Workers & Pages > Create > Pages > Connect to Git** and select your repository.
2. Configure the build settings:
   - **Framework preset:** `Vite` (or `None`)
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
3. Under **Settings > Variables and Secrets**, configure **both Production and Preview** environments:
   - **Public frontend variables** (used during `vite build`):
     - `VITE_SUPABASE_URL` — Supabase Project URL (`https://<your-project-ref>.supabase.co`)
     - `VITE_SUPABASE_ANON_KEY` — Supabase `anon` / publishable key
   - **3 server secrets** (used by `functions/api/playlist.ts`, stored as encrypted **Secret** values):
     - `YOUTUBE_API_KEY` — Google Cloud YouTube Data API v3 key
     - `SUPABASE_URL` — Supabase Project URL (`https://<your-project-ref>.supabase.co`)
     - `SUPABASE_SERVICE_ROLE_KEY` — Supabase `service_role` secret key (**never** expose with `VITE_`)
4. Trigger a deploy.
   - SPA routes (`/overview`, `/playlists`, `/study-plans`, `/checklist`) rewrite cleanly to `/index.html` (`public/_redirects` + native Cloudflare Pages SPA fallback without `404.html`).
   - API calls to `/api/playlist` route directly to `functions/api/playlist.ts` via `public/_routes.json`.
   - Requests to `https://tracktube-playlist-tracker.pages.dev` (excluding `/api/*` and preview subdomains) 301-redirect to `https://consincode.pages.dev` via `functions/_middleware.ts`.

---

## Local Development (`wrangler pages dev`)

1. Copy `.env.example` public `VITE_*` variables into `.env.local` for Vite.
2. Create a `.dev.vars` file in the project root (never commit it) with the 3 server secrets:
   ```ini
   YOUTUBE_API_KEY=...
   SUPABASE_URL=https://your-project-ref.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=...
   ```
3. Build the SPA and run Cloudflare Pages + Functions locally on `http://localhost:8788`:
   ```bash
   npm run build
   npx wrangler pages dev
   ```
   *(Wrangler reads `pages_build_output_dir = "./dist"` from `wrangler.toml` and loads `.dev.vars` into `/api/playlist`.)*
