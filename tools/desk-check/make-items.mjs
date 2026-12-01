import { readFileSync, writeFileSync } from 'node:fs';
import { predict } from '../../src/kepler.js';
const root = new URL('../../', import.meta.url);
export const surveys = [
  ['ecliptic-west-01', 6, 6, 24, 0.35, 0.45, 5.2, { min_a: 2, max_a: 3.2 }],
  ['ecliptic-east-02', 6, 6, 27, 0.339, 0.46, 1.9, { min_a: 2.4, max_a: 3.5 }],
  ['ecliptic-north-02', 7, 6, 30, 0.85, 1.8, 0.1, { min_i: 14 }],
  ['trojan-patch-04', 7, 6, 32, 0.8, 1.8, 0.1, { min_a: 4.5, max_a: 5.5 }],
  ['deep-survey-03', 8, 7, 38, 0.7, 1.5, 0.15, { min_e: 0.25 }],
  ['neo-gauntlet-06', 8, 7, 26, 0.65, 1.5, 0.15, { max_q: 1.3 }],
];
const contexts = [
  'A measured west-field arc extends the inner-belt comparison sample.',
  'The eastern strip follows a different line of sight through the main belt.',
  'Above the ecliptic, a steep orbit tests how inclination changes the projected track.',
  'The long radius makes a short run of observations especially ambiguous in this distant field.',
  'Following the same source across the lunar gap ties the two halves of this eccentric arc together.',
  'Rapid changes in perspective make the return after the middle nights decisive for a near-Earth fit.',
];
const westernLimits = {
  o004: [0.339, 0.51, 5.7],
  o005: [0.339, 0.51, 5.7],
  o006: [0.30, 0.45, 4.6],
  o007: [0.30, 0.45, 4.6],
  o008: [0.30, 0.45, 4.6],
};
const effort = [
  [12, 'light', 'Start from the coarse trial, associate sparse points and refine the elements.'],
  [30, 'standard', 'Resolve repeated exposures and refit the longer arc inside the class bounds.'],
  [55, 'heavy', 'Inspect competing matches in a crowded field and verify both ends of the curved track.'],
];
export function buildAllItems() {
  const fields = surveys.map(
    ([field]) => JSON.parse(readFileSync(new URL('fields/' + field + '.json', root)))
  );
  const ends = fields.map((field) => Math.max(...field.detections.map((d) => d.mjd)));
  return Array.from({ length: 33 }, (_, idx) => {
    const id = 'o' + String(idx + 1).padStart(3, '0');
    const f = fields.findIndex((field) => field.search[id]),
      level = Math.floor(f / 2),
      tier = ['starter', 'standard', 'showcase'][level];
    const [field, k, n, arc, defaultRms, defaultPeak, defaultMotion, orbit_class] = surveys[f];
    const survey = fields[f];
    const { ra_deg, dec_deg, trial } = survey.search[id];
    // The two longest western starter tracks emphasize excursion. The three
    // shorter open tracks emphasize fit. All limits go in the trusted item.
    const [rms, single, motion] = westernLimits[id] ??
      [defaultRms, defaultPeak, defaultMotion];
    const [minutes, model, why] = effort[level];
    const spec = {
      field,
      orbit_class,
      min_detections: k,
      min_nights: n,
      min_arc_days: arc,
      max_single_arcsec: single,
      max_rms_arcsec: rms,
      min_motion_deg: motion,
      min_track_distance_arcsec: 60,
      anchor: { ra_deg, dec_deg },
      anchor_radius_deg: 0.35,
    };
    const title =
      [
        'Western belt',
        'Eastern belt',
        'Northern incline',
        'Trojan distance',
        'Lunar gap',
        'Near-Earth turn',
      ][f] +
      ' · ' +
      ra_deg.toFixed(2) +
      '°';
    const first = predict(trial, survey.epoch_mjd + 0.18, survey);
    const last = predict(trial, ends[f], survey);
    const deltaRA = ((last.ra_deg - first.ra_deg + 540) % 360) - 180;
    const deltaDec = last.dec_deg - first.dec_deg;
    const drift = ` From first to last exposure the trial moves ${Math.abs(deltaRA).toFixed(2)}° ${deltaRA < 0 ? 'west' : 'east'} and ${Math.abs(deltaDec).toFixed(2)}° ${deltaDec < 0 ? 'south' : 'north'} in RA and Dec.`;
    const summary =
      'Link the moving source near RA ' +
      ra_deg +
      '°, Dec ' +
      dec_deg +
      '° in ' +
      field +
      '. ' +
      contexts[f] + (idx >= 3 ? drift : '');
    const needs = [
      k + ' detections across ' + n + ' nights and ' + arc + ' days',
      'All three time bins occupied and at least ' + motion + '° of sky motion',
      'RMS ≤ ' + rms + '″ and each residual ≤ ' + single + '″',
      Object.entries(orbit_class)
        .map(
          ([k, v]) => ({ min_a: 'a ≥ ', max_a: 'a ≤ ', min_i: 'i ≥ ', min_e: 'e ≥ ', max_q: 'q ≤ ' })[k] + v
        )
        .join(', '),
    ];
    return {
      item_id: id,
      title,
      brief: summary + ' ' + needs.join('. ') + '.',
      acceptance:
        'Fit the ' +
        tier +
        ' limits in the base spec. ' +
        needs.join('. ') +
        '. Match the 0.35° anchor and distinctness rules in docs/FORMAT.md.',
      points: [1, 3, 6][level],
      slot_path: 'orbits/' + id + '.json',
      check_kind: 'auto',
      depends_on: [],
      spec,
      detail: {
        tier,
        summary,
        effort: { minutes, model, why },
        needs,
        preview: 'thumbs/' + (idx < 3 ? '' : 'slot-') + id + '.svg',
      },
    };
  });
}
if (import.meta.main)
  for (const item of buildAllItems())
    writeFileSync(
      new URL('desk/items/' + item.item_id + '.json', root),
      JSON.stringify(item, null, 2) + '\n'
    );
