import assert from 'node:assert/strict';
import test from 'node:test';
import { createBookReadLimit } from '../server/book-read-limit.ts';

test('chapter read quota leaves room for normal navigation and resets independently per reader', () => {
  let time = 0;
  const retryAfter = createBookReadLimit(() => time);
  for (let read = 0; read < 120; read++) assert.equal(retryAfter('reader-one'), 0);
  assert.equal(retryAfter('reader-one'), 60);
  assert.equal(retryAfter('reader-two'), 0);
  time = 59_001;
  assert.equal(retryAfter('reader-one'), 1);
  time = 60_000;
  assert.equal(retryAfter('reader-one'), 0);
});
