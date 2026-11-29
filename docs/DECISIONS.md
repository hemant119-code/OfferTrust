# Hackathon decisions

- Build the single Next.js submission in `apps/hackathon`. The earlier API and worker serve a separate implementation and now live in `legacy/`.
- Use PostgreSQL for both local and deployed Prisma schemas. Store the small demo PDFs as AES-256-GCM ciphertext in PostgreSQL to keep issuance, metadata and document persistence atomic. Evaluate object storage when implementing large uploads.
- Include the generated PDF's SHA-256 digest in the Ed25519-signed payload. Public verification discloses the company, role, issuer and status. Compensation stays behind authenticated authorization.
- Bind recruiter invitations to a company and email. A company admin sends the single-use invitation link. The database stores only the token hash.
- Use three platform administrator accounts in the demo. The brief calls for two distinct blacklist approvals and an appeal reviewer who did not approve the original decision. The third account can fill that role.
- Keep a PostgreSQL hash chain for offer audit events. A locked head row serializes appends in the same transaction as each offer mutation. The head also lets the integrity check detect a missing tail. This records attributable changes without publishing student data to a public blockchain.
