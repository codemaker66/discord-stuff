// node --test desktop/installer/scripts/pad-exe.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TARGET_BYTES, NOTE, readsAs, padExe } from './pad-exe.mjs';

// A stand-in for the built exe: small, and no byte of it is zero, so padding can be told from it.
function fakeExe(size) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pad-exe-'));
  const file = path.join(dir, 'Fake.exe');
  const bytes = Buffer.alloc(size, 0);
  for (let i = 0; i < size; i++) bytes[i] = 1 + (i % 250);
  bytes.write('MZ', 0, 'latin1');
  fs.writeFileSync(file, bytes);
  return { file, bytes, done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test('padding has to be told a size, and touches nothing when it is not', () => {
  const exe = fakeExe(100);
  try {
    assert.throws(() => padExe(exe.file), /needs a size/);
    assert.ok(fs.readFileSync(exe.file).equals(exe.bytes));
  } finally { exe.done(); }
});

test('the size of the download reads 6.66 MB wherever a friend looks', () => {
  assert.deepEqual(readsAs(TARGET_BYTES), { windows: '6.66 MB', github: '6.66 MB' });
  // The edges, so a change of the number cannot quietly stop it reading 6.66.
  assert.equal(readsAs(6_983_516).windows, '6.65 MB', 'Windows cuts the digits off, it does not round');
  assert.equal(readsAs(6_983_517).windows, '6.66 MB');
  assert.equal(readsAs(6_988_759).github, '6.66 MB');
  assert.equal(readsAs(6_988_760).github, '6.67 MB');
  assert.equal(String(TARGET_BYTES).slice(-3), '666');
});

test('a smaller build is padded to the exact size, and not one byte of it changes', () => {
  const exe = fakeExe(3000);
  try {
    const r = padExe(exe.file, 4096);
    assert.deepEqual(r, { built: 3000, size: 4096, added: 1096, over: 0 });
    const after = fs.readFileSync(exe.file);
    assert.equal(after.length, 4096);
    assert.ok(after.subarray(0, 3000).equals(exe.bytes), 'the program itself is untouched');
    const tail = after.subarray(3000);
    assert.equal(tail.subarray(0, NOTE.length).toString('latin1'), NOTE, 'the padding says what it is');
    assert.ok(tail.subarray(NOTE.length).every((b) => b === 0), 'and the rest is zeros');
  } finally { exe.done(); }
});

test('padding again changes nothing', () => {
  const exe = fakeExe(3000);
  try {
    padExe(exe.file, 4096);
    const once = fs.readFileSync(exe.file);
    assert.deepEqual(padExe(exe.file, 4096), { built: 4096, size: 4096, added: 0, over: 0 });
    assert.ok(fs.readFileSync(exe.file).equals(once));
  } finally { exe.done(); }
});

test('a gap too small for the whole note still lands on the exact size', () => {
  const exe = fakeExe(4090);
  try {
    assert.deepEqual(padExe(exe.file, 4096), { built: 4090, size: 4096, added: 6, over: 0 });
    const after = fs.readFileSync(exe.file);
    assert.equal(after.length, 4096);
    assert.equal(after.subarray(4090).toString('latin1'), NOTE.slice(0, 6));
  } finally { exe.done(); }
});

test('a build already over the size is left exactly as it is, and says by how much', () => {
  const exe = fakeExe(5000);
  try {
    assert.deepEqual(padExe(exe.file, 4096), { built: 5000, size: 5000, added: 0, over: 904 });
    assert.ok(fs.readFileSync(exe.file).equals(exe.bytes));
  } finally { exe.done(); }
});
