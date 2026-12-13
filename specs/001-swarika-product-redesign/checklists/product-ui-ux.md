# Quality Checklist: Product Requirements, UI/UX, Frontend Architecture & Accessibility

**Purpose**: Reviewer-owned requirements-quality gate validating completeness, clarity, and consistency of product scope, Studio Mastering Console UI/UX, React/Tailwind/shadcn architecture, and responsive accessibility before `/speckit-tasks` and implementation.  
**Created**: 2026-12-13  
**Feature**: [spec.md](file:///c:/Users/lenovo/Lilly-Music/specs/001-swarika-product-redesign/spec.md) | [plan.md](file:///c:/Users/lenovo/Lilly-Music/specs/001-swarika-product-redesign/plan.md)

---

## 1. Product Requirements & Functionality

- [ ] **CHK001** Are all 8 public routes (`/`, `/features`, `/premium`, `/docs`, `/support`, `/status`, `/commands`, `/login`) explicitly defined with distinct content purposes, replacing blind `/premium` and `/support` redirects while preserving `/checkout`, `/payment`, `/billing` redirects? *[Completeness, Spec §FR-002, Clarifications §7]*
- [ ] **CHK002** Are all 7 Customer Dashboard (`/dashboard`) sections (`Overview`, `My Servers`, `Music Configuration`, `Playback`, `Premium`, `Activity`, `Settings`) mapped to concrete, real backend data sources without any placeholder or mock data? *[Completeness, Spec §FR-004, Plan §2]*
- [ ] **CHK003** Are unavailable payment-gateway features (Stripe/card checkout, self-serve billing subscriptions) explicitly marked as out-of-scope, with `/premium` and Dashboard `Premium` grounded strictly in `db.data.products`, `EntitlementManager`, `npGrants`, promo codes, and the Official Support Server workflow? *[Scope Boundary, Spec §FR-008, Clarifications §3]*
- [ ] **CHK004** Is the bot installation check in `My Servers` clearly specified so guilds where the bot is absent display an explicit installation status and a guild-scoped `/invite` action rather than broken configuration controls? *[Acceptance Condition, Spec §US2.2]*
- [x] **CHK005** Are all existing Discord bot commands, prefix/slash handlers, dual audio engines (`Lavalink v4` + `@discordjs/voice`), and Components V2 helpers explicitly protected against behavioral regression? *[Preservation, Spec §FR-001, Constitution §I — Verified in `package.json`, `src/MusicPlayer.js`, `src/LavalinkManager.js`, `web/server.js`]*

## 2. Original UI/UX Design Quality

- [ ] **CHK006** Does the design specification explicitly prohibit generic AI SaaS anti-patterns (glowing background blobs, excessive purple/blue gradients, heavy glassmorphism, fake statistics, fabricated testimonials, repetitive 3-column feature grids, and non-functional decorative controls)? *[Clarity, Spec §FR-003, Plan §7]*
- [ ] **CHK007** Are the Studio Mastering Console color tokens (`--bg-canvas: #0B0B0F`, `--bg-surface: #121218`, `--bg-elevated: #181820`, `--border-hairline: #242430`, `--accent-primary: #8B5CF6`, `--status-live: #10B981`), typography stack (`Space Grotesk`, `Inter`, `JetBrains Mono` with `tabular-nums`), and `1px` border styling defined consistently across public, customer, staff, and owner surfaces? *[Consistency, Plan §7]*
- [x] **CHK008** Are licensing and selective adoption boundaries for all referenced design repositories (`shadcn-ui/ui` MIT, `origin-space/ui-experiments` non-resale, `markmead/hyperui` MIT, `magicuidesign/magicui` MIT, `DavidHDev/react-bits` MIT + Commons Clause, `jaequery/sqrap` reference, `aceternity/ui` skipped) explicitly documented so conflicting styles are not mixed? *[Consistency, Research §3, Plan §7 — Verified in `research.md §3`, `plan.md §7`, and `package.json` (no conflicting libs installed)]*
- [ ] **CHK009** Are empty, loading, degraded, and error states defined for every asynchronous surface (e.g., idle player, Lavalink offline, zero orders/tickets, guild missing bot)? *[Edge Cases, Spec §Edge Cases, Plan §2]*

## 3. Frontend Architecture & Component Consistency

- [ ] **CHK010** Is the incremental migration boundary under `web/client/` (React + TypeScript + Vite + Tailwind CSS compiled to `web/dist/`) specified without introducing a separate backend server or breaking `web/server.js`? *[Architecture, Plan §1–2, Research §2]*
- [ ] **CHK011** Are owned `shadcn/ui` primitives in `web/client/src/components/ui/` enumerated and paired with domain components (`GuildSelector`, `PlayerDeck`, `QueueList`, `StatusBadge`, `StateEmpty/Error/Loading`) to prevent duplicate styling? *[Consistency, Plan §2]*
- [ ] **CHK012** Is the SPA fallback routing order in Express `5.2.1` explicitly specified so `/api/*`, `/auth/*`, `/health`, `/invite`, `/img/*`, and `/checkout|/payment|/billing` take precedence over `web/dist/index.html`, using Express 5-compatible middleware rather than bare `*`? *[Clarity, Plan §2 & §9, Research §5]*
- [ ] **CHK013** Are client-side state management (`AuthContext` hydrated via `GET /api/me`, `useApiQuery`/`useApiMutation` hooks) and route-level code splitting (`/dashboard`, `/staff`, `/owner` lazy-loaded) clearly defined? *[Architecture, Plan §2]*

## 4. Responsive Design & Accessibility

- [ ] **CHK014** Are responsive breakpoints explicitly specified for mobile (`360px+` with `320px–390px` overflow prevention), tablet (`768px+`), laptop (`1024px+`), and desktop (`1280px+`) across public pages, tables, and portal sidebars? *[Completeness, Spec §FR-012, Plan §7]*
- [ ] **CHK015** Are WCAG AA color contrast ratios, semantic HTML landmarks (`<nav>`, `<main>`, `<header>`, `<footer>`), keyboard navigation order, visible focus rings, ARIA labels, and minimum `44x44px` mobile touch targets defined as mandatory acceptance conditions? *[Acceptance Condition, Spec §FR-012, Spec §SC-006]*
- [ ] **CHK016** Are long-string truncation rules (long server names, track titles, artist names) specified with accessible labels/tooltips so mobile viewports never horizontally overflow? *[Edge Cases, Spec §Edge Cases]*
