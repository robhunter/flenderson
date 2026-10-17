import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { load, validate, getAgent, getCallerByUid } from '../server/lib/config.js';

function tmpYaml(content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flenderson-test-'));
  const file = path.join(dir, 'test.yaml');
  fs.writeFileSync(file, content);
  return { file, dir, cleanup: () => fs.rmSync(dir, { recursive: true }) };
}

const MINIMAL_YAML = `
listen: "0.0.0.0:9090"
agents_root: "/tmp/agents"
framework_dir: "/tmp/framework"
agents:
  test-agent:
    dir: "test-agent"
`;

const FULL_YAML = `
listen: "0.0.0.0:9090"
agents_root: "/tmp/agents"
framework_dir: "/tmp/framework"
portal_host: "http://my-mac.ts.net"
secrets_root: "/tmp/secrets"
stacks_root: "/tmp/stacks"
auth:
  callers:
    agentbox:
      uid: "agent-abc123"
      public_jwk: '{"crv":"Ed25519","x":"test","kty":"OKP","kid":"test"}'
agents:
  dev-agent:
    dir: "dev-agent"
    deployment: sandcat
    controllable: true
    permissions:
      agentbox: [restart, stop, start, logs, status]
  agent-pm:
    dir: "agent-pm"
    deployment: sandcat
    controllable: false
`;

describe('config.load', () => {
  it('loads a valid YAML config file', () => {
    const { file, cleanup } = tmpYaml(MINIMAL_YAML);
    try {
      const config = load(file);
      assert.equal(config.listen.host, '0.0.0.0');
      assert.equal(config.listen.port, 9090);
      assert.equal(config.agentsRoot, '/tmp/agents');
      assert.ok(config.agents['test-agent']);
    } finally {
      cleanup();
    }
  });

  it('throws on missing file', () => {
    assert.throws(() => load('/nonexistent/path.yaml'), /not found/);
  });
});

describe('config.validate', () => {
  it('parses listen into host and port', () => {
    const config = validate({
      listen: '127.0.0.1:8080',
      agents_root: '/tmp',
      framework_dir: '/tmp',
      agents: { a: { dir: 'a' } },
    });
    assert.equal(config.listen.host, '127.0.0.1');
    assert.equal(config.listen.port, 8080);
  });

  it('defaults listen to 127.0.0.1:9090 when omitted', () => {
    const config = validate({ agents_root: '/tmp', framework_dir: '/tmp', agents: { a: { dir: 'a' } } });
    assert.equal(config.listen.host, '127.0.0.1');
    assert.equal(config.listen.port, 9090);
  });

  it('rejects invalid listen format', () => {
    assert.throws(
      () => validate({ listen: 'bad', agents_root: '/tmp', framework_dir: '/tmp', agents: { a: { dir: 'a' } } }),
      /Invalid listen format/
    );
  });

  it('rejects missing agents_root', () => {
    assert.throws(
      () => validate({ listen: '0.0.0.0:9090', framework_dir: '/tmp', agents: {} }),
      /agents_root/
    );
  });

  it('rejects missing framework_dir', () => {
    assert.throws(
      () => validate({ listen: '0.0.0.0:9090', agents_root: '/tmp', agents: {} }),
      /framework_dir/
    );
  });

  it('rejects missing agents', () => {
    assert.throws(
      () => validate({ listen: '0.0.0.0:9090', agents_root: '/tmp', framework_dir: '/tmp' }),
      /agents/
    );
  });

  it('rejects agent with missing dir', () => {
    assert.throws(
      () => validate({ listen: '0.0.0.0:9090', agents_root: '/tmp', framework_dir: '/tmp', agents: { a: {} } }),
      /missing required field: dir/
    );
  });

  it('rejects invalid deployment type', () => {
    assert.throws(
      () => validate({
        listen: '0.0.0.0:9090', agents_root: '/tmp', framework_dir: '/tmp',
        agents: { a: { dir: 'a', deployment: 'kubernetes' } },
      }),
      /invalid deployment/
    );
  });

  it('rejects controllable agent without permissions', () => {
    assert.throws(
      () => validate({
        listen: '0.0.0.0:9090', agents_root: '/tmp', framework_dir: '/tmp',
        agents: { a: { dir: 'a', controllable: true } },
      }),
      /no permissions defined/
    );
  });

  it('rejects unknown permission', () => {
    assert.throws(
      () => validate({
        listen: '0.0.0.0:9090', agents_root: '/tmp', framework_dir: '/tmp',
        agents: { a: { dir: 'a', controllable: true, permissions: { x: ['fly'] } } },
      }),
      /unknown permission/
    );
  });

  it('defaults deployment to sandcat', () => {
    const config = validate({
      listen: '0.0.0.0:9090', agents_root: '/tmp', framework_dir: '/tmp',
      agents: { a: { dir: 'a' } },
    });
    assert.equal(config.agents.a.deployment, 'sandcat');
  });

  it('defaults controllable to false', () => {
    const config = validate({
      listen: '0.0.0.0:9090', agents_root: '/tmp', framework_dir: '/tmp',
      agents: { a: { dir: 'a' } },
    });
    assert.equal(config.agents.a.controllable, false);
  });

  it('resolves agent dir relative to agents_root', () => {
    const config = validate({
      listen: '0.0.0.0:9090', agents_root: '/home/user/agents', framework_dir: '/tmp',
      agents: { a: { dir: 'my-agent' } },
    });
    assert.equal(config.agents.a.dir, '/home/user/agents/my-agent');
  });

  it('parses portal_host, secrets_root, stacks_root', () => {
    const { file, cleanup } = tmpYaml(FULL_YAML);
    try {
      const config = load(file);
      assert.equal(config.portalHost, 'http://my-mac.ts.net');
      assert.equal(config.secretsRoot, '/tmp/secrets');
      assert.equal(config.stacksRoot, '/tmp/stacks');
    } finally {
      cleanup();
    }
  });

  it('defaults secrets_root and stacks_root to ~/...', () => {
    const config = validate({
      listen: '0.0.0.0:9090', agents_root: '/tmp', framework_dir: '/tmp',
      agents: { a: { dir: 'a' } },
    });
    assert.equal(config.secretsRoot, path.join(os.homedir(), 'sandcat-secrets'));
    assert.equal(config.stacksRoot, path.join(os.homedir(), 'sandcat-stacks'));
  });

  it('parses auth callers with string public_jwk', () => {
    const { file, cleanup } = tmpYaml(FULL_YAML);
    try {
      const config = load(file);
      const caller = getCallerByUid(config, 'agent-abc123');
      assert.ok(caller);
      assert.equal(caller.callerId, 'agentbox');
      assert.equal(caller.publicJwk.crv, 'Ed25519');
    } finally {
      cleanup();
    }
  });

  it('parses permissions as Sets', () => {
    const { file, cleanup } = tmpYaml(FULL_YAML);
    try {
      const config = load(file);
      const agent = getAgent(config, 'dev-agent');
      assert.ok(agent.permissions.agentbox instanceof Set);
      assert.ok(agent.permissions.agentbox.has('restart'));
      assert.ok(!agent.permissions.agentbox.has('exec'));
    } finally {
      cleanup();
    }
  });

  it('handles non-controllable agents', () => {
    const { file, cleanup } = tmpYaml(FULL_YAML);
    try {
      const config = load(file);
      const pm = getAgent(config, 'agent-pm');
      assert.equal(pm.controllable, false);
    } finally {
      cleanup();
    }
  });

  it('works with no auth section', () => {
    const config = validate({
      listen: '0.0.0.0:9090', agents_root: '/tmp', framework_dir: '/tmp',
      agents: { a: { dir: 'a' } },
    });
    assert.deepEqual(config.callers, {});
  });
});

describe('config helpers', () => {
  it('getAgent returns null for unknown agent', () => {
    const config = validate({
      listen: '0.0.0.0:9090', agents_root: '/tmp', framework_dir: '/tmp',
      agents: { a: { dir: 'a' } },
    });
    assert.equal(getAgent(config, 'nonexistent'), null);
  });

  it('getCallerByUid returns null for unknown uid', () => {
    const config = validate({
      listen: '0.0.0.0:9090', agents_root: '/tmp', framework_dir: '/tmp',
      agents: { a: { dir: 'a' } },
    });
    assert.equal(getCallerByUid(config, 'unknown'), null);
  });
});
