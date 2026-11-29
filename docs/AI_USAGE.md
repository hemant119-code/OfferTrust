# AI usage

Codex read the hackathon brief, scaffolded the Next.js application, implemented access checks and signed issuance, and ran the build and functional checks. The repository keeps the original brief and this implementation's plan so changes can be compared with the requested flows.

The app runs PDF text extraction and deterministic risk rules on the server without an AI API key. Rule explanations cover payment language, domain mismatch and lookalikes, recruiter roster checks, compensation, PDF edits, and duplicate templates. An employer review or a signed record determines verification status.

### Claude Haiku 5.5

When a server-side key is configured, Claude provides a short explanation of the rule results. Candidate previews can also receive suggestions for missing annual INR compensation fields or an employer selection. Employer options come from the verified registry and are sent to Claude as numbered options. The candidate checks the resulting selection before submitting.

The original PDF and extracted text stay on OfferTrust. Claude receives rule codes and severities. In an authenticated candidate preview it can also receive bounded, unlabeled-by-person INR amounts with fixed compensation categories and payment periods. Public checks send neither compensation nor employer options. Text that could include names, email addresses, phone numbers, addresses, payment IDs, document references, or user instructions is never copied into the provider payload.

The server uses structured JSON outputs and validates the response with Zod. Any reason code must already exist in the local evidence. A compensation suggestion must match a locally observed amount and period, and it cannot overwrite a field already extracted locally. The model can add at most 20 advisory risk points. Verification and rejection are governed by the signed record or recruiter review. A missing key, refusal, invalid response, provider failure, or 15-second timeout leaves the local result available.

Set `LLM_API_KEY` as a sensitive Vercel Production variable, then redeploy. Locally, put it in the ignored `apps/hackathon/.env`. The default is `LLM_PROVIDER=anthropic` with `LLM_MODEL=claude-haiku-5-5`. Set `LLM_PROVIDER=none` to disable provider calls. [Claude Haiku 5.5 model ID](https://platform.claude.com/docs/en/models/haiku-5-5/migration-guide) · [Claude structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs)
