import { ArrowRight, FileCheck2, Fingerprint, LockKeyhole } from "lucide-react";
import Link from "next/link";
import { HomeHero } from "@/components/home-hero";

export default function Home() {
  return (
    <main>
      <HomeHero
        intro={
          <>
            <h1>
              Every offer,
              <br /> verifiable.
            </h1>
            <p className="intro">
              Check who issued a recruitment offer and keep control of who sees your compensation.
            </p>
            <div className="actions">
              <Link href="/verify" className="button">
                Verify an offer <ArrowRight size={17} aria-hidden />
              </Link>
              <Link href="/login?as=candidate" className="button button-outline">
                I’m a candidate
              </Link>
              <Link href="/login?as=hr" className="button button-outline">
                I’m hiring
              </Link>
            </div>
            <p className="muted mt-4">
              Asked to pay a fee for a job?{" "}
              <Link href="/report" className="underline">
                Report it
              </Link>{" "}
              or check the{" "}
              <Link href="/blacklist" className="underline">
                public blacklist
              </Link>
              . See{" "}
              <Link href="/insights" className="underline">
                platform insights
              </Link>
              .
            </p>
          </>
        }
        preview={
          <>
            <h2>Know who issued your offer.</h2>
            <p>Check an OfferTrust ID against the issuer’s signed record before you rely on the letter.</p>
          </>
        }
      />
      <section className="shell steps" aria-labelledby="how">
        <h2 id="how">How it works</h2>
        <div className="step-grid">
          <article className="card">
            <Fingerprint aria-hidden />
            <h3>Confirm the employer</h3>
            <p>Company verification connects recruiters to their organization.</p>
          </article>
          <article className="card">
            <FileCheck2 aria-hidden />
            <h3>Check the offer</h3>
            <p>Look up the OfferTrust ID to check the issuer and offer status.</p>
          </article>
          <article className="card">
            <LockKeyhole aria-hidden />
            <h3>Keep salary private</h3>
            <p>Public verification keeps compensation out of the result.</p>
          </article>
        </div>
      </section>
    </main>
  );
}
