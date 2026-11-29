import type { Role } from "@prisma/client";
import { signOut } from "@/auth";
import { roleLabels } from "@/lib/roles";

export function Workspace({ user, title, children }: {
  user: { name: string; role: Role };
  title: string;
  children: React.ReactNode;
}) {
  return (
    <main className="shell section workspace">
      <aside className="sidebar">
        <div className="stack">
          <span className="role">{roleLabels[user.role]}</span>
          <strong>{user.name}</strong>
        </div>
        <form action={async () => {
          "use server";
          await signOut({ redirectTo: "/" });
        }}>
          <button className="button button-outline">Sign out</button>
        </form>
      </aside>
      <div className="stack">
        <h1>{title}</h1>
        {children}
      </div>
    </main>
  );
}
