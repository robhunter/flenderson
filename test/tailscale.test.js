import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

// We can't test the actual tailscale commands without sudo/tailscale installed,
// but we can verify the module exports and that the functions don't throw
// when tailscale isn't available (they resolve false instead of rejecting).

import { serveOn, serveOff, serveTarget } from '../server/lib/tailscale.js';

describe('tailscale module', () => {
  it('serveOn resolves false when tailscale not available', async () => {
    // In the test environment (container), sudo/tailscale aren't available.
    // The module should resolve false, not throw.
    const result = await serveOn(9999);
    assert.equal(result, false);
  });

  it('serveOff resolves false when tailscale not available', async () => {
    const result = await serveOff(9999);
    assert.equal(result, false);
  });
});

describe('tailscale serveTarget', () => {
  it('uses 127.0.0.1 for wildcard or missing hosts', () => {
    assert.equal(serveTarget('0.0.0.0', 9090), 'http://127.0.0.1:9090');
    assert.equal(serveTarget('::', 9090), 'http://127.0.0.1:9090');
    assert.equal(serveTarget(undefined, 9090), 'http://127.0.0.1:9090');
  });

  it('uses a specific bind address as-is', () => {
    assert.equal(serveTarget('127.0.0.1', 9090), 'http://127.0.0.1:9090');
    assert.equal(serveTarget('100.64.0.5', 9090), 'http://100.64.0.5:9090');
  });

  it('brackets IPv6 addresses', () => {
    assert.equal(serveTarget('::1', 9090), 'http://[::1]:9090');
  });
});
