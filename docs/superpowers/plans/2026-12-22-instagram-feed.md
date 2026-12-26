# Instagram Feed Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The association's Instagram posts appear by themselves in the RWA feed, laid out like Instagram.

**Architecture:** An Edge Function `instagram-sync` reads the latest 20 posts from `graph.instagram.com`, at most once per 15 minutes, and saves their text and links (no files). The web app reads the saved rows under RLS, merges them into `buildFeed`, and calls the function when the feed opens.

**Tech Stack:** Supabase (Postgres, RLS, Edge Functions in Deno, pg_cron, pg_net), React + Vite, node:test.

**Spec:** `docs/superpowers/specs/2026-12-22-instagram-feed-design.md`

## Global Constraints

- Zero cost; free tiers only.
- Supabase project `kdkdwvyqowxfpwpqpwxi`, passed explicitly on every call. Repo `nb14rwa-rv/rwa-community-app`.
- The token is never in git, chat, logs, the browser or any table a signed-in user can read.
- Every new public table: RLS, explicit `grant ... to authenticated`, a line in `supabase/tests/rls-smoke.sql`. Nothing granted to `anon`.
- Posts are visible to signed-in verified residents and admins only.
- No like/comment counts, no Instagram logo, wordmark or gradient. App colours and font; radius at most 12px.
- Branch `feat/instagram-feed` from `main`, after `feat/reminders-page` is merged.

## Changed after the first real call (overrides anything below)

- Route is Unified Login: host `https://graph.facebook.com/v27.0`. Account id from `GET /me/assigned_instagram_accounts?fields=id,username`, then `GET /<id>?fields=username,name,profile_picture_url` and `GET /<id>/media`. Field expansion with `children{...}` works.
- The token never expires: read it from the secret `INSTAGRAM_TOKEN`. Drop the token and seed columns, `refreshed_at`, `instagram_get_token`, `instagram_set_token`, refresh logic, pg_cron, pg_net and `20261222000001_instagram_daily.sql`.
- `scripts/check-instagram.mjs` is the working reference for the calls.
- Task 1 stays open until a captioned photo and a video have been seen in its output.

## Review Focus

- Post with no caption: no caption line, no stray bold name or "more".
- Video with no `media_url` (licensed music): cover picture plus "Open in Instagram", never a broken player.
- Saved media link has expired: the picture is replaced by the link, not a broken-image icon.
- Token missing, expired or revoked: saved posts stay; only admins see the warning.
- Instagram answers with an error or an empty list: nothing is deleted.

---

### Task 1: Account setup and one real API call (gate)

**Files:**
- Create: `scripts/check-instagram.mjs`

**Interfaces:**
- Produces: a confirmed field list and base URL for Task 3.

- [ ] **Step 1 (Vinay):** Make the Instagram account Professional and public. At developers.facebook.com create an app of type Business, add the Instagram product (API setup with Instagram login), add the account, Generate token. Post one photo, one album, one video.
- [ ] **Step 2:** Write the script. It reads `process.env.INSTAGRAM_TOKEN` and calls:
  - `GET https://graph.instagram.com/v27.0/me?fields=username,name,profile_picture_url`
  - `GET https://graph.instagram.com/v27.0/me/media?limit=20&fields=id,media_type,media_url,thumbnail_url,permalink,timestamp,caption,children{media_type,media_url,thumbnail_url}`

  It prints HTTP status, any error object, and per post the type and which fields are present. It never prints the token or a URL containing it.
- [ ] **Step 3 (Vinay):** Run it in their own terminal with the token set in that shell only: `node scripts/check-instagram.mjs`.
  Expected: status 200, 3 posts, `caption` present, album has `children`.
- [ ] **Step 4:** Decide. App Review or business verification demanded: stop, return to the spec (fallback A). Captions missing: go on, the feed shows none. Field expansion rejected: Task 3 reads `/<id>/children` then each child. Record the outcome in the spec.
- [ ] **Step 5: Commit** `add Instagram API check script`

### Task 2: Database

**Files:**
- Create: `supabase/migrations/20261222000000_instagram_feed.sql` (rename to the recorded version when applied)
- Modify: `supabase/tests/auth-stub.sql` (add role `service_role nologin`, usage on `public`), `supabase/tests/rls-smoke.sql`, `supabase/tests/rls-admin.sql`

**Interfaces:**
- Produces:
  - `instagram_posts(id text pk, media_type text check in ('IMAGE','VIDEO','CAROUSEL_ALBUM'), caption text, permalink text not null, items jsonb not null default '[]', posted_at timestamptz not null, hidden boolean not null default false)`; `items` = `[{type:'IMAGE'|'VIDEO', url:string|null, poster:string|null}]`
  - `instagram_account(id int pk check (id = 1), username text, name text, avatar_url text)`
  - `private.instagram_sync`: one row with `last_attempt_at`, `last_ok_at`, `last_error`, `token`, `seed`, `refreshed_at`
  - `service_role` only: `instagram_claim_sync() returns boolean`, `instagram_get_token() returns table(token text, seed text, refreshed_at timestamptz)`, `instagram_set_token(p_token text, p_seed text)`, `instagram_save(p_account jsonb, p_posts jsonb)`, `instagram_fail(p_error text)`
  - `authenticated`: `instagram_status() returns table(disconnected boolean, last_ok_at timestamptz)` (raises 42501 unless `is_admin()`), `set_instagram_hidden(p_id text, p_hidden boolean)` (admin only, writes `audit_log`)

- [ ] **Step 1: Write the failing tests** in `rls-admin.sql` (same `t.ok` / `t.denied` style and users as the RWA block):
  - `instagram_claim_sync()` is true, then false immediately after; true again once `last_attempt_at` is 16 minutes old.
  - `instagram_save` with posts `p1,p2`, hide `p1`, save `p2,p3`: `p1` still there and hidden. Save `p3` only: `p2` gone.
  - `instagram_save` with `[]`: row count unchanged.
  - Saving a post again keeps `hidden = true` and updates `items`.
  - Verified resident (`:C1`) sees only unhidden posts and the account row; insert/update/delete denied `42501`; `instagram_status()` and `set_instagram_hidden` denied `42501`.
  - Unverified user (`:C2`) sees 0 posts and 0 account rows.
  - Admin sees hidden posts; hiding writes one `audit_log` row.
  - `authenticated` and `anon` cannot execute the five `service_role` functions; `anon` has no privilege on either table.
  - `instagram_status()`: `disconnected` true after `instagram_fail`, false after `instagram_save`.

  In `rls-smoke.sql`: unlinked user counts 0 in both tables.
- [ ] **Step 2:** Run `bash scripts/db-test.sh`. Expected: FAIL, relation `instagram_posts` does not exist.
- [ ] **Step 3: Write the migration.** All functions `security definer set search_path = public`, `revoke execute ... from public, anon, authenticated` then grant as above. Read policy on posts: `is_admin() or (not hidden and is_verified_resident())`. `instagram_save` deletes rows with `not hidden` whose id is absent from a non-empty `p_posts`, upserts without touching `hidden`, sets `last_ok_at`, clears `last_error`.
- [ ] **Step 4:** Run `bash scripts/db-test.sh`. Expected: `DB TESTS PASSED`.
- [ ] **Step 5: Commit** `add Instagram tables and sync functions`

### Task 3: Edge Function

**Files:**
- Create: `supabase/functions/instagram-sync/index.ts`, `supabase/functions/instagram-sync/map.ts`
- Test: `web/src/lib/instagramMap.test.ts` (imports `map.ts`, so `npm test` runs it)

**Interfaces:**
- Consumes: Task 2 `service_role` functions.
- Produces: `toPost(media: unknown): {id, media_type, caption, permalink, items, posted_at} | null`; `POST /functions/v1/instagram-sync` returns `{ran: boolean, ok: boolean}`.

- [ ] **Step 1: Failing tests:**
  - image: `items` is `[{type:'IMAGE', url:media_url, poster:null}]`
  - video without `media_url`: `[{type:'VIDEO', url:null, poster:thumbnail_url}]`
  - album: one item per child, in order; album without children: one item from the parent
  - no caption: `caption === null`
  - `timestamp: '2026-12-22T10:00:00+0000'` gives `posted_at === '2026-12-22T10:00:00.000Z'`
  - missing `id`, `permalink` or `timestamp`: `null`
- [ ] **Step 2:** `cd web && npm test`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement `map.ts` with no imports, then `index.ts`:
  - CORS as in `fund-documents`. Deployed with `verify_jwt = false`: the 15-minute claim is the protection and the reply holds no data.
  - Stop with `{ran:false, ok:true}` unless `instagram_claim_sync()` is true.
  - Token: stored one, unless secret `INSTAGRAM_TOKEN` differs from the stored `seed` (a reconnect), then the secret.
  - Refresh with `GET /refresh_access_token?grant_type=ig_refresh_token` when `refreshed_at` is over 24 hours old; a failed refresh does not stop the read.
  - Read as in Task 1. Any non-200 or missing `data` array: `instagram_fail(<Meta error code and message>)`. Never log a request URL.
- [ ] **Step 4:** `cd web && npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `add instagram-sync edge function`

### Task 4: Feed model and icons

**Files:**
- Modify: `web/src/lib/rwa.ts`, `web/src/lib/rwa.test.ts`, `web/src/components/iconData.ts`, `web/src/components/iconData.test.ts`

**Interfaces:**
- Produces: types `IgItem = {type:'IMAGE'|'VIDEO'; url:string|null; poster:string|null}`, `IgRow = {id; caption:string|null; permalink; items:IgItem[]; posted_at; hidden:boolean}`; `FeedPost` gains `{key:'ig-<id>', kind:'instagram', pinned:false, created_at: posted_at, ig: IgRow}`; `buildFeed(events, notices, today, ig: IgRow[] = [])`; icons `heart`, `send`, `bookmark` (Lucide shapes).

- [ ] **Step 1: Failing tests:** an Instagram row dated between two events sorts between them; a pinned notice stays above a newer Instagram row; with 25 rows only the newest 20 appear; add the three names to `required` in the icon test.
- [ ] **Step 2:** `cd web && npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement. Compare `created_at` as `Date.parse` values, since two sources format timestamps.
- [ ] **Step 4:** `cd web && npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `add Instagram posts to the feed model`

### Task 5: Instagram-style layout

**Files:**
- Create: `web/src/pages/InstagramPost.tsx`, `web/src/components/Carousel.tsx`
- Modify: `web/src/pages/RwaFeed.tsx`, `web/src/pages/FeedPost.tsx`, `web/src/pages/rwa.css`

**Interfaces:**
- Consumes: Task 4 types; Task 2 `instagram_status`, `set_instagram_hidden`; Task 3 function via `supabase.functions.invoke('instagram-sync')`.
- Produces: `Carousel({items, permalink, alt})`.

- [ ] **Step 1: `RwaFeed`** loads `instagram_posts` (newest 20) and `instagram_account` with `useRwaRows`; on mount invokes the function once and reloads if it returns `ran && ok`. An invoke error is ignored. Admins with `disconnected` see "Instagram disconnected, reconnect. Last updated <date>."
- [ ] **Step 2: `Carousel`:** CSS scroll-snap, dots and "2/5" only when more than one item. Video: `muted playsInline loop`, plays while at least 60% visible (IntersectionObserver), tap toggles sound. `url` null or a load error: poster if any, plus "Open in Instagram".
- [ ] **Step 3: Layout** for all three kinds: edge-to-edge media; header with account picture (24px, radius 12px; fall back to the current icon), account name (fall back to "RWA"), and an admin "..." `<details>` menu (events/notices: Edit, Delete; Instagram: Hide or Unhide, with a "Hidden" tag); caption with bold name, clamped to 2 lines with "more" only when it overflows; date. Events and notices keep title, time and place in the caption area and their "New" tag.
- [ ] **Step 4: Icons** on Instagram posts only: heart, message-circle, send on the left, bookmark right; each is an `<a href={permalink} target="_blank" rel="noopener noreferrer">` with `aria-label` "Like on Instagram" (Comment, Share, Save), 44px tap area.
- [ ] **Step 5:** `cd web && npm run lint && npm test && npm run build`. Expected: all pass.
- [ ] **Step 6:** `npm run dev`; check at 390px wide with seeded test rows in a local or scratch database only: each Review Focus case, a long caption, an album swipe. Screenshot for Vinay.
- [ ] **Step 7: Commit** `lay out the RWA feed like Instagram`

### Task 6: Go live

**Files:**
- Create: `supabase/migrations/20261222000001_instagram_daily.sql`
- Modify: `CLAUDE.md` (decision entry), `docs/superpowers/specs/2026-12-22-instagram-feed-design.md`

- [ ] **Step 1:** Migration schedules a daily POST to the function with `cron.schedule` and `net.http_post`, wrapped in a `DO` block that does nothing when `pg_cron` or `pg_net` is not in `pg_available_extensions` (the test container has neither). `bash scripts/db-test.sh` passes.
- [ ] **Step 2:** Ask Vinay before touching the live project. Then apply both migrations, deploy the function with `verify_jwt=false`.
- [ ] **Step 3 (Vinay):** Add secret `INSTAGRAM_TOKEN` in the Supabase dashboard (Edge Functions, Secrets).
- [ ] **Step 4:** Open the RWA tab; posts appear. Post once more on Instagram, reopen after 15 minutes; it appears. Delete it; it goes after the next check.
- [ ] **Step 5:** Merge, then `node scripts/deploy.mjs`. Commit docs: `document the Instagram feed`.
