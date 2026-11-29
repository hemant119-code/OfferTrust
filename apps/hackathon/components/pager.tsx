import Link from "next/link";

/**
 * Previous/next links for a paginated queue. `href` builds the URL for a page number, so each queue can keep
 * its own search param (for example ?cases=2&appeals=1).
 */
export function Pager({
  page,
  pages,
  href,
  label,
}: {
  page: number;
  pages: number;
  href: (page: number) => string;
  label: string;
}) {
  if (pages <= 1) return null;
  return (
    <nav className="actions" aria-label={label}>
      {page > 1 && (
        <Link className="underline" href={href(page - 1)}>
          Previous page
        </Link>
      )}
      <span aria-current="page">
        Page {page} of {pages}
      </span>
      {page < pages && (
        <Link className="underline" href={href(page + 1)}>
          Next page
        </Link>
      )}
    </nav>
  );
}
