# Code quality

This page lists the checks and habits that keep the OfferTrust code (`apps/hackathon`) easy to read, safe
to change and hard to break. Every claim below points at a file or a CI step you can check.

## Every change passes the same gate

CI (`.github/workflows/ci.yml`) runs two jobs on every push and pull request. A change cannot go green
unless all of these pass:

| Step                     | Command                                   | What it stops                                 |
| ------------------------ | ----------------------------------------- | --------------------------------------------- |
| Format                   | `npm run format:check`                    | Style drift and noisy diffs (Prettier)        |
| Lint                     | `npm run lint`                            | Any ESLint warning (`--max-warnings=0`)       |
| Types                    | `npm run typecheck`                       | Type errors under TypeScript `strict: true`   |
| Unit tests with coverage | `npm run test:coverage`                   | Business rules below 90% lines and functions  |
| Dependency audit         | `npm audit --omit=dev --audit-level=high` | Known high-severity package flaws             |
| Database migrations      | `npx prisma migrate deploy`               | Migrations that fail on a clean PostgreSQL 17 |
| Seed, run twice          | `npm run seed`                            | A seed that is not idempotent                 |
| Integration tests        | `npm run test:integration`                | Rules that only break against real PostgreSQL |
| Production build         | `npm run build`                           | Code that type-checks but does not build      |
| Browser tests            | `npm run test:e2e`                        | Broken critical user paths (Playwright)       |

## Tests cover the rules that matter

- **Unit tests:** 19 files in `apps/hackathon/tests` cover fraud signals, consent, the audit ledger, rate
  limits, PDF signing, insights thresholds and offer status rules.
- **Coverage gate:** `apps/hackathon/vitest.config.ts` fails CI below 90% lines, statements and functions,
  and 85% branches, across `lib/`. Modules that are only database queries are excluded from the unit gate and
  tested against a real database instead of mocks.
- **Integration tests:** `apps/hackathon/tests/integration` runs each fixed audit defect as a regression test
  on a throwaway PostgreSQL database, including concurrent writes and shared rate limits.
- **Browser tests:** `apps/hackathon/e2e/smoke.spec.ts` drives the full path a real user takes: issue a
  signed offer, verify it by ID and by PDF, grant and revoke cross-company consent, and read the audit trail.
  It also checks keyboard focus and the pause control on the homepage animation.

## Logic lives in small, named modules

- `apps/hackathon/lib` holds 32 single-purpose modules, for example `consent.ts`, `fraud-rules.ts`,
  `audit-ledger.ts`, `rate-limit.ts` and `transactions.ts`. Pages and server actions call them instead of
  repeating the rules.
- Repeated code was pulled into shared helpers: serializable transactions with retry
  (`lib/transactions.ts`), Prisma error checks (`lib/prisma-errors.ts`), pagination (`lib/pagination.ts`) and
  time constants (`lib/time.ts`).
- Long functions were split. For example, letter analysis is spread across `letter-input.ts`,
  `letter-signals.ts` and `letter-analysis.ts`.
- Functions whose purpose is not obvious carry a short comment that says who may call them, their limits
  (such as a rate limit) and what they guarantee.

## Security is part of the code, not an add-on

- Inputs from forms and URLs are parsed with Zod before use.
- Each server action checks the caller's role first (`requireUser`).
- Sign-in and costly routes use a rate limit stored in PostgreSQL, so it holds across server instances.
- Offer PDFs are signed, stored encrypted, and served with `Cache-Control: no-store`.
- Every sensitive change is written to a hash-chained audit ledger (`lib/audit-ledger.ts`).
- Seeded demo accounts are refused unless `DEMO_MODE` is on. Secrets come from the environment, never from
  code.

## Accessibility and speed are tracked

- `docs/ACCESSIBILITY.md` records keyboard, focus and reduced-motion behavior.
- `docs/EFFICIENCY.md` records query and bundle choices.

## Bugs are fixed at the cause

When a test fails, the cause is found and fixed in the app, not hidden by a retry or a longer timeout. For
example, a flaky browser test was traced to a root `app/loading.tsx` that made the Next.js router sometimes
drop a server action's redirect. Users would have seen a form that seemed to do nothing. The file was removed,
and the test now passes 9 of 9 runs in a row.

## Known limits

- The unit coverage gate does not measure the database-only modules. The integration tests cover them, but
  without a coverage number.
- The browser tests check the main paths, not every page.
