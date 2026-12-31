# Rules for this project

A web app with Next.js, TypeScript and PostgreSQL.

## Commands

- Install: `npm ci --ignore-scripts`
- Bring the database up to date: `npm run migrate`
- Start: `npm run dev`
- Test: `npm test`
- Check the types: `npm run types`
- Build: `npm run build`

`DATABASE_URL` holds the address of the database. Without it only the tests that need no database run.

## Where things are

- `app/`: the pages and addresses.
- `lib/`: everything else. `lib/session.ts` says who is logged in.
- `migrations/`: how the database is made. Each file runs once, in the order of the names.
- `tests/`: the tests. `journey.test.ts` goes through the running app as a person would.

## Services

- Every setting that the app needs is named in `.env.example`, without a value. Never write a key into the code.
- Emails go to the address in `SMTP_URL`. While a person tries the app, they are caught there and nobody gets them.
- Another service is called with `fetch`, also by its library where that can be chosen. While a person tries the app, only the address of a service with a test key can be reached.
- Payments with Stripe use `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`. Its messages come to `app/webhooks/stripe/route.ts`, and their signature is checked.

## How to work here

- Check on the server who is logged in, with `currentPerson()`, before anything is shown or changed.
- What one person owns is only read and changed with their id in the query.
- Give values to a query as `$1`, never as part of its text.
- Never change a migration that exists. Add the next number.
- A form is sent to an address that calls `isOwn()` first.
- Every change comes with a test. A new way through the app gets a step in the journey test.
- Imports name the file with its ending, such as `../lib/form.ts`, so that Node can run the tests as they are.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
