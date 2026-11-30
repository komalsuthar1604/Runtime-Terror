# Runtime Terrors frontend

Next.js App Router frontend for the customer application and staff review journeys. The shared request and response contract lives in [docs/build-contract.md](../docs/build-contract.md).

## Run locally

Use Node.js 22. Run these commands from `frontend/`:

```powershell
npm ci
Copy-Item .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The provided configuration uses browser mocks. For the shared backend, set `NEXT_PUBLIC_USE_MOCK=false` and `NEXT_PUBLIC_API_URL=http://localhost:4000` in `.env.local`, then restart Next.js. Start the backend separately and enter the configured `STAFF_DEMO_TOKEN` on the staff page. Keep the staff token out of frontend environment variables. It is entered by the reviewer and kept in session storage for the demo.

## Customer authentication

Create or open a development instance in the [Clerk dashboard](https://dashboard.clerk.com/). Add both keys from that instance to `frontend/.env.local` and restart the dev server. For a production build, set the keys before building so Next.js includes the publishable key in the browser bundle.

```dotenv
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
CLERK_SECRET_KEY=sk_test_...
```

Use **Customer sign in** to create an account or sign in. Clerk requires a customer session for `/apply` and `/status/[id]`. The account menu in the header provides sign-out. With both Clerk keys blank and `NEXT_PUBLIC_USE_MOCK=true`, the synthetic demo can run without signing in.

Clerk protects the Next.js customer pages. Enforcing case ownership and authenticating direct Express API requests require backend session verification and ownership checks. Staff review uses the existing demo token.

## Demo

1. In **Open a savings account**, select CASE-01 or CASE-03 under **Fill with synthetic applicant details**.
2. In **Upload documents**, expand **Use sample documents**, download the matching PAN image, and select it in the file picker. On a phone, the camera control can capture a photo.
3. Confirm the extracted details. Edit a field to see its correction marker. Submit and keep the status page or application reference.
4. Open **Staff login**. In mock mode, enter `demo` or any non-empty token. Open the application from the review queue and inspect the uploaded document, record comparisons, and AI suggestion. Choose **Ask for info** and confirm a customer message.
5. Refresh the customer status page, upload the requested replacement, confirm its details, and submit it for review.

The mock matches specimen contents by hash. Unknown valid JPEG, PNG, and PDF files simulate an unreadable extraction. Mock cases and uploaded files persist in the current browser through local storage and IndexedDB. Use synthetic data only. Staff access and account opening are simulated, and mock suggestions are fixture-based.

## Pages

| Route | Purpose |
| --- | --- |
| `/` | Customer and staff entry points |
| `/apply` | Applicant details, upload, confirm extracted values |
| `/status/[id]` | Status, staff message, replacement document upload |
| `/sign-in` | Customer sign-in and registration |
| `/staff` | Staff sign-in and review queue |
| `/staff/cases/[id]` | Evidence, comparisons, and staff decision |

## Verify

```powershell
npm test
npm run lint
npm run build
```

