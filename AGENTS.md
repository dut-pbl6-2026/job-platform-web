# job-platform-web

React web client of **Vietnam Job Platform** (PBL6 2026, `dut-pbl6-2026`). Product truth lives in `PRODUCT.md`: read it before any UI work.

## Stack
React 19 · Vite 8 · TypeScript 7 (strict) · React Router 7 · TanStack Query 5 · Axios. Plain CSS in `src/styles/` (no Tailwind, no CSS-in-JS). Lint and format: Biome 2.6.7 (`biome.jsonc`). No ESLint: typescript-eslint does not support TypeScript 7. Playwright specs in `e2e/` are screenshot and smoke checks; there is no unit test runner.

## Commands
- Dev with backend: `npm run dev` (port 5173; proxies `/api` and `/ws` to the gateway on `:5000`)
- Dev without backend: `VITE_ENABLE_MOCKS=true npm run dev` (mock fallback on network errors and 5xx only)
- Build and type check: `npm run build` (runs `tsc -b`, then `vite build`; must pass before every commit)
- Lint: `npm run lint` (Biome `check`, the CI gate; exit code fails the job). `npm run lint:fix` applies safe fixes.
- Local backend: run the stack and seed demo accounts from `job-platform-infra` (see its README)

## Layout
- `src/pages/*Page.tsx`: route screens, **default export**. Routes are in `src/App.tsx`.
- `src/layouts/*`: `PublicLayout` (top bar + footer), `CandidateLayout` (compact header), `AuthedLayout` (auth guard + role shell) and `WorkspaceLayout` (recruiter/admin sidebar). `TopBar` and the footer are rendered only by layouts, never by a page.
- `src/components/*.tsx`: shared UI, **named exports**.
- `src/lib/*Api.ts`: one API module per service. Errors go through `lib/http.ts` (`httpStatus`, `shouldUseMock`).
- `src/lib/roles.ts`: canonical roles `User` / `Recruiter` / `Admin` (`Employer` is a deprecated alias).
- `src/types/*.ts`: DTOs. `normalizeJob` in `jobsApi.ts` adapts backend shapes.
- Import alias `@/*` → `src/*`.

## Hard rules
- **Never hide real errors.** Mock fallback only with `VITE_ENABLE_MOCKS=true` and only on no response or 5xx, never on 4xx.
- **Follow backend contracts exactly.** Search pages are 0-based; admin lists are 1-based (the client converts). Don't change API calls during UI work.
- **i18n: all user-facing copy lives in `src/i18n/locales/vi.json`.** Keys are English and grouped by feature; the app ships `vi` only, so it is both the language and the fallback. Read copy through `t()`; never hard-code a user-facing string in a component. Code and comments are English.
- **No invented data.** Every badge or label must trace to a backend field. No fake counts, testimonials, logos or "Top/HOT" tags.
- **Never show internal IDs** (company ID, UUIDs) or raw enums (`Full-time`, `active`) to users. Map them to Vietnamese labels.
- Don't add dependencies without asking. Don't commit `.env`.

## Design and owner decisions
- **Direction:** "Bảng giờ tàu" (Railway Timetable). Jobs are timetable rows with fixed columns, the job list is a sortable board, and on phones each row folds into 2 lines. Navy `#133a6b` shell, amber selection, red "Mới", font Be Vietnam Pro (tokens in `src/styles/tokens.css`).
- **Routes and shells:** public `/`, `/jobs`, `/jobs/:id`, `/companies/:id`, plus a public 404; auth pages keep `AuthLayout`/`GuestOnly`; all signed-in routes live in `AuthedLayout` (User header or recruiter/admin workspace). Recruiter and admin route groups use `RequireRole` (`src/components/ProtectedRoute.tsx`). Profile is reached from the avatar menu, not the nav/footer.
- **Product decisions:** jobs publish instantly (no approve/reject anywhere; admins use takedown-with-reason + restore); the company creator is Company Admin (Members read company info with a visible reason); the AI match score is recruiter-only and there is no candidate CV scoring page.
- **Screenshots:** headless Chrome may lay out wider than `--window-size=390`, so 390px mobile captures need real viewport emulation (`npm run shots`).
