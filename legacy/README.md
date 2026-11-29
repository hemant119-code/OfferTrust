# OfferTrust legacy prototype

OfferTrust verifies recruitment offers and surfaces document and contact risks. The platform is being built in the phases defined in [the brief](OFFERTRUST_AGENT_PROMPT.md). See [architecture](docs/ARCHITECTURE.md), [decisions](DECISIONS.md) and [security](SECURITY.md).

## Local development

Run every command below from this `legacy` folder.

Use PostgreSQL and the backing services with Docker Compose. Copy `.env.example` to `.env`, then run `docker compose up --build`. The web entry point is http://localhost:3000, the API documentation is http://localhost:8000/docs, and Mailpit is http://localhost:8025.

A smaller fictional-data development mode supports SQLite and local encrypted objects. Install Python 3.12 and Node, then install `apps/api/requirements.txt` and run `npm ci`. Set `OFFERTRUST_DEMO=1` and `PYTHONPATH=apps/api;apps/worker` in PowerShell, then run `python -m uvicorn offertrust.main:app --port 8000`. In a second terminal, run `npm run dev`. Only use synthetic documents in this mode.

Run `python -m pytest`, `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` before proposing changes.

## OfferSeal

Sign up, confirm your email and enroll TOTP. Create a company, verify its DNS challenge, and issue from a company-domain account. Email invitations let verified recruiters join after they enroll TOTP. A sealed PDF can be downloaded from the company workspace. Its public verification page links to the Merkle inclusion proof.
