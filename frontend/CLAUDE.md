# Frontend working rules

- Edit only frontend/. Never touch backend/, ai/, docs/, data/, the root README.md, root .env.example or .gitignore.
  Read the shared build contract (docs/build-contract.md — the only source of truth for endpoints and fields) and sample data as needed.
- Use Node 22, Next.js 16 App Router (`proxy.js`, not middleware.js), plain JavaScript, and CSS Modules / globals.css.
- Route every API call through lib/api.js. Do not change the API contract. Follow its endpoints and snake_case fields.
- Clerk is `@clerk/nextjs` v7 (Core 3): use `<Show when="signed-in">`, not the removed `<SignedIn>`/`<SignedOut>`.
  Check the installed typings or current Clerk docs before using any Clerk API.
- `CLERK_SECRET_KEY` lives only in frontend/.env.local (git-ignored). frontend/.env.example has placeholders only.
- Auth logic lives in lib/customer-auth.js (mode + requireCustomer) and lib/roles.js (getViewer, checkStaffAccess).
  Pages call these helpers; they don't repeat Clerk logic. Staff = Clerk `publicMetadata.role === "staff"`.
- Tests never call real Clerk: mock `@clerk/nextjs/server`. Use synthetic data only.
- Verify with `npm test` and `npm run lint` (and `npm run build` for routing/auth changes).
- Keep Git operations with the repository owner; suggest commit messages like `feat(ui): ...`.

## Layout

- app/: landing (two cards), /customer dashboard, /apply, /status/[id], /sign-in (customer), /staff/sign-in,
  /staff queue, /staff/cases/[id], not-found, error (no root loading.jsx: it would turn server redirects into client-side ones).
- components/: SiteHeader, ApplyForm (4 steps + draft), Documents (source choice, upload, sample, check, preview),
  CustomerDashboard, ApplicationStatus, StaffQueue, StaffCase, ReviewEvidence, DecisionPanel, Forbidden (403).
- lib/: api.js (all HTTP + mock switch), mockData.js (browser mock backend), kyc.js (labels, validation, helpers),
  roles.js (server-only viewer/role), customer-auth.js, storage.js (My applications + draft), specimens.json.
- proxy.js: requires sign-in for /customer, /apply, /status/* (→ /sign-in) and /staff/* (→ /staff/sign-in).
- public/samples/: the 9 synthetic specimen images from data/samples/documents.
- tests/: Vitest + Testing Library (component, flow, access and API tests).
