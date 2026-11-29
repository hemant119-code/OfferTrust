/** Joins class names and drops empty ones, so components can add classes only when a condition holds. */
export function cn(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}
