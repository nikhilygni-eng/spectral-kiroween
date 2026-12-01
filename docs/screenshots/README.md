# Submission screenshots (2026-11-27)

These were captured by Playwright from the offline build (`prototype/dist/index.html`, built from `4f4aa5d`) in
**preview mode**: in-browser solver only, no Spectral server, no ngspice cross-check, no vision key. Each sequence
starts at the landing page and follows the "Open the Wheatstone bridge sample" link, as a judge would.

| File | What it shows |
|---|---|
| `desktop-1-landing.png` | Landing page, 1440 × 900 |
| `desktop-2-bridge-confirm-r4.png` | The bridge with R4 flagged (58% sure, "1k or 10k"); each choice previews its answer |
| `desktop-3-bridge-balanced.png` | After choosing 10 kΩ: the bridge balances, a = b = 6.67 V |
| `desktop-4-graded.png` | After editing R2 to 1k and entering 5.19 V: "Matches the preview simulation", marked as not cross-checked |
| `pixel7-emulated-*.png` | The same four steps in Playwright's **Pixel 7 device emulation**, with touch |

**These are not physical-device results.** No physical phone has been tested. Engine agreement with native ngspice
("✓ Engines agree") appears only in server mode. CI checks it on the Docker release image (hosted check 13/13),
but none of these screenshots shows it.
