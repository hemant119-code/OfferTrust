# Efficiency

Measured on 2026-11-29 from `apps/hackathon` with Next.js 15.5 (`npm run build`) and Microsoft Edge on Windows.

## JavaScript sent to the browser

From the `next build` route table. "First Load JS" includes the 103 kB shared by every page.

| Route                                                                    | First Load JS | Why                                               |
| ------------------------------------------------------------------------ | ------------- | ------------------------------------------------- |
| `/login`, `/dashboard`, `/invite/[token]`                                | 103 kB        | Server Components only                            |
| `/candidate`, `/hr`, `/blacklist`, `/verify/[code]` and other read pages | 106 kB        | Server Components plus a few icons                |
| `/`                                                                      | 111 kB        | Contour map and seal scene (no animation library) |
| `/verify`, `/candidate/upload`, `/report`, `/admin`, `/company`          | 142–144 kB    | Particle button on the form                       |

11 of 41 TSX files are client components. Everything else renders on the server.

| Change                                                                   | Before              | After                              |
| ------------------------------------------------------------------------ | ------------------- | ---------------------------------- |
| Particle button imports `motion`                                         | 156 kB on `/verify` | —                                  |
| Switched to `LazyMotion` with `domAnimation` and the slim `m` components | 156 kB              | 144 kB (−12 kB on each form route) |

## Animation cost

| Measure                                          | Result                                                          | Method                                                      |
| ------------------------------------------------ | --------------------------------------------------------------- | ----------------------------------------------------------- |
| Long tasks on the home page while the map drifts | 0 in 3 s                                                        | `PerformanceObserver` for `longtask`                        |
| Frame gap while the map drifts                   | 8.3 ms average over 361 frames                                  | `requestAnimationFrame` sampling on a 120 Hz display        |
| Map repaint rate when only drifting              | at most every 33 ms                                             | `IDLE_FRAME_MS` in `components/kokonut/topo-background.tsx` |
| Map work while scrolled off screen or tab hidden | none                                                            | `IntersectionObserver` and `visibilitychange` stop the loop |
| Map work when paused or with reduced motion      | one frame, then none                                            | The loop is not rescheduled                                 |
| Particle burst                                   | 18 particles on one canvas for 650 ms, then the canvas unmounts | `components/kokonut/particle-button.tsx`                    |
| Loader                                           | CSS transforms only, no JavaScript timers                       | `components/kokonut/loader.tsx`                             |

## Database

| Technique                                                                                                                | Where                                                        |
| ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------ |
| 28 indexes and unique keys, including the lookups behind blacklist matching, queues and rate limits                      | `prisma/schema.prisma`                                       |
| 14 `Promise.all` calls run independent queries in parallel instead of one after another                                  | `app/**`, `lib/**`                                           |
| Narrow `select`s; encrypted PDFs are loaded only by the download route                                                   | `app/**/page.tsx`, `app/api/offers/[code]/document/route.ts` |
| Serializable transactions only where state must stay consistent, with at most 3 attempts on write conflicts              | `lib/transactions.ts`                                        |
| Queues are paginated with open work first                                                                                | `lib/pagination.ts`                                          |
| Shared rate limit is one atomic `INSERT … ON CONFLICT` per request, and is skipped when the local window already refuses | `lib/rate-limit.ts`                                          |
| Expired drafts and rate-limit windows are deleted by a daily cron, so tables do not grow without bound                   | `app/api/cron/purge/route.ts`                                |

## Test speed

The 75 unit tests in 19 files run in about 5 seconds, with coverage, on a laptop.
