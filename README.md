# OfferTrust

## PromptWars hackathon app

Students can receive several recruitment offers in one placement cycle. Candidates need to find out who actually sent an offer. Recruiters need a reliable way to check shared offers, and candidates need control over their compensation data.

The [hackathon app](apps/hackathon) runs in a single Next.js project with Prisma, PostgreSQL and Auth.js. It connects recruiters to approved companies, creates signed offer letters with QR codes, and checks uploaded letters for tampering and recruitment fraud signals.

**Live demo** [offertrust-hackathon.vercel.app](https://offertrust-hackathon.vercel.app). Vercel connects to a dedicated Neon database with fictional demo accounts.

### Evaluation summary

Each criterion below links to the code that meets it. Everything named here is in [`apps/hackathon`](apps/hackathon).

| Criterion | What we did | Where to look |
| --- | --- | --- |
| Problem statement alignment | Every role and module in the brief maps to a working route, listed in [Requirement coverage](#requirement-coverage). The 15-step [demo walkthrough](#demo-walkthrough) runs end to end on seeded data | `app/*`, `prisma/seed.ts` |
| Security | bcrypt, signed Ed25519 offers, AES-256-GCM documents, server-side role and ownership checks, Zod validation, rate limits, security headers, hash-chained audit ledger, PII kept away from the LLM | `auth.ts`, `lib/crypto.ts`, `lib/access.ts`, `lib/offer-access.ts`, `lib/rate-limit.ts`, `lib/audit-ledger.ts`, `next.config.ts` |
| Testing | 31 Vitest tests across 9 suites cover the security and business rules. CI runs lint, type check and tests on every push | `tests/*.test.ts`, `.github/workflows/ci.yml` |
| Code quality | TypeScript `strict`, ESLint (Next.js config), small pure rule modules kept apart from I/O, `server-only` guards on secret-handling modules, one Prisma schema with migrations | `tsconfig.json`, `eslint.config.mjs`, `lib/*`, `prisma/migrations` |
| Efficiency | Server Components by default (7 of 34 TSX files ship client JS), 26 database indexes and unique keys, narrow `select`s, parallel queries with `Promise.all`, serializable transactions only where state must stay consistent, no heavy chart or PDF library on the client | `prisma/schema.prisma`, `app/*/page.tsx` |
| Accessibility | Semantic landmarks and labelled navigation, a skip link, a label on every form field, visible `:focus-visible` outlines, status shown with icon plus text, screen-reader text for animated counters, all motion off under `prefers-reduced-motion` | `app/layout.tsx`, `app/globals.css`, `components/count-up.tsx` |

#### Security controls

| Threat | Control | Code |
| --- | --- | --- |
| Password theft | bcrypt (cost 12), constant-time compare against a dummy hash when the account does not exist | `auth.ts` |
| Brute force and abuse | Per-IP and per-account login limits, plus limits on uploads, PDF checks, reports, lookups, invites, replies and appeals | `lib/rate-limit.ts` |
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

Run them with `npm test` in `apps/hackathon`.

### Run the hackathon app

Use Node.js 22 and a PostgreSQL database. In `apps/hackathon`, copy `.env.example` to `.env`, set `DATABASE_URL`, set `AUTH_SECRET` to a random secret and set `DOCUMENT_ENCRYPTION_KEY` to 32 random bytes encoded as 64 hexadecimal characters. Set `DEMO_MODE=true` for fictional data and `APP_URL` to the address you will use to open the app.

```sh
cd apps/hackathon
npm ci
npx prisma migrate deploy
npm run seed
npm run dev
```

Open http://localhost:3000. Run `npm run lint`, `npx tsc --noEmit`, `npm test`, and `npm run build` from the same directory.

### Demo walkthrough

All seeded accounts use `Demo@123`. With demo mode enabled, the sign-in page offers a one-click switcher.

1. Open `/verify` and enter `OT-2026-ACME23`. Confirm Acme Technologies and the verified signature. The result shows issuer, role and status.
2. Sign in as Ravi (`ravi@student.test`). Find the offer in My offers and download its PDF.
3. Sign in as Priya (`priya.hr@acme.test`). Issue an offer to `ananya@student.test` with a future expiry and joining date. Download the PDF and open the QR link.
4. Sign in as Ananya (`ananya@student.test`). Check that the offer and compensation appear in My offers.
5. Sign in as Globex HR (`hr@globex.test`). Try downloading the Acme offer PDF. The server returns 404.
6. To try organization enrollment, use `admin@newfield.test` with website `https://newfield.test`, official domain `newfield.test` and CIN `U12345MH2020PTC000006`. Approve it from `admin1@offertrust.test`. Sign back in as the company admin to create a single-use recruiter invitation.
7. On `/verify`, upload the edited Acme sample to see the digest mismatch. Upload the fee-demand sample and Globex copy to see the rule signals and known-template match.
8. As Ravi, go to **Upload an offer** and analyze the Initech sample. Confirm the details and submit it for review. Sign in as Initech HR (`hr@initech.test`), open **Review submitted letters**, and choose **Not issued by us** with a reason. Ravi sees **Rejected** and the reason. Platform admins see the resulting case and can download its evidence.
9. As Ananya, choose **Manage offer** to accept a verified offer. Open its timeline to find the status change and ledger hash. As a platform admin, select **Verify ledger integrity** to validate the chain.
10. As Globex HR, look up `ananya@student.test` and request **Full compensation** access. Approve for seven days from Ananya’s **Manage privacy** page. Look up the candidate again as Globex HR to see the approved details. Ananya can review **Who viewed my data**, then revoke the grant and repeat the lookup to confirm that access ends.
11. Open `/report` signed out and report the domain `hr@fake-recruit.in` with your email. Report `https://www.fake-recruit.in/apply` again to see it join the same case. As Ananya, report the recruiter `priya.hr@acme.test`.
12. As `admin1@offertrust.test`, open the recruiter case from **Fraud investigations**. Start the investigation and request a reply. As Priya, reply from **Reports and cases**. Back as admin 1, approve blacklisting with a reason. Approve again as `admin2@offertrust.test` to publish the entry. Priya is now confined to **Reports and cases** and can appeal. Admins 1 and 2 cannot decide the appeal, but `admin3@offertrust.test` can overturn it, which restores Priya's access.
13. As an admin, open the `fake-recruit.in` case. Record why no reply is possible, then approve it with two admins. On `/verify`, upload the fee-demand Acme sample. It is flagged because `acme-careers.co` is on the seeded public blacklist.
14. Open `/insights`. Acme and Globex show compensation ranges, but Initech is not named because only four of its candidates opted in. Acme's rescission rate appears because it has at least ten sealed offers. As Ananya, turn on **Contribute anonymously to public compensation insights** in **Manage privacy**.
15. Sign in as `coordinator@northfield.test` to see placement progress, offers by employer, flagged letters and the student table. Students who turned off sharing with the placement cell are left out.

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

Uploads support text-based PDFs up to 4 MB and 12 pages. The limit fits Vercel’s request body cap. Previewing stores one encrypted draft per candidate with a 30-minute submission window. A new preview replaces that candidate’s prior draft. Public PDF checks do not persist a document. The sample PDFs are fictional and can be regenerated with `npm run samples`.

Set a sensitive `LLM_API_KEY` to enable Claude Haiku 5.5. The app checks letters using local rules when the key is absent or the provider is unavailable. [AI usage and data handling](docs/AI_USAGE.md)

Anyone can report a domain, email, phone number, UPI ID, OfferTrust company, recruiter, candidate or letter. Anonymous reporters give a contact email. Reports that name the same normalized identifier join one open case. A recruiter's "Not issued by us" decision files a report on the document automatically. Cases move from submitted to under investigation to awaiting response to a decision, and every step is written to the audit ledger. Reported accounts and company admins get seven days to reply in `/cases`. An admin can close the window early for the demo. External identifiers skip the reply step only after an admin records why. A blacklist needs two different admins, neither of whom filed a report in the case. Dismissal needs one admin's written reason. A blacklisted company cannot issue offers. A blacklisted recruiter can sign in only to reply or appeal. Uploaded letters containing a listed external identifier are flagged as high risk. An admin who did not approve the original decision reviews each appeal, and overturning it reverses the effect. Report evidence is limited to a linked OfferTrust offer and its document hash. Separate evidence uploads and email notifications are not implemented.

Compensation insights use only verified offers from verified employers whose candidates opted in. This consent is off by default and separate from placement sharing. Each person counts once per group. A group is shown only with five or more people, and smaller employers are pooled without being named. Published percentiles move by at most 1.5% using a fixed per-group adjustment, so reloading cannot average it out, and are then rounded to ₹10,000. Rescission rates appear only for companies with ten or more sealed offers. Coordinators see offer status and employer for students who share with the placement cell, but never individual pay. Animations are CSS and SVG only, and are switched off when the browser asks for reduced motion.

Offer mutations and their audit events commit in the same PostgreSQL transaction. The audit ledger hashes each event with the previous digest. Integrity checks also compare the final row against the stored ledger head to detect a missing tail. The demo seed records preexisting offers as snapshots.

Recruiter lookup includes verified active offers from verified employers. Each result is filtered by the candidate’s default and the requesting company’s current grant. A recruiter outside the issuing company needs an explicit full grant for PDF access. Both lookups and grant-based downloads are recorded in the candidate’s view log.

In the Vercel project, set the production `DATABASE_URL`, `AUTH_SECRET`, `DOCUMENT_ENCRYPTION_KEY`, and `APP_URL`. Set `DEMO_MODE=true` for the dedicated fictional demo database. Apply `npx prisma migrate deploy` and `npm run seed` with the same database URL, encryption key and app URL. Deploy from `apps/hackathon` with `vercel deploy --prod`. Verify `/api/health`, seeded sign-in and `/verify/OT-2026-ACME23` after deployment. [Vercel CLI deployment guide](https://vercel.com/docs/projects/deploy-from-cli)

### Original workspace

OfferTrust verifies recruitment offers and surfaces document and contact risks. The platform is being built in the phases defined in [the brief](OFFERTRUST_AGENT_PROMPT.md). See [architecture](docs/ARCHITECTURE.md), [decisions](DECISIONS.md) and [security](SECURITY.md).

## Local development

Use PostgreSQL and the backing services with Docker Compose. Copy `.env.example` to `.env`, then run `docker compose up --build`. The web entry point is http://localhost:3000, the API documentation is http://localhost:8000/docs, and Mailpit is http://localhost:8025.

A smaller fictional-data development mode supports SQLite and local encrypted objects. Install Python 3.12 and Node, then install `apps/api/requirements.txt` and run `npm ci`. Set `OFFERTRUST_DEMO=1` and `PYTHONPATH=apps/api;apps/worker` in PowerShell, then run `python -m uvicorn offertrust.main:app --port 8000`. In a second terminal, run `npm run dev`. Only use synthetic documents in this mode.

Run `python -m pytest`, `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` before proposing changes.

## OfferSeal

Sign up, confirm your email and enroll TOTP. Create a company, verify its DNS challenge, and issue from a company-domain account. Email invitations let verified recruiters join after they enroll TOTP. A sealed PDF can be downloaded from the company workspace. Its public verification page links to the Merkle inclusion proof.
