import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import os from 'os';
import path from 'path';
import { composeFile, composeArgs, streamLogsArgs, execArgs, cycleArgs, rebuildScript, createJob, getJob } from '../server/lib/docker.js';

const mockConfig = {
  stacksRoot: path.join(os.homedir(), 'sandcat-stacks'),
  frameworkDir: '/home/user/agent-portal',
};

const sandcatAgent = { name: 'test-agent', deployment: 'sandcat' };
const simpleAgent = { name: 'test-agent', deployment: 'simple' };

describe('docker.composeFile', () => {
  it('returns sandcat stack path for sandcat deployment', () => {
    const file = composeFile(mockConfig, 'test-agent', 'sandcat');
    assert.equal(file, path.join(os.homedir(), 'sandcat-stacks', 'test-agent', 'docker-compose.yml'));
  });

  it('returns null for simple deployment', () => {
    assert.equal(composeFile(mockConfig, 'test-agent', 'simple'), null);
  });
});

describe('docker.composeArgs', () => {
  it('returns -f flag for sandcat', () => {
    const args = composeArgs(mockConfig, 'test-agent', 'sandcat');
    assert.equal(args.length, 2);
    assert.equal(args[0], '-f');
    assert.ok(args[1].includes('docker-compose.yml'));
  });

  it('returns empty array for simple', () => {
    assert.deepEqual(composeArgs(mockConfig, 'test-agent', 'simple'), []);
  });
});

describe('docker.streamLogsArgs', () => {
  it('builds logs command with follow', () => {
    const args = streamLogsArgs(mockConfig, sandcatAgent, null, null);
    assert.ok(args.includes('logs'));
    assert.ok(args.includes('--follow'));
  });

  it('includes tail when provided', () => {
    const args = streamLogsArgs(mockConfig, sandcatAgent, null, '50');
    assert.ok(args.includes('--tail'));
    assert.ok(args.includes('50'));
  });

  it('includes service filter when provided', () => {
    const args = streamLogsArgs(mockConfig, sandcatAgent, 'mitmproxy', null);
    assert.equal(args[args.length - 1], 'mitmproxy');
  });
});

describe('docker.execArgs', () => {
  it('builds exec command with -T flag', () => {
    const args = execArgs(mockConfig, sandcatAgent, ['echo', 'hello']);
    assert.ok(args.includes('exec'));
    assert.ok(args.includes('-T'));
    assert.ok(args.includes('agent'));
    assert.ok(args.includes('echo'));
    assert.ok(args.includes('hello'));
  });
});

describe('docker.cycleArgs', () => {
  it('builds wake.sh exec command with container paths', () => {
    const args = cycleArgs(mockConfig, sandcatAgent);
    assert.ok(args.includes('bash'));
    const bashCmd = args[args.length - 1];
    assert.ok(bashCmd.includes('/root/workspaces/agent-portal/scripts/wake.sh'));
    assert.ok(bashCmd.includes('/root/test-agent'));
  });
});

describe('docker.rebuildScript', () => {
  it('uses docker-compose-create.sh for sandcat', () => {
    const agent = { ...sandcatAgent, dir: '/home/user/agents/test-agent' };
    const { command, args } = rebuildScript(mockConfig, agent);
    assert.equal(command, 'bash');
    assert.ok(args[0].includes('docker-compose-create.sh'));
    assert.equal(args[1], '/home/user/agents/test-agent');
  });

  it('uses docker-create.sh for simple', () => {
    const agent = { ...simpleAgent, dir: '/home/user/agents/test-agent' };
    const { command, args } = rebuildScript(mockConfig, agent);
    assert.equal(command, 'bash');
    assert.ok(args[0].includes('docker-create.sh'));
  });
});

describe('docker.jobs', () => {
  it('creates and retrieves a job', () => {
    const job = createJob('test-agent');
    assert.ok(job.id.startsWith('rb-'));
    assert.equal(job.agent, 'test-agent');
    assert.equal(job.status, 'running');
    assert.deepEqual(job.output, []);

    const retrieved = getJob(job.id);
    assert.equal(retrieved, job);
  });

  it('returns null for unknown job', () => {
    assert.equal(getJob('nonexistent'), null);
  });
});
