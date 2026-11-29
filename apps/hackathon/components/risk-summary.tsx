import { BadgeAlert, ShieldCheck } from "lucide-react";
import type { Signal } from "@/lib/fraud-rules";

export function RiskSummary({ signals, score, highRisk }: { signals: Signal[]; score: number; highRisk: boolean }) {
  return (
    <section className="stack" aria-label="Document risk">
      <div className="actions">
        {highRisk ? <BadgeAlert aria-hidden /> : <ShieldCheck aria-hidden />}
        <strong>{highRisk ? "High risk" : "Document checks"} · {score}/100</strong>
      </div>
      <meter min={0} max={100} low={30} high={60} optimum={0} value={score} aria-label="Risk score" className="w-full" />
      {signals.length ? <ul className="data-list">{signals.map((signal) => (
        <li key={signal.code}>
          <strong>{signal.severity} · {signal.code.replaceAll("_", " ")}</strong>
          <p>{signal.message}</p>
        </li>
      ))}</ul> : <p>No risk signals were found in the extracted text.</p>}
      {highRisk && <p>Confirm directly with the employer using its official contact information before you share information or send money.</p>}
    </section>
  );
}
