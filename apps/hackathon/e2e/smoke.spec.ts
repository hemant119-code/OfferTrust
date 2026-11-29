import { expect, test, type Browser, type Page } from "@playwright/test";
import { demoPdf, demoSamples } from "../lib/demo-samples";

/**
 * Critical-path smoke against seeded demo data: a recruiter issues a signed offer, the public verifies it
 * (by ID and by uploading the PDF), a recruiter at another company is denied the PDF until the candidate
 * grants consent and denied again after revocation, and the issuance appears in the offer's audit timeline.
 */
const password = "Demo@123";
const issuer = "priya.hr@acme.test";
const outsider = "hr@globex.test";
const candidate = "ravi@student.test";

async function signIn(browser: Browser, email: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  return page;
}

const isoDate = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/** Status code of a PDF download as the signed-in user of `page`. */
async function documentStatus(page: Page, code: string) {
  return (await page.request.get(`/api/offers/${code}/document`)).status();
}

test("issue, verify, consent, revoke and audit a signed offer", async ({ browser }) => {
  // Unique per run, so reruns against the same database never match an older offer or grant.
  const run = Date.now().toString(36);
  const role = `Smoke Test Engineer ${run}`;
  const purpose = `Smoke test background check ${run}`;
  // 1. Issue a signed offer with a Devanagari name.
  const hr = await signIn(browser, issuer);
  await hr.goto("/hr");
  await hr.getByLabel("Candidate name").fill("रवि शाह");
  await hr.getByLabel("Candidate email").fill(candidate);
  await hr.getByLabel("Role", { exact: true }).fill(role);
  await hr.getByLabel("Location").fill("Pune");
  await hr.getByLabel("Annual CTC (INR)").fill("1200000");
  await hr.getByLabel("Fixed (INR)").fill("1200000");
  await hr.getByLabel("Offer expiry").fill(isoDate(20));
  await hr.getByLabel("Joining date").fill(isoDate(60));
  await hr.getByRole("button", { name: "Issue offer" }).click();
  await hr.waitForURL(/[?&](issued|error)=/);
  expect(hr.url(), "issuance redirected with an error").toMatch(/issued=OT-2026-/);
  const code = new URL(hr.url()).searchParams.get("issued")!;
  const download = await hr.request.get(`/api/offers/${code}/document`);
  expect(download.status()).toBe(200);
  expect(download.headers()["cache-control"]).toContain("no-store");
  const pdf = await download.body();

  // 2. Anyone can verify it by ID and by uploading the exact PDF.
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(`/verify/${code}`);
  await expect(visitor.getByText("Verified", { exact: true })).toBeVisible();
  await visitor.goto("/verify");
  await visitor.getByLabel("Offer letter PDF").setInputFiles({
    name: `${code}.pdf`,
    mimeType: "application/pdf",
    buffer: pdf,
  });
  await visitor.getByRole("button", { name: "Check PDF" }).click();
  await expect(visitor.getByRole("link", { name: `View verified record ${code}` })).toBeVisible();

  // 3. A recruiter at another company cannot download it without consent.
  const other = await signIn(browser, outsider);
  expect(await documentStatus(other, code)).toBe(404);

  // 4. The candidate grants that company full access to this offer; the download now works.
  const ravi = await signIn(browser, candidate);
  await ravi.goto("/candidate/privacy");
  await ravi.getByText("Grant access to a company").click();
  const grant = ravi.locator("form", { has: ravi.getByRole("button", { name: "Grant access" }) });
  await grant.getByLabel("Company").selectOption({ label: "Globex Systems" });
  await grant.getByLabel("Scope").selectOption("FULL");
  await grant.getByLabel("Purpose").fill(purpose);
  await grant.getByRole("checkbox", { name: new RegExp(role) }).check();
  await grant.getByRole("button", { name: "Grant access" }).click();
  await expect(ravi.getByText("Privacy choices saved.")).toBeVisible();
  expect(await documentStatus(other, code)).toBe(200);

  // 5. Revoking ends access immediately.
  const card = ravi.locator("li", { hasText: purpose });
  await card.getByRole("button", { name: "Revoke access" }).click();
  // The "saved" notice is still on screen from the grant, so wait for the grant to leave the active list.
  await expect(card).toHaveCount(0);
  await expect(ravi.getByText("Privacy choices saved.")).toBeVisible();
  expect(await documentStatus(other, code)).toBe(404);

  // 6. The candidate sees the disclosure and the issuance in the audit trail.
  await ravi.goto("/candidate/privacy");
  const viewed = ravi.locator("section", { has: ravi.getByRole("heading", { name: "Who viewed my data" }) });
  await expect(
    viewed.locator("li", { hasText: "Globex Systems" }).filter({ hasText: "PDF access" }).first(),
  ).toBeVisible();
  await ravi.goto(`/candidate/${code}`);
  await expect(ravi.getByText("Signed offer issued")).toBeVisible();
});

test("moves focus to the review form after a PDF is analyzed", async ({ browser }) => {
  const page = await signIn(browser, "ananya@student.test");
  await page.goto("/candidate/upload");
  const bytes = await demoPdf(demoSamples["unconfirmed-initech.pdf"].concat(`Reference ${Date.now()}`));
  await page.getByLabel("Offer letter PDF").setInputFiles({
    name: "letter.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(bytes),
  });
  await page.getByRole("button", { name: "Analyze letter" }).click();
  await expect(page.getByRole("heading", { name: "Review extracted details" })).toBeFocused();
});

test("lets visitors pause the homepage animation from the keyboard", async ({ page }) => {
  await page.goto("/");
  const toggle = page.getByRole("button", { name: "Pause animation" });
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Play animation" })).toHaveAttribute("aria-pressed", "true");
  const state = await page
    .locator(".seal-scene .seal")
    .evaluate((node) => getComputedStyle(node).animationPlayState);
  expect(state).toBe("paused");
});
