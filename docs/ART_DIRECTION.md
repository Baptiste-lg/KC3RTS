# KC3RTS art direction — settlement field desk

## Creative brief

A small frontier settlement, seen at the scale of its workers and surrounding
woodland. Earth, timber and ink frame the living map. Commands should feel like
a field desk: practical, compact and specific to the selected worker or building.
The player's warm parchment marks and the enemy's brick-red flag must also differ
in shape and label. Existing procedural art remains original project artwork.

Two HUD directions were considered against our own
[desktop opening](screenshots/opening-seed-12345-1366x768.png) and
[narrow opening](screenshots/opening-seed-12345-390x844.png):

- A vertical timber ledger groups economy and orders in a sidebar. It leaves
  too little horizontal map space on narrow screens.
- A field desk puts economy in a thin top strip, orders along the lower edge,
  and navigation in a small separate map. This is the chosen direction: the
  center remains available for selecting villagers and issuing orders.

The September and December 29 isometric captures are retained as the comparison
baseline. The [December 30 overhead pass](LIVING_WORLD_2026-12-30.md) now uses
a north-up orthographic map, seed-dependent coasts and terrain regions, smaller
buildings/resources and four-direction workers. Its clickable targets and
manual/autonomous work loops are checked in both playable modes. Navigation
around static obstacles and crowded-midgame human review remain open.

## Shared visual rules

CSS tokens in `web/src/style.css` are the UI source of truth: ink surfaces,
muted earth borders, parchment text, wheat action accents, moss resources,
slate stone and brick danger. Use square edges, a one-pixel inner rule and
short hard shadows. Do not blur the map through panels. Resource icons use
original simple silhouettes; labels always identify their meaning.

Use the system sans-serif for instructions and the system monospace for
counts, timers and keycaps. Body text must remain readable; small capitals
are only labels. Use 4/8/12/16 spacing, controls at least 32 CSS pixels high,
visible keyboard focus, and no movement on button hover. Respect reduced motion.

The top strip owns resources and time. The command desk owns selection,
health/construction progress, contextual actions and rejection explanations.
The map owns camera navigation. On narrow screens the minimap moves below
the top strip and commands occupy the bottom; panels must never overlap.
Help, pause, outcome and recovery use the same surfaces. Solo pause freezes
simulation and rejects commands; a server game continues behind its menu.
Do not imply multiplayer, an active enemy army, sound or KC3 authority that
the current playable prototype does not have.

## Research behind the choices

The repository's “papers” are the source notes in PLAN.md §B; no separate
academic-paper collection was present. References were checked on 2026-12-29:

- [WorldBox official reference](https://www.superworldbox.com/): world-scale
  settlements and readable terrain are the long-term composition reference.
  No imagery, sprites or branding are copied into the game.
- [Age of Empires IV quickstart](https://www.ageofempires.com/news/quickstart-guide-age-of-empires-iv/):
  gather, expand and fight inform the short playable objective and help text.
- [W3C target-size guidance](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum):
  usable targets take precedence over making a tiny pixel-styled button.
- [Three.js resource lifecycle](https://threejs.org/manual/pages/how-to-dispose-of-objects.html):
  replacing the world must release the old scene's textures, materials and geometry.

## Acceptance

Check seed 12345 at 1366×768, 1100×550 and 390×844, with real map interactions,
plus a short landscape viewport. Check both quality modes, pause/resume,
keyboard focus, idle selection, construction status, result and graphics recovery.
Record actual results in `docs/LIVING_WORLD_2026-12-30.md`. Automated overlap
checks support screenshot review; they do not establish human usability or
hardware-GPU performance. Keep the uncompleted PLAN.md acceptance work explicit.
