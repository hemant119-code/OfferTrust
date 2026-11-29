import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { ShieldCheck } from "lucide-react";
import { Providers } from "../components/providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "OfferTrust | Recruitment offer verification",
  description: "Check a job offer, verify an OfferSeal, and look up suspected recruitment fraud.",
};

export default async function Layout({children}: {children: React.ReactNode}) {
  await connection();
  return (
    <html lang="en">
      <body>
        <a className="skip" href="#main">Skip to main content</a>
        <header className="header">
          <nav className="nav wrap" aria-label="Main navigation">
            <Link href="/" className="brand"><span className="brand-icon"><ShieldCheck size={22}/></span>OfferTrust</Link>
            <div className="nav-links">
              <Link href="/">Offer checker</Link>
              <Link href="/blacklist">Fraud registry</Link>
              <Link href="/company">For companies</Link>
            </div>
            <Link className="button secondary signin" href="/account">Sign in</Link>
          </nav>
        </header>
        <Providers><main id="main">{children}</main></Providers>
        <footer className="footer"><div className="wrap footer-inner">
          <Link href="/" className="brand"><ShieldCheck size={19}/>OfferTrust</Link>
          <div><Link href="/privacy">Privacy</Link><Link href="/transparency">Transparency</Link><Link href="/report">Report a scam</Link></div>
        </div></footer>
      </body>
    </html>
  );
}
