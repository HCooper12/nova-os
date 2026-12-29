// The weekly re-sign decides from dates alone (scripts/resign/plan.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { stepFor, needsHim, tooSoon, doneWords } from '../../scripts/resign/plan.mjs';

const now = Date.parse('2027-02-01T00:00:00Z');
const at = (h) => new Date(now + h * 3600e3).toISOString();
const t = { id: 'phone', name: 'iPhone', bundles: ['a', 'a.widget'] };
const prof = (h, h2 = h) => [{ bundle: 'a', expires: at(h) }, { bundle: 'a.widget', expires: at(h2) }];
const step = (has, profiles) => stepFor(t, { profiles, installed: { phone: { expires: at(has) } }, now });

test('it rests until three days are left, then renews, then installs once', () => {
  assert.equal(step(100, prof(100)), 'rest');
  assert.equal(step(60, prof(60)), 'renew');
  assert.equal(step(60, prof(168)), 'install');
  assert.equal(step(168, prof(168)), 'rest', 'after the install');
  assert.equal(step(60, prof(168, 60)), 'renew', 'the widget has not been renewed yet');
  assert.equal(step(60, [{ bundle: 'a', expires: at(168) }]), 'renew', 'a missing profile is not a signing');
  assert.equal(step(-5, prof(-5)), 'renew', 'already run out');
  assert.equal(stepFor(t, { profiles: prof(168), installed: {}, now }), 'install', 'never installed by this');
});

test('it speaks up only with a day left, once a day, and says the one thing to do', () => {
  const say = (left, blocked, toldAt = null) => needsHim({ target: t, blocked, installed: { phone: { expires: at(left) } }, state: { toldAt, toldFor: 'signin' }, now });
  assert.equal(say(60, 'locked'), null);
  assert.match(say(20, 'locked').body, /Unlock the Mac/);
  assert.match(say(20, 'locked').title, /iPhone stops opening in about 20 h/);
  assert.match(say(-3, 'signin').title, /has run out/);
  assert.equal(say(20, 'signin', at(-5)), null, 'told him five hours ago');
  assert.ok(say(20, 'signin', at(-25)));
  assert.ok(say(20, 'locked', at(-5)), 'a different thing to do is said the same day');
  assert.equal(tooSoon({ lastTry: { at: at(-0.2), blocked: { phone: 'signin' } } }, now), true);
  assert.equal(tooSoon({ lastTry: { at: at(-0.2), blocked: { phone: 'locked' } } }, now), false);
});

test('the good news names the devices and the day', () => {
  assert.deepEqual(doneWords([{ name: 'iPhone', expires: at(168) }, { name: 'Apple Watch', expires: at(170) }]), { title: 'Nova is reinstalled', body: 'On your iPhone and Apple Watch. Good until Monday 8 February.' });
  assert.deepEqual(doneWords([{ name: 'iPhone', expires: at(168) }, { name: 'Apple Watch', expires: at(170) }, { name: 'iPhone', app: 'Mission Control', expires: at(169) }]), { title: 'Nova and Mission Control are reinstalled', body: 'Nova on your iPhone and Apple Watch, Mission Control on your iPhone. Good until Monday 8 February.' });
});
