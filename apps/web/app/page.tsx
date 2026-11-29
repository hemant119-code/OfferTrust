import Link from "next/link";
import { BadgeCheck, Building2, Fingerprint, Flag, LockKeyhole, ScanLine } from "lucide-react";
import { Checker } from "../components/checker";

export default function Home() {
  return <>
    <section className="hero">
      <div className="wrap">
        <div className="hero-content">
          <div className="intro">
            <span className="eyebrow"><ScanLine size={15}/> Recruitment offer verification</span>
            <h1>Is this job offer real?</h1>
            <p className="lede">Check an offer letter for a verified seal and signs of recruitment fraud.</p>
          </div>
          <Checker/>
        </div>
        <div className="shortcuts">
          <Link className="tile" href="/company"><span className="tile-icon"><Building2 size={20}/></span><span><strong>For companies</strong><small>Issue tamper-evident offers</small></span></Link>
          <Link className="tile" href="/report"><span className="tile-icon"><Flag size={20}/></span><span><strong>Report a scam</strong><small>Share evidence of recruitment fraud</small></span></Link>
        </div>
      </div>
    </section>
    <section className="wrap why">
      <h2>What the checker looks for</h2>
      <div className="why-row">
        <article><BadgeCheck size={20}/><h3>Valid issuer signature</h3><p className="muted small">Verify an OfferSeal against the company’s published key.</p></article>
        <article><Fingerprint size={20}/><h3>Document and contact signals</h3><p className="muted small">Look for fee demands, altered files and impersonation.</p></article>
        <article><LockKeyhole size={20}/><h3>Private by default</h3><p className="muted small">Anonymous uploads are deleted after analysis.</p></article>
      </div>
    </section>
  </>;
}
