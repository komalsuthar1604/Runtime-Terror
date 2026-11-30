# Runtime Terrors frontend

Next.js 16 App Router frontend for the customer application and staff review journeys. The shared request and
response contract lives in [docs/build-contract.md](../docs/build-contract.md). All data is synthetic.

## Run locally

Use Node.js 22. From `frontend/`:

```powershell
npm ci
Copy-Item .env.example .env.local   # then fill in the values below
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

| Variable (`frontend/.env.local`) | Meaning |
| --- | --- |
| `NEXT_PUBLIC_USE_MOCK` | `true` = browser mock backend (no server needed); `false` = real API |
| `NEXT_PUBLIC_API_URL` | Backend address, e.g. `http://localhost:4000` |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Clerk development instance keys. Leave both empty for demo mode. |

Next.js reads env files only from `frontend/`, not the repository root. Keep `.env.local` out of commits.

### Mock vs real API

- **Mock** (`NEXT_PUBLIC_USE_MOCK=true`): `lib/mockData.js` simulates the backend in the browser (localStorage +
  IndexedDB). Extraction matches the sample images by SHA-256; other files come back unreadable. The staff token is
  any non-empty value (e.g. `demo`).
- **Real** (`NEXT_PUBLIC_USE_MOCK=false`): start the backend on `NEXT_PUBLIC_API_URL`. Staff enter the backend's
  `STAFF_DEMO_TOKEN`. The token is typed in by the reviewer, kept in sessionStorage and sent as `x-staff-token`.

## Sign-in

### Customers
With both Clerk keys set, customers use **Customer sign in** (`/sign-in`, Clerk sign-in and sign-up) and land on
**My applications** (`/customer`). `/customer`, `/apply` and `/status/*` require a signed-in user. `proxy.js` redirects
to `/sign-in`, and each page checks again on the server.

### Staff
Staff sign in with Clerk at `/staff/sign-in`. A Clerk user is staff only when their **public metadata** is:

```json
{ "role": "staff" }
```

To set it: Clerk dashboard → **Users** → choose the user → **Metadata** → **Public** → paste the JSON → **Save**.
The role is read on the server with `currentUser()` (`lib/roles.js`). After signing in, staff enter the staff access
token once per browser session. Signed-in users without the role who open any `/staff` page get a
**403 — "You don't have access to staff pages"** page, and no staff data is requested. The header's **Sign out** for staff
signs out of Clerk and clears the staff token. If the token is rejected (401), it is cleared and asked for again,
and the Clerk sign-in stays.

### Demo mode (no Clerk keys)
With both Clerk keys empty and `NEXT_PUBLIC_USE_MOCK=true`, nobody signs in. Customer pages are open, and staff use
**Demo login (simulated)**, which asks only for the token. "My applications" is stored under a fixed demo key.

## Customer journey

1. **Your details**: name, DOB (18 or older, not in the future), address, PAN. **Try with sample data** fills a synthetic applicant (optional).
2. **Upload documents**: for the ID document, and for the address proof if the ID shows an old address, choose one of:
   - **Upload my document**: file picker or phone camera (JPEG/PNG/PDF, up to 5 MB).
   - **Use a sample document**: one click fetches a sample from `/samples/`, turns it into a `File` and uploads it
     through the normal `uploadDocument` flow, so extraction runs exactly like a real upload.
   - **Type the details myself**: no upload. The fields start empty and the document is sent without `file_id` (manual entry).
   If an ID upload is read as an address-proof type (or the other way round), the customer sees "This looks like a …"
   with **Replace** / **Keep anyway**.
3. **Check the details we read**: clear reads are pre-filled. With *partly readable*, only the read fields are
   pre-filled and the empty ones are marked **Please complete**. Unreadable or AI-unavailable reads start empty with
   **Upload a clearer photo**. Edited AI values show "You changed this". A name or DOB that differs from Step 1 gets
   a gentle note (never blocks). Aadhaar is always shown masked (`XXXX-XXXX-1234`).
4. **Review & submit**: a summary with **Edit** links and the consent checkbox **I confirm these details are correct**.

The draft (values, choices and upload results, but not the file itself) is kept in sessionStorage, so a refresh
keeps it. Earlier uploads then show "File uploaded: <name> (preview not available)". The draft is cleared after
submit, or with **Start over**. The browser warns before leaving with unsaved changes. A server `VALIDATION_ERROR`
jumps to the matching field when possible.

After submit, the ID is saved to **My applications** (localStorage, per signed-in user). The dashboard shows live
statuses, can remove items, and can track any application by its reference (UUID). The status page has a
"What happens next" line for every status, refreshes every 20 s while under review (paused when the tab is hidden),
and shows "We couldn't find this application" for unknown IDs. With INFO_REQUESTED, the customer can send a
replacement document.

## Sample documents

`public/samples/` holds all 9 synthetic specimens from `data/samples/documents/`:

| File | Kind |
| --- | --- |
| case01-pan.png, case03-pan.png | PAN cards (initials; different surname) |
| case02-aadhaar.png, case05-aadhaar.png | Aadhaar (masked numbers) |
| unreadable-blurred-pan.png | Blurred PAN (should be unreadable) |
| case10-electricity-bill.png | Electricity bill (accepted address proof) |
| case11-rent-agreement.png | Rent agreement (not accepted) |
| case13-bill-landlord-name.png | Bill in the landlord's name |
| case14-injection-letter.png | Letter with instruction-like text (flagged) |

## Staff queue

Filter by status, including **All statuses**: the API takes one status at a time, so the app asks for each status and
merges the results without duplicates. You can also search by name, filter by reason tag and sort newest or oldest
(all client-side). The queue shows a case count and "Last refreshed at …", with cards on mobile. The case page shows
the documents (zoom, rotate, fallback if an image fails), the record comparisons, the AI suggestions and the decision panel.

## Pages

| Route | Purpose | Access |
| --- | --- | --- |
| `/` | Two entry cards: customer and bank staff | Public |
| `/sign-in` | Customer sign-in / sign-up (Clerk) | Public |
| `/customer` | My applications, start new, track by ID | Signed-in user |
| `/apply` | Four-step application | Signed-in user |
| `/status/[id]` | Status, what happens next, replacement upload | Signed-in user |
| `/staff/sign-in` | Staff sign-in (Clerk) or demo login link | Public |
| `/staff` | Staff token prompt and review queue | Staff role (403 otherwise) |
| `/staff/cases/[id]` | Evidence, comparisons, AI suggestion, decision | Staff role (403 otherwise) |
| anything else | Not-found page | Public |

## What is simulated

- Account opening and the staff access token (`STAFF_DEMO_TOKEN`); in demo mode, all sign-in.
- The mock backend, its AI results ("Simulated AI") and the case data, when `NEXT_PUBLIC_USE_MOCK=true`.
- "My applications" is stored per browser. Case ownership is not enforced by the backend: Clerk protects the
  Next.js pages, but direct Express API calls are not tied to a Clerk user.

## Verify

```powershell
npm test        # Vitest — Clerk is mocked, never called
npm run lint
npm run build
```
