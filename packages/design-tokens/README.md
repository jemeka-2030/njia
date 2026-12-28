# @njia/design-tokens — "Wayline"

The single source of truth for the Njia design system: colour, typography, space, radius, motion, haptics, layout and the four time-of-day moods.

**Edit `tokens.json`. Never edit generated files.**

## What is in the box

| Output | Path | Consumer |
|---|---|---|
| Typed tokens + theme helpers | `dist/index.js` (`theme`, `themeForHour`, `contrastRatio`) | Next.js apps, tooling |
| CSS custom properties | `dist/css/wayline.css` | Console and portal |
| Dart constants | `dist/dart/wayline_tokens.dart` | Flutter apps and `ui_kit` |

Build with `npm run build` (regenerates CSS and Dart). Tests fail the build if the palette drifts out of compliance.

## Rules enforced by tests

- Text on its surfaces ≥ **4.5:1** (WCAG 2.2 AA) in every mood.
- Ribbon, attention, emergency and info used as UI ≥ **3:1** on both surfaces.
- A primary button's label on the ribbon ≥ **4.5:1**.
- `borderStrong` (inputs and control boundaries) ≥ **3:1** on both surfaces. `border` is decorative and must never be the only indicator of meaning.
- Motion other than the ribbon draw ≤ 250 ms; reduced motion is honoured.
- Touch targets ≥ 48 px; driver targets ≥ 96 px.

## The four moods

| Mood | Hours (local) | Surface | Ribbon | Attention |
|---|---|---|---|---|
| Sahabu (dawn) | 05–08 | `paperWarm` | `ribbon.lake` | `feedback.ember` |
| Mochana (day) | 08–17 | `paper` | `ribbon.lake` | `feedback.ember` |
| Jioni (dusk) | 17–20 | `duskWarm` | `ribbon.glow` | `feedback.flame` |
| Usiku (night) | 20–05 | `night` | `ribbon.glow` | `feedback.flame` |

Day surfaces need darker accents than night surfaces to pass contrast; that is why `ribbon.lake`, `feedback.ember` and `feedback.skyDeep` exist alongside `ribbon.DEFAULT`, `feedback.flame` and `feedback.sky`.

## Usage

```ts
import { tokens, theme, themeForHour } from '@njia/design-tokens';
const now = theme(themeForHour(new Date().getHours()));
now.ribbon; // concrete hex, e.g. '#0C7060'
```

```html
<link rel="stylesheet" href="wayline.css">
<html data-nj-theme="usiku"> ... color: var(--nj-text-primary) ... </html>
```

```dart
// packages/ui_kit/lib/src/wayline_tokens.dart — generated, never edited or formatted
// Colours are Color values, lengths are double, counts are int.
Wayline.themeUsikuRibbon        // Color — the night ribbon
Wayline.spaceLg                // double — 16.0 logical pixels
Wayline.motionFastMs           // int — 120 milliseconds
```
