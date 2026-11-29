import { BadgeAlert, ShieldCheck } from "lucide-react";
import type { Signal } from "@/lib/fraud-rules";

export function RiskSummary({
  signals,
  score,
  highRisk,
}: {
  signals: Signal[];
  score: number;
  highRisk: boolean;
}) {
  const ai = signals.find((signal) => signal.code === "AI_ASSESSMENT");
  const rules = signals.filter((signal) => signal.code !== "AI_ASSESSMENT");
  return (
    <section className="stack" aria-label="Document risk">
      <div className="actions">
        {highRisk ? <BadgeAlert aria-hidden /> : <ShieldCheck aria-hidden />}
        <strong>
          {highRisk ? "High risk" : "Document checks"} · {score}/100
        </strong>
      </div>
      <meter
        min={0}
        max={100}
        low={30}
        high={60}
        optimum={0}
        value={score}
        aria-label="Risk score"
        className="w-full"
      />
      {rules.length ? (
        <ul className="data-list">
          {rules.map((signal) => (
            <li key={signal.code}>
              <strong>
                {signal.severity} · {signal.code.replaceAll("_", " ")}
              </strong>
              <p>{signal.message}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p>No rule-based risk signals were found in the extracted text.</p>
      )}
      {ai && (
        <div className="stack border-t pt-3">
          <h3 className="font-semibold">AI-assisted summary</h3>
          <p>{ai.message}</p>
          <small className="muted">For human review{ai.points ? ` · +${ai.points} risk points` : ""}</small>
        </div>
      )}
      {highRisk && (
        <div className="stack border-t pt-3">
          <h3 className="font-semibold">{ai ? "What to do next" : "Rule-based summary"}</h3>
          <p>
            Confirm directly with the employer using its official contact information before you share
            information or send money.
          </p>
        </div>
      )}
    </section>
  );
}
