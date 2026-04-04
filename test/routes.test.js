import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import express from 'express';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { createAgentsRouter } from '../server/routes/agents.js';
import { createSecretsRouter } from '../server/routes/secrets.js';

// Minimal config with mock agents pointing at real dev-agent dir
const devAgentDir = '/Users/robhunter/code/agents/dev-agent';
const hasDevAgent = fs.existsSync(path.join(devAgentDir, 'agent.yaml'));

let tmpDir;
let app;
let server;
let baseUrl;

function get(path) {
  return fetch(`${baseUrl}${path}`).then(r => r.json());
}

function post(path, body) {
  return fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  }).then(r => r.json());
}

function patch(path, body) {
  return fetch(`${baseUrl}${path}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then(r => r.json());
}

function del(path) {
  return fetch(`${baseUrl}${path}`, { method: 'DELETE' }).then(r => r.json());
}

before(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flenderson-routes-'));
  const secretsRoot = path.join(tmpDir, 'secrets');
  fs.mkdirSync(secretsRoot);

  // Create test secrets
  const testSecretsDir = path.join(secretsRoot, 'test-agent');
  fs.mkdirSync(testSecretsDir);
  fs.writeFileSync(path.join(testSecretsDir, 'settings.json'), JSON.stringify({
    env: { FOO: 'bar' },
    secrets: { API_KEY: { value: 'sk-abcdefghijklmnopqrstuvwxyz', hosts: ['api.example.com'] } },
    network: [{ action: 'allow', host: '*' }],
  }));

  const config = {
    agentsRoot: '/tmp',
    frameworkDir: '/tmp',
    secretsRoot,
    stacksRoot: path.join(tmpDir, 'stacks'),
    portalHost: null,
    agents: {
      'test-agent': {
        name: 'test-agent',
        displayName: 'Test Agent',
        dir: '/tmp/test-agent',
        deployment: 'sandcat',
        controllable: false,
        permissions: {},
        port: 8099,
        cronSchedule: '0 */2 * * *',
        cronFile: '/etc/cron.d/test-agent',
        lockFile: '/tmp/test-agent.lock',
        portalUrl: 'http://localhost:8099',
        hasSecrets: true,
        hasStack: false,
      },
    },
    callers: {},
  };

  app = express();
  app.use(express.json());
  app.use('/api/agents', createAgentsRouter(config));
  app.use('/api/agents', createSecretsRouter(config));

  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise(resolve => server.close(resolve));
  fs.rmSync(tmpDir, { recursive: true });
});

describe('GET /api/agents', () => {
  it('returns agent list', async () => {
    const data = await get('/api/agents');
    assert.equal(data.ok, true);
    assert.equal(data.agents.length, 1);
    assert.equal(data.agents[0].name, 'test-agent');
    assert.equal(data.agents[0].displayName, 'Test Agent');
    assert.equal(data.agents[0].cronSchedule, '0 */2 * * *');
    assert.ok(data.agents[0].cronNextRun); // should have computed next run
  });
});

describe('GET /api/agents/:name', () => {
  it('returns agent detail', async () => {
    const data = await get('/api/agents/test-agent');
    assert.equal(data.ok, true);
    assert.equal(data.agent.name, 'test-agent');
    assert.equal(data.agent.port, 8099);
    assert.equal(data.agent.cronFile, '/etc/cron.d/test-agent');
  });

  it('returns 404 for unknown agent', async () => {
    const res = await fetch(`${baseUrl}/api/agents/nonexistent`);
    assert.equal(res.status, 404);
    const data = await res.json();
    assert.equal(data.ok, false);
  });
});

describe('secrets routes', () => {
  it('GET /api/agents/:name/secrets returns masked values', async () => {
    const data = await get('/api/agents/test-agent/secrets');
    assert.equal(data.ok, true);
    assert.ok(data.settings.secrets.API_KEY.value.includes('*'));
    assert.equal(data.settings.env.FOO, 'bar');
  });

  it('GET /api/agents/:name/secrets?reveal=true returns full values', async () => {
    const data = await get('/api/agents/test-agent/secrets?reveal=true');
    assert.equal(data.ok, true);
    assert.equal(data.settings.secrets.API_KEY.value, 'sk-abcdefghijklmnopqrstuvwxyz');
  });

  it('PATCH env var', async () => {
    const data = await patch('/api/agents/test-agent/secrets/env/NEW_VAR', { value: 'hello' });
    assert.equal(data.ok, true);
    const check = await get('/api/agents/test-agent/secrets');
    assert.equal(check.settings.env.NEW_VAR, 'hello');
  });

  it('DELETE env var', async () => {
    await patch('/api/agents/test-agent/secrets/env/TO_DELETE', { value: 'temp' });
    const data = await del('/api/agents/test-agent/secrets/env/TO_DELETE');
    assert.equal(data.ok, true);
    const check = await get('/api/agents/test-agent/secrets');
    assert.equal(check.settings.env.TO_DELETE, undefined);
  });

  it('PATCH secret hosts without changing value', async () => {
    const data = await patch('/api/agents/test-agent/secrets/secret/API_KEY', {
      hosts: ['api.example.com', 'api2.example.com'],
    });
    assert.equal(data.ok, true);
    const check = await get('/api/agents/test-agent/secrets?reveal=true');
    assert.equal(check.settings.secrets.API_KEY.value, 'sk-abcdefghijklmnopqrstuvwxyz');
    assert.deepEqual(check.settings.secrets.API_KEY.hosts, ['api.example.com', 'api2.example.com']);
  });

  it('returns 404 for unknown agent secrets', async () => {
    const res = await fetch(`${baseUrl}/api/agents/nonexistent/secrets`);
    assert.equal(res.status, 404);
  });
});
