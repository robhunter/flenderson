import fs from 'fs';
import path from 'path';

export const SENTINEL_NAME = '.cron-disabled';

export function sentinelPath(agent) {
  if (!agent || !agent.dir) return null;
  return path.join(agent.dir, SENTINEL_NAME);
}

export function readCronSentinel(agent) {
  const file = sentinelPath(agent);
  if (!file) return null;
  try {
    return fs.existsSync(file);
  } catch {
    return null;
  }
}

export function setCronSentinel(agent, enabled) {
  const file = sentinelPath(agent);
  if (!file) return { ok: false, error: 'agent has no resolved directory' };
  try {
    if (enabled) {
      if (fs.existsSync(file)) fs.unlinkSync(file);
      return { ok: true, present: false, path: file };
    }
    fs.writeFileSync(file, `disabled via flenderson at ${new Date().toISOString()}\n`, 'utf-8');
    return { ok: true, present: true, path: file };
  } catch (err) {
    return { ok: false, error: err.message, path: file };
  }
}
