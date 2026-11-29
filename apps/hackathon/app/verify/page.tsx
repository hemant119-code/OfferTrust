import { redirect } from "next/navigation";
import { offerCodePattern } from "@/lib/crypto";

export const metadata = { title: "Verify an offer" };

export default async function Verify({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <main className="shell section">
      <h1>Verify an offer</h1>
      <p className="intro">Enter the OfferTrust ID printed on the letter to check the issuer and offer status.</p>
      <form className="card narrow stack" action={async (form) => {
        "use server";
        const code = String(form.get("code") ?? "").trim().toUpperCase();
        redirect(offerCodePattern.test(code) ? `/verify/${code}` : "/verify?error=1");
      }}>
        {error && <p role="alert" className="error">Enter a valid OfferTrust ID.</p>}
        <label>OfferTrust ID <input name="code" placeholder="OT-2026-AAAAAA" maxLength={14} required /></label>
        <button className="button">Check offer</button>
      </form>
    </main>
  );
}
