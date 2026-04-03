import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { checkPermission, listVisibleAgents } from '../server/lib/permissions.js';

const config = {
  agents: {
    'controllable-agent': {
      name: 'controllable-agent',
      controllable: true,
      permissions: {
        admin: new Set(['restart', 'stop', 'start', 'logs', 'status', 'exec', 'cycle', 'rebuild']),
        viewer: new Set(['status', 'logs']),
      },
    },
    'uncontrollable-agent': {
      name: 'uncontrollable-agent',
      controllable: false,
      permissions: {},
    },
  },
};

describe('permissions.checkPermission', () => {
  it('allows admin to restart', () => {
    const result = checkPermission(config, 'admin', 'controllable-agent', 'restart');
    assert.equal(result.allowed, true);
  });

  it('allows viewer to check status', () => {
    const result = checkPermission(config, 'viewer', 'controllable-agent', 'status');
    assert.equal(result.allowed, true);
  });

  it('denies viewer exec permission', () => {
    const result = checkPermission(config, 'viewer', 'controllable-agent', 'exec');
    assert.equal(result.allowed, false);
    assert.equal(result.statusCode, 403);
    assert.ok(result.reason.includes('cannot'));
  });

  it('denies unknown caller', () => {
    const result = checkPermission(config, 'unknown', 'controllable-agent', 'status');
    assert.equal(result.allowed, false);
    assert.equal(result.statusCode, 403);
  });

  it('returns 404 for unknown agent', () => {
    const result = checkPermission(config, 'admin', 'nonexistent', 'status');
    assert.equal(result.allowed, false);
    assert.equal(result.statusCode, 404);
  });

  it('denies access to uncontrollable agent', () => {
    const result = checkPermission(config, 'admin', 'uncontrollable-agent', 'status');
    assert.equal(result.allowed, false);
    assert.equal(result.statusCode, 403);
    assert.ok(result.reason.includes('not controllable'));
  });
});

describe('permissions.listVisibleAgents', () => {
  it('lists agents visible to admin', () => {
    const visible = listVisibleAgents(config, 'admin');
    assert.equal(visible.length, 1);
    assert.equal(visible[0].name, 'controllable-agent');
    assert.ok(visible[0].permissions.includes('restart'));
  });

  it('lists agents visible to viewer', () => {
    const visible = listVisibleAgents(config, 'viewer');
    assert.equal(visible.length, 1);
    assert.deepEqual(visible[0].permissions, ['status', 'logs']);
  });

  it('returns empty for unknown caller', () => {
    const visible = listVisibleAgents(config, 'unknown');
    assert.equal(visible.length, 0);
  });

  it('excludes uncontrollable agents', () => {
    const visible = listVisibleAgents(config, 'admin');
    assert.ok(!visible.find(a => a.name === 'uncontrollable-agent'));
  });
});
