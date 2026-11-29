# OfferTrust architecture

```mermaid
flowchart LR
    B[Browser] --> W[Next.js same-origin gateway]
    W --> A[FastAPI]
    A --> P[(PostgreSQL)]
    A --> O[(Encrypted S3 objects)]
    A --> R[(Redis queue and limits)]
    R --> J[Document worker]
    J --> C[ClamAV]
    J --> O
    J --> P
    A --> M[SMTP]
```

- Check. The gateway forwards a bounded upload. Intake recognizes supported signatures, assigns an unguessable check ID, and puts encrypted bytes in transient storage. The worker scans before parsing, compares exact sealed bytes when possible, and saves signals and fingerprints. Anonymous access is limited to the opaque result ID.
- Issue. The API rechecks company membership, TOTP and verified channels. It stamps the document with an opaque verification reference, hashes the resulting bytes, commits signed field commitments and the PDF hash, and appends the issuance event with related state.
- Share. A candidate owns the vault item. Recipient scope, expiry, view count and revocation are evaluated at access time. Encrypted values are decrypted on the server. A signed band commitment gives a recipient a verifiable issuer statement about the band.
- Report. The reporter submits structured identifiers. Private reports cluster on normalized identifiers. Moderators record decisions against corroborating reports. Public lookup consumes reviewed structured records.

## Trust boundaries

The browser, document bytes, QR targets and report narratives are untrusted. The API is the authorization boundary. Upload parsing belongs in the worker. Secrets and encryption keys stay on the server. The public log carries opaque identifiers and event digests. Privileged transactions serialize log writes in PostgreSQL.

The offer credential uses an application-specific VC-shaped profile and RFC 8785 canonical JSON. Merkle leaf and node hashing follows the Certificate Transparency construction in RFC 9162. [VC Data Model 2.0](https://www.w3.org/TR/vc-data-model-2.0/) · [RFC 8785](https://www.rfc-editor.org/rfc/rfc8785) · [RFC 9162](https://www.rfc-editor.org/rfc/rfc9162)
