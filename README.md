# Ripple 🎹

Interactive **kalimba** (thumb piano) in the browser. Tap metal tines, hear warm tones, watch ripples dance.

## Problem

Real kalimbas cost money and aren't portable. This gives anyone with a phone a beautiful, expressive kalimba to play anywhere.

## Stack

- **Vanilla JS** — no frameworks, no dependencies
- **Web Audio API** — OscillatorNode (sine + triangle), ConvolverNode reverb, noise burst for metallic attack
- **Canvas** — particle ripple visualisation
- **Vite** — dev server and build

## How to run

```bash
npm install
npm run dev
```

Then open the URL Vite prints (default `http://localhost:5173`).

To build for production:

```bash
npm run build
npm run preview
```

## Mobile notes

- Targets 375px (iPhone SE) as the base, with responsive breakpoints at 768px and 1280px.
- All touch targets are ≥ 44×44px.
- Tine sizing uses `clamp()` and viewport-relative units so they stay playable across widths.
- Test at 375×667 and 1280×800 before shipping.

## Design

Wabi-sabi warmth: CSS wood grain texture, brass/gold tines, amber glow on play, Noto Serif labels. No generic gradients, no Inter/Roboto.

## Features

- 8-note C major kalimba (C4–C5)
- Realistic kalimba timbre via Web Audio API
- Amber glow + particle ripples on each note
- Keyboard input (C D E F G A B C)
- Record / Playback / Clear (up to 30 s)
- Volume slider

## License

MIT
