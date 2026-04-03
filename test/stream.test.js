import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { sseData, sseEnd } from '../server/lib/stream.js';

// Mock response object for testing SSE formatting
function mockRes() {
  const chunks = [];
  return {
    writableEnded: false,
    write(data) { chunks.push(data); },
    end() { this.writableEnded = true; },
    chunks,
  };
}

describe('stream.sseData', () => {
  it('writes JSON data in SSE format', () => {
    const res = mockRes();
    sseData(res, { source: 'stdout', line: 'hello' });
    assert.equal(res.chunks.length, 1);
    assert.equal(res.chunks[0], 'data: {"source":"stdout","line":"hello"}\n\n');
  });

  it('does nothing if response already ended', () => {
    const res = mockRes();
    res.writableEnded = true;
    sseData(res, { test: true });
    assert.equal(res.chunks.length, 0);
  });
});

describe('stream.sseEnd', () => {
  it('writes done event and ends response', () => {
    const res = mockRes();
    sseEnd(res, { exitCode: 0 });
    assert.equal(res.chunks.length, 1);
    assert.ok(res.chunks[0].startsWith('event: done\n'));
    assert.ok(res.chunks[0].includes('"exitCode":0'));
    assert.equal(res.writableEnded, true);
  });

  it('ends without data if no data provided', () => {
    const res = mockRes();
    sseEnd(res, null);
    assert.equal(res.chunks.length, 0);
    assert.equal(res.writableEnded, true);
  });
});
