import { z } from "zod";
import { db } from "@/lib/db";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.cuid().safeParse(id).success) return new Response(null, { status: 404 });
  const company = await db.company.findUnique({
    where: { id },
    select: { publicKey: true, status: true },
  });
  if (!company?.publicKey) return new Response(null, { status: 404 });
  return Response.json({ algorithm: "Ed25519", ...company });
}
