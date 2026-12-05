# Bridge Smart Cube — Technical Summary (English)

This is the English companion to the Chinese handover report (`交接报告.md`). It condenses the protocol, algorithms, parameters, pitfalls and the honest not-done list, so an overseas Roux player or developer can reproduce the work — by hand or with AI.

---

## 0. Privacy and scope

- Every device address below is a placeholder: `XX:XX:XX:XX:XX:XX`. Real MACs, WeChat paths and packet captures are excluded.
- Key constants were read from **public open-source drivers** (csTimer / cubing.js / tpscube). We only integrated and verified them; no protocol secret is claimed.
- Personal study, non-commercial. No third-party assets redistributed, no public server hosted. Vendor protocol changes may break this — a maintenance risk, not a legal one.

---

## 1. What was built

| Deliverable | Form | Capability |
|---|---|---|
| Full Mirror | single-file HTML | 3D follow, gyroscope tracking, step replay, notation translation, auto-segmentation, result card, manual re-judgement |
| Simple Timer | web page + offline bundle | auto-detect cube, start on turn, stop on solve, three-split stats, silent reconnect |
| Plain Timer | single-file HTML | iOS-compatible, tap to start/stop, no Bluetooth |

Distinguishing features: **auto-segmentation** (Bridge / CMLL / LSE, LSE split into 4a/4b/4c by user pauses); **notation translation with per-sticker verification** (a second cube with a fixed coordinate frame replays the notation and compares all 54 stickers); **reference-frame auto-repair**; **manual re-judgement of mis-attributed moves** (persisted in export, replayed on load); **zero-input MAC discovery** (AUTOMAC).

---

## 2. Bluetooth — always the first problem

Environment check → radio check → protocol identification, in that order. Many "can't connect" cases are the PC Bluetooth driver, not the cube.

- Web Bluetooth requires Chrome (desktop or Android) and a secure context: `http://127.0.0.1` or HTTPS. Double-clicking `file://` will not enable Bluetooth.
- Start a local server with `node tools/serve.cjs 8777`, then open `http://127.0.0.1:8777/mirror`.
- iOS Safari has no Web Bluetooth — only the plain timer works there.
- A friend's cheap USB dongle caused repeated failures; swapping the adapter fixed it. Suspect the radio before the protocol.

---

## 3. GAN Gen4 protocol

Service UUID: `00000010-0000-fff7-fff6-fff5fff4fff0`. Notification characteristic: `fff6`. Each frame is **20 bytes of ciphertext**.

Key derivation (salt = MAC bytes reversed, first 6 bytes used):

```
key[i] = (KEY_BASE[i] + salt[i]) % 255     i = 0..5
iv[i]  = (IV_BASE[i]  + salt[i]) % 255     i = 0..5
salt   = MAC reversed byte-wise, 6 bytes
```

Public constants:
```
KEY_BASE = [1,2,66,40,49,145,22,7,32,5,24,84,66,17,18,83]
IV_BASE  = [17,3,50,40,33,1,118,39,32,149,120,20,50,18,2,67]
```

**The trap: the wire's first block is NOT `w[0:16]`.** On the wire the frame is `c1[0:4] ‖ c2[0:16]` — two ciphertext blocks overlapping by 12 bytes. Decrypt in two steps:

```
x  = AES⁻¹(w[4:20]) ⊕ IV          // = c1[4:16] ‖ plain[16:20]
p0 = AES⁻¹(w[0:4] ‖ x[0:12]) ⊕ IV // = plain[0:16]
plain = p0 ‖ x[12:16]
```

`createDecipheriv('aes-128-cbc')` already XORs the IV — **do not XOR it again** (this cost hours). `aes-128-ecb` requires `null` as the iv argument.

Checksum: `CRC-16/CCITT-FALSE` (poly `0x1021`, init `0xFFFF`) over `plain[0:18)`, stored little-endian at `plain[18:20)`. On real hardware 6757/6757 packets passed.

---

## 4. Getting the MAC — CRC as blind-search oracle

Web Bluetooth cannot read the MAC. CRC self-consistency is a strong filter: a random key passes with probability 2⁻¹⁶. Three packets cross-checked → 2⁻⁴⁸.

```
candidate MAC → derive key → decrypt → CRC consistent? → hit
```

Shrinking the 2⁴⁸ space:

1. Device-name suffix (4 hex digits) = last 2 MAC bytes (verified on `GANi4_XXXX`).
2. Vendor OUI (first 3 MAC bytes) is learnable: store "name prefix → OUI" from successful connections, with seed OUIs as fallback.

Only the 4th MAC byte remains unknown: **256 candidates, <3 ms**; blind search over 25 unique packets hit in 117 ms.

| Known | Unknown bytes | Candidates | Time |
|---|---|---|---|
| OUI + name suffix | 1 | 256 | <3 ms |
| OUI, no suffix | 3 | 16.7M | 17–27 s |
| No OUI + suffix | 4 | 4.29G | ~71 min |
| Neither | 6 | 2.8×10¹⁴ | infeasible |

OUI knowledge base: grouped by name prefix, each group tracks OUIs with hit counts, whether the name suffix was used, and last-seen time; plus a global OUI pool and seeds. Three consecutive misses mark a prefix "suspect" and fall back to the global pool.

**Methodology**: before scanning real data, write a self-test that encrypts synthetic packets with a known answer and verifies the search recovers it exactly. Without this loop, cipher-layer bugs waste hours and mislead the diagnosis.

---

## 5. Turning moves into notation, and verifying them

The cube reports MOVE events and FACELETS snapshots. Renaming moves into notation from the user's current orientation is easy; **proving the notation is correct** is the hard part. We start a second cube with a fixed frame, replay the notation from scratch, and compare all 54 stickers step by step — only a perfect match is shown.

**Data-equivalence trap**: `R + L' ≡ M` (54-sticker state identical). Mis-attributing a middle-layer move as "outer + reverse outer" is invisible to per-sticker comparison and round-trip checks — the state really is the same. Only the gyroscope (posture differs between middle and outer turns) and snapshot timing can testify.

**Pairing rule**: match "most pairs first, then smallest gap" via DP. Greedy pairing turns a true `[U][E][E]` into `[E][U][E]`.

**Reconciliation** (`planAlign`) aligns by content, not time — time-based alignment produces two false mismatches because move reports lag snapshots by 1–3 steps.

---

## 6. Reference-frame audit and manual re-judgement

**Hardest criterion: every solve ends solved, so the final U-face color must equal the start U-face color.** If not, the frame is off by 90°×k.

- We tried CMLL anchors as an improvement signal — failed: they are sensitive to nearly any middle-layer split, so almost every combination "improves". No discrimination.
- Repair priority: merge adjacent same-axis opposite pairs into one middle-layer move > auto-repair only when a single split is unique > multiple solutions: warn only, never auto-change.
- **Dump clusters**: when turning fast or at the end, firmware packs N events into one timestamp. Which event is which is undecidable inside the cluster (net state is still correct). Chained-mode continuation mis-attributes inside clusters — every middle-layer re-judgement entry must stay open to a human.
- Re-judgements are persisted in the export and replayed by timestamp on load.

---

## 7. Bridge solver

Two files: `solver-core.js` (state and move tables) + `solver-search.js` (search).

- **Left bridge**: IDA* global optimum, heuristic from precomputed distance tables (corner pairs + edge triples), collecting **all equivalent optimal solutions** (default cap 4000).
- **Right bridge**: full-space BFS distance table, **31,850,496 entries**, built in ~366 ms in Node, ~32 MB memory.
- Output: `remainingReport(state)` → `{total, fbLen, sbLen, fbCount}`.
- Measured: slowest single solve ~806 ms (15-move scramble, 20 samples). **Must run in a Worker with lazy table construction** (build on first use), or the page freezes.
- Multiple solutions: median 6, max 35 equivalent optimal left-bridge solutions per position — pick the human-friendly one (fewer D/B moves, fewer face changes) with no extra search.

---

## 8. Gyroscope — what it can and cannot do

- Device quaternion is a **gravity-aligned absolute attitude** (only 1.17° drift over 192 s stationary), at 10.5 Hz.
- It gives only one degree of freedom: which body axis is up. **No magnetometer** — "which way is front" in the horizontal plane is physically underdetermined (four mappings 90° apart are equivalent). The last degree of freedom needs one human alignment.
- Firmware's world "up" is the z axis; conjugate an `Rx(-90°)` at entry.
- View formula: `view = Q_CAM ∘ (q∘q0⁻¹) ∘ R_pose`, with `Q_CAM = Rx(24°)`.
- **Gyro delta ≠ reference-frame truth**: IMU fusion lags 1–3 steps and heading drifts (measured 160°+ in 30 s). "Steering the frame by gyro" was experimentally disproved. Repair mis-attributions instead.
- Without a gyroscope: the Simple Timer still works (FACELETS snapshots drive segmentation; gyro only enters the export log). The Full Mirror basically cannot do attitude/reference-frame functions.

---

## 9. Pitfalls, ranked by cost

| Pitfall | Symptom | Fix |
|---|---|---|
| Manually XOR the IV after CBC decrypt | Garbage output | The library already XORs — don't |
| Treat wire's first block as `w[0:16]` | Packets won't open | Overlapping double CBC, two-step decrypt (§3) |
| `aes-128-ecb` without iv | Node error | Pass `null` |
| CRC input assembled wrong | Verification always fails | Range `plain[0:18)`, stored `plain[18:20)` little-endian; don't drop `plain[14:16]` |
| Judgement type whitelist too narrow | True key rejected as noise | Self-test on synthetic packets first |
| `fs.cpSync(recursive)` | Silent exit 127, no error on Node 22 | Copy files one by one with `copyFileSync` |
| Headless Edge | 9222 refused | Give up on end-to-end automation; let the user open a browser |
| vm stub `firstChild/lastChild` | Tests crash | Must be getters |
| Time-based alignment | Constant false mismatches | Align by content |
| Bridge criterion loosened to 5/4 stickers | False anchors appear early | 6 stickers — don't loosen |
| `cmllAt` as improvement signal | 27 two-move combos all "improve" | Use final U-face criterion |
| CDN unreachable | `Failed to fetch dynamically imported module` | Localize dependencies (vendor/) |
| WeChat temp directory cleaned | Data files missing | Copy to project dir on receipt |
| Re-judgement not persisted | Changes vanish on load | Persist in export, replay by timestamp |

---

## 10. How to reproduce (steps + acceptance criteria)

1. **Bluetooth first** — environment check → radio check → protocol identification.
2. **Get the MAC** — four paths in priority order: device-name suffix + learned OUI → AUTOMAC blind search → `chrome://bluetooth-internals` → user-entered fallback.
3. **Decrypt the stream** — implement the two-step overlapping CBC from §3; self-test with synthetic packets; then verify CRC on real captures.
4. **Timing** — first move starts, solved snapshot stops; pause accounting: any gap ≥2 s counts as pause (turning + pause = total time, identity holds).
5. **Persist** — export immediately (after refresh, moves/snaps/gyro are gone in the original workflow); re-judgements travel with the export.
6. **Reconcile & segment** — content-based alignment; five anchors `bridge/oll/cmll/eo/lr`; split LSE by user pauses (`PAUSE_MS=2500`). Bridge criterion: all 6 white stickers down — do not loosen.
7. **Notation** — translate by current orientation, verify on the fixed-frame cube, all 54 stickers.
8. **Reference audit** — final U-face color = start U-face color; otherwise offer repairs; warn only when ambiguous.

Verification baseline: `1750-clean.json` is the golden sample (65 moves, solved). Keep it green after any change.

---

## 11. Honest not-done list

| Item | Status | Suggestion |
|---|---|---|
| Non-GAN drivers | Detect service only | Follow §5 method: capture → service UUID → key source → CRC oracle → small-space search → driver |
| iOS Bluetooth | Web API unsupported | Plain timer works; Bluetooth needs a native app |
| Auto reference frame from gyro | Disproved | One human alignment |
| WCA standard scrambles | Not done | Random-move scramble is easy; random-state needs a solver |
| Full solve optimum (Kociemba two-phase) | Not done | Our solver only solves left/right bridge |
| Full Mirror mobile layout | Not done | Screen too cramped |
| PWA install | Not done | Add manifest + service worker |
| Full CMLL teaching set | 43 entries exist but not merged into the timer lookup | Data is in the project |

**Other brands, six steps**: (1) capture raw BLE notifications while turning ~10 times (time + service + characteristic + hex); (2) identify the service UUID, record a new family if unknown; (3) find the key source (GAN = reversed MAC; others may use device ID, name suffix, or fixed salt); (4) find the checksum oracle (CRC enables blind search at 2⁻¹⁶; otherwise use plaintext statistics); (5) search the smallest hypothesis space first — never attack 2⁴⁸ head-on; (6) map decrypted events to `{MOVE, FACELETS, GYRO}` — all downstream timing/replay/segmentation logic is reusable.

---

## 12. The three ideas worth keeping

1. **CRC self-consistency is a strong oracle** — turns an impossible search into milliseconds.
2. **When data is equivalent, switch information sources** — per-sticker comparison can't catch middle-layer mis-attribution; gyroscope + snapshot timing can.
3. **Self-test a criterion on synthetic data before using real data** — otherwise cipher-layer bugs lead you completely astray.
