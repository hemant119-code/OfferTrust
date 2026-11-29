# Security

This policy covers the submitted app in `apps/hackathon`. The threat and control table is in the [README](README.md#security-controls).

## Reporting a vulnerability

Open a private GitHub security advisory on this repository. Please do not file a public issue. Include the affected route, steps to reproduce and the impact.

## Data handling

- The demo uses fictional accounts and documents only. Do not upload real offer letters to the live demo.
- Secrets come only from environment variables. `apps/hackathon/.env.example` lists them with no real values.
- Offer documents are encrypted with AES-256-GCM at rest and served only to authorized users.
