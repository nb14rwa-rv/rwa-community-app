# Instagram posts in the RWA feed

Date: 2026-12-22. Status: approved 2026-12-22.

## Why

Event photos and videos go to the association's Instagram account. They should show in the app without anyone copying links, and the app should not host the files.

## Goals
- A post on the association's account appears in the RWA feed by itself, within about 15 minutes of someone opening the feed.
- Zero cost.
- The feed keeps working when Instagram does not.

## Non-goals
Posting to Instagram from the app, comments or likes, stories, other accounts, a public (signed-out) view, backing up media.

## Approaches
- **A. Link out** (button plus a link per event): nothing to maintain, but needs someone to paste links. Rejected for that reason.
- **B. Embed pasted posts:** same manual step, plus Meta's code inside a signed-in page. Rejected.
- **C. Sync through the Instagram API (chosen):** automatic. Costs a Meta developer app and a token that must be kept alive.

## Design

**Feed.** Instagram posts mix with events and notices, newest first by the Instagram timestamp. Pinned notices stay on top. The latest 20 posts show. Signed-in verified residents and admins only. Home's "Latest from the committee" card stays events and notices only.

**A post** shows the picture or video, the caption, the date and "Open in Instagram". An album swipes through all its pictures. A video plays in the app; when Instagram gives no video file (licensed or copyrighted music), it shows the cover picture and the link.

**Look (added 2026-12-22).** The whole feed, events and notices included, follows Instagram's post layout: single column, edge to edge; a header row with the association's picture, name and (for admins) a "..." menu; the media at its own shape; then the caption with the name in bold, cut after two lines with "more"; then the date. Albums swipe sideways with dots and a "2/5" counter, so the sync also reads each album's children. Videos play muted when scrolled into view, tap for sound. Instagram posts have like, comment, share and save icons; tapping any of them opens that post on Instagram (its permalink). They show no counts and never look pressed. Events and notices have no such icons, as there is no Instagram post to open. No Instagram logo, wordmark or gradient. The app's own colours, font and 12px corner limit stay.

**Sync.** One Edge Function. When the feed opens and the last successful check is over 15 minutes old, the app calls it; it reads the latest 20 posts and upserts them. The feed shows saved rows at once and reloads if the check brought changes. Instagram does not notify about new posts, so polling is the only way. No media files are stored. Instagram's media links expire, so each check overwrites them; a link that fails to load falls back to "Open in Instagram".

**Removal.** A post deleted on Instagram disappears at a later check, only after a successful full response (an error or empty reply never deletes). An admin can hide a post in the app; a hidden post stays hidden across checks.

**Token.** A system-user access token set never to expire, so there is no refresh and no daily job. It lives only in an Edge Function secret. It carries `instagram_manage_messages` (Meta's docs say it is required), so a leaked token could expose the account's direct messages: revoke and regenerate it if in doubt. After a failed check, admins (only) see "Instagram disconnected, reconnect" with the last successful time.

**Data.** New table for posts (id, type, caption, permalink, media URL, cover URL, posted at, hidden) with RLS and grant per the project rules: residents read unhidden rows, writes only by the function, hiding through an admin function. Plus RLS tests.

## Login route (changed 2026-12-22)

Meta no longer offers Instagram Login to newer apps, so this uses the Instagram API with **Unified Login** (Facebook Login for Business) on `graph.facebook.com`. The account id comes from `GET /me/assigned_instagram_accounts`.

First real call, 2026-12-22: account, username, picture and one two-picture album returned, with no App Review and the app unpublished. The album had no caption field (not yet known whether it had a caption). **Still unproven:** captions, single photos, video, and that the token really shows no expiry.

## Left to the builder
Table and function names.
