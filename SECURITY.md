# Security model

| Threat | Main control |
| --- | --- |
| Forged sealed offer | Verify the Ed25519 signature, credential identity, lifecycle and stamped PDF digest. Include a public log proof. |
| Key theft | Wrap key material with AES-GCM and bind ciphertext to the key record. Require MFA and audit privileged key actions. |
| Malicious uploads | Bound input bytes, sniff file signatures, scan with ClamAV in the service stack, parse in a constrained background worker and publish only generated preview images. |
| False reports and defamation | Limit public output to structured artefacts and summaries. Require independent approval and a right of reply where the accused party is identifiable. |
| Moderator abuse | Require MFA and independent approval. Record privileged actions in a hash chain. |
| Share-link guessing | Use 256-bit random link tokens, store digests, enforce recipient and expiry checks, and serialize view accounting and revocation. |
| Registry scraping | Rate-limit public lookup and mask sensitive artefacts in lists. |

Use separate production credentials for the application, database, queue and storage. Keep operational access to encryption keys and audit records restricted. The demo uses a known fixture key and is for fictional data only. See [DECISIONS.md](DECISIONS.md) for remaining production controls.
