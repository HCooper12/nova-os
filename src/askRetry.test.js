import test from 'node:test';
import assert from 'node:assert/strict';
import { filesFor, retryOf, backInBox } from './askRetry.js';

const pic = 'data:image/jpeg;base64,AAAA';
const you = { at: 10, who: 'you', text: 'Use this program', attached: [{ kind: 'image', thumb: pic, name: '1.jpg' }] };
const fail = { at: 20, who: 'system', text: 'Error: x', retry: 10 };

test('the newest failed line sends the same words and photos, after a reload too', () => {
  const r = retryOf(JSON.parse(JSON.stringify([you, fail])), 1);
  assert.equal(r.text, 'Use this program');
  assert.equal(r.files[0].dataUrl, pic);
});
test('no button while busy, once he has moved on, on an unmarked error, or with his line gone', () => {
  assert.equal(retryOf([you, fail], 1, { busy: true }), null);
  assert.equal(retryOf([you, fail, { at: 30, who: 'you', text: 'ok' }], 1), null);
  assert.equal(retryOf([you, { ...fail, retry: undefined }], 1), null);
  assert.equal(retryOf([fail], 0), null);
});
test('a video or document is sent only while its file is still held', () => {
  const line = { at: 10, who: 'you', text: 'watch', attached: [{ kind: 'video', thumb: null, name: 'a.mov' }] };
  assert.equal(filesFor(line), null);
  assert.equal(retryOf([line, fail], 1), null);
  const kept = { at: 10, files: [{ kind: 'video', dataUrl: 'data:video/mp4;base64,AA' }] };
  assert.equal(filesFor(line, kept), kept.files);
  assert.equal(filesFor({ ...line, at: 11 }, kept), null, 'another line\'s files are never used');
});
test('his words and photos go back in the box, never over something newer', () => {
  assert.deepEqual(Object.keys(backInBox({ orbInput: '', pendingAttach: [] }, you)), ['orbInput', 'pendingAttach']);
  assert.deepEqual(backInBox({ orbInput: 'new thought', pendingAttach: [{}] }, you), {});
});
