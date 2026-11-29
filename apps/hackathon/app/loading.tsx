import Loader from "@/components/kokonut/loader";

/** Shown by Next.js while a route's server components load, for example a workspace's database queries. */
export default function Loading() {
  return (
    <main className="shell route-loading">
      <Loader title="Loading…" subtitle="Fetching the latest records" />
    </main>
  );
}
