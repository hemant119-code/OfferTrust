import { Workspace } from "@/components/workspace";
import { requireUser } from "@/lib/access";
import { db } from "@/lib/db";

export default async function Coordinator() {
  const user = await requireUser("COORDINATOR");
  const institution = user.institutionId && await db.institution.findUnique({
    where: { id: user.institutionId },
    select: { name: true, city: true, _count: { select: { users: { where: { role: "CANDIDATE" } } } } },
  });
  return (
    <Workspace user={user} title="Placement workspace">
      <section className="card"><h2>{institution ? institution.name : "Institution"}</h2>
        <p className="mt-3">{institution ? `${institution.city} · ${institution._count.users} candidates registered` : "No institution assigned."}</p>
      </section>
    </Workspace>
  );
}
