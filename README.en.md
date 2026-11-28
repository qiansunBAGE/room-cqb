# Room CQB

> Close-quarters battle in the browser: **Babylon.js + Rapier (WASM)**, zero external art assets — everything is whitebox geometry with procedurally synthesised audio.

[简体中文](README.md) ｜ **English**

![Babylon.js](https://img.shields.io/badge/Babylon.js-WebGL-orange.svg)
![Rapier](https://img.shields.io/badge/Rapier-WASM-blue.svg)
![no assets](https://img.shields.io/badge/external%20assets-0-brightgreen.svg)
![offline](https://img.shields.io/badge/file%3A%2F%2F-playable-success.svg)

No models, textures or sound files are downloaded — geometry is generated in code, and gunshots, footsteps and hit feedback are synthesised live with WebAudio. It runs from `file://`, and the whole thing can be pasted into Babylon Playground.

---

## Contents

- [Gameplay](#gameplay)
- [Quick start](#quick-start)
- [Multiplayer](#multiplayer)
- [Architecture](#architecture)
- [Build & package](#build--package)
- [Version history](#version-history)
- [Known limitations](#known-limitations)
- [License](#license)

---

## Gameplay

First-person indoor CQB: move, aim, tap-fire, use cover. The bots **hear you**, search your LKP (last known position), hold angles and suppress.

| Input | Action |
|---|---|
| `WASD` | Move |
| Mouse | Look / fire |
| Right click | Aim down sights |
| `R` | Reload |
| `Shift` | Sprint |
| `Ctrl` | Crouch |
| `G` | Throwable |
| `Tab` | Scoreboard (does not release the cursor) |
| `Esc` | Settings / pause |

Three optic types are picked automatically per weapon:

- **Red dot** — ring + lens + emissive dot + bloom; pulls close to the eye on ADS and scales up
- **Iron sights** — base + two posts forming a notch, plus a front post; you aim *through* the notch
- **Magnified scope** — circular window animates open (150vmin → 64vmin) instead of a hard cut to black

---

## Quick start

```bash
# Option 1
start.bat

# Option 2: local static server (recommended)
node serve.js
# open http://127.0.0.1:8099
```

> Some browsers restrict WASM / module loading under `file://`; a tiny static server is the safest route.

---

## Multiplayer

`server/cqb-server.js` is a **zero-dependency, hand-written RFC6455 WebSocket server** (no `ws`, no `socket.io`):

```bash
node server/cqb-server.js      # listens on 8080
```

- Room based: `duel` (2 players) / `tdm3` (6 players)
- Clients join a room automatically; position, orientation and fire events sync at a fixed tick
- For a LAN match you only need one machine running the server

---

## Architecture

```
index.html                 entry point (local build)
playground.js / .html      single-file Playground build (assembled by tools/build-playground.js)
js/01-core.js → 08-main.js
                           ordered modules, one IIFE per file,
                           all attached to the window.CQB namespace
                           sharing one context (CQB.ctx) and an ordered system registry
css/                       UI styling
vendor/                    Babylon.js, Rapier WASM
server/cqb-server.js       multiplayer server (zero deps)
tools/build-playground.js  builds the single-file Playground version
tools/pack.js              release zip builder (version consistency check)
serve.js                   local static server (8099)
```

Load order *is* init order: each module registers its systems in `init`, and the main loop dispatches in registration order — input → player → weapons → AI → collision → FX → HUD.

---

## Build & package

```bash
node tools/build-playground.js     # emits playground.js / playground.html
node tools/pack.js                 # zip, version taken from CFG.version
```

`pack.js` hard-verifies that three version declarations agree with `CFG.version`:

1. the version label in `index.html`
2. the UI version in `js/02-ui.js`
3. the build version in `playground.js`

Any mismatch exits with code 1, so a shipped archive can never carry a stale version number.

---

## Version history

| Version | What changed |
|---|---|
| v0.0 | Prototype: corridor + run-and-gun |
| v0.1 | Hero system (HP / armor) |
| v0.3 | First-person weapon models (procedural) |
| v0.4 | 3v3 bots (factory layout) |
| v0.5 | Scene and lighting rework |
| v0.6 | Large-scale asset consolidation |
| v0.7–v0.9 | Feel polish; v0.9 adds throwables and the Esc menu |
| v1.0 | **Real optical sights**: FOV zoom + circular window + mil-dot reticle |
| v1.1 | CODM-style three optic classes (red dot / iron / magnified) |
| v1.2 | Quick-scope feel |
| v1.3 | Tab no longer releases the cursor |
| **v1.4** | **Smarter bots**: LKP search, sound localisation, burst rhythm, cover usage |

Archived zips for every version live in **Releases**.

---

## Known limitations

- Multiplayer is LAN room sync only — no matchmaking, no server-authoritative anti-cheat
- Bots are state machines plus raycasts, not navmesh pathfinding
- The magnified scope costs frames on weak integrated GPUs (full-screen post-processing)

---

## License

© 2026 qiansunBAGE · Source shared for learning and reference.
