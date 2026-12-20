import test from 'node:test';
import assert from 'node:assert/strict';
import { getSoundCueProfile, shouldPlaySoundCue } from './soundEffects';

test('getSoundCueProfile returns distinct multi-step cues', () => {
  const done = getSoundCueProfile('response_done');
  const approval = getSoundCueProfile('approval_needed');
  const err = getSoundCueProfile('error');

  assert.equal(done.length, 2);
  assert.equal(approval.length, 3);
  assert.equal(err.length, 2);
  assert.ok(done[1].freqHz > done[0].freqHz);
  assert.ok(err[1].freqHz < err[0].freqHz);
});

test('shouldPlaySoundCue enforces enabled flag and debounce interval', () => {
  assert.equal(shouldPlaySoundCue(false, 0, 1000), false);
  assert.equal(shouldPlaySoundCue(true, 1000, 1200, 450), false);
  assert.equal(shouldPlaySoundCue(true, 1000, 1500, 450), true);
});
