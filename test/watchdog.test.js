import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { diagnose, createWatchdog } from '../server/lib/watchdog.js';

function status(...pairs) {
  return { containers: pairs.map(([service, state]) => ({ service, state, name: service })) };
}

describe('watchdog.diagnose', () => {
  it('heals when a sidecar is down while others run', () => {
    const v = diagnose(status(['agent', 'running'], ['mitmproxy', 'exited'], ['wg-client', 'running']));
    assert.equal(v.action, 'heal');
    assert.deepEqual(v.down, ['mitmproxy']);
    assert.deepEqual(v.up, ['agent', 'wg-client']);
  });

  it('does nothing when everything is running', () => {
    const v = diagnose(status(['agent', 'running'], ['mitmproxy', 'running']));
    assert.equal(v.action, 'none');
    assert.equal(v.reason, 'all running');
  });

  it('leaves a fully stopped stack alone', () => {
    const v = diagnose(status(['agent', 'exited'], ['mitmproxy', 'exited'], ['wg-client', 'exited']));
    assert.equal(v.action, 'none');
    assert.equal(v.reason, 'stack fully down');
  });

  it('does nothing when there are no containers', () => {
    assert.equal(diagnose({ containers: [] }).action, 'none');
    assert.equal(diagnose(null).action, 'none');
  });
});

function harness(overrides = {}) {
  const calls = [];
  let clock = 1_000_000;
  const agent = { name: 'dev-agent', dir: '/x', deployment: 'sandcat' };
  const config = {
    agents: { 'dev-agent': agent },
    watchdog: { enabled: true, intervalSeconds: 60, cooldownSeconds: 300, maxAttempts: 3 },
  };
  const deps = {
    getStatus: overrides.getStatus || (async () => status(['agent', 'running'], ['mitmproxy', 'exited'])),
    heal: overrides.heal || (async (a) => { calls.push(a.name); return { ok: true }; }),
    now: () => clock,
    log: () => {},
  };
  return {
    wd: createWatchdog(config, deps),
    calls,
    advance: (seconds) => { clock += seconds * 1000; },
  };
}

describe('watchdog.tick', () => {
  it('starts stopped containers on a partial outage', async () => {
    const h = harness();
    const results = await h.wd.tick();
    assert.equal(results[0].action, 'healed');
    assert.deepEqual(h.calls, ['dev-agent']);
  });

  it('does not touch a stack that is entirely stopped', async () => {
    const h = harness({ getStatus: async () => status(['agent', 'exited'], ['mitmproxy', 'exited']) });
    const results = await h.wd.tick();
    assert.equal(results[0].action, 'none');
    assert.deepEqual(h.calls, []);
  });

  it('respects the cooldown between attempts', async () => {
    const h = harness();
    await h.wd.tick();
    await h.wd.tick();
    assert.deepEqual(h.calls, ['dev-agent'], 'second tick inside cooldown should not act');

    h.advance(301);
    await h.wd.tick();
    assert.deepEqual(h.calls, ['dev-agent', 'dev-agent']);
  });

  it('gives up after maxAttempts and records it once', async () => {
    const h = harness();
    for (let i = 0; i < 5; i++) {
      await h.wd.tick();
      h.advance(301);
    }
    assert.equal(h.calls.length, 3, 'should stop at maxAttempts');
    const gaveUp = h.wd.summary().events.filter((e) => e.outcome === 'gave_up');
    assert.equal(gaveUp.length, 1, 'gave_up recorded exactly once');
  });

  it('resets attempts once the stack recovers', async () => {
    let healthy = false;
    const h = harness({
      getStatus: async () => (healthy
        ? status(['agent', 'running'], ['mitmproxy', 'running'])
        : status(['agent', 'running'], ['mitmproxy', 'exited'])),
    });
    await h.wd.tick();
    h.advance(301);
    await h.wd.tick();
    assert.equal(h.calls.length, 2);

    healthy = true;
    await h.wd.tick();
    assert.equal(h.wd.summary().agents['dev-agent'].attempts, 0);

    healthy = false;
    h.advance(301);
    await h.wd.tick();
    assert.equal(h.calls.length, 3, 'should act again after a recovery reset');
  });

  it('records a failed heal without counting it as healed', async () => {
    const h = harness({ heal: async () => ({ ok: false, error: 'docker exploded' }) });
    await h.wd.tick();
    const s = h.wd.summary();
    assert.equal(s.agents['dev-agent'].healed, 0);
    assert.equal(s.events[0].outcome, 'failed');
    assert.match(s.events[0].detail, /docker exploded/);
  });

  it('survives a status error without stopping the sweep', async () => {
    const h = harness({ getStatus: async () => { throw new Error('compose ps failed'); } });
    const results = await h.wd.tick();
    assert.equal(results[0].action, 'error');
  });

  it('keeps an event history for diagnosing frequency', async () => {
    const h = harness();
    for (let i = 0; i < 3; i++) { await h.wd.tick(); h.advance(301); }
    const events = h.wd.summary().events;
    assert.ok(events.length >= 3);
    assert.equal(events[0].agent, 'dev-agent');
    assert.deepEqual(events[0].services, ['mitmproxy']);
    assert.ok(events[0].ts);
  });
});

describe('watchdog lifecycle', () => {
  it('does not start when disabled', () => {
    const wd = createWatchdog(
      { agents: {}, watchdog: { enabled: false } },
      { getStatus: async () => ({ containers: [] }), heal: async () => ({ ok: true }), log: () => {} },
    );
    assert.equal(wd.start(), false);
    assert.equal(wd.summary().enabled, false);
  });

  it('starts and stops cleanly', () => {
    const h = harness();
    assert.equal(h.wd.start(), true);
    assert.equal(h.wd.summary().running, true);
    assert.equal(h.wd.stop(), true);
    assert.equal(h.wd.summary().running, false);
  });
});

describe('watchdog respects the disabled flag', () => {
  it('tick does nothing when disabled', async () => {
    const calls = [];
    const wd = createWatchdog(
      { agents: { a: { name: 'a' } }, watchdog: { enabled: false } },
      {
        getStatus: async () => status(['agent', 'running'], ['mitmproxy', 'exited']),
        heal: async (x) => { calls.push(x.name); return { ok: true }; },
        log: () => {},
      },
    );
    assert.deepEqual(await wd.tick(), []);
    assert.deepEqual(calls, [], 'a disabled watchdog must never touch a stack');
  });
});
