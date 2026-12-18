import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mock } from 'node:test';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';

const children = [];
mock.method(childProcess, 'spawn', () => {
  const child = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = () => {
    child.killed = true;
    queueMicrotask(() => child.emit('close', null));
  };
  children.push(child);
  return child;
});
syncBuiltinESMExports();
const api = await import('../server/transcode.mjs');
const tick = () => new Promise(resolve => setImmediate(resolve));
const a = ['http://localhost/a', 30, 0], b = ['http://localhost/b', 30, 0];
try {
  assert.equal(api.ensure(...a, 'one').running, true);
  assert.equal(api.ensure(...a, 'two').running, true);
  assert.equal(api.ensure(...b, 'two').queued, true);
  assert.equal(children.length, 1);
  api.release(...b, 'two');
  assert.equal(api.status(...b).state, 'idle');
  children[0].stderr.emit('data', 'Video: h264, yuv420p, 1920x1080, 60 fps');
  children[0].emit('close', 1);
  await tick();
  assert.equal(children.length, 2);
  api.release(...a, 'one');
  assert.ok(!children[1].killed);
  api.release(...a, 'two');
  assert.ok(children[1].killed);
  api.ensure(...a, 'three');
  assert.equal(children.length, 2, 'must wait for the previous encoder to close');
  await tick();
  assert.equal(children.length, 3);
  api.release(...a, 'two');
  assert.ok(!children[2].killed);
  api.ensure(...b, 'one');
  api.release(...a, 'three');
  await tick();
  assert.equal(children.length, 4);
  children[3].stderr.emit('data', 'Video: h264, yuv420p, 1920x1080, 30 fps');
  children[3].emit('close', 1);
  await tick();
  assert.equal(api.status(...b).state, 'skipped');
  assert.equal(api.status(...a).state, 'idle');
  console.log('Transcode: deduplication, shared consumers, queue cancellation, restart and skip passed');
} finally {
  api.stopAll();
  mock.restoreAll();
  syncBuiltinESMExports();
}
