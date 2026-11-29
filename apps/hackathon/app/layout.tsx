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
        <header className="topbar">
          <nav className="shell nav" aria-label="Main navigation">
            <Link href="/" className="brand"><ShieldCheck aria-hidden size={25} /> OfferTrust</Link>
            <Link href="/login" className="button button-outline">Sign in</Link>
          </nav>
        </header>
        {children}
      </body>
    </html>
  );
}
