# Kokonut UI components

`loader.tsx`, `particle-button.tsx` and `topo-background.tsx` are adapted from [Kokonut UI](https://github.com/kokonut-labs/kokonutui) by @dorianbaffier, released under the MIT License.

Changes for OfferTrust:

- Colors come from the app's CSS variables instead of Tailwind zinc and dark-mode classes.
- The particle button uses the app's `.button` styles instead of shadcn's `buttonVariants`, and blocks a second form submit while pending.
- The topo background takes a `paused` prop that freezes the drift without redrawing a new map, and keeps elevation labels clear of elements marked `data-topo-avoid`.
