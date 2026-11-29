# OfferTrust

## PromptWars hackathon app

Students can receive several recruitment offers in one placement cycle. Candidates need to find out who actually sent an offer. Recruiters need a reliable way to check shared offers, and candidates need control over their compensation data.

The [hackathon app](apps/hackathon) runs in a single Next.js project with Prisma, PostgreSQL and Auth.js. It connects recruiters to approved companies, creates signed offer letters with QR codes, and checks uploaded letters for tampering and recruitment fraud signals.

### Evaluation summary

Each criterion below links to the code that meets it. Everything named here is in [`apps/hackathon`](apps/hackathon).

| Criterion | What we did | Where to look |
| --- | --- | --- |
| Problem statement alignment | Every role and module in the brief maps to a working route, listed in [Requirement coverage](#requirement-coverage). The seed script fills every workflow with fictional data | `app/*`, `prisma/seed.ts` |
| Security | bcrypt, signed Ed25519 offers, AES-256-GCM documents, server-side role and ownership checks, Zod validation, rate limits, security headers, hash-chained audit ledger, PII kept away from the LLM | `auth.ts`, `lib/crypto.ts`, `lib/access.ts`, `lib/offer-access.ts`, `lib/rate-limit.ts`, `lib/audit-ledger.ts`, `next.config.ts` |
| Testing | Unit tests cover the security and business rules. PostgreSQL integration tests and a Playwright browser smoke cover the shipped workflows. CI runs format check, lint, type check, unit tests and a dependency audit, then applies migrations to a real PostgreSQL, seeds twice, runs the integration tests, builds for production and runs the browser smoke | `tests/`, `tests/integration/`, `e2e/`, `.github/workflows/ci.yml` |
| Code quality | TypeScript `strict`, ESLint with zero warnings allowed, Prettier formatting checked in CI, pure rule modules kept apart from database code, shared helpers for transactions, Prisma errors and time units, comments on every non-obvious function, `server-only` guards on secret-handling modules | `tsconfig.json`, `eslint.config.mjs`, `.prettierrc.json`, `lib/*` |
| Efficiency | Server Components by default (7 of 34 TSX files ship client JS), 26 database indexes and unique keys, narrow `select`s, parallel queries with `Promise.all`, serializable transactions only where state must stay consistent, no heavy chart or PDF library on the client | `prisma/schema.prisma`, `app/*/page.tsx` |
| Accessibility | Semantic landmarks and labelled navigation, a skip link, a label on every form field, visible `:focus-visible` outlines, status shown with icon plus text, screen-reader text for animated counters, all motion off under `prefers-reduced-motion` | `app/layout.tsx`, `app/globals.css`, `components/count-up.tsx` |

#### Security controls

| Threat | Control | Code |
| --- | --- | --- |
| Password theft | bcrypt (cost 12), constant-time compare against a dummy hash when the account does not exist | `auth.ts` |
| Brute force and abuse | Per-IP and per-account login limits, plus limits on uploads, PDF checks, reports, lookups, invites, replies and appeals. Login and PDF analysis limits are stored in PostgreSQL, so every server instance shares one budget | `lib/rate-limit.ts` |
| Broken access control | Middleware gates each role's workspace, and every server action reloads the user and checks role and resource ownership | `middleware.ts`, `lib/access.ts`, `lib/offer-access.ts`, `lib/recruiter-access.ts` |
| Forged or edited offers | Ed25519 signature over canonical fields and the PDF's SHA-256. Public key at `/api/companies/[id]/public-key` | `lib/crypto.ts` |
| Document leaks | AES-256-GCM at rest, bound to its offer code, served only through an authorized route | `lib/crypto.ts`, `app/api/offers/[code]/document/route.ts` |
| Tampered history | Hash-chained audit ledger with an integrity check that also finds a missing tail | `lib/audit-ledger.ts` |
| Bad input | Zod schemas on form input, PDF size and page limits, identifiers normalized before storage | `app/**/actions.ts`, `lib/letter-input.ts` |
| Privacy | Consent-scoped HR lookup with expiry and revocation, view log, five-person threshold on public insights, masked public blacklist | `lib/consent.ts`, `lib/insights.ts`, `lib/investigation-rules.ts` |
| AI data exposure | Public checks send only signal codes. Private previews send only bounded pay amounts, never names, contacts or letter text. AI never decides a verdict alone | `lib/ai.ts`, `lib/ai-evidence.ts`, [AI usage](docs/AI_USAGE.md) |
| Clickjacking and sniffing | `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `nosniff`, strict referrer policy | `next.config.ts` |
| Leaked secrets | Secrets only in environment variables, `.env.example` committed with no real values | `.env.example` |

#### Test coverage

| Suite | What it proves |
| --- | --- |
| `roles.test.ts` | Each role reaches only its own workspace. Only the candidate, the issuing company and platform admins can download a letter |
| `crypto.test.ts` | Edits to pay or the document hash break the signature. Ciphertext opens only for its own offer |
| `fraud-rules.test.ts` | Finds fee demands and lookalike domains, ignores "we never charge fees", and spots a reused scam template |
| `consent.test.ts` | Grants cover only chosen offers and end at revocation or the exact expiry |
| `offer-status.test.ts` | Status moves only in allowed order. The ledger detects edited history or a missing tail |
| `investigation-rules.test.ts` | Reports about one scam group together, public entries are masked, blacklisting needs a reply step and two admins who did not report |
| `insights.test.ts` | Small groups stay hidden, people are counted once, and published figures are rounded and stable |
| `ai.test.ts` | Only bounded evidence leaves the server, and the rule path works with no key, a refusal or a network failure |
| `rate-limit.test.ts` | Limits block per key and reopen after the window |
| `letter-signals.test.ts` | A signed file passes, an edited file or unknown ID is flagged, rejection beats expiry, and another candidate's offer or a reused scam template is caught |
| `prisma-errors.test.ts` | Database race and duplicate errors are recognized only by their exact codes |
| `offer-pdf.test.ts` | Signed PDFs print Devanagari and accented Latin text, shape Devanagari conjuncts, and refuse characters no bundled font can draw |
| `transactions.test.ts` | Write conflicts are retried a bounded number of times; other errors are not |
| `config.test.ts` | Production refuses a missing or non-https `APP_URL` and names invalid settings; the health check expects the newest migration |
| `pagination.test.ts`, `demo-accounts.test.ts` | Queue pages cover every row once; every fictional account class is refused outside demo mode |
| `integration/audit-fixes.test.ts` (PostgreSQL) | Opted-out salaries never change a public score; a blacklisted employer's offers cannot be accepted or joined; overturning one of two sanctions keeps the restriction; concurrent writes each get one audit event and the chain stays intact; expired drafts are purged; blacklist lookups beyond 5,000 entries still match; rate limits are shared across instances |
| `e2e/smoke.spec.ts` (browser) | Issue a signed offer, verify it by ID and by PDF, deny another company until consent, revoke, check the view log and timeline; upload focus; pausing the homepage animation |

#### Code layout

| Folder | Holds |
| --- | --- |
| `app/` | Pages and server actions, one folder per route. Actions validate input, check access, then call `lib/` |
| `lib/` | Business rules. Pure modules (`fraud-rules`, `letter-signals`, `consent`, `insights`, `investigation-rules`, `offer-status`, `roles`) have no database access and are unit tested |
| `lib/transactions.ts`, `lib/prisma-errors.ts`, `lib/time.ts` | Shared helpers, so every state change uses the same serializable transaction and error handling |
| `components/` | Shared UI pieces |
| `prisma/` | Schema, migrations and the seed script |
| `tests/` | Vitest suites for the pure modules; `tests/integration/` holds the PostgreSQL suites |
| `e2e/` | Playwright browser smoke |
| `assets/fonts/` | Noto Sans and Noto Sans Devanagari for signed PDFs ([SIL Open Font License](apps/hackathon/assets/fonts/OFL.txt)) |

Run unit tests with `npm test` in `apps/hackathon`. With `DATABASE_URL` pointing at a disposable, migrated and seeded database, run `npm run test:integration`; after `npm run build`, run `npm run test:e2e` (it starts the built app on 127.0.0.1:3100).

### Run the hackathon app

Use Node.js 22 and a PostgreSQL database created with UTF-8 encoding (the seed's fixture text needs it; for example `createdb -E UTF8 -T template0 offertrust`). In `apps/hackathon`, copy `.env.example` to `.env`, set `DATABASE_URL`, set `AUTH_SECRET` to a random secret and set `DOCUMENT_ENCRYPTION_KEY` to 32 random bytes encoded as 64 hexadecimal characters. Set `APP_URL` to the address you will use to open the app. The seed script only runs with `DEMO_MODE=true`, and the fictional seeded accounts can only sign in while it is set.

```sh
cd apps/hackathon
npm ci
npx prisma migrate deploy
npm run seed
npm run dev
```

Open http://localhost:3000. Run `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build` from the same directory.

### Screenshots

- [Public signed verification](docs/screenshots/public-verification.png)
- [Candidate privacy settings](docs/screenshots/candidate-privacy.png)
- [Recruiter review inbox](docs/screenshots/recruiter-review.png)
- [Platform ledger integrity](docs/screenshots/admin-ledger.png)

### Requirement coverage

| Requirement | Route or component | Status |
| --- | --- | --- |
| Role-based workspaces | `/candidate`, `/hr`, `/company`, `/coordinator`, `/admin` | Seeded sign-in and server-side role checks |
| Company and recruiter verification | `/company`, `/admin`, `/invite/[token]` | Registration checks, admin decision and single-use invitation |
| Official offer issuance | `/hr` | Ed25519 signature and QR PDF |
| Public offer verification | `/verify`, `/verify/[code]` | Offer ID, signed PDF digest, expiry on read and unsigned-letter risk signals |
| Candidate offers | `/candidate` | Compensation and owner-scoped PDF download |
| Candidate uploads, fraud detection and recruiter review | `/candidate/upload`, `/hr/review`, `/admin` | PDF extraction and correction, duplicate file and template checks, recruiter decisions and evidence cases |
| Offer lifecycle and audit trail | `/candidate/[code]`, `/hr`, `/company/audit`, `/admin` | Validated transitions, offer timelines, company-scoped events and hash-chain integrity |
| Candidate consent and HR lookup | `/candidate/privacy`, `/hr/lookup` | Defaults, offer-scoped company grants, request decisions, expiration, revocation and view logs |
| Fraud reports, blacklist and appeals | `/report`, `/admin/cases/[id]`, `/cases`, `/blacklist` | Reports grouped by normalized identifier, enforced case states, right of reply, two-admin blacklist, masked public list, independent appeal review and upload matching |
| Transparency and placement analytics | `/insights`, `/coordinator` | Public sealing, verdict, blacklist, moderation-time, appeal and rescission figures. Opt-in compensation ranges with a five-person threshold. Placement dashboard limited to students who share |
| AI extraction and assessment | `/verify`, `/candidate/upload` | Optional Claude Haiku 5.5 summaries and reviewable compensation and employer suggestions |

```mermaid
flowchart LR
  Browser --> Next[Next.js pages and server actions]
  Next --> Auth[Auth.js credentials and JWT]
  Next --> Prisma
  Auth --> Prisma
  Prisma --> Postgres[(PostgreSQL)]
  Next --> Crypto[Ed25519 and AES-256-GCM]
```

### Security and deployment

Credentials are hashed with bcrypt. Protected pages check the role at the route and reload account permissions on the server. Offer downloads require current ownership, company membership or platform administrator access. The AES-256-GCM ciphertext and SHA-256 document digest are stored in PostgreSQL. The digest is part of the Ed25519-signed payload. Public verification omits candidate and compensation details.

Uploads support text-based PDFs up to 4 MB and 12 pages. The limit fits Vercel’s request body cap. Previewing stores one encrypted draft per candidate with a 30-minute submission window. A new preview replaces that candidate’s prior draft. Expired drafts and their encrypted PDFs are deleted on the next preview by anyone and by a daily cron. Public PDF checks do not persist a document. The compensation comparison in letter checks uses only the published, opted-in median for the role (five or more people), never individual salaries.

Set a sensitive `LLM_API_KEY` to enable Claude Haiku 5.5. The app checks letters using local rules when the key is absent or the provider is unavailable. [AI usage and data handling](docs/AI_USAGE.md)

Anyone can report a domain, email, phone number, UPI ID, OfferTrust company, recruiter, candidate or letter. Anonymous reporters give a contact email. Reports that name the same normalized identifier join one open case. A recruiter's "Not issued by us" decision files a report on the document automatically. Cases move from submitted to under investigation to awaiting response to a decision, and every step is written to the audit ledger. Reported accounts and company admins get seven days to reply in `/cases`. An admin can close the window early. External identifiers skip the reply step only after an admin records why. A blacklist needs two different admins, neither of whom filed a report in the case. Dismissal needs one admin's written reason. A blacklisted company cannot issue offers. A blacklisted recruiter can sign in only to reply or appeal. Uploaded letters containing a listed external identifier are flagged as high risk. An admin who did not approve the original decision reviews each appeal. Overturning it revokes that entry, and the account or company restriction is lifted only when no other active entry for the same subject remains. The final approving admin writes a separate public summary for the blacklist; internal approval reasons stay in the case file. Candidates can still decline or withdraw an offer from a company blacklisted after issuing it, but cannot accept or join it. Report evidence is limited to a linked OfferTrust offer and its document hash. Separate evidence uploads and email notifications are not implemented.

Compensation insights use only verified offers from verified employers whose candidates opted in. This consent is off by default and separate from placement sharing. Each person counts once per group. A group is shown only with five or more people, and smaller employers are pooled without being named. Published percentiles move by at most 1.5% using a fixed per-group adjustment, so reloading cannot average it out, and are then rounded to ₹10,000. Rescission rates appear only for companies with ten or more sealed offers. Coordinators see offer status and employer for students who share with the placement cell, but never individual pay. Animations are CSS and SVG only, and are switched off when the browser asks for reduced motion.

Offer mutations and their audit events commit in the same PostgreSQL transaction. The audit ledger hashes each event with the previous digest. Integrity checks also compare the final row against the stored ledger head to detect a missing tail. The seed script records preexisting offers as snapshots.

Recruiter lookup includes verified active offers from verified employers. Each result is filtered by the candidate’s default and the requesting company’s current grant. A recruiter outside the issuing company needs an explicit full grant for PDF access. Both lookups and grant-based downloads are recorded in the candidate’s view log.

In the Vercel project, set the production `DATABASE_URL`, `AUTH_SECRET`, `DOCUMENT_ENCRYPTION_KEY`, `APP_URL` (an `https` address; issuing offers and invitations is refused without it) and `CRON_SECRET` (authorizes the daily cleanup of expired upload drafts and rate-limit windows). Apply `npx prisma migrate deploy`. Run `npm run seed` only against a separate demo database: every seeded account is flagged as fictional and cannot sign in unless `DEMO_MODE=true`. Deploy from `apps/hackathon` with `vercel deploy --prod`. `/api/health` reports ready only when the database answers, the newest migration has finished and every required setting is valid; `/api/health?live=1` checks only that the app responds. [Vercel CLI deployment guide](https://vercel.com/docs/projects/deploy-from-cli)

### Repository layout

| Path | Contents |
| --- | --- |
| `apps/hackathon` | The submitted app. Everything above refers to it |
| `docs` | [AI usage](docs/AI_USAGE.md), [decisions](docs/DECISIONS.md), [plan](docs/PLAN.md), [hackathon brief](docs/HACKATHON_BRIEF.md) and screenshots |
| `legacy` | An earlier FastAPI and Next.js prototype, kept for reference and not part of the submission. See [its README](legacy/README.md) |
