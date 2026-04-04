import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

// We can't test the actual tailscale commands without sudo/tailscale installed,
// but we can verify the module exports and that the functions don't throw
// when tailscale isn't available (they resolve false instead of rejecting).

import { serveOn, serveOff } from '../server/lib/tailscale.js';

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
