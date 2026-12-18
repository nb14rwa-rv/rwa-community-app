# RWA feed (Round 1) (design, 2026-12-18)

## Why
Residents are not seeing events and notices: they sit in two separate cards on the RWA tab, nothing points to them, images are cropped, and an event has a date but no time or end. Goal: the RWA tab opens as one scrolling feed that reads like an Instagram post feed, and Home points to the latest post.

## Goals
- One feed of posts (events and notices), newest posted first, pinned notices on top.
- A post shows its picture full width and uncropped, then title, event time/place, text.
- Events get an optional start time and an optional end date; an event leaves the feed once its end date has passed (no end date: after its start day).
- Home shows a one-line "Latest from the committee" card (title, a "New" tag if posted in the last 7 days) linking to the RWA tab. Hidden when there are no live posts.

## Non-goals
Likes, comments, notice expiry, filters, push notifications, unread tracking (nothing about what a person has seen is stored). Bearer avatars and documents by year are Round 2.

## Approaches considered
A. Merge events and notices client-side into one feed over the existing two tables (chosen): no new table, RLS and storage unchanged. B. A new `posts` table replacing both: cleaner long term but a data migration and a rewrite of the admin forms for 3 rows of data; rejected as larger than the need. C. Keep two cards, only restyle: rejected, does not fix visibility.

## Design
- Migration: `events.starts_at time` (null = no time) and `events.ends_on date` (null = same day as start), check `ends_on is null or ends_on >= starts_on`. No new table, grant or policy.
- Pure helpers in `web/src/lib/rwa.ts`: `eventEndsOn`, `isEventLive(e, today)`, `buildFeed(events, notices, today)` (live events + all notices, pinned first then newest `created_at`), `eventWhen(e)` text such as "Sat 20 Dec, 6:30 pm" or "20 Dec to 22 Dec", `isNewPost(createdAt, now)` (within 7 days), `validateEvent` extended (time HH:MM, end date not before start).
- UI: `RwaFeed` replaces the Upcoming events and Notices cards on the RWA tab (feed first, then bearers, then audit reports). A `FeedPost` card: header (icon, Event / Notice / Pinned, posted date), picture (`width:100%`, natural ratio, capped at 70vh, contained not cropped), title, when/place line for events, text. Admins get Add event, Add notice, Edit, Delete on the feed, reusing the existing forms (extracted from `RwaEvents.tsx`/`RwaNotices.tsx`, now with time and end date fields).
- Home: `LatestPost` compact card above the door details, for verified residents and admins.
- Theme: existing glass cards, tag, and CSS variables; 44px tap targets; no animation.

## My calls (change if wrong)
"New" tag instead of an unread dot, because remembering what was seen would store per-person state in the browser. Posts ordered by when they were posted, not by event date. The card on Home is one line so the dues stay first.
