import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldShowUpdateBanner } from './appVersion.js';

test('shouldShowUpdateBanner suppresses dev, matching, dismissed, and just-updated builds', () => {
  assert.equal(
    shouldShowUpdateBanner({
      currentBuildId: 'dev',
      currentVersion: '1.2.0',
      latestBuildId: '1.2.0-999',
      latestVersion: '1.2.0',
    }),
    false
  );

  assert.equal(
    shouldShowUpdateBanner({
      currentBuildId: '1.2.0-100',
      currentVersion: '1.2.0',
      latestBuildId: '1.2.0-100',
      latestVersion: '1.2.0',
    }),
    false
  );

  assert.equal(
    shouldShowUpdateBanner({
      currentBuildId: '1.2.0-100',
      currentVersion: '1.2.0',
      latestBuildId: '1.2.0-200',
      latestVersion: '1.2.0',
    }),
    true
  );

  assert.equal(
    shouldShowUpdateBanner({
      currentBuildId: '1.2.0-100',
      currentVersion: '1.2.0',
      latestBuildId: '1.2.0-200',
      latestVersion: '1.2.0',
      dismissedBuildId: '1.2.0-200',
    }),
    false
  );

  assert.equal(
    shouldShowUpdateBanner({
      currentBuildId: '1.2.0-100',
      currentVersion: '1.2.0',
      latestBuildId: '1.2.0-300',
      latestVersion: '1.2.0',
      dismissedBuildId: '1.2.0-200',
    }),
    true
  );

  assert.equal(
    shouldShowUpdateBanner({
      currentBuildId: '1.2.0-100',
      currentVersion: '1.2.0',
      latestBuildId: '1.2.0-200',
      latestVersion: '1.2.0',
      justUpdatedBuildId: '1.2.0-200',
    }),
    false
  );
});
