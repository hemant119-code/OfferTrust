import { login, loginDemo } from "./actions";
import { demoAccounts } from "@/lib/demo-accounts";
import { roleLabels } from "@/lib/roles";

export const metadata = { title: "Sign in" };

export default async function Login({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; blocked?: string; as?: string }>;
}) {
  const params = await searchParams;
  const focusRole = params.as === "candidate" ? "CANDIDATE" : params.as === "hr" ? "HR" : null;
  const accounts = [...demoAccounts].sort(
    (a, b) => Number(b.role === focusRole) - Number(a.role === focusRole),
  );
  if (!process.env.DATABASE_URL) {
    return (
      <main className="shell section">
        <h1>Sign in is offline</h1>
        <p>Sign-in will be available when the database is connected.</p>
      </main>
    );
  }
  return (
    <main className="shell section">
      <h1>Sign in</h1>
      <p className="intro">Open your OfferTrust workspace.</p>
      {(params.error || params.blocked) && (
        <p role="alert" className="error mb-4">
          Sign-in failed. Check your credentials or try another account.
        </p>
      )}
      <form className="stack narrow card" action={login}>
        <label>
          Email <input name="email" type="email" autoComplete="username" maxLength={254} required />
        </label>
        <label>
          Password{" "}
          <input name="password" type="password" autoComplete="current-password" maxLength={72} required />
        </label>
        <button className="button">Sign in</button>
      </form>
      {process.env.DEMO_MODE === "true" && (
        <section className="demo" aria-labelledby="demo">
          <h2 id="demo">Try a demo account</h2>
          <p className="muted">
            Choose a fictional account to sign in directly. Demo password: <code>Demo@123</code>
          </p>
          <div className="account-grid">
            {accounts.map((account) => (
              <form action={loginDemo} key={account.email}>
                <input type="hidden" name="email" value={account.email} />
                <button className="account card">
                  <strong>{account.name}</strong>
                  <span>{roleLabels[account.role]}</span>
                  <small>{account.email}</small>
                </button>
              </form>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
