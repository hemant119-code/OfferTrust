import Link from "next/link";
import { Workspace } from "@/components/workspace";
import { requireUser } from "@/lib/access";
import { db } from "@/lib/db";
import { UploadForm } from "./upload-form";

export default async function UploadOffer() {
  const user = await requireUser("CANDIDATE");
  const companies = await db.company.findMany({
    select: { id: true, brandName: true, status: true },
    orderBy: { brandName: "asc" },
  });
  return (
    <Workspace user={user} title="Upload an offer">
      <Link href="/candidate" className="underline">
        Back to My offers
      </Link>
      <UploadForm companies={companies} />
    </Workspace>
  );
}
