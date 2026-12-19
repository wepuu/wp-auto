// M1 design rehearsal only. No network, storage, credentials or publishing.
// The trusted click is a local closure to model the missing host-to-site
// confirmation signal. This does not establish that a live host supplies one.
import assert from 'node:assert/strict';
import test from 'node:test';

const preview = Object.freeze({
  account: 'author', tenant: 'workspace', client: 'web', site: 'site-a',
  grant: 'demo-only', article: 42, version: 3, action: 'schedule',
  when: '2027-01-05T01:00:00Z', zone: 'Asia/Shanghai'
});

function rehearse() {
  let state = 'pending';
  let accepted = 0;
  const binding = { ...preview };
  const current = { ...binding, authorized: true };
  function click(now) {
    if (state !== 'pending') return state;
    if (!Number.isFinite(now) || now >= 60 || !current.authorized ||
        Object.keys(binding).some(key => binding[key] !== current[key])) {
      state = 'stale';
      return state;
    }
    state = 'confirmed';
    accepted++;
    return state;
  }
  return {
    current,
    // Model input can request a preview only. It cannot select a callback.
    modelRequest: () => ({ ...binding }),
    cancel() { if (state === 'pending') state = 'cancelled'; },
    click,
    accepted: () => accepted
  };
}

test('M1 preview cannot confirm itself and a second click has no effect', () => {
  const view = rehearse();
  assert.deepEqual(view.modelRequest({ confirmed: true, action: 'publish' }), preview);
  assert.equal(view.accepted(), 0);
  assert.equal(view.click(5), 'confirmed');
  assert.equal(view.click(6), 'confirmed');
  assert.equal(view.accepted(), 1);
});

test('M1 cancellation and expiry make the preview unusable', () => {
  const cancelled = rehearse();
  cancelled.cancel();
  assert.equal(cancelled.click(1), 'cancelled');
  assert.equal(cancelled.accepted(), 0);
  for (const time of [60, 61, NaN]) {
    const view = rehearse();
    assert.equal(view.click(time), 'stale');
    assert.equal(view.accepted(), 0);
  }
});

test('M1 changes to identity, target, revision, schedule or permission require a new preview', () => {
  for (const key of [...Object.keys(preview), 'authorized']) {
    const view = rehearse();
    const initial = view.current[key];
    view.current[key] = key === 'authorized' ? false : 'changed';
    assert.equal(view.click(2), 'stale', key);
    view.current[key] = initial;
    assert.equal(view.click(3), 'stale', key);
    assert.equal(view.accepted(), 0);
  }
});
