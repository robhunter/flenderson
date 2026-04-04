/**
 * Cron schedule parsing and next-run calculation.
 * Adapted from agent-portal/lib/cron.js — no external dependencies.
 */

export function expandField(field, min, max) {
  const values = new Set();
  for (const part of field.split(',')) {
    const stepMatch = part.match(/^(\*|\d+(?:-\d+)?)\/(\d+)$/);
    const rangeMatch = part.match(/^(\d+)-(\d+)$/);
    if (stepMatch) {
      const step = parseInt(stepMatch[2], 10);
      let start = min;
      let end = max;
      if (stepMatch[1] !== '*') {
        const rm = stepMatch[1].match(/^(\d+)(?:-(\d+))?$/);
        if (rm) { start = parseInt(rm[1], 10); if (rm[2] !== undefined) end = parseInt(rm[2], 10); }
      }
      for (let i = start; i <= end; i += step) values.add(i);
    } else if (rangeMatch) {
      for (let i = parseInt(rangeMatch[1], 10); i <= parseInt(rangeMatch[2], 10); i++) values.add(i);
    } else if (part === '*') {
      for (let i = min; i <= max; i++) values.add(i);
    } else {
      values.add(parseInt(part, 10));
    }
  }
  return values;
}

/**
 * Calculate the next run time from a 5-field cron expression.
 * Returns an ISO string or null if no run found in next 7 days.
 */
export function nextRunFromSchedule(cronExpr) {
  if (!cronExpr) return null;

  const parts = cronExpr.trim().split(/\s+/);
  if (parts.length < 5) return null;

  const [minField, hourField, domField, monField, dowField] = parts;
  const validMins = expandField(minField, 0, 59);
  const validHours = expandField(hourField, 0, 23);
  const validDoms = expandField(domField, 1, 31);
  const validMons = expandField(monField, 1, 12);
  const validDows = expandField(dowField, 0, 6);

  const now = new Date();
  const candidate = new Date(now);
  candidate.setSeconds(0, 0);
  candidate.setMinutes(candidate.getMinutes() + 1);

  const limit = 7 * 24 * 60;
  for (let i = 0; i < limit; i++) {
    const m = candidate.getMinutes();
    const h = candidate.getHours();
    const dom = candidate.getDate();
    const mon = candidate.getMonth() + 1;
    const dow = candidate.getDay();

    if (validMins.has(m) && validHours.has(h) && validDoms.has(dom) &&
        validMons.has(mon) && validDows.has(dow)) {
      return candidate.toISOString();
    }
    candidate.setMinutes(candidate.getMinutes() + 1);
  }

  return null;
}
