import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import express from 'express';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { harnessInfo, setHarness, fetchHarnessAuth, OVERRIDE_FILE } from '../server/lib/harness.js';
import { createAgentsRouter } from '../server/routes/agents.js';

let tmpDir;

function makeAgent(name, harness) {
  const dir = path.join(tmpDir, name);
  fs.mkdirSync(dir, { recursive: true });
  const portalConfig = { name };
  if (harness) portalConfig.harness = harness;
  fs.writeFileSync(path.join(dir, 'portal.config.json'), JSON.stringify(portalConfig));
  return { name, dir, deployment: 'sandcat', permissions: {} };
}

const overridePath = (agent) => path.join(agent.dir, OVERRIDE_FILE);

before(() => { tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flenderson-harness-')); });
after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

describe('harnessInfo', () => {
  it('defaults to claude-code with no harness block', () => {
    const agent = makeAgent('plain');
    assert.deepEqual(harnessInfo(agent), { defaultType: 'claude-code', types: ['claude-code'], switchable: false, selected: 'claude-code' });
  });

  it('is switchable with two types and no command', () => {
    const agent = makeAgent('pm', { type: 'claude-code', types: ['claude-code', 'codex'] });
    assert.equal(harnessInfo(agent).switchable, true);
    assert.equal(harnessInfo(agent).selected, 'claude-code');
  });

  it('is not switchable when a wrapper command picks the harness', () => {
    const agent = makeAgent('wrapped', { type: 'codex', types: ['codex', 'claude-code'], command: 'bash scripts/w.sh' });
    fs.writeFileSync(overridePath(agent), 'claude-code');
    const info = harnessInfo(agent);
    assert.equal(info.switchable, false);
    assert.equal(info.selected, 'codex');
  });

  it('ignores an override naming an unlisted type', () => {
    const agent = makeAgent('odd', { type: 'claude-code', types: ['claude-code', 'codex'] });
    fs.writeFileSync(overridePath(agent), 'goose\n');
    assert.equal(harnessInfo(agent).selected, 'claude-code');
  });
});

describe('setHarness', () => {
  let agent;
  beforeEach(() => { agent = makeAgent('coder', { type: 'claude-code', types: ['claude-code', 'codex'] }); fs.rmSync(overridePath(agent), { force: true }); });

  it('writes the override for a non-default type', () => {
    const result = setHarness(agent, 'codex');
    assert.equal(result.ok, true);
    assert.equal(result.selected, 'codex');
    assert.equal(fs.readFileSync(overridePath(agent), 'utf8'), 'codex\n');
  });

  it('removes the override when switching back to the default', () => {
    setHarness(agent, 'codex');
    const result = setHarness(agent, 'claude-code');
    assert.equal(result.selected, 'claude-code');
    assert.equal(fs.existsSync(overridePath(agent)), false);
  });

  it('rejects an unlisted type', () => {
    const result = setHarness(agent, 'goose');
    assert.equal(result.ok, false);
    assert.match(result.error, /not one of/);
    assert.equal(fs.existsSync(overridePath(agent)), false);
  });

  it('rejects agents that cannot switch', () => {
    const plain = makeAgent('plain2');
    assert.equal(setHarness(plain, 'codex').ok, false);
  });
});

describe('fetchHarnessAuth', () => {
  let portal;
  let response;
  let status;
  let seenIdentity;
  before(async () => {
    portal = http.createServer((req, res) => {
      if (req.url !== '/api/harness/status') { res.writeHead(404); return res.end(); }
      seenIdentity = req.headers['tailscale-user-login'] || null;
      res.writeHead(status || 200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(response));
    });
    await new Promise(resolve => portal.listen(0, '127.0.0.1', resolve));
  });
  after(() => portal.close());
  beforeEach(() => { status = 200; seenIdentity = undefined; });

  it('returns each harness from a multi-harness portal', async () => {
    response = { loggedIn: false, harnessType: 'multi', harnesses: [{ type: 'claude-code', loggedIn: true }, { type: 'codex', loggedIn: false }], selected: 'claude-code' };
    const auth = await fetchHarnessAuth({ port: portal.address().port });
    assert.deepEqual(auth, [{ type: 'claude-code', loggedIn: true }, { type: 'codex', loggedIn: false }]);
  });

  it('wraps a single-harness response', async () => {
    response = { loggedIn: true, email: 'x@example.com' };
    const auth = await fetchHarnessAuth({ port: portal.address().port });
    assert.deepEqual(auth, [{ type: 'claude-code', loggedIn: true }]);
  });

  it('returns null when the portal rejects the request', async () => {
    status = 401;
    response = { error: 'Unauthorized — no identity header' };
    assert.equal(await fetchHarnessAuth({ port: portal.address().port }), null);
  });

  it('presents the portal allowlist identity', async () => {
    response = { loggedIn: true };
    const agent = makeAgent('authed-portal');
    const config = JSON.parse(fs.readFileSync(path.join(agent.dir, 'portal.config.json'), 'utf8'));
    config.auth = { allowedUsers: ['robhunter@github'] };
    fs.writeFileSync(path.join(agent.dir, 'portal.config.json'), JSON.stringify(config));
    await fetchHarnessAuth({ ...agent, port: portal.address().port });
    assert.equal(seenIdentity, 'robhunter@github');
  });

  it('sends no identity for a portal with no allowlist', async () => {
    response = { loggedIn: true };
    const agent = makeAgent('open-portal');
    await fetchHarnessAuth({ ...agent, port: portal.address().port });
    assert.equal(seenIdentity, null);
  });

  it('returns null when the portal is unreachable', async () => {
    const closed = http.createServer();
    await new Promise(resolve => closed.listen(0, '127.0.0.1', resolve));
    const port = closed.address().port;
    await new Promise(resolve => closed.close(resolve));
    assert.equal(await fetchHarnessAuth({ port }, 1000), null);
  });
});

describe('harness routes', () => {
  let server;
  let baseUrl;
  let agents;

  before(async () => {
    agents = {
      'agent-pm': makeAgent('agent-pm', { type: 'claude-code', types: ['claude-code', 'codex'] }),
      'agent-coder': makeAgent('agent-coder', { type: 'claude-code', types: ['claude-code', 'codex'] }),
      'wrapper-agent': makeAgent('wrapper-agent', { type: 'codex', types: ['codex', 'claude-code'], command: 'bash scripts/review-wrapper.sh' }),
    };
    const config = { agentsRoot: tmpDir, frameworkDir: tmpDir, secretsRoot: tmpDir, stacksRoot: path.join(tmpDir, 'stacks'), agents };
    const app = express();
    app.use(express.json());
    app.use('/api/agents', createAgentsRouter(config));
    await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => server.close());

  const post = (p, body) => fetch(`${baseUrl}${p}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }).then(async r => ({ status: r.status, data: await r.json() }));

  it('GET /:name/harness reports selection (auth null without a portal)', async () => {
    const data = await fetch(`${baseUrl}/api/agents/agent-pm/harness`).then(r => r.json());
    assert.equal(data.ok, true);
    assert.equal(data.selected, 'claude-code');
    assert.deepEqual(data.types, ['claude-code', 'codex']);
    assert.equal(data.auth, null);
  });

  it('POST /:name/harness switches one agent', async () => {
    const { status, data } = await post('/api/agents/agent-pm/harness', { type: 'codex' });
    assert.equal(status, 200);
    assert.equal(data.selected, 'codex');
    assert.equal(harnessInfo(agents['agent-coder']).selected, 'claude-code');
  });

  it('POST /:name/harness rejects bad input', async () => {
    assert.equal((await post('/api/agents/agent-pm/harness', { type: 'goose' })).status, 400);
    assert.equal((await post('/api/agents/agent-pm/harness', {})).status, 400);
    assert.equal((await post('/api/agents/wrapper-agent/harness', { type: 'claude-code' })).status, 400);
    assert.equal((await post('/api/agents/nope/harness', { type: 'codex' })).status, 404);
  });

  it('POST /harness switches every switchable agent and skips wrappers', async () => {
    const { data } = await post('/api/agents/harness', { type: 'codex' });
    assert.equal(data.ok, true);
    assert.deepEqual(data.results.map(r => r.agent).sort(), ['agent-coder', 'agent-pm']);
    assert.equal(harnessInfo(agents['agent-coder']).selected, 'codex');
    assert.equal(fs.existsSync(overridePath(agents['wrapper-agent'])), false);

    await post('/api/agents/harness', { type: 'claude-code' });
    assert.equal(harnessInfo(agents['agent-pm']).selected, 'claude-code');
    assert.equal(fs.existsSync(overridePath(agents['agent-pm'])), false);
  });
});
