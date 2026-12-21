import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePtyDisplayLine, stampPtyLine, stampPtyLines } from './ptyFormat';

test('stampPtyLine adds HH:MM:SS prefix once and parsePtyDisplayLine splits timestamp from body', () => {
  const stamped = stampPtyLine('$ git status', '14:05:09');
  assert.equal(stamped, '[14:05:09] $ git status');
  assert.equal(stampPtyLine(stamped, '14:05:10'), '[14:05:09] $ git status');

  const parsed = parsePtyDisplayLine(stamped);
  assert.equal(parsed.timestamp, '14:05:09');
  assert.equal(parsed.body, '$ git status');

  const unstamped = parsePtyDisplayLine('plain line');
  assert.equal(unstamped.timestamp, undefined);
  assert.equal(unstamped.body, 'plain line');

  assert.deepEqual(stampPtyLines(['line 1', ''], '08:00:00'), ['[08:00:00] line 1', '']);
});
