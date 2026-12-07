# FarView release brand

The source brief is `docs/images/brand.txt`, `color.txt`, `design.css` and the six
SVG references. Keep these originals. The primary mark is `logo1.svg`: two
rounded device outlines, offset to express a private connection. `logo2.svg` is
the reversed mark, `logo3.svg` is the app-icon reference and `logo4.svg` /
`logo5.svg` are wordmark references (`logo6.svg` duplicates the light wordmark).

## Identity

- Name: **FarView** (capital F and V; no trailing full stop).
- Positioning: a simple, private live view using two Android phones.
- Main line: **Two phones. One connection.**
- Supporting line: **A second life for your spare Android phone.**
- Voice: simple, clear and confident. Explain limitations alongside capabilities.
- Operator: **zirosas**. Support/privacy: **zirosas@gmail.com**.
- Release language: English.

| Token | Value | Use |
| --- | --- | --- |
| Deep Forest | `#142D2B` | Logo, headings, primary surfaces/buttons |
| Teal Green | `#327D70` | Interactive text, secondary mark |
| Soft Mint | `#BCE2D4` | Reversed mark and limited accents |
| Off White | `#F5F7F4` | Page and light app background |
| White | `#FFFFFF` | Cards and reversed text |

Use mostly white/off-white with forest text. Mint is an accent. Do not flood the
page with green. Outline icons and minimal, functional motion support the brand.
Use Manrope for web headings and Inter for body text. The website self-hosts the
Latin variable WOFF2 files; each has an adjacent SIL OFL license. Raster exports
use the included Manrope TTF (same license). The native app keeps its system
font and supports light/dark themes, with light as the new-install default.

## Exports

Run `node scripts/generate-assets.mjs` (Python 3 + Pillow required only when
regenerating graphics). The exporter reads the original rectangle geometry from
`docs/images/logo1.svg`. All generated images are committed; ordinary app/site
builds require no Python, Pillow or font download.

| File | Purpose |
| --- | --- |
| `assets/icon.png` | 1024px app icon, opaque square; OS applies its own mask |
| `assets/adaptive-icon.png` | Transparent Android foreground, centred safe zone |
| `assets/mark-light.png`, `mark-dark.png` | In-app marks for dark/light surfaces |
| `assets/splash.png`, `splash-mark.png` | Expo and Android splash |
| `docs/store/icon-512.png` | Google Play 512×512 icon |
| `docs/store/feature-graphic.png` | Google Play 1024×500 feature graphic |
| `site/assets/social-card.png` | 1200×630 social sharing image |
| `site/assets/mark*.svg`, `wordmark*.svg` | Vector website/download references |

The `eye.png` and `eye-dark.png` filenames are compatibility exports containing
the new mark. They no longer contain the previous eye symbol.

## Claims and imagery

Use real screenshots of the branded release build for Google Play. The landing
page phone illustration is explicitly labelled and is **not** a store screenshot.
Do not claim recording, audio, motion alerts, AI detection, background streaming,
24/7 uptime, or safety/medical certification. Live video is encrypted in transit;
account, device and connection metadata still use the backend. Say “no cloud
recording”, not “no data collection” or “video never travels through servers”.

The initial release is free with no ads/subscriptions. While distribution is
limited, say “in internal testing”, and do not display a public Play install badge.
Set `testingUrl` in `site/site.json` when a working opt-in link is available.
