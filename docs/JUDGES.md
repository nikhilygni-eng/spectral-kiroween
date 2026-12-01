# Spectral: instructions for judges

**App:** <https://spectral-judge.onrender.com>. Free, no sign-in, no credentials. It runs on Render's free plan, so
the first visit after 15 idle minutes can take about a minute to wake up. Tested on desktop Chrome and an emulated
Pixel 7 phone.

## Five-minute tour (the built-in Wheatstone bridge; no photo needed)
1. Open the app. Under **Judging?**, choose **Open the Wheatstone bridge sample**. It shows "6 parts · 1 to confirm".
2. Tap **R4**. It was read as "1k or 10k (smudged)", 58% sure, and each choice previews its answer. Choose
   **10 kΩ**: the bridge balances, so nodes a and b both read **6.67 V** and no current flows through R5.
3. Type `6.67` in the answer box and press **Check**: it matches.
4. Open **Parts list** and change **R2** to `1k`. The verdict from step 3 **disappears at once**, because it belonged
   to the old circuit. Node a now reads **5.19 V** and b **5.38 V**.
5. Check `6.67` again: "Doesn't match. The preview simulation gives 5.19 V." Check `5.19`: it matches.
6. Press **Cross-check with ngspice**. The server runs native ngspice, shows **✓ Engines agree**, and the grade
   reads "Cross-checked: ngspice 44.2 agrees".

## What to look for
- **It refuses to guess.** Grading is withheld while any part is unconfirmed, a junction is ambiguous, the two
  engines disagree, or a cross-check is stale. The reasons are listed, and the expected value is never revealed.
- **Two independent engines.** A TypeScript solver in the browser for instant feedback, and ngspice on the server.
- **No stale results.** Every result is tied to a hash of the exact circuit it was computed for.

## What is not claimed
- **Real-photo recognition:** the vision pipeline is built and tested against local fakes only.
- **Physical phones:** tested in a Pixel 7 browser emulation, not on a physical phone.

## Run it yourself (optional)
```sh
git clone <public repo URL> && cd <repo>
npm ci && npm run build:ui
npm test                      # unit, integration and property tests
sudo apt install ngspice      # for the cross-check
npm run test:demo             # rehearses the tour above in a real browser
```
See `README.md` for the server, and `.kiro/` plus `docs/kiro-evidence/` for how Kiro was used.
