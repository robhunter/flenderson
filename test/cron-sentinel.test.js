import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { setCronSentinel, readCronSentinel, sentinelPath, SENTINEL_NAME } from '../server/lib/cron-sentinel.js';

let dir;
let agent;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cron-sentinel-'));
  agent = { name: 'fixture', dir };
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('cron sentinel', () => {
  it('resolves the path inside the agent directory', () => {
    assert.equal(sentinelPath(agent), path.join(dir, SENTINEL_NAME));
  });

  it('writes the sentinel when cron is disabled', () => {
    const result = setCronSentinel(agent, false);
    assert.equal(result.ok, true);
    assert.equal(result.present, true);
    assert.equal(fs.existsSync(path.join(dir, SENTINEL_NAME)), true);
    assert.equal(readCronSentinel(agent), true);
  });

  it('removes the sentinel when cron is enabled', () => {
    setCronSentinel(agent, false);
    const result = setCronSentinel(agent, true);
    assert.equal(result.ok, true);
    assert.equal(result.present, false);
    assert.equal(fs.existsSync(path.join(dir, SENTINEL_NAME)), false);
    assert.equal(readCronSentinel(agent), false);
  });

  it('enabling when no sentinel exists is not an error', () => {
    const result = setCronSentinel(agent, true);
    assert.equal(result.ok, true);
    assert.equal(result.present, false);
  });

  it('disabling twice is idempotent', () => {
    setCronSentinel(agent, false);
    const result = setCronSentinel(agent, false);
    assert.equal(result.ok, true);
    assert.equal(readCronSentinel(agent), true);
  });

  it('records when it was disabled', () => {
    setCronSentinel(agent, false);
    const body = fs.readFileSync(path.join(dir, SENTINEL_NAME), 'utf-8');
    assert.match(body, /disabled via flenderson at \d{4}-\d{2}-\d{2}T/);
  });

  it('reports an error rather than throwing for an agent with no dir', () => {
    const result = setCronSentinel({ name: 'x' }, false);
    assert.equal(result.ok, false);
    assert.match(result.error, /no resolved directory/);
    assert.equal(readCronSentinel({ name: 'x' }), null);
  });

  it('reports an error rather than throwing when the directory is missing', () => {
    const gone = { name: 'gone', dir: path.join(dir, 'does', 'not', 'exist') };
    const result = setCronSentinel(gone, false);
    assert.equal(result.ok, false);
    assert.ok(result.error);
  });
});
