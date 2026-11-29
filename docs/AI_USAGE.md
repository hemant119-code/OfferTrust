# AI usage

Codex read the hackathon brief, scaffolded the Next.js application, implemented access checks and signed issuance, and ran the build and functional checks. The repository keeps the original brief and this implementation's plan so changes can be compared with the requested flows.

The current app has no AI API dependency. Product-side AI extraction and risk assessment are pending. The plan is to validate provider output with Zod, redact personal details before sending any text, and fall back to local extraction and deterministic rules when provider calls are unavailable.
