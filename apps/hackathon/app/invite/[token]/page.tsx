import { sha256 } from "@/lib/crypto";
import { db } from "@/lib/db";
import { claimInvitation } from "./actions";

export default async function Invitation({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { token } = await params;
  const { error } = await searchParams;
  const invite =
    /^[A-Za-z0-9_-]{43}$/.test(token) &&
    (await db.recruiterInvite.findFirst({
      where: {
        tokenHash: sha256(Buffer.from(token)),
        claimedAt: null,
        expiresAt: { gt: new Date() },
        company: { status: "VERIFIED" },
      },
      select: { email: true, company: { select: { brandName: true } } },
    }));
  return (
    <main className="shell section">
      <h1>Recruiter invitation</h1>
      {invite ? (
        <>
          <p className="intro">
            Join {invite.company.brandName} as {invite.email}.
          </p>
          <form className="stack narrow card" action={claimInvitation.bind(null, token)}>
            {error && (
              <p role="alert" className="error">
                The invitation couldn’t be claimed. Check your password and try again.
              </p>
            )}
            <label>
              Your name <input name="name" autoComplete="name" minLength={2} maxLength={100} required />
            </label>
            <label>
              Password{" "}
              <input
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={10}
                maxLength={72}
                required
              />
            </label>
            <button className="button">Create recruiter account</button>
          </form>
        </>
      ) : (
        <p className="intro">This invitation is invalid, expired, or already used.</p>
      )}
    </main>
  );
}
