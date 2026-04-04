import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { expandField, nextRunFromSchedule } from '../server/lib/cron.js';

describe('cron.expandField', () => {
  it('expands wildcard', () => {
    const vals = expandField('*', 0, 5);
    assert.deepEqual([...vals].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5]);
  });

  it('expands single value', () => {
    const vals = expandField('5', 0, 59);
    assert.deepEqual([...vals], [5]);
  });

  it('expands comma list', () => {
    const vals = expandField('1,3,5', 0, 10);
    assert.deepEqual([...vals].sort((a, b) => a - b), [1, 3, 5]);
  });

  it('expands range', () => {
    const vals = expandField('2-5', 0, 10);
    assert.deepEqual([...vals].sort((a, b) => a - b), [2, 3, 4, 5]);
  });

  it('expands step', () => {
    const vals = expandField('*/2', 0, 6);
    assert.deepEqual([...vals].sort((a, b) => a - b), [0, 2, 4, 6]);
  });

  it('expands step with range', () => {
    const vals = expandField('1-10/3', 0, 20);
    assert.deepEqual([...vals].sort((a, b) => a - b), [1, 4, 7, 10]);
  });

  it('handles real cron hour fields', () => {
    const vals = expandField('0,2,4,6,8,10,12,14,16,18,20,22', 0, 23);
    assert.equal(vals.size, 12);
    assert.ok(vals.has(0));
    assert.ok(vals.has(22));
    assert.ok(!vals.has(1));
  });
});

describe('cron.nextRunFromSchedule', () => {
  it('returns an ISO string for a valid schedule', () => {
    const next = nextRunFromSchedule('* * * * *'); // every minute
    assert.ok(next);
    assert.ok(next.includes('T'));
    const d = new Date(next);
    assert.ok(d > new Date());
  });

  it('returns a time within the next hour for every-minute schedule', () => {
    const next = nextRunFromSchedule('* * * * *');
    const d = new Date(next);
    const diffMs = d - new Date();
    assert.ok(diffMs > 0);
    assert.ok(diffMs < 2 * 60 * 1000); // within 2 minutes
  });

  it('returns null for null input', () => {
    assert.equal(nextRunFromSchedule(null), null);
  });

  it('returns null for invalid expression', () => {
    assert.equal(nextRunFromSchedule('bad'), null);
  });

  it('handles every-4-hours schedule', () => {
    const next = nextRunFromSchedule('0 */4 * * *');
    assert.ok(next);
    const d = new Date(next);
    assert.equal(d.getMinutes(), 0);
    assert.ok([0, 4, 8, 12, 16, 20].includes(d.getHours()));
  });

  it('handles bi-hourly schedule', () => {
    const next = nextRunFromSchedule('0 0,2,4,6,8,10,12,14,16,18,20,22 * * *');
    assert.ok(next);
    const d = new Date(next);
    assert.equal(d.getMinutes(), 0);
    assert.ok(d.getHours() % 2 === 0);
  });
});
