import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { discoverAll } from '../server/lib/discovery.js';

let tmpDir;
let agentsRoot;
let secretsRoot;
let stacksRoot;

function makeConfig(overrides = {}) {
  return {
    agentsRoot,
    frameworkDir: '/tmp/framework',
    secretsRoot,
    stacksRoot,
    portalHost: null,
    agents: {},
    callers: {},
    ...overrides,
  };
}

function writeAgentYaml(agentDir, content) {
  fs.mkdirSync(agentDir, { recursive: true });
  fs.writeFileSync(path.join(agentDir, 'agent.yaml'), content);
}

function writePortalConfig(agentDir, obj) {
  fs.mkdirSync(agentDir, { recursive: true });
  fs.writeFileSync(path.join(agentDir, 'portal.config.json'), JSON.stringify(obj));
}

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flenderson-disc-'));
  agentsRoot = path.join(tmpDir, 'agents');
  secretsRoot = path.join(tmpDir, 'secrets');
  stacksRoot = path.join(tmpDir, 'stacks');
  fs.mkdirSync(agentsRoot);
  fs.mkdirSync(secretsRoot);
  fs.mkdirSync(stacksRoot);
});

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true });
});

describe('discovery.discoverAll', () => {
  it('reads agent.yaml fields', () => {
    const agentDir = path.join(agentsRoot, 'test-agent');
    writeAgentYaml(agentDir, `
name: test-agent
port: 8083
cron-schedule: "0 */4 * * *"
cron-file: /etc/cron.d/test-agent
lock-file: /tmp/test-agent.lock
repo: robhunter/test-agent
`);

    const config = makeConfig({
      agents: { 'test-agent': { name: 'test-agent', dir: agentDir, deployment: 'sandcat', controllable: false, permissions: {} } },
    });

    const agents = discoverAll(config);
    assert.equal(agents['test-agent'].port, 8083);
    assert.equal(agents['test-agent'].cronSchedule, '0 */4 * * *');
    assert.equal(agents['test-agent'].cronFile, '/etc/cron.d/test-agent');
    assert.equal(agents['test-agent'].lockFile, '/tmp/test-agent.lock');
    assert.equal(agents['test-agent'].repo, 'robhunter/test-agent');
  });

  it('reads portal.config.json fields', () => {
    const agentDir = path.join(agentsRoot, 'test-agent');
    writeAgentYaml(agentDir, 'name: test-agent\nport: 8083\n');
    writePortalConfig(agentDir, {
      name: 'Test Agent',
      features: { tabs: ['journal', 'status'] },
      sidebar: { type: 'simple' },
      authors: { rob: { color: '#1565c0' } },
    });

    const config = makeConfig({
      agents: { 'test-agent': { name: 'test-agent', dir: agentDir, deployment: 'sandcat', controllable: false, permissions: {} } },
    });

    const agents = discoverAll(config);
    assert.equal(agents['test-agent'].displayName, 'Test Agent');
    assert.deepEqual(agents['test-agent'].features, { tabs: ['journal', 'status'] });
    assert.deepEqual(agents['test-agent'].sidebar, { type: 'simple' });
  });

  it('defaults displayName to agent name when no portal.config.json', () => {
    const agentDir = path.join(agentsRoot, 'test-agent');
    writeAgentYaml(agentDir, 'name: test-agent\nport: 8083\n');

    const config = makeConfig({
      agents: { 'test-agent': { name: 'test-agent', dir: agentDir, deployment: 'sandcat', controllable: false, permissions: {} } },
    });

    const agents = discoverAll(config);
    assert.equal(agents['test-agent'].displayName, 'test-agent');
  });

  it('builds portalUrl from localhost by default', () => {
    const agentDir = path.join(agentsRoot, 'test-agent');
    writeAgentYaml(agentDir, 'name: test-agent\nport: 8083\n');

    const config = makeConfig({
      agents: { 'test-agent': { name: 'test-agent', dir: agentDir, deployment: 'sandcat', controllable: false, permissions: {} } },
    });

    const agents = discoverAll(config);
    assert.equal(agents['test-agent'].portalUrl, 'http://localhost:8083');
  });

  it('uses portalHost when configured', () => {
    const agentDir = path.join(agentsRoot, 'test-agent');
    writeAgentYaml(agentDir, 'name: test-agent\nport: 8083\n');

    const config = makeConfig({
      portalHost: 'http://my-mac.ts.net',
      agents: { 'test-agent': { name: 'test-agent', dir: agentDir, deployment: 'sandcat', controllable: false, permissions: {} } },
    });

    const agents = discoverAll(config);
    assert.equal(agents['test-agent'].portalUrl, 'http://my-mac.ts.net:8083');
  });

  it('sets portalUrl to null when no port', () => {
    const agentDir = path.join(agentsRoot, 'test-agent');
    writeAgentYaml(agentDir, 'name: test-agent\n');

    const config = makeConfig({
      agents: { 'test-agent': { name: 'test-agent', dir: agentDir, deployment: 'sandcat', controllable: false, permissions: {} } },
    });

    const agents = discoverAll(config);
    assert.equal(agents['test-agent'].portalUrl, null);
  });

  it('detects Sandcat secrets when present', () => {
    const agentDir = path.join(agentsRoot, 'test-agent');
    writeAgentYaml(agentDir, 'name: test-agent\nport: 8083\n');

    // Create secrets file
    const secretsDir = path.join(secretsRoot, 'test-agent');
    fs.mkdirSync(secretsDir, { recursive: true });
    fs.writeFileSync(path.join(secretsDir, 'settings.json'), '{}');

    const config = makeConfig({
      agents: { 'test-agent': { name: 'test-agent', dir: agentDir, deployment: 'sandcat', controllable: false, permissions: {} } },
    });

    const agents = discoverAll(config);
    assert.equal(agents['test-agent'].hasSecrets, true);
  });

  it('reports hasSecrets false when no secrets file', () => {
    const agentDir = path.join(agentsRoot, 'test-agent');
    writeAgentYaml(agentDir, 'name: test-agent\nport: 8083\n');

    const config = makeConfig({
      agents: { 'test-agent': { name: 'test-agent', dir: agentDir, deployment: 'sandcat', controllable: false, permissions: {} } },
    });

    const agents = discoverAll(config);
    assert.equal(agents['test-agent'].hasSecrets, false);
  });

  it('detects Sandcat stack when present', () => {
    const agentDir = path.join(agentsRoot, 'test-agent');
    writeAgentYaml(agentDir, 'name: test-agent\nport: 8083\n');

    const stackDir = path.join(stacksRoot, 'test-agent');
    fs.mkdirSync(stackDir, { recursive: true });
    fs.writeFileSync(path.join(stackDir, 'docker-compose.yml'), 'version: "3"');

    const config = makeConfig({
      agents: { 'test-agent': { name: 'test-agent', dir: agentDir, deployment: 'sandcat', controllable: false, permissions: {} } },
    });

    const agents = discoverAll(config);
    assert.equal(agents['test-agent'].hasStack, true);
  });

  it('handles missing agent.yaml gracefully', () => {
    const agentDir = path.join(agentsRoot, 'test-agent');
    fs.mkdirSync(agentDir, { recursive: true });
    // No agent.yaml written

    const config = makeConfig({
      agents: { 'test-agent': { name: 'test-agent', dir: agentDir, deployment: 'sandcat', controllable: false, permissions: {} } },
    });

    const agents = discoverAll(config);
    assert.ok(agents['test-agent'].agentYamlError);
    assert.equal(agents['test-agent'].port, undefined);
  });

  it('handles malformed agent.yaml gracefully', () => {
    const agentDir = path.join(agentsRoot, 'test-agent');
    fs.mkdirSync(agentDir, { recursive: true });
    fs.writeFileSync(path.join(agentDir, 'agent.yaml'), '{{{{not valid yaml');

    const config = makeConfig({
      agents: { 'test-agent': { name: 'test-agent', dir: agentDir, deployment: 'sandcat', controllable: false, permissions: {} } },
    });

    const agents = discoverAll(config);
    assert.ok(agents['test-agent'].agentYamlError);
  });

  it('discovers multiple agents', () => {
    for (const name of ['agent-a', 'agent-b']) {
      const dir = path.join(agentsRoot, name);
      writeAgentYaml(dir, `name: ${name}\nport: 8080\n`);
    }

    const config = makeConfig({
      agents: {
        'agent-a': { name: 'agent-a', dir: path.join(agentsRoot, 'agent-a'), deployment: 'sandcat', controllable: false, permissions: {} },
        'agent-b': { name: 'agent-b', dir: path.join(agentsRoot, 'agent-b'), deployment: 'sandcat', controllable: false, permissions: {} },
      },
    });

    const agents = discoverAll(config);
    assert.ok(agents['agent-a']);
    assert.ok(agents['agent-b']);
  });

  it('preserves original agent config fields', () => {
    const agentDir = path.join(agentsRoot, 'test-agent');
    writeAgentYaml(agentDir, 'name: test-agent\nport: 8083\n');

    const config = makeConfig({
      agents: { 'test-agent': { name: 'test-agent', dir: agentDir, deployment: 'simple', controllable: true, permissions: { x: new Set(['restart']) } } },
    });

    const agents = discoverAll(config);
    assert.equal(agents['test-agent'].deployment, 'simple');
    assert.equal(agents['test-agent'].controllable, true);
    assert.ok(agents['test-agent'].permissions.x.has('restart'));
  });
});

describe('discovery against real agent dirs', () => {
  // Set FLENDERSON_DEV_AGENT_DIR to a real dev-agent checkout to run this.
  it('discovers dev-agent from real filesystem', (t) => {
    const devAgentDir = process.env.FLENDERSON_DEV_AGENT_DIR;
    if (!devAgentDir || !fs.existsSync(path.join(devAgentDir, 'agent.yaml'))) {
      t.skip('FLENDERSON_DEV_AGENT_DIR not set');
      return;
    }

    const config = makeConfig({
      agentsRoot: path.dirname(devAgentDir),
      agents: { 'dev-agent': { name: 'dev-agent', dir: devAgentDir, deployment: 'sandcat', controllable: false, permissions: {} } },
    });

    const agents = discoverAll(config);
    assert.equal(agents['dev-agent'].port, 8083);
    assert.equal(agents['dev-agent'].displayName, 'Dev Agent');
    assert.equal(agents['dev-agent'].cronSchedule, '0 */4 * * *');
  });
});
