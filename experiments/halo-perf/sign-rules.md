# Curve warning signs: the rules (12-02, for the meshSigns sign planner)

Sources read this session; the quotes and table values below were copied from the documents, not recalled.
- MUTCD 11th edition (Dec 2023), Chapter 2C: https://mutcd.fhwa.dot.gov/pdfs/11th_Edition/Chapter2c.pdf
- TTI 0-5439-1 (the research behind FHWA-SA-11-22, Procedures for Setting Advisory Speeds on Curves), Appendix A:
  https://library.ctr.utexas.edu/hostedPDFs/tti/0-5439-1.pdf (the FHWA handbook PDF itself refused the download, "Access Denied")
- StVO (Germany) § 40 and Anlage 1: https://www.gesetze-im-internet.de/stvo_2013/__40.html, .../anlage_1.html

## US (MUTCD)

**Which device** (Section 2C.06, Table 2C-4 Chart B). Speed differential = posted limit minus the curve's advisory speed.

| Differential | Devices |
|---|---|
| 5 mph | pavement markings OR advance alignment sign (paved road) |
| 10 mph | advance alignment sign |
| 15 mph | delineators + advance alignment sign |
| 20 mph or more | chevrons + advance alignment sign |

Chart A (whether devices are needed at all) depends on road type and traffic volume; for "all other roadways" it is optional everywhere.

**Which sign** (Section 2C.07):
- Curve (W1-2) by default; Turn (W1-1) when the advisory speed is 30 mph or less ("should").
- Two bends in opposite directions with less than 600 ft (183 m) of straight between them: Reverse Turn (W1-3) or Reverse Curve (W1-4) instead of two signs ("should").
- Three or more bends, each less than 600 ft apart: Winding Road (W1-5) ("may").
- A bend of 135 degrees or more: Hairpin Curve (W1-11) "may" replace the Turn or Curve sign; with it, chevrons or a Large Arrow on the outside "should" be used.

**Advisory Speed plaque W13-1P** (Section 2C.59, Table 2C-6): differential 5 mph optional, 10 recommended, 15 or more required.
The speed "shall be a multiple of 5 mph". Only ever below an advance warning sign, never on its own.

**Advisory speed** (2C.59 para 12, ball-bank method): the speed that gives 16 degrees of ball-bank at 20 mph or less, 14 degrees at 25 to 30 mph, 12 degrees at 35 mph and up.
2C.59 para 13 says drivers often exceed posted advisory speeds by 7 to 10 mph.

**Advance placement** (Section 2C.04, Table 2C-3, Condition B: slow to the listed advisory speed).
The 45 mph row: to 0 mph 360 ft · 10 mph 125 ft · 20 mph 100 ft · 30 mph 100 ft · 40 mph N/A.
Footnote 5 (N/A cells): anywhere from the start of the curve up to 100 ft before it, and at least 100 ft from any other sign. Footnote 6: 100 ft is a minimum for sign spacing.
The basis is a 2.5 s reaction, 10 ft/s² braking, and 250 ft of sign legibility.

**Chevrons W1-8** (Section 2C.08, Table 2C-5):
- On the outside of the curve, roughly square to approaching traffic, bottom at least 4 ft above the near road edge. No border.
- Spacing from the start of the curve, by advisory speed or radius:

| Advisory speed | Radius | Spacing |
|---|---|---|
| 15 mph or less | under 200 ft | 40 ft |
| 20 to 30 mph | 200 to 400 ft | 80 ft |
| 35 to 45 mph | 401 to 700 ft | 120 ft |
| 50 to 60 mph | 701 to 1,250 ft | 160 ft |
| over 60 mph | over 1,250 ft | 200 ft |

- The table's own note says its speed-radius pairing must not be used to set the advisory speed.

**Sizes** (Table 2C-1, conventional road, single lane):
- Alignment signs W1-1 to W1-5: 30 x 30 in.
- W1-8: 18 x 24 in.
- W13-1P: 18 x 18 in.

## Advisory speed from geometry (TTI 0-5439-1, Appendix A)

The ball-bank reading is the friction angle plus body roll. Body roll is k times the friction angle, with k = 0.121 rad/rad for a modern car (1992 Taurus, Carlson and Mason).
Side friction demand is about 1.036 times the friction angle.

The equations are images in the PDF, so this form is MY derivation from the text:
- α = (1 + k) · f_angle
- f_demand ≈ 1.036 · α / (1 + k)

| Ball-bank | Side friction demand |
|---|---|
| 16° | 0.258 |
| 14° | 0.226 |
| 12° | 0.194 |

Advisory speed: v² = g · R · (e + f_demand), at the criterion for that speed band, rounded down to a multiple of 5 mph. The pass bank is e = 0.06 ([drive-touge.js](../../js/drive-touge.js) bank()).

## Germany (StVO)

- § 40 (2): outside built-up areas, warning signs stand "im Allgemeinen 150 bis 250 m vor den Gefahrstellen". A much shorter distance may be shown on a plate under the sign.
- Anlage 1 lists Zeichen 103 Kurve and Zeichen 105 Doppelkurve.
- VwV-StVO (https://www.verwaltungsvorschriften-im-internet.de/bsvwvbund_26012001_S3236420014.htm), read 12-02:
  - Zu 103/105, I: the signs only where the need for a considerable speed reduction in a bend is not recognisable in time
    "obwohl Richtungstafeln aufgestellt sind". So the chevron boards come first, and the sign only on top of them.
  - II: only the catalogue variants of 103/105. "Eine nähere Darstellung des Kurvenverlaufs auf den Zeichen ist unzulässig", so there is no German hairpin sign.
  - III: more than two dangerous bends get one Doppelkurve sign with a plate giving the stretch's length, and no sign at each bend.
  - Zu § 43 Abs. 3 Anlage 4, II (Rn. 6): Richtungstafeln only where the driver cannot see the road ahead in time, or the bend is clearly tighter than the road before it leads you to expect.
  - Zu §§ 39-43, 13a: sign bottom "in der Regel 2 m" above the road. 13b: lateral clearance outside built-up areas 1.50 m.
- Still NOT sourced: Richtungstafel spacing in a bend, and when a binding 274 limit goes up at a bend. Germany has no advisory plate.

### Defaults used for Germany (Anya 12-02: "fill in some defaults, we'll get back to it")
- Posted 70 km/h (45 mph = 72 km/h, rounded down to a multiple of 10).
- Advisory: the same ball-bank physics in km/h, rounded down to 10.
- Richtungstafeln at a gap of 30 km/h or more. Spacing and size are the US chevron ones.
- Zeichen 103 at a gap of 40 km/h or more, with a 274 at the advisory speed below it on the same post.
- Doppelkurve (105) when signed bends are under 183 m apart (the US reverse-curve distance).

## Heights and offsets used
- US: plaque bottom 1.22 m and sign bottom 1.73 m. MUTCD 2A.15: rural minimum 5 ft, and a plaque below another sign may be 1 ft less. Chevron bottom 1.22 m (2C.08, at least 4 ft).
- DE: 274 bottom 2.0 m, triangle above it at 2.65 m.
- Both: post 1.9 m off the lane edge, behind the guardrail. The German rule is 1.50 m; MUTCD 2A.16 is not read.
- Chevrons on the outside of the bend: across the oncoming lane for right bends.
- Chevrons face a driver 25 m back along the road (2C.08: "approximately a right angle to approaching traffic"). The 25 m is a default.

## The pass, worked (posted 45 mph)

The route repeats every 1600 m (PERIOD). Tiles are 200 m long and each holds 50 m straight, a 100 m constant-radius arc, and 50 m straight.
The kinds are: straight ×3, 30L, 150R, straight, 40R, 250L.

| Bend | Arc (m) | Turn | Advisory | Diff | US devices |
|---|---|---|---|---|---|
| 30 m left | 650-750 | 191° | 20 mph (21.6 at 16°) | 25 | Turn/Hairpin L + 20 MPH plate + chevrons (40 ft) |
| 150 m right | 850-950 | 38° | 40 mph (43.2 at 12°) | 5 | markings suffice (sign optional) |
| 40 m right | 1250-1350 | 143° | 20 mph (25.0 at 16° is out of band; 23.7 at 14°) | 25 | Turn/Hairpin R + 20 MPH plate + chevrons (40 ft), outside = across the oncoming lane |
| 250 m left | 1450-1550 | 23° | ≥45 (55.8 at 12°) | 0 | none |

- 30L to 150R: 100 m of straight, under 183 m, opposite directions. That would be a Reverse Turn sign if both bends were signed; at a 5 mph differential the second one is not.
- 150R to 40R: 300 m apart, so no reverse sign.
- The sim's own speed is separate and stays as is: speedLimit = min(80 km/h, sqrt(3/|c|)). That's 49.7 mph on straights, and about 21 / 24.5 / 47 mph in the 30 / 40 / 150 m bends.
  So it already speeds a little over 45, and in the bends runs a couple of mph over the advisory, which matches what 2C.59 reports drivers do.

# Delineators (12-02)

## US: MUTCD 11th edition, Chapter 3G (Part 3 PDF: https://mutcd.fhwa.dot.gov/pdfs/11th_Edition/part3.pdf, read 12-02)
- 3G.01: guidance devices, not warnings; "particularly beneficial" at curves; visible when wet.
- 3G.02: retroreflective, visible at 1,000 ft under high beams; element at least 3 in.
- 3G.03:
  - Required (shall) only on freeways, expressways and ramps. Other roads: "may".
  - ¶01 colour follows the edge line. ¶06 the left side of a two-way road is white, so the pass's are white on both sides.
  - ¶10 (should): "a series of delineators should be used wherever guardrail or other longitudinal barriers are present". The pass has rail on the right, so delineators belong along it.
  - ¶05: chevrons may be used instead of or as well as delineators.
- 3G.04:
  - ¶01 height: about 4 ft, measured to the bottom of the lowest reflector above the near road edge. ¶02: lower is allowed on the face or top of a guardrail.
  - ¶03 lateral: 2 to 8 ft outside the shoulder edge, or in line with a barrier 8 ft or less out. ¶04: constant distance from the edge; with a guardrail, just behind, directly above, or on its inner edge.
  - ¶06 tangents: 200 to 530 ft apart on the mainline.
  - ¶10 + Table 3G-1, curves: S = 3·sqrt(R − 50) ft, rounded to 5 ft; minimum 20 ft, maximum 300 ft.
  - Table note 4, approaching and leaving a curve: the first gap is 2S, the second 3S, the third 6S, none over 300 ft.

| Bend (R) | R in ft | S (ft) | S (m) |
|---|---|---|---|
| 30 m | 98 | 20.8, the 20 ft minimum applies | ~6.3 |
| 40 m | 131 | 27 | ~8.2 |
| 150 m | 492 | 63 | ~19.2 |
| 250 m | 820 | 83 | ~25.3 |

## Germany: NOT sourced (defaults, revisit)
- VwV-StVO zu § 43 Anlage 4 (Zeichen 620) IV: Leitpfosten "sollen nur außerhalb geschlossener Ortschaften angeordnet werden". That's the only rule in the VwV.
- The spacing rules live in FGSV guidelines that aren't online. The nearest primary source found is Swiss: Kanton Thurgau Normal 241.402 (2023), which follows VSS 40 822:
  - 50 m on straights, closer in curves "je nach Radius", at least five posts visible on the outside of a curve.
  - Post 50 cm from the road edge, about 100 cm tall.
  - Its radius table is in VSS 40 822 Table 1, which isn't online.
- A search summary (second-hand, Kanton Schwyz D18 01, PDF refused with 403) gave: R 25 → 3 m, 50 → 5, 75 → 7, 100 → 10, 200 → 15, 300 → 20, 400 → 30, 500 → 40, ≥600 → 50. Not verified.
- From memory, unverified: white post with a black band. The right-hand post carries a rectangular reflector, the left-hand post two round ones. On a guardrail they ride on the rail.

## What meshDelineators does with these rules (12-03)
- One station list for both sides, from `delineatorPlan` in drive-touge.js.
  - US straights: 200 ft, the dense end of 3G.04's 200–530 ft; ¶07 allows closer spacing with continuous delineation. EU straights: 50 m.
  - In bends: S. Leaving and approaching a bend: 2S, 3S, 6S, each capped at the straight spacing.
  - Where two bends are close, the lead stations meet at the middle of the gap. Each bend always keeps its first one (2S), so every bend is announced from both directions. That can leave one short gap at the seam, e.g. 8 m between the 40 m and 250 m bends.
- Left side: posts. None inside a bend whose chevrons stand on the left (3G.03 ¶05, "instead of").
- Rail side, with the mesh rail only: a bracket on the spacer at the rail post nearest each station, with the reflector above the beam. This replaces the old traced discs that sat behind the beam (halo-perf NOTES 11-30 #6).
- The reflectors are traced sub-pixel discs with the same area as the element, not mesh faces.
  - A 4–8 cm element is under a pixel at most distances, and the mesh rasteriser drops it. Measured 12-02: with 47 mesh reflectors in frame, boosting them 1000x lit only 21 pixels, while 40 cm test plates lit fine.
  - Material `mreflector-white` sits on the marking R_L; at R_L 200 it equals the old fixed 600.
