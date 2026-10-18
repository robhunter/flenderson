import fs from 'fs';
import http from 'http';
import path from 'path';

/**
 * Harness selection for agents running agent-portal.
 *
 * portal.config.json `harness.type` is the default and `harness.types` lists
 * what the agent can run. Writing a listed type into `.harness-override` in the
 * agent dir makes agent-portal run that harness from the next cycle on; the
 * agent dir is bind-mounted into the container, so the write needs no exec.
 * Same rule as agent-portal's lib/harness-select.js — keep the two in step.
 */
export const OVERRIDE_FILE = '.harness-override';

function portalConfig(agent) {
  try {
    return JSON.parse(fs.readFileSync(path.join(agent.dir, 'portal.config.json'), 'utf8'));
  } catch {
    return {};
  }
}

export function portalIdentity(agent) {
  const allowed = (portalConfig(agent).auth || {}).allowedUsers;
  return Array.isArray(allowed) && allowed.length ? allowed[0] : null;
}

/**
 * Read the agent's harness config fresh (a pulled portal.config.json change
 * shows up without restarting Flenderson).
 * Returns { defaultType, types, switchable, selected }.
 */
export function harnessInfo(agent) {
  const h = portalConfig(agent).harness || {};
  const defaultType = h.type || 'claude-code';
  const types = Array.isArray(h.types) && h.types.length ? h.types : [defaultType];
  // An agent with its own `harness.command` wrapper chooses the harness itself.
  const switchable = types.length > 1 && !h.command;

  let selected = defaultType;
  if (switchable) {
    try {
      const override = fs.readFileSync(path.join(agent.dir, OVERRIDE_FILE), 'utf8').trim();
      if (types.includes(override)) selected = override;
    } catch {}
  }
  return { defaultType, types, switchable, selected };
}

/**
 * Select the harness the agent's next cycle runs. Selecting the default
 * removes the override file rather than writing it.
 * Returns { ok, ...harnessInfo } or { ok: false, error }.
 */
export function setHarness(agent, type) {
  const info = harnessInfo(agent);
  if (!info.switchable) {
    return { ok: false, error: `${agent.name} cannot switch harness (needs two or more harness.types and no harness.command)` };
  }
  if (!info.types.includes(type)) {
    return { ok: false, error: `${type} is not one of ${agent.name}'s harness.types: ${info.types.join(', ')}` };
  }
  const file = path.join(agent.dir, OVERRIDE_FILE);
  try {
    if (type === info.defaultType) fs.rmSync(file, { force: true });
    else fs.writeFileSync(file, `${type}\n`);
  } catch (err) {
    return { ok: false, error: `Failed to write ${file}: ${err.message}` };
  }
  return { ok: true, ...harnessInfo(agent) };
}

/**
 * Ask the agent's portal which harnesses are logged in.
 * Resolves to [{ type, loggedIn }] or null when the portal can't be reached
 * or answers with anything but 200.
 */
export function fetchHarnessAuth(agent, timeoutMs = 8000) {
  return new Promise((resolve) => {
    if (!agent.port) return resolve(null);
    const identity = agent.dir ? portalIdentity(agent) : null;
    const headers = identity ? { 'Tailscale-User-Login': identity } : {};
    const req = http.get(`http://localhost:${agent.port}/api/harness/status`, { timeout: timeoutMs, headers }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        return resolve(null);
      }
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        try {
          const data = JSON.parse(body);
          if (Array.isArray(data.harnesses)) {
            return resolve(data.harnesses.map(h => ({ type: h.type, loggedIn: !!h.loggedIn })));
          }
          resolve([{ type: data.selected || data.harnessType || 'claude-code', loggedIn: !!data.loggedIn }]);
        } catch {
          resolve(null);
        }
      });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}
