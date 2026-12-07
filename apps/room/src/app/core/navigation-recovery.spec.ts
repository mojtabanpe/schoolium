import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  isChunkLoadError,
  recoverRoomNavigationError,
  type NavigationRecoveryEnv,
} from './navigation-recovery.ts';

function makeEnv() {
  const storage = new Map<string, string>();
  const replaced: string[] = [];
  const reloaded: string[] = [];
  const scheduled: (() => void)[] = [];
  const env: NavigationRecoveryEnv = {
    replaceState: (url) => replaced.push(url),
    reloadTo: (url) => reloaded.push(url),
    getRetryFlag: (key) => storage.get(key) ?? null,
    setRetryFlag: (key, value) => storage.set(key, value),
    schedule: (fn) => scheduled.push(fn),
  };
  return { env, storage, replaced, reloaded, scheduled };
}

describe('room navigation recovery', () => {
  it('recognizes dynamic import and chunk-load errors across browsers', () => {
    assert.equal(
      isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: /chunk-ABC.js')),
      true,
    );
    assert.equal(
      isChunkLoadError(new TypeError('Importing a module script failed.')),
      true,
    );
    assert.equal(isChunkLoadError(new SyntaxError("Unexpected token '{'")), false);
  });

  it('reloads once on a /m/<slug> chunk-load error and preserves the slug on a second failure', () => {
    const { env, replaced, reloaded, scheduled } = makeEnv();
    const err = {
      url: '/m/jalase-3mdswj?v=2',
      error: new TypeError('Importing a module script failed.'),
    };

    assert.equal(recoverRoomNavigationError(err, env), true);
    assert.deepEqual(reloaded, ['/m/jalase-3mdswj?v=2']);
    assert.deepEqual(replaced, []);

    // Second failure for the same URL must NOT loop; it preserves the URL via replaceState.
    assert.equal(recoverRoomNavigationError(err, env), false);
    assert.deepEqual(reloaded, ['/m/jalase-3mdswj?v=2']);
    assert.equal(scheduled.length, 1);
    scheduled[0]();
    assert.deepEqual(replaced, ['/m/jalase-3mdswj?v=2']);
  });

  it('preserves /m/<slug> via replaceState on non-chunk navigation errors and ignores non-meeting URLs', () => {
    const { env, replaced, reloaded, scheduled } = makeEnv();
    assert.equal(
      recoverRoomNavigationError({ url: '/m/jalase-fh4wi9?v=2', error: new Error('boom') }, env),
      false,
    );
    assert.deepEqual(reloaded, []);
    assert.equal(scheduled.length, 1);
    scheduled[0]();
    assert.deepEqual(replaced, ['/m/jalase-fh4wi9?v=2']);

    assert.equal(
      recoverRoomNavigationError({ url: '/archive', error: new TypeError('Importing a module script failed.') }, env),
      false,
    );
    assert.deepEqual(reloaded, []);
  });

  it('does not reload and only preserves /m/<slug> when sessionStorage throws on read or write', () => {
    const err = {
      url: '/m/jalase-3mdswj?v=2',
      error: new TypeError('Importing a module script failed.'),
    };

    // Case 1: getRetryFlag throws (e.g. restricted WebView / SecurityError)
    const readFail = makeEnv();
    readFail.env.getRetryFlag = () => {
      throw new Error('SecurityError');
    };
    assert.equal(recoverRoomNavigationError(err, readFail.env), false);
    assert.deepEqual(readFail.reloaded, []);
    assert.equal(readFail.scheduled.length, 1);
    readFail.scheduled[0]();
    assert.deepEqual(readFail.replaced, ['/m/jalase-3mdswj?v=2']);

    // Case 2: setRetryFlag throws (e.g. Safari Private Browsing QuotaExceededError)
    const writeFail = makeEnv();
    writeFail.env.setRetryFlag = () => {
      throw new Error('QuotaExceededError');
    };
    assert.equal(recoverRoomNavigationError(err, writeFail.env), false);
    assert.deepEqual(writeFail.reloaded, []);
    assert.equal(writeFail.scheduled.length, 1);
    writeFail.scheduled[0]();
    assert.deepEqual(writeFail.replaced, ['/m/jalase-3mdswj?v=2']);
  });
});
