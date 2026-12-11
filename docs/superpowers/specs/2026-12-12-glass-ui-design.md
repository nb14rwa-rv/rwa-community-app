# Mobile-first frosted-glass UI (design)

Date: 2026-12-12. Status: direction chosen by Vinay (mockup C, light iOS-style frosted glass, border radius 8 to 12px); this doc is awaiting approval before a plan is written.

## Intent
The app looks basic: one blue header, flat white 10px-radius cards, system font, one shimmer animation. Make it feel modern and polished on a phone first: light frosted glass in the iOS style, with tasteful motion. Mobile is the primary screen (residents open it from the WhatsApp group); desktop is a widened version.

## Goals
- A restyle of every screen through shared design tokens, so one change restyles everything.
- Light frosted glass (direction C): soft colour glow behind the top of the page that fades out below the header; header, bottom tab bar, search bar and "hero" cards are real glass; list and member cards are 82% white with a soft shadow and no blur.
- Border radius: 12px for cards, hero cards, sheets and the tab bar; 8px for buttons, inputs, tags and chart bars. Nothing rounder (no pills except small status chips at 8px).
- Mobile-first layout, bottom tab bar under 700px wide; the existing top nav stays from 700px up.
- Motion with meaning, in plain CSS plus one tiny script: cards rise in on first load, spring press feedback on tap, a sliding indicator on tabs, a count-up on dashboard numbers, a short fade between pages.

## Non-goals and anti-goals
- No dark mode, no logo or brand redesign, no new fonts to download (system font stack, so the shell stays small and offline-safe), no animation or UI library.
- Anti-goal: anything that makes text harder to read than today. Older residents use this on mid-range Android phones. Glass must never cost readability or scroll smoothness.

## Constraints (rulings are mine; each says what it costs if wrong)
1. **Contrast:** all body text 4.5:1 or better on every glass or tinted surface; status colours keep their text label (Paid / Unpaid), never colour alone. If wrong: a surface is tuned darker or more opaque.
2. **Blur budget:** `backdrop-filter` only on the header, bottom tab bar, search bar and hero cards (at most about four elements on screen). List cards get a translucent fill with no blur. Falls back to a solid 94% white surface where `backdrop-filter` is unsupported (`@supports not`). If wrong on a real budget phone: remove blur from the search bar, then the header.
3. **Motion:** only `transform` and `opacity` (plus `stroke-dashoffset` on icons of 24px or less). Entrance animation only for the first 12 cards (never 560). Everything switches off under `prefers-reduced-motion: reduce` (animations skipped, final state shown at once; the count-up shows the final number).
4. **QR and money:** the payment QR sits on solid white; the Pay button stays solid accent colour. Never glass.
5. **Mobile navigation (my call):** under 700px a floating bottom tab bar holds the main links by role: residents get Households, My household, Directory; admins get Households, Directory, Dashboard, Admin. The header keeps the brand and Sign out. Privacy moves to a small footer link on every page (the public `/privacy` page stays reachable). From 700px the current top nav is kept. If wrong: the old header nav stays on mobile too.
6. **Header (my call):** light frosted header with dark text instead of the solid blue bar. Browser theme colour follows the page tint. If wrong: one token change.
7. **Tokens:** colours, radii (`--r-card: 12px`, `--r-ctl: 8px`), shadows, blur, glass fills and timings live as CSS variables in `:root`; components use only tokens. Existing safe-area padding stays.
8. **Charts:** the dashboard bars and donuts adopt the token colours and 8px radii; values stay printed as text.

## Icons (Vinay: thin, consistent, contextual wherever used, animated on interaction; app icon = option A, the house)
Findings: the UI has no icons today except one pin emoji on pinned notices. The home-screen icon is "RWA" on flat blue, and the browser-tab favicon is still the default Vite bolt.
- **One family (my call):** Lucide (ISC licence), drawn at a 1.5px stroke on a 24px grid, round caps and joins, `currentColor`. Only icons actually used are copied in as inline SVG in `web/src/components/icons.tsx` (no library dependency, nothing fetched at run time); licence text in `web/src/components/ICONS-LICENSE.txt`. The Home icon is drawn to match the app icon's house so the family and the brand mark agree. If wrong: swap one glyph file.
- **Where icons go (context, not decoration):**
  - Bottom tab bar and top nav: Households = home, My household = user-round, Directory = book-user, Dashboard = layout-dashboard, Admin = shield-check. Header: sign out = log-out; back links = arrow-left.
  - Search bar: search, with a clear (x) button when there is text.
  - House cards: chevron-right on the right; roads line = map-pin; head of family = user. Member cards: phone link = phone; head of family = star; relative = users.
  - Subscription tab: hero = indian-rupee; year rows = calendar; Paid = check-circle; Unpaid = clock; receipt line = receipt; Pay button = qr-code; open UPI app = external-link; copy = copy.
  - Dashboard: tabs = layout-dashboard / bar-chart; members = users; life members = badge-check; tenants = key-round; doors = home; overdue list = list-checks; reminder = message-circle; copy = copy.
  - Notices: pin replaces the emoji; empty list = inbox; no search match = search-x; offline = wifi-off; error = alert-triangle with a refresh-cw retry button.
  - Sign-in: log-in beside the button (Google's own logo is left out). Privacy: lock/shield footer link.
  - Every icon next to text is `aria-hidden`; an icon-only button gets an `aria-label`. Status icons never carry meaning alone (Paid / Unpaid text stays).
- **Animation on interaction (CSS, `transform`, `opacity` and `stroke-dashoffset` on small SVGs only):**
  - Tab bar: the selected icon lifts 2px and its line redraws (about 300ms) while the glass indicator slides under it.
  - Press: buttons, cards and tabs scale to 0.96 and spring back.
  - Paid: the check-circle draws itself when a line first appears.
  - Copy: copy icon morphs to a check for 1.5s, then reverts; announced through an `aria-live` region ("Copied").
  - Search: icon brightens and nudges on focus; the clear button fades in.
  - House card: chevron nudges 3px on hover or press.
  - Retry: refresh-cw spins while loading.
  - All of this is disabled under `prefers-reduced-motion: reduce` (icons change state instantly, no drawing, no spin).
- **App icon, favicon and brand mark (updated: Vinay supplied the real RWA logo, replacing option A):** the circular RWA logo (Kannada text ring, ring of people, house) is the app icon at 192/512/180 on a pale tile, with a full-bleed sky-blue maskable variant (logo inside the 80% safe zone). Its Kannada text is unreadable below about 96px, so the favicon uses a crop of the central house on a blue disc. The logo also appears small beside the app name in the header and larger on the sign-in card. The thin-line house stays only as the in-app "Home" icon. Source file `web/public/brand/rwa-logo.png` (640px, committed).

## Approaches considered
- **A. Aurora and blur on every card:** most dramatic, but heaviest on cheap phones and lowest contrast.
- **B. Glass only on bars and hero:** most readable and smoothest, least dramatic.
- **C (chosen):** glow at the top, frosted bars and hero, near-solid cards. iOS feel with the cost concentrated in a few elements.

## Plan shape (for the plan, not decided here)
1. Tokens, backdrop, header, bottom tab bar, page transition (shared shell).
2. Cards and lists (households, members, forms, buttons, inputs, tags).
3. Subscription tab and dashboard (hero card, charts, count-up).
4. Motion polish and reduced-motion audit.
5. Icons: in-app icon components, tab bar icons, regenerated app icon and favicon (can run alongside slice 1).
Each slice is reviewable on its own and leaves the app working.

## Verification
Build, lint and the existing tests must stay green. A contrast check of every text/surface pair against the tokens (a small script). Playwright screenshots at 390px and 1100px for the pages reachable without sign-in (sign-in page, privacy). Signed-in pages cannot be automated (Google sign-in), so Vinay checks those on his phone; I report anything I could not see.

## Left to the builder
Exact gradient stops, shadow values and easing curves (within the token names), icon glyphs for the tab bar (inline SVG, no icon library), tab-bar hide-on-keyboard behaviour.
