# What makes a useful link

A dot close to a prediction on one exposure gives little leverage on an orbit. A long series with an empty middle can hide a mistaken association. The atlas rewards tracks that return on distinct nights, move across the sky, fit every individual point, and add a different trajectory to the map.

Each field has five contributor target regions. The northern and deep-survey creator slots use the limits of their respective fields. Its base item lists the exact region and the following minimums and ceilings. RMS and peak are in arcseconds. Sky motion is in degrees.

| Tier · points | Field | IDs | Detections / nights | Days | Motion | RMS / peak | Orbit class |
| --- | --- | --- | --- | ---: | ---: | --- | --- |
| Starter · 1 | ecliptic-west-01 | o001 | 6 / 6 | 24 | 5.2 | 0.35 / 0.45 | 2 ≤ a ≤ 3.2 AU |
| Starter · 1 | ecliptic-west-01 | o004–005 | 6 / 6 | 24 | 5.7 | 0.339 / 0.51 | 2 ≤ a ≤ 3.2 AU |
| Starter · 1 | ecliptic-west-01 | o006–008 | 6 / 6 | 24 | 4.6 | 0.30 / 0.45 | 2 ≤ a ≤ 3.2 AU |
| Starter · 1 | ecliptic-east-02 | o009–013 | 6 / 6 | 27 | 1.9 | 0.339 / 0.46 | 2.4 ≤ a ≤ 3.5 AU |
| Standard · 3 | ecliptic-north-02 | o014–018 | 7 / 6 | 30 | 0.10 | 0.85 / 1.8 | i ≥ 14° |
| Standard · 3 | trojan-patch-04 | o019–023 | 7 / 6 | 32 | 0.10 | 0.80 / 1.8 | 4.5 ≤ a ≤ 5.5 AU |
| Showcase · 6 | deep-survey-03 | o024–028 | 8 / 7 | 38 | 0.15 | 0.70 / 1.5 | e ≥ 0.25 |
| Showcase · 6 | neo-gauntlet-06 | o029–033 | 8 / 7 | 26 | 0.15 | 0.65 / 1.5 | q ≤ 1.3 AU |

The starter surveys have one exposure on each of six nights. Inner Belt Arc covers all six, moves 5.236° and fits at 0.340″ RMS. Each open starter needs that same completeness. The two longest western targets must travel at least 5.7°. The other western targets need a fit within 0.30″ RMS. The eastern targets extend the observing baseline to 27 days. The trial drift in a slot description measures the change in right ascension and declination between the first and last exposures. The checker measures sky motion along the sphere from the first observed position.

Every tier needs all three equal time bins filled, one detection per exposure time, an epoch + 0.18 day position within 0.35° of the target, and at least 60″ RMS sky-track distance from every accepted trajectory over three common comparison dates. Two shared detection IDs in the same field fail. Every item must meet the bound-orbit and format rules. [Exact definitions and complete JSON](FORMAT.md)

The detection count is at least five and at most 64, with stricter minimums by tier as shown above. Exact submitted decimals determine whether an item meets an orbital bound, including perihelion. Every fitted direction must exist. The comparison at three dates measures sampled distinctness and leaves physical uniqueness unresolved. A check that exceeds its work limits rejects the submission. [Work limits](FORMAT.md#what-the-checker-computes)

**Passing example.** The showcase seed Eccentric Crosser links nine detections on seven distinct nights across 44 days, bridges the lunar gap, and fits with 0.480″ RMS. The dot in its residual inset is the measured displacement from the model at the selected exposure.

**Rejected examples.** Five clean western positions across 19 days fall one detection and one night short of the starter minimum. Six positions on five northern nights fall short of both standard limits. Seven well-fit deep-field detections fall one short of the showcase minimum. Adding an unrelated detection to reach the count fails as soon as its residual exceeds 1.5″ in that field. Reusing an existing orbit with a new name also fails.

To check a new file, run `node tools/desk-check/local.mjs orbits/o004.json` with the matching slot filename. A private witness set covers every open slot. Public calibration tests use fixed examples and deliberately truncated arcs for each tier. The checker re-evaluates each published piece against its current base item. The base legacy list is empty.
