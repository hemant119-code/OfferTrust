import { redirect } from "next/navigation";
import { offerCodePattern } from "@/lib/crypto";
import { PdfCheck } from "./pdf-check";

export const metadata = { title: "Verify an offer" };

export default async function Verify({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <main className="shell section">
      <h1>Verify an offer</h1>
      <p className="intro">
        Enter the OfferTrust ID printed on the letter to check the issuer and offer status.
      </p>
      <div className="step-grid">
        <form
          className="card stack content-start"
          action={async (form) => {
            "use server";
            const code = String(form.get("code") ?? "")
              .trim()
              .toUpperCase();
            redirect(offerCodePattern.test(code) ? `/verify/${code}` : "/verify?error=1");
          }}
        >
          {error && (
            <p role="alert" className="error">
              Enter a valid OfferTrust ID.
            </p>
          )}
          <label>
            OfferTrust ID <input name="code" placeholder="OT-2026-AAAAAA" maxLength={14} required />
          </label>
          <button className="button">Check offer</button>
        </form>
        {process.env.DATABASE_URL && <PdfCheck />}
      </div>
      {process.env.DEMO_MODE === "true" && (
        <section className="mt-5 stack">
          <h2>Demo PDFs</h2>
          <div className="actions">
            <a className="underline" href="/samples/edited-acme.pdf" download>
              Edited Acme offer
            </a>
            <a className="underline" href="/samples/fee-demand-acme.pdf" download>
              Acme fee-demand letter
            </a>
            <a className="underline" href="/samples/fee-demand-globex.pdf" download>
              Globex template copy
            </a>
            <a className="underline" href="/samples/unconfirmed-initech.pdf" download>
              Initech letter for review
            </a>
          </div>
        </section>
      )}
    </main>
  );
}
