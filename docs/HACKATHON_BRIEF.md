# AI Coding Agent Prompt: OfferTrust (PromptWars 2026, Codex Monarch Community)

You are a senior full-stack engineer at a one-day hackathon. Build **OfferTrust: A Transparent and Verified Recruitment Offer Portal**. It must be a working, deployed web app that judges can log into and click through. **The submission deadline is 5:00 PM today (29 Nov 2026), and the GitHub repo and live link must be ready by then.** Speed and a reliable demo matter more than completeness. Read this whole prompt, write a 15-line plan in `docs/PLAN.md`, then build in the priority order in §10.

---

## 0. How you will be judged (optimize for these)
1. **Problem understanding and idea:** the README explains the problem, the users, and how each requirement is met (traceability table, §12).
2. **Functionality and working implementation:** every flow in the demo script (§11) works end to end on the deployed URL, with seeded data.
3. **Use of AI tools and tech stack:** AI-based fraud detection, AI extraction of salary and company details from letters, and a documented use of AI coding agents (keep `docs/AI_USAGE.md`).
4. **Features and innovation:** signed offers with QR codes, a tamper-evident hash-chained ledger, duplicate detection, consent-scoped sharing, and an evidence-backed blacklist with appeals.
5. **Execution:** clean UI, mobile-friendly, no crashes, no dead buttons. If something is not built, hide it instead of showing a broken page.

**Golden rule:** the app MUST work with **no AI API key**. Every AI feature has a deterministic fallback (regex extraction and rule-based scoring) so the demo never fails.

---

## 1. Problem summary (put it in the README in your own words)
Candidates, especially students in campus placements, receive several offers. HR teams can't verify whether a competing offer a candidate shows is real. No central system exists to verify offer letters or compare verified compensation. The result is fake offer letters (often with "registration/training fee" scams, impersonated HR names and lookalike email domains), inflated salary claims and confusion. OfferTrust makes every offer verifiable, keeps every stakeholder accountable, and lets candidates control who sees their data.

Research notes to reflect in the design:
- Scam letters typically ask for fees (₹500–₹10,000), use Gmail, WhatsApp or Telegram contacts, and use lookalike domains (`acme-careers.co` instead of `acme.com`). Legitimate employers don't charge fees.
- Levels.fyi "Verified" shows that people will upload proof if they get value back. It anonymizes data and hides companies with few data points.
- DigiLocker and Indian Oil show that offers pushed directly by the issuer are the strongest proof.
- Glassdoor-style moderation: whoever is accused gets a right to reply, and the platform records its decisions with reasons.

---

## 2. Roles (role-based access is mandatory)
| Role | Can do |
|---|---|
| **Candidate (Student)** | Register and keep a profile (name, email, phone, institution, roll no., skills). Upload offer letters. See their verified offers. Update offer status. Control what HR can see. Approve or deny HR access requests. Report fraud. Appeal. Get notifications. |
| **HR (Recruiter)** | Belongs to a verified company. Issues official offers. Verifies candidate-submitted letters that name their company. Checks whether a candidate holds other offers and sees authorized compensation (consent-bound). Updates the status of offers they issued. Reports fraud. |
| **Company Admin** | Registers the organization and gets it verified. Manages HR members and official email domains. Sees all company offers and the audit trail. Responds to fraud cases naming the company. |
| **Placement Coordinator** | Linked to an institution. Dashboard of their institution's students' offers (only students who consented to "share with my placement cell"). Placement stats. Fraud alerts affecting their students. |
| **Platform Admin** | Verifies organizations. Investigates fraud reports. Decides on blacklisting (two-admin approval). Handles appeals. Sees system-wide dashboards and audit logs. |
| **Public (no login)** | "Verify an offer" by Offer ID, QR code or PDF upload. Public transparency dashboard (aggregates only). Public blacklist (confirmed entries only, with reasons). |

Every page and API route MUST check role and resource ownership on the server. HR at Company A can never read Company B's internal data. Write tests for this.

---

## 3. Tech stack (single deployable app, chosen for speed)
- **Next.js 15 (App Router) + TypeScript + Tailwind + shadcn/ui**, with server actions and route handlers. Use **Recharts** for charts and **lucide-react** for icons.
- **Prisma + PostgreSQL** (Neon or Supabase free tier for deployment; Docker Postgres or SQLite locally). One `prisma/seed.ts` creates all demo data.
- **Auth.js (NextAuth v5)** with the Credentials provider and bcrypt hashing. Put the role in the JWT session. Middleware protects route groups `/candidate`, `/hr`, `/company`, `/coordinator`, `/admin`.
- **Files:** Vercel Blob or Supabase Storage (local disk in dev). **Encrypt every uploaded document with AES-256-GCM before storage** (key from `DOCUMENT_ENCRYPTION_KEY`). Serve downloads only through an authorized route handler. Never use public URLs.
- **PDF and document handling:**
  - `pdf-lib` generates official offer PDFs and stamps an Offer ID, QR code and verification footer.
  - `unpdf` or `pdfjs-dist` extracts text and metadata.
  - `qrcode` generates QR codes.
  - `@zxing/browser` or `html5-qrcode` scans QR codes in the browser.
  - `tesseract.js` OCRs images in the browser, only as a fallback when no LLM is configured.
- **Crypto:** Node `crypto` with Ed25519 signatures for offers and SHA-256 hashes.
- **AI:** a small provider-agnostic module `lib/ai.ts` driven by `LLM_PROVIDER` (`anthropic` | `openai` | `gemini` | `none`), `LLM_API_KEY` and `LLM_MODEL`. Use structured JSON output with Zod validation. Set a timeout of 15 s and fall back to rules on any error.
- **Validation:** Zod everywhere. **Rate limiting:** a simple in-memory or Upstash limiter on login, verification upload, report and public lookup.
- **Deployment:** Vercel plus Neon. Provide `.env.example`. If the agent environment can't deploy, leave clear one-command deploy instructions in the README.
- **Tests:** Vitest for the fraud engine, signature verification, consent logic and RBAC helpers. One Playwright smoke test of the main demo flow if time allows.

---

## 4. Data model (Prisma; adjust names but keep the concepts)
```
User(id, name, email unique, passwordHash, role: CANDIDATE|HR|COMPANY_ADMIN|COORDINATOR|ADMIN,
     phone, institutionId?, companyId?, isBlacklisted bool, createdAt)
CandidateProfile(userId, rollNo, degree, branch, graduationYear, skills[], shareWithPlacementCell bool default true,
     offerVisibility: HIDDEN|EXISTENCE_ONLY|SUMMARY|FULL default EXISTENCE_ONLY)
Institution(id, name, domain, city)
Company(id, legalName, brandName, website, cin/gstin, officialDomains[], status: PENDING|VERIFIED|REJECTED|BLACKLISTED,
     neverChargesFees bool default true, verifiedAt, verifiedById, publicKey, privateKeyEnc)
Offer(id, offerCode unique "OT-2026-XXXXXX", companyId, issuedById?, candidateId?, candidateEmail, candidateName,
     role, department, location, workMode, employmentType,
     ctc, fixed, variable, joiningBonus?, currency default INR,
     joiningDate, expiresAt,
     source: ISSUED_BY_COMPANY|UPLOADED_BY_CANDIDATE,
     verificationStatus: PENDING_VERIFICATION|VERIFIED|REJECTED|EXPIRED,
     offerStatus: OFFERED|ACCEPTED|DECLINED|WITHDRAWN|JOINED,
     withdrawnBy?: CANDIDATE|COMPANY, statusReason?,
     documentId?, documentSha256?, signature?, signedPayloadJson?,
     fraudScore int?, fraudSignals Json?, aiSummary?,
     duplicateOfId?, createdAt, updatedAt)
Document(id, ownerId, storageKey, mimeType, size, sha256, textHash?, minhash Json?, extractedJson?, encrypted bool)
VerificationRequest(id, offerId, companyId, requestedById, status: OPEN|CONFIRMED|DENIED, respondedById?, note?, respondedAt?)
ConsentGrant(id, candidateId, grantedToCompanyId, grantedToUserId?, scope: EXISTENCE_ONLY|SUMMARY|FULL,
     offerIds[] (empty = all), purpose, expiresAt, revokedAt?, createdAt)
AccessRequest(id, hrUserId, companyId, candidateId, requestedScope, purpose, status: PENDING|APPROVED|DENIED, decidedAt?)
AccessLog(id, viewerId, candidateId, offerId?, scope, at)   // candidate sees "who viewed my data"
FraudReport(id, reporterId?, reporterEmail?, targetType: CANDIDATE|HR|COMPANY|EXTERNAL,
     targetUserId?, targetCompanyId?, externalIdentifiers Json (emails, domains, phones, UPI IDs),
     offerId?, category: FAKE_OFFER|FEE_DEMAND|IMPERSONATION|FORGED_DOCUMENT|MISLEADING_INFO|OTHER,
     description, status: SUBMITTED|UNDER_INVESTIGATION|AWAITING_RESPONSE|RESOLVED_BLACKLISTED|RESOLVED_DISMISSED,
     caseId?, createdAt)
Evidence(id, reportId, documentId, sha256, note)   // immutable once uploaded
Case(id, status, summary, assignedAdminId?, decision?: BLACKLIST|DISMISS|WARNING, decisionReason?, decidedAt?)
CaseApproval(id, caseId, adminId, vote: APPROVE|REJECT, reason, at)  // blacklist needs 2 distinct admins
SubjectResponse(id, caseId, responderId, explanation, documentId?, at)  // right of reply
BlacklistEntry(id, subjectType: CANDIDATE|HR|COMPANY|DOMAIN|EMAIL|PHONE|UPI, subjectRef, displayName,
     reason, caseId, status: ACTIVE|REVOKED_ON_APPEAL|EXPIRED, createdAt, reviewAt)
Appeal(id, blacklistEntryId, appellantId, explanation, documentId?, status: PENDING|UPHELD|OVERTURNED, decidedById?, decisionReason?)
Notification(id, userId, type, title, body, link, readAt?)
AuditLog(id, actorId?, action, entityType, entityId, metadata Json, prevHash, hash, at) // hash-chained ledger
```

---

## 5. Module requirements (each one maps directly to the problem statement)

### 5.1 Candidate Portal
- **Registration and profile.** Email and password, institution picker, profile page. The candidate's unique public **OfferTrust ID** (e.g. `CAND-7F3K2`) is what they give HR.
- **Upload offer letters** (PDF/PNG/JPG, ≤10 MB). The upload pipeline (§6) extracts company, role, CTC, fixed, variable, joining date and HR contact. The candidate reviews and corrects the fields, then submits. The offer is created as `PENDING_VERIFICATION`.
- **My Offers.** Cards and a table showing company, role, CTC, fixed, variable, verification badge (Verified, Pending Verification, Rejected, Expired) and offer status. The detail page shows a timeline of every status change and verification event (from the audit log), the fraud signals with explanations, and a download for the original document.
- **Track status.** The candidate can move their own offer: OFFERED → ACCEPTED | DECLINED; ACCEPTED → JOINED | WITHDRAWN. Rules are enforced server-side. Accepting a second offer while one is ACCEPTED shows a warning but is allowed.
- **Control what HR can see.** A privacy page sets the default visibility (`HIDDEN`, `EXISTENCE_ONLY`, `SUMMARY` = company + role + status, `FULL` = + CTC breakdown). It also handles per-company grants with expiry and offer selection, approval or denial of pending HR access requests, revoking any grant instantly, and a "Who viewed my data" log.
- **Notifications** (in-app bell, plus an email stub that logs to console or Resend if a key is set): offer verified or rejected, a new offer issued to their email, an HR access request, a grant viewed, a report update, an appeal decision.
- **Browse verified offers released by companies** (the requirement says "students can view verified offers released by participating companies"). Show a feed of verified company-issued offer summaries, anonymized and aggregated by company and role: role, CTC range, location, count. No names.

### 5.2 HR and Company Portal
- **Organization verification.** A Company Admin registers the company with legal name, website, CIN/GSTIN and official email domain(s). The status is PENDING until a Platform Admin reviews and approves it. Show checks the admin can see:
  - the admin's email domain matches the website domain
  - the CIN/GSTIN format is valid (regex)
  - optional DNS TXT verification (`offertrust-verify=<token>`, with a "check now" button using Node `dns.resolveTxt`)
  Approval generates the company's **Ed25519 keypair**. The private key is encrypted at rest.
- **HR identity verification.** HR users join through an invite from the Company Admin and must have an email on an official company domain. The `Verified HR` badge only appears then.
- **Issue official offer letters.** A form with candidate email, name, role, department, location, CTC, fixed, variable, joining bonus, joining date and expiry. On submit, the system:
  1. creates `offerCode`
  2. builds a canonical JSON payload (sorted keys) and signs it with the company key
  3. generates a branded PDF with `pdf-lib` that includes the Offer ID, a QR code to `/verify/{offerCode}`, a "Digitally signed by {Company} via OfferTrust" line, and "{Company} never charges candidates any fee"
  4. stores the PDF hash
  5. sets `VERIFIED` + `OFFERED`
  6. links the offer to the candidate's account if their email exists, or auto-attaches it on registration later
  7. notifies the candidate
  8. writes an audit log entry
- **Verify candidate-submitted letters.** An inbox of `VerificationRequest`s for letters naming the company. HR sees the extracted fields, the document and the fraud signals, then clicks **Confirm genuine** (→ VERIFIED) or **Not issued by us** (→ REJECTED, and a fraud case is auto-created with this as evidence). Optionally the HR matches the letter to an existing issued offer.
- **Check if a candidate holds another offer.** HR enters a candidate's OfferTrust ID or email. The result depends on consent:
  - `HIDDEN` with no grant: "This candidate has not shared offer information." Show a **Request access** button that creates an AccessRequest.
  - `EXISTENCE_ONLY`: "Holds 2 verified active offers" (counts only).
  - `SUMMARY`: company, role, status and verification badge.
  - `FULL`: + CTC, fixed and variable.
  Every view writes `AccessLog` and notifies the candidate. Blacklisted candidates show a warning banner with the public reason.
- **Track and update offer status** for offers the company issued: WITHDRAWN by the company requires a reason. The company sees candidate-side changes such as ACCEPTED, DECLINED and JOINED.
- **Company dashboard:** offers issued, acceptance rate, joined rate, pending verification requests, and fraud alerts impersonating the company (reports naming it as impersonated). The **Company Audit Trail** page lists every event for the company's offers.

### 5.3 Offer Verification System
- **Unique Offer ID** for every offer: `OT-2026-` + 6 base32 characters. Uploaded offers also get one.
- **Public verification page `/verify`.** Enter an Offer ID, scan a QR code, or upload a PDF. Result:
  - **VERIFIED**: valid signature by a verified company. The page shows the company, role, issue date, status and verifying HR, and **hides compensation** unless the viewer is the candidate or holds a consent grant.
  - **TAMPERED**: the uploaded PDF hash differs from the signed hash, or the signature fails.
  - **NOT FOUND / UNVERIFIED**: the fraud engine runs and the page shows risk signals.
  - **REJECTED** (the company denied issuing it), **EXPIRED** (past `expiresAt` without acceptance; a scheduled job or check-on-read updates it).
- **Document authenticity checks:** see the §6 fraud engine.
- **HR/company identity verification:** see §5.2.
- **Duplicate offer detection** (§6.4).
- **Status sets exactly as specified.** Verification: `Verified`, `Pending Verification`, `Rejected`, `Expired`. Lifecycle: `Offered`, `Accepted`, `Declined`, `Withdrawn`, `Joined`.
- **Digital audit trail:** a hash-chained `AuditLog`. Each row's `hash = sha256(prevHash + canonical(row))`. The Admin page **"Verify ledger integrity"** recomputes the chain and shows ✅ or the first broken row. This is the "blockchain-style immutable verification record" from the innovation list, without needing a blockchain. Show the ledger hash on each offer's timeline.

### 5.4 Transparency Dashboard
- **Public `/insights`:** verified offers by company and by role (bar charts), CTC distribution (median, P25, P75) by role, offers by location and work mode, monthly trend. Use only VERIFIED offers. **k-anonymity:** hide any group with fewer than `K_ANON` (env, default 3 for demo, 5 in production) offers. No names, no individual records, no documents.
- **Candidate compensation comparison:** on an offer detail page, show "Your offer vs verified market for {role}". A percentile gauge compares the candidate's CTC with the verified distribution, plus a side-by-side comparison of their own offers (fixed vs variable).
- **Placement Coordinator dashboard:** for their institution, show students registered, students with ≥1 verified offer, placement % , offers by company, highest, median and average CTC, the list of student offers (only students with `shareWithPlacementCell = true`), and pending verifications. Include **fraud alerts**: suspicious letters uploaded by their students and active scam patterns. Export CSV.
- **Admin dashboard:** totals of users by role, companies by status, offers by verification status, fraud reports by status, blacklist count, average investigation time, the top flagged scam domains, and a chart of fraud signals that fired.

### 5.5 Blacklist and Fraud Reporting
- **Report** from any offer page, any verify result, or a standalone `/report` form (anonymous allowed with email). The report captures the target type (Candidate, HR, Company, or External identifiers like email, domain, phone or UPI ID), the category, a description and evidence files. Evidence files are hashed and immutable.
- **Investigation workflow (enforced state machine):**
  `SUBMITTED → UNDER_INVESTIGATION → AWAITING_RESPONSE (subject notified, 7-day deadline, configurable; the demo can skip the wait with an admin "close response window") → decision`.
  Reports sharing an identifier (same domain, email, UPI ID or document hash) are **auto-grouped into one Case**.
- **Explanations (right of reply):** if the subject is a platform user or company, they get a notification and a response form to submit an explanation and documents. External scam identifiers skip this step, and the admin must record why.
- **Decision:** blacklisting needs **two different admins to approve**, each with a written reason. The filer can't approve. Dismissal needs one admin with a reason. Every decision is stored and shown on the case page.
- **Blacklist effects:**
  - **Company:** can't issue new offers. Its existing unverifiable offers are flagged. Its public verify page shows a red banner.
  - **HR:** can't log in to issue or verify.
  - **Candidate:** only for verified fraud such as submitting forged letters, **never for declining or withdrawing offers**. Their future uploads are forced to manual review, and HR sees a warning.
  - **External identifiers:** any uploaded letter containing them is auto-flagged HIGH RISK.
- **Public blacklist page:** confirmed entries only, showing the subject (masked where it's personal: emails masked as `h***@domain`, phones masked to the last 4 digits), category, decision date, a short reason, and "Appeal" status. Never show raw evidence publicly.
- **Appeals:** a blacklisted party submits an appeal with an explanation and documents. An admin who did not approve the original decision reviews it, and the result is UPHELD or OVERTURNED with a reason. Entries have `reviewAt` (12 months) for re-review.
- **Records of decisions and reasons:** the case page has a full timeline, and everything goes into the audit ledger.

---

## 6. Fraud detection engine (`lib/fraud/`): the main innovation, keep it explainable
Each detector returns `{ code, severity: LOW|MEDIUM|HIGH|CRITICAL, points, message, evidence }`. The total score is 0–100, capped. The engine returns the score and a list of signals. Show signals as readable chips with explanations in the UI.

### 6.1 Extraction (AI + fallback)
- Get text from a PDF with `unpdf`. For images, use the LLM's vision input if configured, otherwise tesseract.js in the browser, which sends the text to the server.
- **AI extraction:** the LLM returns JSON matching a Zod schema `{companyName, companyAddress, candidateName, role, ctc, fixed, variable, currency, joiningDate, hrName, hrEmail, hrPhone, emails[], phones[], urls[], upiIds[], paymentRequested bool, paymentDetails, urgencyLanguage bool, redFlags[]}`.
- **Fallback:** regex extraction for emails, phones, URLs, UPI (`[\w.-]+@(ybl|okaxis|oksbi|paytm|upi|ibl|axl|okhdfcbank)`), ₹ and INR amounts, LPA/CTC patterns, and dates.

### 6.2 Rule detectors
| Code | Rule | Severity |
|---|---|---|
| `FEE_DEMAND` | Words like registration fee, training fee, security deposit, refundable, pay, UPI, bank transfer, laptop charges | CRITICAL |
| `FREE_EMAIL_HR` | HR contact on gmail, yahoo, outlook, hotmail or proton | HIGH |
| `LOOKALIKE_DOMAIN` | Contact domain is close to a verified company's official domain: Levenshtein ≤2, homoglyphs (rn→m, 0→o, 1→l), or added `-careers`, `-hr`, `-jobs`, `-india` | CRITICAL |
| `DOMAIN_MISMATCH` | The letter claims Company X, but contact domains aren't in X's official domains | HIGH |
| `MESSAGING_APP_CONTACT` | WhatsApp or Telegram instructions | MEDIUM |
| `URGENCY` | "within 24 hours", "limited seats", "immediately" | MEDIUM |
| `CTC_OUTLIER` | CTC > 3× the verified median for the role (or above an absolute sanity bound if no data) | MEDIUM |
| `CTC_INCONSISTENT` | fixed + variable ≠ CTC (±2%) | MEDIUM |
| `UNVERIFIED_COMPANY` | Company not registered or not verified on OfferTrust | LOW |
| `COMPANY_NEVER_CHARGES` | The company declared it never charges fees, AND fee language is present | CRITICAL |
| `BLACKLISTED_IDENTIFIER` | Any email, domain, phone or UPI ID matches an ACTIVE blacklist entry | CRITICAL |
| `PDF_EDITED` | PDF metadata Producer/Creator is an online editor (iLovePDF, Smallpdf, Sejda, PDFescape, Canva, Word online), or ModDate is well after CreationDate, or there are multiple `%%EOF` markers (incremental edits) | MEDIUM |
| `SIGNATURE_MISMATCH` | An OfferTrust Offer ID is present in the text but the hash or signature doesn't match the record | CRITICAL |
| `HR_NOT_ON_ROSTER` | The named HR email isn't a verified HR user of the claimed company (only when the company is verified) | HIGH |

### 6.3 AI risk assessment (optional layer)
When an LLM is configured, send the extracted text with PII redacted (mask candidate name, phone and address) and get back `{riskLevel, reasons[], summary}`. Add it as an `AI_ASSESSMENT` signal worth up to 20 points, and show the summary as "AI analysis". Never let AI alone mark a letter REJECTED. Show the label "AI-assisted, reviewed by humans".

### 6.4 Duplicate detection
1. **Exact duplicate:** the same SHA-256 as an existing document gets `DUPLICATE_FILE`. If it belongs to a *different* candidate it's HIGH; for the same candidate it's an info message plus "you already uploaded this".
2. **Near duplicate / template reuse:** normalize the text (lowercase, replace names, amounts, dates and numbers with tokens), make 5-word shingles, compute MinHash (64 hashes, implemented in ~40 lines of TS), and compare with stored signatures. Jaccard ≥0.85 against a letter **REJECTED or blacklisted** gets `KNOWN_SCAM_TEMPLATE` (CRITICAL). The same template under **a different company name** gets `TEMPLATE_REUSED_ACROSS_COMPANIES` (CRITICAL).
3. **Duplicate offer record:** the same candidate + company + role with an active status gets `DUPLICATE_OFFER` (block, or merge into the existing offer). The same Offer ID claimed by a different candidate gets CRITICAL.
4. Show "Similar to: OT-2026-XXXX (Rejected)" with a link, visible to admins only.

### 6.5 Decision mapping
- Signed and valid gives VERIFIED immediately.
- Unsigned with score ≥60 or any CRITICAL signal: stays `PENDING_VERIFICATION` with a **High Risk** badge. The case is auto-created and sent to admin and company review.
- Unsigned with a lower score: `PENDING_VERIFICATION`, and a VerificationRequest is sent to the company if it's verified on the platform.
- Only a company "Not issued by us" or an admin decision sets REJECTED. UI wording says "High risk" instead of "Fake" unless it's REJECTED.

---

## 7. Security (show this in the README; judges look for it)
- bcrypt password hashing, httpOnly session cookies, middleware plus server-side RBAC checks on every action, Zod validation, and rate limits on login, upload, report and lookup.
- Uploaded documents are AES-256-GCM encrypted at rest and streamed back only to authorized users through a route handler (candidate owner, issuing company, admin, or HR with a FULL grant that includes that offer). MIME and magic-byte checks, a 10 MB limit, filenames never trusted.
- Ed25519-signed offers. Public key at `/api/companies/{id}/public-key`.
- Hash-chained audit ledger with an integrity check.
- No confidential data on public pages: aggregates with k-anonymity, masked identifiers, no documents.
- PII is redacted before anything is sent to the LLM. Document this in `docs/AI_USAGE.md`.
- Secrets live only in env vars. `.env.example` is committed. No real keys in the repo.
- Security headers via `next.config` (CSP, X-Frame-Options DENY, Referrer-Policy).

---

## 8. UI/UX
- Landing page: hero "Every offer, verifiable." with three CTAs: **Verify an Offer** (public), **I'm a Candidate**, **I'm Hiring**. A "How it works" strip with three steps, plus live stats (offers verified, scams flagged).
- A sidebar layout per role, with a role badge in the header and a notification bell.
- Consistent status badges. Verification: Verified green with a shield, Pending amber, Rejected red, Expired grey. Lifecycle as neutral chips. Never use colour alone (icon + text).
- Fraud result card: a big score gauge, then signal chips sorted by severity, then the AI summary, then "What to do next" (never pay fees; report here; India Cybercrime helpline 1930 / cybercrime.gov.in).
- Empty states, loading skeletons, toasts. Works on a 375 px mobile width. Supports dark mode if quick.
- **Demo login switcher** on the login page: one-click buttons for each seeded demo account (enabled by `DEMO_MODE=true`) so judges don't have to type credentials.

---

## 9. Seed data (`prisma/seed.ts`; all fictional, no real company names)
- Institutions: "Northfield Institute of Technology", "Riverside College of Engineering".
- Companies:
  - **Acme Technologies** (VERIFIED, domain `acme.test`)
  - **Globex Systems** (VERIFIED, `globex.test`)
  - **Initech Labs** (VERIFIED, `initech.test`)
  - **Umbrella Corp** (PENDING)
  - **"Acme Careers Pvt Ltd"**, a scam entity (BLACKLISTED, domain `acme-careers.co`)
- Users (password `Demo@123` for all, shown on the login page in demo mode):
  - `admin1@offertrust.test`, `admin2@offertrust.test`
  - `coordinator@northfield.test`
  - `admin@acme.test` (Company Admin), `priya.hr@acme.test` (HR)
  - `hr@globex.test`, `hr@initech.test`
  - candidates `ravi@student.test`, `ananya@student.test` and 10 more, spread across both institutions
- About 40 offers across companies, roles (SDE, Data Analyst, Product Analyst, QA, DevOps) and statuses, so the charts look real.
- Sample PDFs in `public/samples/`, generated by a script:
  - a genuine signed Acme offer
  - the same offer with the CTC edited (to test tampering)
  - a fee-demanding scam letter from `hr@acme-careers.co` with a UPI ID
  - the same scam template under "Globex Systems" (template reuse)
  - an exact duplicate file
- One open case with two grouped reports, one decided case with a blacklist entry, and one pending appeal.

---

## 10. Build order (time-boxed; commit and push after each step; keep `main` deployable)
**P0, must work (≈60% of time):**
1. Scaffold, Prisma schema, seed, Auth with roles plus a demo login switcher, layouts per role. **Deploy a skeleton to Vercel early.**
2. Company registration and admin verification, HR invites, keypair generation.
3. HR issues a signed offer, generating the PDF with QR. Candidate sees it in My Offers. Public `/verify/{code}` works.
4. Candidate uploads a letter, then extraction (rules first), the fraud engine with rule detectors and duplicate detection, then the verification request to the company, which HR confirms or rejects.
5. Offer status tracking with all five statuses plus the audit log timeline.
6. Consent settings, HR candidate lookup with access request, approve, view and access log.
7. Fraud report, then case, then right of reply, then two-admin blacklist decision, then public blacklist, then appeal.

**P1, should have (≈30%):**
8. Transparency dashboards (public insights, coordinator, admin, company) with Recharts.
9. AI extraction and AI risk assessment with provider abstraction and fallback.
10. Hash-chain ledger integrity checker UI. QR scanning on `/verify`. Tamper detection by PDF upload.
11. Notifications (in-app plus email stub).

**P2, nice to have (only if P0 and P1 are solid):**
12. DNS TXT verification, a CSV export for the coordinator, a candidate percentile gauge, dark mode, Playwright smoke test.

If time runs short, cut P2 and then P1 items **from the bottom up**. Never leave a half-built feature visible.

---

## 11. Demo script (must work on the deployed URL; record it as the README "Demo walkthrough")
1. **Public:** open `/verify` and enter Ravi's Acme Offer ID. It shows ✅ VERIFIED, signed by Acme Technologies, with the CTC hidden.
2. Upload the **edited-CTC PDF**. It shows ❌ TAMPERED (hash mismatch).
3. Upload the **scam letter**. It shows a High Risk score of about 95, with FEE_DEMAND, LOOKALIKE_DOMAIN (acme-careers.co ≈ acme.test), FREE_EMAIL or BLACKLISTED_IDENTIFIER, and COMPANY_NEVER_CHARGES, plus the AI summary.
4. Upload the **Globex-branded scam copy**. It shows TEMPLATE_REUSED_ACROSS_COMPANIES / KNOWN_SCAM_TEMPLATE.
5. **HR (Priya @ Acme):** issue an offer to Ananya, download the PDF, and scan the QR code. It opens the verify page.
6. **Candidate (Ananya):** sees the new verified offer, accepts it, and sets visibility to EXISTENCE_ONLY.
7. **HR (Globex):** looks up Ananya and sees "Holds 1 verified active offer", requests FULL access. Ananya approves for 7 days. Globex HR sees the CTC breakdown, and Ananya's "Who viewed my data" log shows the view. Ananya revokes access and the next view is blocked.
8. **Candidate (Ravi):** uploads an offer letter claiming Initech. Initech HR gets a verification request and clicks "Not issued by us". The offer becomes REJECTED and a case is opened automatically.
9. **Admin 1 and Admin 2:** review the case, the subject's response and the evidence. Both approve, and the entry appears on the public blacklist with a masked identifier and a reason. Admin 1 alone can't finalize, which shows the guard.
10. The blacklisted party files an appeal, Admin 2 decides it (the reviewer must be an admin who didn't approve the original decision), and the decision and reason are recorded.
11. **Coordinator:** Northfield's placement dashboard shows placement %, median CTC and fraud alerts.
12. **Admin:** "Verify ledger integrity" shows ✅ across N entries.

---

## 12. Deliverables in the repo
- `README.md`: problem, solution, a screenshot or GIF per module, the **requirements traceability table** (every row of the problem statement's Key Features table maps to the route or feature that meets it), architecture diagram (Mermaid), tech stack, security, demo accounts, setup (`npm i && npx prisma migrate dev && npm run seed && npm run dev`), deploy steps, and the live URL.
- `docs/AI_USAGE.md`: AI features inside the product (extraction, risk assessment, fallbacks, PII redaction), plus how AI coding agents and prompts were used to build it.
- `docs/PLAN.md`, `docs/DECISIONS.md` (for example: why a hash-chain instead of a public blockchain; why candidates are blacklisted only for verified fraud and never for declining offers; why k-anonymity is used).
- `.env.example`, `prisma/seed.ts`, `scripts/generate-samples.ts`, and tests under `tests/`.

---

## 13. Rules for you, the agent
- Ship working vertical slices. Run `npm run build` and `npm run lint` before every commit, and fix all type errors.
- Don't over-engineer: no microservices, no queues, no separate backend. Use one Next.js app.
- Seed data and samples use only fictional companies and people.
- Every server action re-checks the session role and resource ownership. Never trust client-sent `companyId` or `userId`.
- Run any long upload analysis inline (it takes under 5 s) and show a progress indicator. No background workers.
- At the end, print a checklist of the §11 demo steps with ✅/❌, plus anything deferred.
-Research about topics where you are unsure. Following the prompt isn't strict if it is objectivily wrong. But do inform what you didn't follow.
s
Begin now: write `docs/PLAN.md`, scaffold the project, and get the skeleton deployed.
