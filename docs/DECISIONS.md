# Hackathon decisions

- Build the single Next.js submission in `apps/hackathon`. The earlier API and worker serve a separate implementation and now live in `legacy/`.
- Use PostgreSQL for both local and deployed Prisma schemas. Store the small demo PDFs as AES-256-GCM ciphertext in PostgreSQL to keep issuance, metadata and document persistence atomic. Evaluate object storage when implementing large uploads.
- Include the generated PDF's SHA-256 digest in the Ed25519-signed payload. Public verification discloses the company, role, issuer and status. Compensation stays behind authenticated authorization.
- Bind recruiter invitations to a company and email. A company admin sends the single-use invitation link. The database stores only the token hash.
- Use three platform administrator accounts in the demo. The brief calls for two distinct blacklist approvals and an appeal reviewer who did not approve the original decision. The third account can fill that role.
- Keep a PostgreSQL hash chain for offer audit events. A locked head row serializes appends in the same transaction as each offer mutation. The head also lets the integrity check detect a missing tail. This records attributable changes without publishing student data to a public blockchain.
- Compare letter compensation only against the median the insights page would publish: opted-in, verified offers with at least five people. Public results must never depend on a private salary.
- Treat an offer as trusted only while its employer is still VERIFIED, read inside each candidate transaction. A blacklisting blocks accepting and joining but never declining or withdrawing.
- Derive an account or company restriction from all of its ACTIVE blacklist entries. Several cases can sanction the same subject, so one overturned appeal lifts nothing while another entry stands.
- Retry serializable transactions up to three times on a write conflict. The shared audit-ledger head makes unrelated writes conflict; every transaction body touches only the database, so retries are safe.
- Render signed PDFs with embedded Noto Sans and Noto Sans Devanagari, shaped by fontkit. Refuse to issue text no bundled font can draw instead of printing placeholders into a signed document.
- Keep login and PDF-analysis rate limits in a PostgreSQL table, so all serverless instances share one budget without new infrastructure. The in-memory window stays in front to save queries.
- Mark seeded accounts with `isDemo` and refuse them outside demo mode, both at sign-in and on every request.
