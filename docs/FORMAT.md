# Submit an orbit

One new regular UTF-8 file fills one assigned slot, for example `orbits/o004.json`. Slots o001–o003 belong to the creator. Open work runs from o004 to o033. Get the slot's field, numeric limits and target coordinates from its base-branch `desk/items/<id>.json`. Each search region identifies one moving source. [Quality thresholds by field](QUALITY.md)

## File contract

| Field | Required value |
| --- | --- |
| id | Exact slot ID and filename stem |
| field | Exact base item field name |
| title | 1–60 Unicode code points. Letters, marks, numbers, ordinary spaces, straight or curly apostrophes and hyphens. Start with a letter or number, end with a letter, number or mark. Controls and default-ignorable characters fail. |
| epoch_mjd | Numeric epoch in the pinned field, currently 61000 MJD |
| detections | Array of up to 64 unique four-digit catalogue IDs prefixed by d, with at least six for any current item. One point per exposure time. Order is immaterial. |
| elements | Object with exactly the following six numeric fields |
| elements.a_au | Heliocentric semimajor axis, 0.5–40 AU inclusive |
| elements.e | Eccentricity, 0–0.85 inclusive. Perihelion a(1−e) must reach at least 0.25 AU. |
| elements.i_deg | Inclination to the J2000 ecliptic, 0–90 degrees inclusive |
| elements.Omega_deg | Longitude of the ascending node, degrees in [0, 360) |
| elements.omega_deg | Argument of perihelion, degrees in [0, 360) |
| elements.M0_deg | Mean anomaly at the field epoch, degrees in [0, 360) |

Only the six top-level fields and six element fields above are allowed. Use valid UTF-8 JSON within 8,192 bytes, including whitespace, and at most two container levels. The reader rejects nonregular files, a BOM, invalid UTF-8 and raw NUL bytes. Duplicate keys and `__proto__`, `constructor` and `prototype` fail even when written with Unicode escapes. A number must be finite and its full spelling can use at most 64 characters, including any sign, decimal point and exponent.

The epoch, element bounds, and perihelion floor or item ceiling use the submitted decimal values. Equality is allowed on inclusive bounds, including perihelion. Propagation uses double precision. A valid decimal angle just below 360° that rounds to 360° uses the largest representable value below 360° for propagation.

## Complete example

Inner Belt Arc fits six measured positions over 24 days. This calibration is already linked.

```json
{
  "id": "o001",
  "field": "ecliptic-west-01",
  "title": "Inner Belt Arc",
  "epoch_mjd": 61000,
  "detections": [
    "d0080",
    "d0315",
    "d0125",
    "d0152",
    "d0227",
    "d0147"
  ],
  "elements": {
    "a_au": 2.34,
    "e": 0.09,
    "i_deg": 4.09465041,
    "Omega_deg": 23.19006455,
    "omega_deg": 17.38628909,
    "M0_deg": 12.42364636
  }
}
```

## What the checker computes

1. Load the field, item and merged files from trusted base data. Apply the slot's limits on semimajor axis, eccentricity, inclination or perihelion. All six fields share the same epoch and synthetic Earth ephemeris.
2. Require the larger of five detections and the base item’s minimum. Both starter fields require six observations on six nights, spanning 24 days in the west and 27 in the east. Look up each detection, sort by MJD, count distinct nights and measure last MJD minus first MJD. Split that observed interval into three equal time bins, including the endpoint in the third. Every bin must contain a measurement. Sky motion is the greatest angular distance from the first observed position to any linked observation.
3. Predict the apparent position at epoch + 0.18 days. It must land within 0.35° of the base item's anchor. Fit the same orbit to each named detection using its exact observation time.
4. Interpolate the observer's Cartesian ecliptic position with cubic Hermite interpolation on adjacent one-day knots. Each Earth row holds x, y, z in AU followed by vx, vy, vz in AU/day. Solve the elliptic Kepler equation with Gaussian gravitational constant 0.01720209895, Newton step tolerance 1e−13 radians, at most 30 iterations. Rotate the orbital-plane position by the perihelion argument, inclination and ascending node.
5. Hold Earth at reception time. Compute the emission time twice using the object–Earth distance and light speed 173.144632674 AU/day, then propagate at the resulting time. Rotate through obliquity 23.4392911° into equatorial coordinates. The benchmark observer is at the Earth's centre. A zero object–observer distance leaves the sky direction undefined and fails the check.
6. Compare each apparent direction with its observed RA and declination by great-circle haversine distance. Every residual and the root mean square over all named detections must meet the item's limits. The comparisons use full precision. A rejection prints extra digits whenever normal rounding would hide which side of the limit the measurement falls on.
7. In the same field, sharing two or more detection IDs with any linked orbit fails. Across all fields, sample both modelled sky tracks at epoch + 0.18, +12 and +24 days. The RMS angular distance of these three pairs must be at least 60 arcseconds. Equivalent element descriptions still fail when they produce the same apparent positions. This is a comparison at three dates. It leaves the space between samples and the uniqueness of a physical fit unresolved.

One verdict can load up to six distinct pinned field catalogues. Each is at most 1,200,000 bytes and must contain arrays of 200–6,000 detections and 2–64 daily observer knots. The checker visits at most 33 named inventory slots plus the candidate. Each fit makes at most 67 sky predictions, three for comparison and up to 64 for linked detections. Each prediction uses three Kepler solves, capped at 30 Newton steps each. A work limit violation, failure to converge, or undefined direction rejects the entry. The local and CI check use the same mechanics as the blink viewer. There are no legacy exemptions.

## Recover a first track

Start with a western starter. In its field file, `search[id]` contains a rounded first-position anchor and approximate trial elements. The trial alone misses the residual floor. Group the field's detections by exact MJD and compare the first exposure with the anchor. The first night begins at epoch + 0.18 days. Use `predict` and `separation` from `src/kepler.js` to score candidate matches.

Correct the first-night angular offset of the trial track, and try several nearby candidates on the last night. Interpolate the remaining offset between those endpoints, look near that adjusted path on intermediate nights, and keep several hypotheses if they compete. Right ascension wraps at 360°. Convert RA differences to sky angles using the cosine of declination. Brightness is a search hint. The checker judges the positions.

For a proposed set of at least three IDs, the supplied helper refines all six elements by damped least squares. It writes a candidate JSON to standard output. This runnable example refits the calibration above. For a new slot, substitute its ID and your candidate detection IDs, then give the result a descriptive title.

```sh
node tools/refine-orbit.mjs o001 d0080 d0315 d0125 d0152 d0227 d0147
```

Iterate by predicting all exposures again, adding genuine early, middle and late matches, and reviewing the largest residual. Save the final file at its slot path. The helper may converge to a poor orbit with the wrong association. The checker gives the verdict.

```sh
node tools/desk-check/local.mjs orbits/o004.json
```

Success begins with `ACCEPTED: o004` and lists the field, nights, detections, RMS in arcseconds, semimajor axis and eccentricity. The local wrapper skips its own slot when comparing merged orbits. The pull request gate also requires a vacant contributor slot, a matching pull request title and exactly one added file. [Contribution and public lease instructions](../CONTRIBUTING.md)

## Published calibration

The following orbit is already in the public collection. Current Showcase assignments require at least 8 detections on 7 distinct nights. The assigned item lists its arc length and residual limits.

```json
{
  "id": "o001",
  "field": "ecliptic-west-01",
  "title": "Inner Belt Arc",
  "epoch_mjd": 61000,
  "detections": [
    "d0080",
    "d0315",
    "d0125",
    "d0152",
    "d0227",
    "d0147"
  ],
  "elements": {
    "a_au": 2.34,
    "e": 0.09,
    "i_deg": 4.09465041,
    "Omega_deg": 23.19006455,
    "omega_deg": 17.38628909,
    "M0_deg": 12.42364636
  }
}
```
