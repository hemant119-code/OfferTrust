import { auth } from "@/auth";
import { db } from "@/lib/db";
import { ReportForm } from "./report-form";

export const metadata = { title: "Report recruitment fraud" };

const types = new Set(["COMPANY", "RECRUITER", "CANDIDATE", "DOMAIN", "EMAIL", "PHONE", "UPI", "DOCUMENT"]);

export default async function Report({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; ref?: string; offer?: string }>;
}) {
  if (!process.env.DATABASE_URL) {
    return (
      <main className="shell section">
        <h1>Reporting is offline</h1>
        <p>Reports will be available when the database is connected.</p>
      </main>
    );
  }
  const [params, session, companies] = await Promise.all([
    searchParams,
    auth(),
    db.company.findMany({ select: { id: true, brandName: true }, orderBy: { brandName: "asc" } }),
  ]);
  const subjectType =
    params.type && types.has(params.type) ? params.type : params.offer ? "DOCUMENT" : "DOMAIN";
  return (
    <main className="shell section stack">
      <h1>Report recruitment fraud</h1>
      <p className="intro">
        Report fee demands, fake recruiters, impersonated employers and forged letters. Reports about the same
        identifier are grouped into one case. The reported party can reply before any decision. A blacklist
        needs two platform admins to agree.
      </p>
      <ReportForm
        companies={companies}
        signedIn={Boolean(session?.user.id)}
        defaults={{
          subjectType,
          identifier: params.ref?.slice(0, 254) ?? "",
          offerCode: params.offer?.slice(0, 20) ?? "",
        }}
      />
    </main>
  );
}
