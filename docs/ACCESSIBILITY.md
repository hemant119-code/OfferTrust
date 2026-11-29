# Accessibility

OfferTrust targets WCAG 2.2 level AA. Everything below refers to `apps/hackathon`.

## Color contrast

Ratios are computed with the WCAG 2.x relative-luminance formula from the values in `app/globals.css`. AA needs 4.5:1 for body text, 3:1 for large text and focus indicators.

| Foreground       | Background           | Ratio   | Used for                           |
| ---------------- | -------------------- | ------- | ---------------------------------- |
| Ink `#14171c`    | Paper `#f3f0e9`      | 15.78:1 | Body text and headings             |
| Muted `#565a62`  | Paper `#f3f0e9`      | 6.08:1  | Secondary text                     |
| Muted `#565a62`  | Surface `#fffdf8`    | 6.81:1  | Secondary text in cards            |
| White            | Brand `#1d3557`      | 12.36:1 | Primary buttons, hero card         |
| Brand `#1d3557`  | Paper `#f3f0e9`      | 10.86:1 | Outline buttons, links, figures    |
| `#d3dcea`        | Brand `#1d3557`      | 8.94:1  | Body text on the hero card         |
| Brand `#1d3557`  | Brand soft `#e4e9f1` | 10.14:1 | Role badges, hovered accounts      |
| Danger `#9b2c1c` | Surface `#fffdf8`    | 7.46:1  | Error messages                     |
| White            | Danger `#9b2c1c`     | 7.58:1  | Error state of the particle button |
| Accent `#b8471f` | Paper `#f3f0e9`      | 4.66:1  | 3 px focus outline (needs 3:1)     |

Status is never shown by color alone: risk levels, offer states and button states always carry text, and the particle button pairs its color change with an icon and a new label.

## WCAG 2.2 criteria and where they are met

| Criterion                                         | How                                                                                                                                                                                                                                                              | Code                                                                 |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| 1.1.1 Non-text content                            | Decorative icons, the contour map canvas and the loader rings are `aria-hidden`. The seal animation has `role="img"` and a text label                                                                                                                            | `components/seal-animation.tsx`, `components/kokonut/*`              |
| 1.3.1 Info and relationships                      | Landmarks (`header`, `nav`, `main`), one `h1` per page, every input wrapped in its `label`, tables with header cells                                                                                                                                             | `app/layout.tsx`, `app/**/page.tsx`                                  |
| 1.4.3 Contrast (minimum)                          | See the table above                                                                                                                                                                                                                                              | `app/globals.css`                                                    |
| 1.4.10 Reflow                                     | Grids collapse to one column at 650 px; screenshots checked at 390 px wide                                                                                                                                                                                       | `app/globals.css`                                                    |
| 2.1.1 Keyboard                                    | Every action is a native `button`, `a` or form control. The contour map ignores clicks on links and buttons, so it never captures them                                                                                                                           | `components/kokonut/topo-background.tsx`                             |
| 2.2.2 Pause, stop, hide                           | The contour map and the seal scene loop for more than five seconds, so one button pauses both. Pausing freezes the map in place rather than redrawing it                                                                                                         | `components/home-hero.tsx`                                           |
| 2.3.3 Animation from interactions                 | Under `prefers-reduced-motion`, CSS animations stop, the map draws one still frame and ignores the cursor, and the particle button skips its burst and shake                                                                                                     | `app/globals.css`, `components/kokonut/*`                            |
| 2.4.1 Bypass blocks                               | Skip link to `#content` as the first focusable element                                                                                                                                                                                                           | `app/layout.tsx`                                                     |
| 2.4.3 Focus order                                 | After a PDF is analyzed, focus moves to the review heading, so keyboard users continue from the new form                                                                                                                                                         | `app/candidate/upload/upload-form.tsx`                               |
| 2.4.7 / 2.4.11 Focus visible, not obscured        | 3 px rust outline with 2 px offset on every `:focus-visible` element; no sticky headers can cover it                                                                                                                                                             | `app/globals.css`                                                    |
| 2.5.8 Target size (minimum)                       | Buttons are at least 43 px tall; inputs 42 px                                                                                                                                                                                                                    | `app/globals.css`                                                    |
| 3.3.1 / 3.3.3 Error identification and suggestion | Server errors render in `role="alert"` paragraphs with a plain fix, for example the file size limit                                                                                                                                                              | `app/**/actions.ts`, form components                                 |
| 4.1.2 Name, role, value                           | The pause toggle uses `aria-pressed`. The particle button sets `aria-busy` and `aria-disabled` while pending instead of `disabled`, so it keeps focus                                                                                                            | `components/home-hero.tsx`, `components/kokonut/particle-button.tsx` |
| 4.1.3 Status messages                             | The particle button announces "Checking PDF", "Checked" or "Try again" through a polite live region outside the button, so its name is not read twice. The loader's `<output>` is a live region. Invitation results use an always-present `role="status"` region | `components/kokonut/*`, `app/company/invite-form.tsx`                |

## Keyboard walkthrough

1. Press Tab on any page. The skip link appears; Enter jumps to the main content.
2. On the home page, Tab reaches the three hero actions, the footer links, then "Pause animation". Enter or Space toggles it and the button reads "Play animation" with `aria-pressed="true"`.
3. On `/verify`, Tab to the PDF field, choose a file, then Enter on "Check PDF". The button shows a spinner and stays focused; a second Enter while pending does nothing. The result appears below with a link to the signed record.
4. On `/candidate/upload`, after "Analyze letter" finishes, focus lands on "Review extracted details".

## Automated checks

- `e2e/smoke.spec.ts` presses Enter on the pause toggle and asserts both `aria-pressed` and the paused CSS animation state.
- `e2e/smoke.spec.ts` asserts that focus lands on the review heading after an upload.
- ESLint runs `eslint-config-next`, which includes `jsx-a11y` rules, with zero warnings allowed.
