# Build Prompt: OfferTrust — A Transparent and Verified Recruitment Offer Portal

You are a senior full-stack engineer. Build **OfferTrust**, a production-quality web platform, from an empty repository. Read this whole document before writing code. Where it says MUST, treat it as a requirement. Where it says SHOULD, do it unless you have a concrete reason not to, and write that reason in `DECISIONS.md`.

---

## 1. Problem and context

Recruitment offers are easy to fake, and no one shared system says whether an offer is real.

- **Candidates** get fake offer letters that copy real company logos, signatures and HR names. The letters usually ask for a "registration", "training", "document verification" or "laptop" fee, often ₹500–₹10,000 in India. Contact runs through Gmail, WhatsApp or Telegram, and the domains are short-lived lookalikes.
- **HR teams** see candidates present forged or inflated competing offers to negotiate, and have no way to check them. In Indian IT, long notice periods (30–90+ days) drive "offer shopping" and 25–50% of accepted offers drop out before joining.
- **Companies** have their brand used in scams and no official channel to say "this letter is not ours". Some companies, such as Indian Oil issuing appointment letters through DigiLocker, have started issuing offers digitally specifically to fight fake letters.
- **Compensation data** (Levels.fyi, Glassdoor, AmbitionBox) is mostly self-reported. Levels.fyi's "Verified" tier asks for an offer letter or pay slip and adds a small amount of noise for anonymity. That shows people will upload proof when they get something back for it.

OfferTrust has four jobs:
1. **Verify** offers, by cryptographic issuance where possible and forensic analysis otherwise.
2. **Detect** fake and duplicate offer letters, with reasons a person can read.
3. **Share** verified compensation details only with the candidate's consent, scoped and revocable.
4. **Hold people accountable** through fraud reports and an evidence-backed blacklist with due process.

### Prior art to learn from (do not copy branding or UI)
| Product | What to take from it |
|---|---|
| Levels.fyi Verified | Proof-document upload, outlier and forgery checks, anonymization noise, hiding the company when the sample is small |
| Payscore / lender offer-letter checks | Extract employer, role, salary and start date, then confirm with the employer's HR and keep an audit trail |
| DigiLocker issued documents | Issuer-pushed documents are authoritative. Candidates share them with consent. |
| W3C Verifiable Credentials 2.0 | Issuer, holder and verifier model. Tamper-evident signatures. Issuer identity registry. |
| Certificate Transparency | An append-only Merkle log so issuance can be audited publicly without a blockchain |
| Resistant AI / Inscribe | Layered document forensics (metadata, structure, visual, cross-document), returning accept / escalate / reject |
| Glassdoor moderation | Employer right of reply, a moderation queue, and no public free-text accusations |

### Unique things OfferTrust MUST do that these products don't do together
1. **OfferSeal**: verified companies issue offers through OfferTrust. Each offer is a signed record plus a PDF with a QR code. Anyone can verify it in seconds, with no login.
2. **One public "Is this offer real?" checker** that handles both sealed and unsealed letters and returns an explainable verdict.
3. **Cross-company scam-kit detection**: the same fraudulent template reused under different company names is found by near-duplicate matching.
4. **Selective disclosure** of compensation. A candidate can prove "CTC is between ₹20L and ₹25L from a verified employer" without revealing the exact number.
5. **An evidence-backed blacklist of fraud artefacts** (domains, emails, phone numbers, UPI IDs, payment accounts, fake entities). It uses four-eyes review, a right of reply, appeals, and expiry.
6. **Company official-channel registry**: verified domains, verified recruiters and a "we never charge fees" declaration. The checker uses it to flag impersonation.

---

## 2. Users and roles

| Role | Description | Key needs |
|---|---|---|
| **Public visitor** | Not logged in | Check an offer (upload, QR or Offer ID). Look up a recruiter email or domain. Read the public blacklist. |
| **Candidate** | Verified email and phone | Receive sealed offers. Upload offers for verification. Manage the offer vault. Grant and revoke consent. Report fraud. |
| **Recruiter (HR)** | Member of a verified company, 2FA required | Issue sealed offers. Respond to verification requests. Check an offer a candidate presents. Report fraud. |
| **Company Admin** | Owns the company profile | Verify the company. Manage recruiters, domains and signing keys. Respond to reports naming the company. Revoke offers. |
| **Moderator (Trust & Safety)** | Platform staff, 2FA required | Triage reports. Review evidence. Approve blacklist entries (four-eyes). Handle appeals. |
| **Platform Admin** | Platform staff | Manage moderators, configuration, scoring weights, audit exports |

**Explicit non-goal (MUST NOT build):** a blacklist of *candidates* for declining or not joining. The blacklist covers fraud only: fake offers, fee extortion and impersonation. Offer-drop behaviour can be addressed only through the consent-based offer confirmation flow in §4.5. Record this ethical decision in `DECISIONS.md`.

---

## 3. Tech stack (use this unless blocked)

- **Monorepo** with `apps/web`, `apps/api`, `apps/worker`, `packages/shared`, `infra/`.
- **Frontend:** Next.js (App Router) + TypeScript + Tailwind + shadcn/ui. Use React Hook Form + Zod and TanStack Query.
- **API:** Python 3.12 + FastAPI + SQLAlchemy 2 + Alembic + Pydantic v2. Python is chosen for its document-forensics libraries.
- **Workers:** Celery or RQ on Redis, for document analysis, OCR, hashing, notifications and log anchoring.
- **DB:** PostgreSQL 16, with `pg_trgm` and `citext`.
- **Object storage:** S3-compatible (MinIO locally). Documents MUST be encrypted at rest with envelope encryption (a per-document DEK wrapped by a KMS/master key; use a local key file in dev).
- **Malware scanning:** ClamAV container. Scan every upload before processing.
- **Document libraries:** `pikepdf` / `pypdf` (structure, metadata, incremental updates, signatures), `PyMuPDF` (render pages, extract text, fonts, images), `pytesseract` (OCR for scans and images), `imagehash` (pHash), `datasketch` (MinHash + LSH), `python-magic` (true MIME type), `pyhanko` (validate PDF digital signatures), `tldextract` + `idna` + a confusables table (homoglyph detection), RDAP client (domain age).
- **Crypto:** Ed25519 via `cryptography`. JSON canonicalization per RFC 8785 (JCS).
- **Auth:** email + password (argon2id) and passkeys (WebAuthn) where feasible. TOTP 2FA is mandatory for recruiters, admins and moderators. Session cookies are httpOnly, Secure and SameSite=Lax, with CSRF tokens.
- **Infra:** `docker compose up` starts everything (web, api, worker, postgres, redis, minio, clamav, mailpit). Add a GitHub Actions CI with lint, typecheck, tests and build.
- **Testing:** pytest (API and worker), Vitest (web units), Playwright (end-to-end).

---

## 4. Functional requirements

### 4.1 Company onboarding and the official-channel registry
1. The Company Admin signs up and creates a company with legal name, brand name, website, country and registration ID (CIN/GSTIN for India, EIN/company number elsewhere).
2. **Domain verification (MUST):** the admin adds a DNS TXT record `offertrust-verify=<token>`. The worker checks it. An email OTP to `admin@`/`hr@` on that domain is an alternative.
3. **Registry verification (SHOULD):** build a pluggable `RegistryVerifier` interface with a mock implementation and stubs for the MCA (India) and Companies House (UK) APIs. A moderator can manually approve with uploaded incorporation documents.
4. A company gets a **trust tier**: `Unverified` → `Domain Verified` → `Fully Verified` (domain, registry and moderator review).
5. The **public company page** shows verified domains, official careers URL, verified recruiters (name, title and masked email), the "We never charge candidates any fee" declaration (on by default, editable only with moderator approval), the count of sealed offers issued, active fraud alerts that impersonate this company, and the company's responses.
6. Recruiters join by invitation and MUST use an email on a verified domain. Revoking a recruiter takes effect immediately.
7. **Signing keys:** each company has one or more Ed25519 keys. Private keys are generated server-side, encrypted with the master key, and never leave the server. Public keys are published at `/.well-known/offertrust/companies/{companyId}/keys.json`. Support rotation and revocation. Old offers stay verifiable against retired (not revoked) keys.

### 4.2 OfferSeal: issuing verified offers
1. A recruiter creates an offer with: candidate name, candidate email, role title, level, department, location, work mode, employment type, start date, offer expiry date, compensation (currency; fixed/base; variable/bonus; joining bonus; equity as units, vesting and cliff; benefits as free text; total CTC computed), notice period, and an optionally attached PDF letter.
2. The system builds a canonical **Offer Credential** (W3C VC 2.0-shaped JSON). The credential subject holds hashes of the PII fields, not the raw values: `sha256(salt || value)` with a per-field salt stored privately. This enables selective disclosure later. The credential also holds the PDF's SHA-256 if one is attached.
3. The credential is signed with the company key (JCS + Ed25519, as a detached JWS or Data Integrity proof).
4. The final PDF is generated or stamped with a footer: Offer ID, verification URL, QR code (`https://<host>/v/{offerId}#{shortCode}`), and "Verify at offertrust… — this company never charges fees."
5. Every issuance, acceptance, revocation and expiry is appended to the **Transparency Log** (§4.9).
6. The candidate gets an email with a link to claim the offer into their vault. Claiming requires login with the same email.
7. **Lifecycle states:** `ISSUED → (ACCEPTED | DECLINED | EXPIRED) → (JOINED | RESCINDED_BY_COMPANY | WITHDRAWN_BY_CANDIDATE)`. Each transition is timestamped and logged. A rescission requires a reason category. Rescissions are counted, by company, in aggregate public stats.
8. The company can **revoke** an offer, for example one issued in error. Verification then shows "Revoked on {date}".

### 4.3 Public offer checker ("Is this offer real?")
Inputs: a PDF or image upload (≤15 MB; PDF, PNG, JPG, HEIC), an Offer ID, a QR scan in the browser using the camera, or pasted text.

**Pipeline (worker job; stream progress to the UI):**
1. **Intake:** check the true MIME type, run the ClamAV scan, compute SHA-256, strip active content (JavaScript, embedded files) from a working copy. Never render untrusted PDFs in the main web process.
2. **Sealed path:** if a QR code or Offer ID is found, fetch the credential, verify the signature against the company key, compare the uploaded PDF hash to the credential, and check the lifecycle state. Result: **VERIFIED**, **TAMPERED** (signature valid but the PDF hash differs, with a visual diff where possible), **REVOKED**, or **EXPIRED**.
3. **Unsealed path:** run the fraud signal engine (§4.4) and return **NO MATCH – LOW RISK**, **SUSPICIOUS**, **HIGH RISK**, or **KNOWN FAKE** (matches a confirmed fake in the library).
4. **Optional employer confirmation:** if the named company is on the platform, the user can click "Ask {Company} to confirm". This sends a structured verification request to the company's recruiters, who answer Genuine, Not ours or Need more info within an SLA, default 3 business days. "Not ours" automatically opens a draft fraud case.
5. **Result page:** verdict badge, risk score 0–100, a list of the signals that fired (each with a plain-language explanation and severity), the company's official channels for comparison, and "What to do next". Never pay fees. Use the report button. In India, link the National Cybercrime Reporting Portal (cybercrime.gov.in) and helpline 1930. In the US, link reportfraud.ftc.gov.
6. Anonymous checks keep only the hash, extracted features and verdict by default. The raw file is kept only if the user opts in, or attaches it to a fraud report. Show this choice clearly.

### 4.4 Fraud and duplicate detection engine
Build it as a pluggable set of **signal detectors**. Each returns `{code, severity: info|low|medium|high|critical, weight, explanation, evidence}`. Aggregate them into a score with configurable weights stored in the DB and editable by the Platform Admin. Each verdict records the engine version and weights version so it can be reproduced.

**A. Document forensics**
- PDF metadata: Producer/Creator such as an online editor or "iLovePDF" when the company normally uses a different generator; CreationDate after ModDate; ModDate after the claimed issue date; missing metadata.
- Incremental updates (more than one xref section or `%%EOF` marker), which means the file was edited after creation.
- Font analysis: several fonts or subsets on the same line, or a font used only in the salary and name regions.
- Text-layer vs image mismatch: OCR of the rendered page differs from the extracted text layer, as when text is pasted over an image.
- Embedded images: the logo or signature is a low-resolution raster, or its pHash matches the company's known logo but at a different size or aspect ratio. Signature images reused across "different" HR signatories.
- Digital signature validation with pyHanko: valid, invalid, signer mismatch, or modified after signing.
- Image uploads: EXIF software tags, plus an Error Level Analysis heatmap as a **weak** signal only.

**B. Content heuristics** (extract text, then run rules plus an optional LLM classifier behind a feature flag)
- Asks for payment: fee, deposit, refundable, registration, training charges, laptop, security amount, UPI, bank transfer, QR to pay. **Critical.**
- Off-channel contact: WhatsApp, Telegram or Signal numbers; contact only through a personal email domain (gmail, yahoo, outlook, proton…).
- Urgency phrases ("accept within 24 hours", "limited seats") and an offer with no interview.
- Compensation outlier: the role and location compared against the platform's verified aggregates. Flag if more than 3 robust z-scores (MAD) above the median.
- Missing standard sections: no registered office address, CIN/GST, or reporting manager. Grammar and spelling anomaly density.
- Template inconsistencies: the company name is spelled differently within the document, or the address doesn't match the registry.

**C. Identity and channel checks**
- Extract every email, domain, URL, phone number and UPI ID.
- **Lookalike domains:** compare against the company's verified domains using Levenshtein distance ≤2, confusables/homoglyph and punycode normalization, and added words (`-careers`, `-hr`, `-jobs`, `-india`) or TLD swaps.
- **Domain age** via RDAP. Less than 90 days old means high.
- Any artefact on the blacklist (§4.7) means critical. On the watchlist means medium.
- The named HR person is not in the company's verified recruiter roster (only when the company is Fully Verified and publishes a roster).

**D. Duplicate and near-duplicate detection**
- **Exact:** the same SHA-256 as an earlier upload. Show how many times it has been seen. Many uploads of the same letter from different users, with different candidate names expected, indicates a mass scam.
- **Near-duplicate text:** normalize the text (lowercase, mask names, dates, amounts and IDs with placeholders), make 5-word shingles, compute MinHash (128 permutations), and query LSH. Jaccard ≥0.85 is a near-duplicate.
- **Visual duplicate:** pHash per rendered page at 150 DPI. Hamming distance ≤8 is a visual match.
- **Scam-kit detection:** a near-duplicate match against a document already confirmed fake, **or** the same template used under **different company names**. This is a critical signal.
- **Duplicate offer reuse:** the same Offer ID or reference number claimed by different candidates, or the same candidate holding two "offers" from the same company with conflicting terms.
- Store fingerprints, not raw text, for anonymous checks.

**E. Verdict logic**
- A sealed and valid offer is always VERIFIED, and the fraud score is shown only as "info".
- Any critical signal means HIGH RISK. A match to a confirmed fake means KNOWN FAKE.
- Otherwise map the score: 0–29 is LOW RISK, 30–59 is SUSPICIOUS, 60 and above is HIGH RISK.
- Copy MUST NOT say "this offer is fake" unless the verdict is KNOWN FAKE, REVOKED or TAMPERED, or the employer said "Not ours". Use "risk" language otherwise. This matters legally.

Ship a **seed corpus** of 15+ synthetic test letters: genuine sealed, genuine unsealed, edited salary, fee-demanding, lookalike domain, scam-kit variants under three company names, and a scanned image. Use them in tests and in the demo. Use only fictional company names and people.

### 4.5 Candidate offer vault and consent-based sharing
1. The vault lists every offer: sealed offers, claimed offers and uploaded offers with their verification status. Each offer has a timeline.
2. **Uploading for compensation verification:** a candidate uploads an offer letter or pay slip. It becomes **Verified** when it is sealed, confirmed by the employer, or passes moderator review with low risk. Otherwise it stays "Self-reported".
3. **Share grants** are granular consent receipts:
   - Recipient: a specific company (by verified domain), a specific recruiter email, or a one-time link.
   - Purpose (required, from a list): negotiation with a prospective employer, background verification, loan or rental application, personal reference.
   - **Field-level scope:** company name, role, level, start date, base, variable, equity, total CTC, or **CTC band only** (selective disclosure, for example a ₹5L band).
   - Expiry (default 14 days, max 90), max views, and download allowed (default no; view-only with a watermark showing the recipient's email and timestamp).
   - Revocable at any time. Revocation takes effect immediately and is logged.
4. The recipient's view shows the disclosed fields and the verification proof, meaning the signature check or the employer confirmation. For sealed offers, verify each disclosed field against its salted hash in the credential (reveal the salt for disclosed fields only).
5. **Offer confirmation request** (for HR, to address offer shopping fairly): a recruiter at Company B can **request** that a candidate share a verified competing offer. The candidate sees the request and approves, edits the scope or declines. Declining is never penalized or shown to anyone.
6. **Consent ledger:** every grant, view, download and revocation is recorded and shown to the candidate in a "Who has seen my data" page. Users can export all their data (JSON + files) and delete their account. Deletion cascades but keeps hashes needed for fraud integrity. Explain this in the privacy policy.
7. Align with India's **DPDP Act 2023 and DPDP Rules 2025** (notice, purpose limitation, consent withdrawal as easy as giving it, data-principal rights, breach notification hooks) and GDPR principles. Generate a consent notice per grant. Put the regulatory mapping in `docs/PRIVACY.md`. Do not claim legal compliance in the UI.

### 4.6 Compensation insights (aggregate, privacy-preserving)
1. Public pages by company, role and location show the median, P25 and P75 of base and total compensation, built **only from verified records whose owners opted in** to "contribute anonymously to aggregates". This is a separate consent, off by default.
2. **k-anonymity:** show a bucket only if it has ≥5 distinct contributors. If a company has fewer than 5 contributors, show the industry and size band instead of the company name.
3. Round displayed values and add bounded noise to individual-free stats. Never show individual records.
4. Show "Based on N verified offers" and the date range.

### 4.7 Fraud reporting, cases and the evidence-backed blacklist
**Reporting**
1. Any user, including anonymous with email OTP, can file a report. It records: type (fake offer, fee demand, impersonation, fake recruiter, rescinded-after-payment, data harvesting, other), the impersonated company if any, artefacts (domains, emails, phones, UPI IDs, bank account last 4 digits plus IFSC, website URLs, social handles), money lost (optional), a narrative, and evidence files (letters, chat screenshots, payment receipts, emails as `.eml`).
2. Evidence files get a SHA-256 on upload and are stored immutably (object lock or write-once semantics) to keep a **chain of custody**. Each view by a moderator is logged.
3. Reports that share artefacts are **auto-clustered** into a single case, using union-find on shared artefacts plus near-duplicate documents. Moderators see the cluster graph.
4. PII in evidence that belongs to third parties (for example the victim's bank details) is redacted before anything is published. Provide a redaction tool for moderators that blacks out regions on images and PDFs.

**Case workflow (state machine, enforced server-side)**
`SUBMITTED → TRIAGE → UNDER_REVIEW → (NEEDS_INFO ⇄ UNDER_REVIEW) → NOTICE_SENT (right of reply) → DECISION_PENDING → (CONFIRMED | REJECTED | INCONCLUSIVE) → (APPEALED → APPEAL_REVIEW → UPHELD | OVERTURNED)`

- **Four-eyes rule:** CONFIRMED needs approval from two different moderators, and the filer can't be one of them.
- **Right of reply:** if the accused party is identifiable and contactable (a registered company or a recruiter on the platform), they are notified and get 7 days (configurable) to respond with counter-evidence before a decision. For pure scam artefacts with no identifiable legitimate party (a throwaway Gmail or UPI ID), moderators can skip notice, and must record the reason.
- **Evidence standard:** a moderator must tick a checklist before confirming, for example "independent corroboration from ≥2 reporters OR employer 'Not ours' confirmation OR payment proof plus a matching artefact".
- Every decision stores a written rationale and links to evidence IDs.

**Blacklist**
1. Entries are **artefacts or entities**: domain, email, phone (E.164), UPI ID, payment account (hashed; display masked), URL, fake company name, social handle, document fingerprint.
2. **Levels:** `WATCHLIST` (credible reports, under review, shown as "Reported – under review") and `CONFIRMED` (passed the case workflow).
3. A public entry shows the artefact (masked where needed), the category, the confirmed date, the number of linked reports, the redacted evidence summary, the response of any impersonated company, and appeal status. **No free-text accusations from users are shown publicly.**
4. Entries **expire or get reviewed:** confirmed domains, emails and UPI IDs are re-reviewed after 12 months. Phone numbers get re-reviewed after 6 months because numbers get recycled.
5. **Appeals:** anyone claiming an entry is wrong can appeal with evidence. A different moderator handles the appeal.
6. **Public lookup API and page:** "Check an email, domain, phone or UPI ID". Rate-limited. Returns a status only.
7. Companies can create **impersonation alerts** ("Scammers are using fake-hr@acme-careers.co. We never charge fees."), which feed the checker.
8. Optional: export confirmed fraud artefacts as a downloadable feed (CSV/JSON, signed) for partners such as job boards.

### 4.8 Notifications
Use in-app plus email (Mailpit in dev) for: offer issued, claimed, accepted or rescinded; verification request received or answered; share grant viewed or expiring; report status changes; right-of-reply notices; appeal outcomes. Use a notification preferences page. Keep SMS and WhatsApp behind an interface with a console stub.

### 4.9 Transparency log and audit
1. **Transparency log (MUST):** an append-only Merkle tree (RFC 6962 style) of events: offer issued, state changes, revocations, blacklist confirmations and removals. Entries hold hashes and IDs, not PII. Publish a **Signed Tree Head** every N minutes, signed with the platform key. Provide inclusion-proof and consistency-proof endpoints, and show "Included in log at index X" on the verify page.
2. **Audit log (MUST):** every privileged action (moderation, key operations, role changes, evidence access, data export) is written to a hash-chained table. Each row stores `prev_hash`. Admins can verify the whole chain in the UI.
3. **Public transparency dashboard:** counts of offers sealed, checks run, verdict distribution, confirmed blacklist entries by type, median moderation time, appeals overturned, and rescission rates by verified company (only when the company has ≥10 sealed offers).

### 4.10 Public API and integrations
- REST API with OpenAPI docs at `/docs`. API keys for companies are scoped (`offers:write`, `verify:read`, `blacklist:read`).
- `POST /v1/offers` (issue), `GET /v1/verify/{offerId}`, `POST /v1/verify/document`, `GET /v1/blacklist/lookup?type=&value=`, outbound webhooks for verification requests and offer state changes, signed with HMAC.
- An ATS integration stub showing how an ATS would call the issuance API.
- Stretch: a browser extension that checks Gmail/Outlook senders against the registry and blacklist.

---

## 5. Data model (minimum; extend as needed)

Every table has `id` (UUIDv7), `created_at` and `updated_at`. Use soft delete where a record has legal or audit value.

- `users` (email citext unique, phone, password_hash, totp_secret_enc, roles[], email_verified_at, status)
- `companies` (legal_name, brand_name, country, registry_id, trust_tier, never_charges_fees bool, website)
- `company_domains` (company_id, domain, verification_method, verified_at, token)
- `company_members` (company_id, user_id, role: admin|recruiter, title, status)
- `signing_keys` (company_id | platform, public_key, private_key_enc, status: active|retired|revoked, created_at, revoked_at)
- `offers` (company_id, issued_by, candidate_email, candidate_user_id, status, credential_json, signature, pdf_object_key, pdf_sha256, expires_at, field_salts_enc)
- `offer_events` (offer_id, from_status, to_status, actor_id, reason, log_index)
- `documents` (owner_id nullable, object_key, sha256, mime, size, dek_enc, retained bool, source: upload|issued|evidence)
- `document_fingerprints` (document_id/sha256, minhash bytea, phash_pages bigint[], normalized_template_hash, company_name_extracted)
- `verification_checks` (document_id/sha256, offer_id nullable, verdict, score, signals jsonb, engine_version, weights_version, requested_by nullable)
- `employer_confirmation_requests` (check_id, company_id, status, responded_by, response, responded_at)
- `vault_items` (user_id, offer_id nullable, document_id, verification_status, comp_fields_enc jsonb, contribute_to_aggregates bool)
- `share_grants` (vault_item_id, recipient_type, recipient_value, purpose, fields[], band_mode, expires_at, max_views, allow_download, revoked_at, token_hash)
- `share_access_events` (grant_id, accessor, ip_hash, ua, action, at)
- `offer_confirmation_requests` (requester_company_id, recruiter_id, candidate_user_id, message, status)
- `fraud_reports` (reporter_id nullable, reporter_email_verified, type, narrative, money_lost, currency, case_id)
- `artefacts` (type, normalized_value, display_value, value_hash) unique on (type, value_hash)
- `report_artefacts`, `report_evidence` (report_id, document_id, description)
- `cases` (status, assigned_to, cluster_key, decision, rationale, decided_at)
- `case_approvals` (case_id, moderator_id, decision, at), with a unique constraint enforcing two distinct moderators
- `right_of_reply` (case_id, party_company_id/email, notified_at, deadline, response, response_docs)
- `blacklist_entries` (artefact_id, level, case_id, confirmed_at, review_due_at, status: active|expired|removed)
- `appeals` (blacklist_entry_id, appellant, evidence, status, handled_by)
- `impersonation_alerts` (company_id, artefacts, message, active)
- `transparency_log` (index, leaf_hash, event_type, ref_id, at) + `signed_tree_heads`
- `audit_log` (actor_id, action, target, metadata jsonb, ip_hash, prev_hash, hash)
- `scoring_weights` (version, weights jsonb, active)
- `notifications`, `api_keys`, `webhooks`

Use Postgres Row-Level Security or a strictly enforced repository-layer policy so tenants (companies) and candidates can never read each other's data. Write tests that try cross-tenant access and expect it to fail.

---

## 6. Security and privacy requirements (MUST)

1. Apply the OWASP ASVS L2 mindset. Validate all input with Pydantic and Zod and enforce authorization on every endpoint, with deny-by-default RBAC plus resource ownership checks.
2. Uploads: size limits, magic-byte checks, ClamAV, and processing in an isolated worker container with no network access except storage, a memory and CPU limit, and a timeout. Rasterize PDFs for preview; never serve the original PDF inline to other users.
3. Encrypt documents with per-file DEKs. Encrypt TOTP secrets, private keys and salts at the application layer. Use only short-lived pre-signed URLs, ≤5 minutes.
4. Rate limiting through Redis: checker 20 per hour per IP when anonymous; blacklist lookup 60 per hour; login with exponential backoff. Add hCaptcha or Turnstile behind a flag on public forms.
5. Security headers (CSP with nonces, HSTS, frame-ancestors none), secure cookies, CSRF protection, and no PII in logs. Hash IPs with a rotating salt.
6. Secrets come only from environment variables. Provide `.env.example`. Never commit real secrets.
7. Privileged roles require 2FA. Moderators get re-authentication before viewing evidence.
8. Data retention config: anonymous-check raw files are deleted immediately unless retained, and unclaimed evidence after N days. Run scheduled purge jobs.
9. Never send document contents to third-party services by default. An LLM classifier is optional, off by default, and works on redacted text only.
10. Write a `SECURITY.md` threat model covering forged sealed offers, key theft, malicious uploads, false reports used to defame (abuse of the blacklist), moderator abuse, enumeration of share links, and scraping of the blacklist. Give the mitigation for each.

---

## 7. UX requirements

- **Landing page:** one large "Check an offer" drop zone above the fold, plus "For Companies: issue tamper-proof offers" and "Report a scam".
- **Verdict page:** big status colour plus an icon and words (never colour alone), a "Why" list, a comparison with official channels, and next steps. It MUST be understandable by a first-time job seeker on mobile.
- **Candidate dashboard:** vault, share grants (active and expired), access history, requests inbox, reports.
- **Recruiter dashboard:** issue offer (multi-step form with PDF preview), offers table with status filters, verification requests inbox with SLA timers, impersonation alerts.
- **Moderator console:** queue with filters (age, severity, cluster size, money lost), case view (timeline, evidence viewer with redaction, artefact graph, similar documents side by side, approval panel), appeals queue.
- **Admin:** scoring weights editor with a preview of impact on the seed corpus, audit chain verifier, key management, stats.
- Accessibility: WCAG 2.2 AA, keyboard navigable, works at 360px width.
- i18n-ready with English first. Extract strings for Hindi later.
- Every destructive or legal action (confirm blacklist, revoke offer, revoke key) needs a typed confirmation and is logged.

---

## 8. Delivery plan (work in this order; commit at the end of each phase)

**Phase 0: Foundations.** Monorepo, docker compose, CI, auth with 2FA, RBAC, audit log, base UI shell, seed script. Write `README.md`, `DECISIONS.md`, `SECURITY.md`.

**Phase 1: Companies and OfferSeal.** Company onboarding, DNS verification, recruiters, signing keys, offer issuance, PDF stamping with QR, credential signing, public verify page, transparency log, offer lifecycle.

**Phase 2: Checker and fraud engine.** Upload pipeline, forensics, content heuristics, identity checks, MinHash/LSH and pHash duplicate detection, scoring and verdicts, employer confirmation requests, seed corpus and tests.

**Phase 3: Vault and consent sharing.** Vault, claims, uploads, share grants with selective disclosure, offer confirmation requests, consent ledger, export and delete, aggregates with k-anonymity.

**Phase 4: Reports, cases and blacklist.** Reporting, evidence custody, clustering, case state machine, four-eyes approval, right of reply, blacklist with levels and expiry, appeals, lookup API, impersonation alerts, redaction tool.

**Phase 5: Hardening and polish.** Public API keys and webhooks, transparency dashboard, rate limits, retention jobs, accessibility pass, Playwright end-to-end tests of the demo script, performance check (the checker returns a verdict for a 3-page PDF in <10 s locally).

After each phase: run all tests, fix failures, update the README, and list any requirement you deferred and why.

---

## 9. Acceptance criteria (the demo script MUST pass end-to-end in Playwright)

1. Acme Corp (fictional) signs up, verifies `acme.test` through a mocked DNS TXT lookup, invites recruiter Priya, and Priya enables 2FA.
2. Priya issues a sealed offer to candidate Ravi. Ravi claims it. The public verify page shows **VERIFIED** with the log inclusion index.
3. Someone edits the salary in that PDF and uploads it to the checker. The result is **TAMPERED**, with the changed region highlighted.
4. A fee-demanding letter from `hr@acme-careers.co` (a lookalike) is uploaded. The result is **HIGH RISK**, with signals for payment demand, lookalike domain, an HR name not on the roster, and the "never charges fees" contradiction.
5. The same scam template appears under "Globex Ltd". It is flagged as a **scam kit** that matches the earlier document.
6. Ravi shares "CTC band only + company + role" with `recruiter@initech.test` for 7 days. The recipient sees a verified band, not the exact salary. Ravi revokes the share, and the link stops working immediately.
7. Three users report `acme-careers.co` and a UPI ID. Their reports are auto-clustered into one case. Moderator A approves. A confirmation by Moderator A alone is rejected. Moderator B approves, and the artefacts become **CONFIRMED** on the public blacklist with a redacted evidence summary.
8. The next upload containing that UPI ID is **KNOWN FAKE / HIGH RISK** immediately.
9. An appeal on a blacklist entry is handled by a third moderator, and the outcome is logged.
10. The audit chain verifier passes. Tampering with one audit row in the DB makes it fail at that row.
11. A cross-tenant access attempt (Initech recruiter reading Acme offers) returns 404/403. A test asserts this.

---

## 10. Quality bar

- Type-safe end to end: generate the TS client from OpenAPI.
- Test coverage: ≥80% on the fraud engine, crypto, consent, and case state machine modules. Include property-based tests (Hypothesis) for canonicalization and signature verification.
- Every fraud signal has a unit test with a positive and a negative fixture.
- No TODOs in security-critical paths. Use clear `NotImplementedError` stubs with a tracked issue list for registry APIs and SMS.
- Write code comments only where intent isn't obvious. Docs live in `docs/` (architecture diagram in Mermaid, API, privacy, moderation policy, scoring).
- Write `docs/MODERATION_POLICY.md`: evidence standards, right-of-reply timelines, appeal process, expiry rules, conflicts of interest, and how to handle law-enforcement requests. The public blacklist page links to it.

---

## 11. Things to avoid

- Don't use a public blockchain. The Merkle transparency log gives auditability without cost, latency or problems with storing PII permanently.
- Don't label any document "fake" from heuristics alone (see §4.4E).
- Don't expose individual compensation records publicly, ever.
- Don't build candidate blacklists or penalize candidates for declining shares or offers.
- Don't use real company names, logos or people in seed data.
- Don't let any single moderator confirm a blacklist entry alone.

Start with Phase 0. Before coding, write a short architecture plan in `docs/ARCHITECTURE.md` (components, data flow for check, issue, share and report, and trust boundaries). Then build.
