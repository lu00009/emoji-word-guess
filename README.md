# Emoji Movie Quiz

Solo web game where players guess well-known films from emoji clues. Built with React + Vite, Express (deployed as a single Vercel function under `/api`), Neon Postgres + Drizzle ORM, Upstash Redis, and TMDB API autocomplete.

## Stack

- **Monorepo:** npm workspaces (`apps/web`, `apps/api`, `packages/db`, `packages/shared`)
- **Frontend:** React + Vite + TypeScript (mobile-first)
- **API:** Express + TypeScript (`api/index.ts` Vercel entrypoint)
- **Database:** Neon Postgres + Drizzle ORM + SQL migrations
- **Cache:** Upstash Redis (60s leaderboard TTL + HIT/MISS counters)
- **Auth:** Google OIDC (authorization code + PKCE, state, nonce, JWKS-verified ID token) with short-lived access JWT and rotating hashed refresh tokens in `HttpOnly; Secure; SameSite=Lax` cookies
- **Movie Metadata:** TMDB API (server-side only)

## Local Setup

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment:**
   Copy `.env.example` to `.env` and fill in:
   - `DATABASE_URL` (Neon Postgres connection string)
   - `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (Upstash Redis)
   - `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (Google Cloud OAuth 2.0 Web Client)
   - `ACCESS_TOKEN_SECRET` (`openssl rand -base64 32`)
   - `ADMIN_EMAILS` (comma-separated Google emails granted `admin` role)
   - `TMDB_READ_TOKEN` (v4 Read Access Token) or `TMDB_API_KEY` (v3 key)
   - `APP_ORIGIN=http://localhost:5173` and `COOKIE_SECURE=false` for local HTTP dev

   In Google Cloud Console, add authorized redirect URIs:
   - `http://localhost:5173/api/auth/google/callback`
   - `https://<your-vercel-app>.vercel.app/api/auth/google/callback`

3. **Build, migrate, and seed (30 films resolved via TMDB API):**
   ```bash
   npm run build
   set -a && source .env && set +a
   npm run db:generate
   npm run db:migrate
   npm run db:seed
   ```

4. **Run locally:**
   ```bash
   npm run dev:api   # http://localhost:3001
   npm run dev:web   # http://localhost:5173 (proxies /api to 3001)
   ```

5. **Run checks (same as CI):**
   ```bash
   npm run lint
   npm run typecheck
   npm run build
   npm test
   npm audit --audit-level=high
   ```

## Vercel Deployment

- Create one Vercel project (Hobby plan) linked to the repository root.
- `vercel.json` builds all workspaces (`npm run build`), serves `apps/web/dist`, rewrites `/api/(.*)` to `/api`, and sets CSP + security headers on static pages.
- Set all environment variables from `.env.example` in Vercel with:
  - `NODE_ENV=production`
  - `COOKIE_SECURE=true`
  - `APP_ORIGIN=https://<your-vercel-app>.vercel.app`

## Demo Script (Buildathon Requirements)

1. **CI/CD:** Open the latest GitHub Actions run (`CI` workflow) showing lint, build, Vitest tests (no real secrets), `npm audit --audit-level=high`, and `gitleaks` passing. Show Vercel deploying `main`.
2. **Auth & Roles:**
   - Visit `/` unauthenticated → redirected to `/login` (no guest play).
   - Sign in with Google → inspect cookies (`emq_access`, `emq_refresh` are `HttpOnly`, `Secure`, `SameSite=Lax`).
   - Show `/admin` blocked for regular `user` (403 on `/api/admin/puzzles` + client guard).
   - Sign in with an email in `ADMIN_EMAILS` → add, edit, and delete a puzzle.
   - Show refresh rotation & reuse detection via `apps/api/tests/api.test.ts` (reusing a rotated refresh token returns 401 and revokes the whole family).
3. **Security:**
   - Inspect response headers on `/` and `/api/health` for CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and strict CORS matching `APP_ORIGIN`.
   - Submit a `POST /api/games` without `X-CSRF-Token` or with a mismatched `Origin` → returns 403.
   - Show `.gitignore` excludes `.env`, `.env.example` has placeholders only, and TMDB key is used only server-side.
4. **Game Integrity:**
   - Start a game, inspect `/api/games/:id` network response → no `answer` field before solving/failing/timing out.
   - Let timer pass 30s or exhaust 3 tries → server returns `0` pts and reveals film.
   - Attempt to re-submit a closed question → returns 409.
5. **Redis Leaderboard Cache:**
   - Open `/leaderboard` → first call shows `X-Cache: MISS` and increments Misses.
   - Click **Refresh** → shows `X-Cache: HIT` and increments Hits (60s TTL).

## Attribution

This product uses the TMDB API but is not endorsed or certified by TMDB.
