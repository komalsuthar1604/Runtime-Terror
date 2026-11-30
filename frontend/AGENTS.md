# Frontend working rules

- Edit only frontend/. Read the shared build contract and sample data as needed.
- Use Node 22, Next.js App Router, JavaScript, and CSS Modules.
- Route API calls through lib/api.js. Follow the contract's endpoints and snake_case fields.
- Copy .env.example to .env.local for local configuration. Keep .env.local and secrets out of commits.
- Use synthetic data, verify with npm test, and keep Git operations with the repository owner.

## Layout

- app/: landing, application, customer status, staff queue, staff review.
- components/: shared forms, document upload and preview, comparisons, decisions.
- lib/: API, browser mock data, form validation and display labels.
- public/samples/: synthetic specimen downloads.
- tests/: component and mock workflow tests.

