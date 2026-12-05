# Bridge Smart Cube — Timing & Replay Software

> A personal, **non-commercial** learning project. Connect a smart cube from the browser, time your solves in real time, and on replay translate every move into notation and auto-segment the solve into Bridge / CMLL / LSE — so you can review without manually tracking moves. Desktop and mobile both work.

**Scope, stated honestly**: **GAN cubes only** (primarily Gen4). Other brands are detected but have no driver — the six-step method to add them is documented. iOS has no Web Bluetooth (plain timer works). Check `docs/TECHNICAL_SUMMARY_EN.md` for the full English technical breakdown.

---

## What it does

1. **Full Mirror** (`mirror.html`) — real-time 3D follow, gyroscope tracking, step-by-step replay, notation translation with per-sticker verification, auto-segmentation (left/right bridge, CMLL, LSE split into 4a/4b/4c by your pauses), result card, manual re-judgement.
2. **Simple Timer** (`timer.html`) — auto-detects the cube on connect, starts on first turn, stops on solve, three-split statistics, silent reconnect.
3. **Plain Timer** (`pure.html`) — single file, no Bluetooth, works on iOS, tap to start/stop.

**The distinguishing pieces**: auto-segmentation + notation verified sticker-by-sticker + reference-frame auto-repair + manual re-judgement of mis-attributed moves + zero-input MAC discovery (AUTOMAC blind search).

---

## Supported hardware

| Brand | Status |
|---|---|
| GAN Gen4 | Supported (main target) |
| GAN Gen2 / Gen3 | Service UUID detection written; partial key-path compatibility |
| AiCube | Nordic UART detection written; second key table unverified |
| Other brands | Detected only, **no driver** — see §5 of the English summary |
| iOS | No Web Bluetooth; plain timer only |

---

## File map

| File | Purpose |
|---|---|
| `mirror.html` | Full real-time mirror (single file, all logic inline) |
| `timer.html` | Simple timer (smart start/stop flow) |
| `pure.html` | Plain timer (no Bluetooth) |
| `gan-driver.mjs` | GAN Web Bluetooth driver (keys from public open-source drivers: csTimer / cubing.js / tpscube) |
| `vendor/*.mjs` | rxjs / aes-js / tslib (ESM) |
| `src/solver-core.js` | Cube state and move tables |
| `src/solver-search.js` | Bridge search |
| `tools/serve.cjs` | Local static server (**must use http://127.0.0.1 — file:// won't enable Bluetooth**) |
| `tools/probe-cmll-defer.cjs` | CMLL influence probe |
| `docs/TECHNICAL_SUMMARY_EN.md` | **English technical summary** — protocol, algorithms, parameters, pitfalls, reproduction steps, not-done list |
| `docs/交接报告.md` | Full Chinese handover report (9 chapters) |
| `README_CN.md` | Chinese README |

---

## Quick start

```bash
# 1. Start local server (Bluetooth requires http://127.0.0.1)
node tools/serve.cjs 8777

# 2. Open in Chrome (desktop or Android; needs Web Bluetooth)
#    Full mirror: http://127.0.0.1:8777/mirror
#    Simple timer: http://127.0.0.1:8777/timer
```

- **iOS / no Bluetooth**: open `pure.html` directly.
- **Bluetooth first, always**: if the cube won't connect, do environment check → radio check → protocol identification before touching any algorithm.
- MAC addresses are left blank in source (`__GAN_MAC__` / `CUBE_MAC`); filled at runtime by AUTOMAC or in settings.

---

## Documentation

- `docs/TECHNICAL_SUMMARY_EN.md` — the main English entry point. Covers the GAN Gen4 frame format and decryption, CRC as a blind-search oracle, compressing the search space to 256, the `R+L'≡M` data-equivalence trap, the reference-frame audit criterion, the bridge solver, gyroscope math, step-by-step reproduction with acceptance criteria, ranked pitfalls, and the honest not-done list.
- `docs/交接报告.md` — the original full Chinese report (nine chapters, four reading levels).

---

## Foreword

Hardware limits stopped this project here. It is published in the hope that experienced developers or larger teams will carry it further — and so that any ordinary player can use AI to adapt their own smart cube. The core data and the reasoning are all here; whether you build it by hand or with AI, you can start from this.

---

## Privacy & licence

- All device addresses are placeholders (`XX:XX:XX:XX:XX:XX`); real MACs, private paths and packet captures are not included.
- Key constants come from public open-source drivers; this repo only integrates and verifies — no protocol secret is claimed.
- **Personal study, non-commercial.** No third-party resources redistributed, no public service hosted. Protocol changes by the vendor may break things; that is a maintenance risk.
- MIT — see [LICENSE](LICENSE).
