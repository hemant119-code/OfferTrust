import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "OfferTrust", template: "%s | OfferTrust" },
  description: "Verify recruitment offers and keep your compensation private.",
};

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <a href="#content" className="skip-link">
          Skip to main content
        </a>
        <header className="topbar">
          <nav className="shell nav" aria-label="Main navigation">
            <Link href="/" className="brand">
              <ShieldCheck aria-hidden size={25} /> OfferTrust
            </Link>
            <div className="flex items-center gap-4">
              <div className="hidden sm:flex gap-4">
                <Link href="/verify" className="underline">
                  Verify
                </Link>
                <Link href="/blacklist" className="underline">
                  Blacklist
                </Link>
                <Link href="/insights" className="underline">
                  Insights
                </Link>
                <Link href="/report" className="underline">
                  Report fraud
                </Link>
              </div>
              <Link href="/login" className="button button-outline">
                Sign in
              </Link>
            </div>
          </nav>
        </header>
        <div id="content" tabIndex={-1}>
          {children}
        </div>
      </body>
    </html>
  );
}
