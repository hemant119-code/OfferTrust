# AI usage

Codex read the hackathon brief, scaffolded the Next.js application, implemented access checks and signed issuance, and ran the build and functional checks. The repository keeps the original brief and this implementation's plan so changes can be compared with the requested flows.

The app runs PDF text extraction and deterministic risk rules on the server without an AI API key. Rule explanations cover payment language, domain mismatch and lookalikes, recruiter roster checks, compensation, PDF edits, and duplicate templates. An employer review or a signed record determines verification status.

External AI extraction and risk assessment remain pending. The plan is to validate provider output with Zod and redact personal details before sending any text. The local checks will remain available during provider failures.
