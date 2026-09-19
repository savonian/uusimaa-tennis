import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requestClientKey, resetRequestBudgetForTests, takeRequestBudget } from '../lib/request-limit';

test('availability request budget charges scopes, isolates clients and resets', () => {
  resetRequestBudgetForTests();
  assert.equal(takeRequestBudget('a', 7, 1_000, 14).allowed, true);
  assert.equal(takeRequestBudget('a', 7, 1_001, 14).allowed, true);
  assert.equal(takeRequestBudget('a', 1, 1_002, 14).allowed, false);
  assert.equal(takeRequestBudget('b', 14, 1_002, 14).allowed, true);
  assert.equal(takeRequestBudget('a', 14, 61_001, 14).allowed, true);
});

test('client key uses only the first forwarded address', () => {
  assert.equal(requestClientKey(new Headers({ 'x-forwarded-for': '203.0.113.1, 10.0.0.1' })), '203.0.113.1');
  assert.equal(requestClientKey(new Headers()), 'unknown');
});
