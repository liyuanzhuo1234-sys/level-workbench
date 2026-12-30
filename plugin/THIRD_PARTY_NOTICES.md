# Third-Party Notices

## `fun-curve` (diagnostic rules & reference interest-curve shape)

Portions of the interest-curve structural diagnostics (`ViewerPacing.diagnoseInterestCurve` in `lib/core.js`: rule codes `MISSING_HOOK`, `FLAT_ZONE`, `NO_RELIEF`, `EARLY_CLIMAX`, `NO_ESCALATION`, `FATIGUE_RISK` / `DOWNTIME_RISK`, `SUSTAINED_PEAK`, `CURIOSITY_GAP`, thresholds, and the reference interest-curve shape `ViewerPacing.REFERENCE_SHAPE`) are adapted from the open-source skill **`fun-curve`** in:

- Repository: https://github.com/bunhine0452/ai-game-designer (`plugins/game-designer/skills/fun-curve`)
- Author / Copyright: Copyright (c) 2026 bunhine0452
- License: MIT License (reproduced verbatim below)

Adaptations in this project translate Python implementations into JavaScript inside `ViewerPacing`, re-base curve intensity onto a fixed 0–10 scale, and add time-axis timestamp support.

```text
MIT License

Copyright (c) 2026 bunhine0452

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Research foundations (cited literature, not copied code)

- Mike Booth (Valve, GDC 2009), *The AI Systems of Left 4 Dead* — emotional intensity accumulation on damage/threat, non-decay while engaged, decay on disengagement, and `Build Up -> Sustain Peak -> Peak Fade -> Relax` cycle.
- Jesse Schell, *The Art of Game Design: A Book of Lenses* — interest curves plotted over time across nested duration scales.
