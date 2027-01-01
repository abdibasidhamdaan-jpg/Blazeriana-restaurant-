import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canSafelyAutoRefresh,
  isNewerBuildAvailable,
} from './liveUpdateClient';

test('isNewerBuildAvailable detects genuine production build changes and ignores dev placeholder', () => {
  assert.equal(isNewerBuildAvailable('b-abc-123', 'b-abc-123'), false);
  assert.equal(isNewerBuildAvailable('b-abc-123', 'b-xyz-456'), true);
  assert.equal(isNewerBuildAvailable('dev-live', 'b-xyz-456'), false);
  assert.equal(isNewerBuildAvailable('b-abc-123', 'dev-live'), false);
  assert.equal(isNewerBuildAvailable('b-abc-123', ''), false);
  assert.equal(isNewerBuildAvailable('', 'b-xyz-456'), false);
});

test('canSafelyAutoRefresh blocks refresh during active checkout or offline mode', () => {
  assert.equal(canSafelyAutoRefresh(true, false), false);
  assert.equal(canSafelyAutoRefresh(false, true), false);
  assert.equal(canSafelyAutoRefresh(true, true), false);
  assert.equal(canSafelyAutoRefresh(false, false), true);
});
