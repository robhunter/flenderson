import { getStatus, lifecycleCommand } from './docker.js';

export const MAX_EVENTS = 200;

export function diagnose(status) {
  const containers = (status && status.containers) || [];
  if (containers.length === 0) {
    return { action: 'none', reason: 'no containers' };
  }
  const down = containers.filter((c) => c.state !== 'running');
  const up = containers.filter((c) => c.state === 'running');
  if (down.length === 0) {
    return { action: 'none', reason: 'all running' };
  }
  if (up.length === 0) {
    return { action: 'none', reason: 'stack fully down' };
  }
  return {
    action: 'heal',
    reason: `${down.map((c) => c.service).join(', ')} down while ${up.map((c) => c.service).join(', ')} running`,
    down: down.map((c) => c.service),
    up: up.map((c) => c.service),
  };
}

export function createWatchdog(config, deps = {}) {
  const options = config.watchdog || {};
  const intervalMs = (options.intervalSeconds || 60) * 1000;
  const cooldownMs = (options.cooldownSeconds || 300) * 1000;
  const maxAttempts = options.maxAttempts || 3;

  const readStatus = deps.getStatus || ((agent) => getStatus(config, agent));
  const heal = deps.heal || ((agent) => lifecycleCommand(config, agent, 'start'));
  const now = deps.now || (() => Date.now());
  const log = deps.log || ((msg) => console.log(`[watchdog] ${msg}`));

  const state = new Map();
  const events = [];
  let timer = null;

  function record(event) {
    events.unshift(event);
    if (events.length > MAX_EVENTS) events.length = MAX_EVENTS;
  }

  function agentState(name) {
    if (!state.has(name)) {
      state.set(name, { attempts: 0, lastAttemptAt: 0, healed: 0, gaveUp: false });
    }
    return state.get(name);
  }

  async function checkAgent(agent) {
    const status = await readStatus(agent);
    const verdict = diagnose(status);
    const s = agentState(agent.name);

    if (verdict.action !== 'heal') {
      if (s.attempts > 0 && verdict.reason === 'all running') {
        s.attempts = 0;
        s.gaveUp = false;
      }
      return { agent: agent.name, ...verdict };
    }

    const t = now();
    if (t - s.lastAttemptAt < cooldownMs) {
      return { agent: agent.name, action: 'skipped', reason: 'cooling down', down: verdict.down };
    }
    if (s.attempts >= maxAttempts) {
      if (!s.gaveUp) {
        s.gaveUp = true;
        const event = {
          ts: new Date(t).toISOString(),
          agent: agent.name,
          outcome: 'gave_up',
          services: verdict.down,
          detail: `stopped after ${s.attempts} failed attempts`,
        };
        record(event);
        log(`${agent.name}: giving up after ${s.attempts} attempts (${verdict.reason})`);
      }
      return { agent: agent.name, action: 'skipped', reason: 'max attempts reached', down: verdict.down };
    }

    s.attempts += 1;
    s.lastAttemptAt = t;
    log(`${agent.name}: ${verdict.reason} — starting stopped containers (attempt ${s.attempts})`);

    let result;
    try {
      result = await heal(agent);
    } catch (err) {
      result = { ok: false, error: err.message };
    }

    if (result && result.ok) s.healed += 1;
    const event = {
      ts: new Date(t).toISOString(),
      agent: agent.name,
      outcome: result && result.ok ? 'healed' : 'failed',
      services: verdict.down,
      attempt: s.attempts,
      detail: result && result.ok ? verdict.reason : (result && result.error) || 'unknown error',
    };
    record(event);
    return { agent: agent.name, action: 'healed', ok: !!(result && result.ok), down: verdict.down };
  }

  async function tick() {
    if (options.enabled === false) return [];
    const results = [];
    for (const agent of Object.values(config.agents || {})) {
      if (agent.hasStack === false) continue;
      try {
        results.push(await checkAgent(agent));
      } catch (err) {
        log(`${agent.name}: check failed — ${err.message}`);
        results.push({ agent: agent.name, action: 'error', reason: err.message });
      }
    }
    return results;
  }

  function start() {
    if (timer || options.enabled === false) return false;
    timer = setInterval(() => { tick().catch(() => {}); }, intervalMs);
    if (typeof timer.unref === 'function') timer.unref();
    log(`watching ${Object.keys(config.agents || {}).length} agents every ${intervalMs / 1000}s`);
    return true;
  }

  function stop() {
    if (!timer) return false;
    clearInterval(timer);
    timer = null;
    return true;
  }

  function summary() {
    return {
      enabled: options.enabled !== false,
      running: timer !== null,
      intervalSeconds: intervalMs / 1000,
      cooldownSeconds: cooldownMs / 1000,
      maxAttempts,
      agents: Object.fromEntries([...state.entries()].map(([k, v]) => [k, { ...v }])),
      events: events.slice(0, 50),
    };
  }

  return { start, stop, tick, checkAgent, summary };
}
