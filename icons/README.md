# Icons

Live icon source: `logo-alt-ink-mountains.png`, ink wash mountains, river, boat, cranes, and crescent moon. It became the current icon in v1.13.0. The game loads `icon-192.png` and `icon-512.png`, generated from that source. The manifest, favicon, and apple-touch-icon all point at those two files.

Alternate logos, kept for future swaps:

- `logo-current-swirl-charcoal.png`: the three-kingdom swirl on charcoal (Wei blue top, Shu red bottom left, Wu green bottom right), the live icon through v1.12.0.
- `logo-alt-swirl-grey.png`: the same swirl on grey `#8C8C8C`.
- `logo-alt-lotus-weapons.png`: red lotus with crossed weapons on sage green.

All sources are 1024 by 1024 PNG files.

To swap the logo, regenerate `icon-192.png` and `icon-512.png` from the chosen source at 192 by 192 and 512 by 512, keep the artwork full-bleed so phone masking crops cleanly, then bump the cache name in `sw.js` so installed copies pick up the new icon. Installed home-screen apps may still show the old icon until the app is removed and re-added.
