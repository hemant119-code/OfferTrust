import type { OfferStatus } from "@prisma/client";
import { BarList } from "@/components/charts";
import { Stat } from "@/components/count-up";
import { Workspace } from "@/components/workspace";
import { requireUser } from "@/lib/access";
import { db } from "@/lib/db";
import { formatLakh, median, minContributors } from "@/lib/insights";

const statusLabels: Record<OfferStatus, string> = {
  OFFERED: "Offered",
  ACCEPTED: "Accepted",
  JOINED: "Joined",
  DECLINED: "Declined",
  WITHDRAWN: "Withdrawn",
};
const progress: OfferStatus[] = ["JOINED", "ACCEPTED", "OFFERED", "DECLINED", "WITHDRAWN"];
const placedStatuses = new Set<OfferStatus>(["ACCEPTED", "JOINED"]);

export default async function Coordinator() {
  const user = await requireUser("COORDINATOR");
  if (!user.institutionId) {
    return (
      <Workspace user={user} title="Placement workspace">
        <p className="card">No institution is assigned to this account.</p>
      </Workspace>
    );
  }
  const [institution, registered, sharing] = await Promise.all([
    db.institution.findUnique({ where: { id: user.institutionId }, select: { name: true, city: true } }),
    // Students who do not share are only counted, never loaded.
    db.user.count({ where: { institutionId: user.institutionId, role: "CANDIDATE" } }),
    db.user.findMany({
      where: {
        institutionId: user.institutionId,
        role: "CANDIDATE",
        candidate: { shareWithPlacementCell: true },
      },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        candidate: { select: { candidateCode: true } },
        // Coordinators see what the student shared: verified offers and their status, never the letter or pay per person.
        // Only offers this page shows are loaded: trusted ones, and ones needing attention.
        receivedOffers: {
          where: {
            OR: [
              { verificationStatus: "VERIFIED", company: { status: "VERIFIED" } },
              { verificationStatus: "REJECTED" },
              { fraudScore: { gte: 60 } },
              { company: { status: "BLACKLISTED" } },
            ],
          },
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            role: true,
            offerStatus: true,
            verificationStatus: true,
            ctc: true,
            source: true,
            fraudScore: true,
            createdAt: true,
            company: { select: { brandName: true, status: true } },
          },
        },
      },
    }),
  ]);
  // Grouped once per student; later lookups read this map instead of rescanning every offer.
  const verifiedByStudent = new Map(
    sharing.map((student) => [
      student.id,
      student.receivedOffers
        .filter(
          ({ verificationStatus, company }) =>
            verificationStatus === "VERIFIED" && company.status === "VERIFIED",
        )
        .map((offer) => ({ ...offer, student })),
    ]),
  );
  const verified = [...verifiedByStudent.values()].flat();
  const flagged = sharing.flatMap((student) =>
    student.receivedOffers
      .filter(
        ({ verificationStatus, fraudScore, company }) =>
          verificationStatus === "REJECTED" || (fraudScore ?? 0) >= 60 || company.status === "BLACKLISTED",
      )
      .map((offer) => ({ ...offer, student })),
  );

  const best = (offers: typeof verified) =>
    progress.find((status) => offers.some(({ offerStatus }) => offerStatus === status));
  const placedOffer = (studentId: string) =>
    verifiedByStudent.get(studentId)?.find((offer) => placedStatuses.has(offer.offerStatus));
  const placedStudents = sharing.filter((student) => placedOffer(student.id));
  const withOffer = new Set(verified.map(({ student }) => student.id));
  // One accepted offer per placed student, published only above the same threshold as public insights.
  const placedPay = placedStudents.map((student) => placedOffer(student.id)!.ctc);
  const companyCounts = new Map<string, number>();
  for (const { company } of verified)
    companyCounts.set(company.brandName, (companyCounts.get(company.brandName) ?? 0) + 1);

  return (
    <Workspace user={user} title="Placement workspace">
      <p className="intro !my-0">
        {institution?.name} · {institution?.city}. Figures include only the {sharing.length} of {registered}{" "}
        registered students who share their offers with the placement cell.
      </p>
      <section className="stat-grid" aria-label="Placement summary">
        <Stat
          value={sharing.length}
          label="Students sharing"
          note={`${registered - sharing.length} not sharing`}
        />
        <Stat value={withOffer.size} label="With a verified offer" />
        <Stat
          value={placedStudents.length}
          label="Placed"
          note={
            sharing.length
              ? `${Math.round((placedStudents.length / sharing.length) * 100)}% of sharing students`
              : undefined
          }
        />
        <Stat
          value={placedPay.length >= minContributors ? formatLakh(median(placedPay)) : "–"}
          label="Median accepted CTC"
          note={
            placedPay.length >= minContributors
              ? `${placedPay.length} placed students`
              : `Shown from ${minContributors} placed students`
          }
        />
      </section>

      <div className="step-grid !mt-0">
        <section className="card stack">
          <h2 className="card-title">Verified offers by status</h2>
          <BarList
            label="Verified offers by status"
            rows={progress.map((status) => ({
              label: statusLabels[status],
              value: verified.filter(({ offerStatus }) => offerStatus === status).length,
            }))}
          />
        </section>
        <section className="card stack">
          <h2 className="card-title">Verified offers by employer</h2>
          <BarList
            label="Verified offers by employer"
            rows={[...companyCounts]
              .map(([label, value]) => ({ label, value }))
              .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label))}
          />
        </section>
      </div>

      {flagged.length > 0 && (
        <section className="card stack" aria-labelledby="flagged">
          <h2 id="flagged" className="card-title">
            Letters needing attention
          </h2>
          <p>
            These letters were rejected by the employer, scored high risk, or came from a blacklisted company.
            Check in with the student before they act on them.
          </p>
          <ul className="data-list">
            {flagged.map((offer) => (
              <li key={offer.id}>
                <strong>
                  {offer.student.name} · {offer.company.brandName}
                </strong>
                <p>
                  {offer.role} ·{" "}
                  {offer.verificationStatus === "REJECTED"
                    ? "Employer says not issued by them"
                    : offer.company.status === "BLACKLISTED"
                      ? "Company is blacklisted"
                      : `Risk score ${offer.fraudScore}`}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card stack">
        <h2 className="card-title">Students</h2>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Student</th>
                <th scope="col">Code</th>
                <th scope="col">Verified offers</th>
                <th scope="col">Furthest step</th>
                <th scope="col">Employers</th>
              </tr>
            </thead>
            <tbody>
              {sharing.map((student) => {
                const offers = verifiedByStudent.get(student.id) ?? [];
                const step = best(offers);
                return (
                  <tr key={student.id}>
                    <td>{student.name}</td>
                    <td>{student.candidate?.candidateCode}</td>
                    <td>{offers.length}</td>
                    <td>{step ? statusLabels[step] : <span className="muted">No verified offer</span>}</td>
                    <td>{[...new Set(offers.map(({ company }) => company.brandName))].join(", ") || "–"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </Workspace>
  );
}
