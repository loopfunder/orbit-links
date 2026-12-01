// Local entry point for the same core check run by the trusted CI stage.
import { join } from 'node:path';
import { checkAgainstBase, statsSummary } from './orbit.mjs';

export function runTemplateCheck({ text, itemId, root }) {
  try {
    const { stats } = checkAgainstBase({
      text, itemId, existing: join(root, 'orbits'), specs: join(root, 'desk', 'items'), skipId: itemId,
    });
    return { stage: 'orbit', accepted: true, item_id: itemId, summary: statsSummary(itemId, stats) };
  } catch (error) {
    return { stage: 'orbit', accepted: false, item_id: itemId, reason: error.message };
  }
}
