# Font sources

All three families are under the SIL Open Font License 1.1. Each OFL text sits beside its font files.

## IBM Plex Mono: unmodified upstream files
IBM Plex Mono's notice declares the **Reserved Font Name "Plex"**. Under OFL 1.1, a modified version
(a subset counts) may not use that name. So Spectral ships IBM's own files, byte for byte, and embeds them
as-is in `dist/index.html`.

| File | Upstream path | SHA-256 |
|---|---|---|
| `IBMPlexMono-Regular.woff2` | `packages/plex-mono/fonts/complete/woff2/IBMPlexMono-Regular.woff2` | `ba204497f16b6d334cee9d1e963a831b73e3a56e1d6300a8489d18df7214b350` |
| `IBMPlexMono-Bold.woff2` | `packages/plex-mono/fonts/complete/woff2/IBMPlexMono-Bold.woff2` | `ea576f38d05cc44cca48c45314984beb8cc1d2b886f58e1dce99f15dc344eb1d` |
| `IBMPlexMono-OFL.txt` | `packages/plex-mono/LICENSE.txt` (verbatim, CRLF line endings kept) | `7e6b2818edbd8f6a01ae80641cc8f16a51080d08fb4e532be3a0b6f74adb07da` |

- Source: <https://github.com/IBM/plex> at commit `ba3013d72a8419a22c758cc51c44e04ac7ea565b`
  (2026-11-24). This is package `@ibm/plex-mono` **2.5.0** (`"license": "OFL-1.1"`), whose npm `files` include
  `fonts/complete/woff2/*`. Font version string: "Version 2.005", 1207 glyphs.
- Git blob ids: Regular `8bdb4c4b3f8fae88cc2e3c9c744952dccf89b15a`, Bold `6200c4928ec25283ed6f4d1e3fa847d736e4fb03`.
- The bundle audit (`scripts/release/verify-bundle.mjs`) fails if these hashes change.
- These files replace the earlier 251-glyph subsets of "Version 2.3" WOFF files (2026-11-27). That OFL text
  also had a reworded FAQ URL line, and now matches upstream exactly.

## Instrument Sans and Nothing You Could Do: subsets
Both are subset to the characters Spectral uses. Neither notice declares a Reserved Font Name, so a
subset may keep the family name under OFL 1.1. Copyright lines:
- Instrument Sans: "Copyright 2022 The Instrument Sans Project Authors (https://github.com/Instrument/instrument-sans)", 298 glyphs.
- Nothing You Could Do: "Copyright (c) 2010, Kimberly Geswein (kimberlygeswein.com)", 97 glyphs.

The original upstream file hashes for these two were not recorded when the subsets were made.
