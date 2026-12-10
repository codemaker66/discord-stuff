// node --test desktop/installer/scripts/zip-exe.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { zipOverhead, zipStored, readOneFileZip } from './zip-exe.mjs';
import { TARGET_BYTES, readsAs } from './pad-exe.mjs';

const NAME = 'DopasPurifierSetup.exe';
// Bytes that are not all alike, so a shifted or mangled copy cannot pass for the original.
const bytes = (n) => { const b = Buffer.alloc(n); for (let i = 0; i < n; i++) b[i] = (i * 31 + 7) % 251; return b; };

test('one stored file costs 142 bytes of zip around the installer', () => {
  assert.equal(zipOverhead(NAME), 142);
  assert.equal(zipStored(NAME, bytes(5000)).length, 5000 + 142);
});

test('the zip holds the file as it is: not compressed, not changed', () => {
  const data = bytes(70000);
  const zip = zipStored(NAME, data, new Date(2026, 11, 10, 9, 30, 0));
  assert.equal(zip.readUInt32LE(0), 0x04034b50, 'it starts with a local file header');
  assert.equal(zip.readUInt16LE(8), 0, 'method 0: stored');
  assert.ok(zip.subarray(30 + NAME.length, 30 + NAME.length + data.length).equals(data), 'the bytes sit in it unchanged');
  const back = readOneFileZip(zip);
  assert.deepEqual({ name: back.name, method: back.method, size: back.size, crcOk: back.crcOk }, { name: NAME, method: 0, size: 70000, crcOk: true });
  assert.ok(back.data.equals(data));
});

test('a real unzip tool reads it back', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zip-exe-'));
  try {
    const data = bytes(123457);
    const file = path.join(dir, 'x.zip');
    fs.writeFileSync(file, zipStored(NAME, data));
    const r = spawnSync('unzip', ['-p', file, NAME], { maxBuffer: 1 << 26 });
    if (r.error) { t.skip('no unzip on this machine'); return; }
    assert.equal(r.status, 0, String(r.stderr));
    assert.ok(r.stdout.equals(data), 'unzip gives the same bytes');
    assert.equal(spawnSync('unzip', ['-Z1', file], { encoding: 'utf8' }).stdout.trim(), NAME, 'and lists the one name');
    assert.equal(spawnSync('unzip', ['-tq', file], { encoding: 'utf8' }).status, 0, 'and its own check passes');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('around an installer padded for it, the download is exactly the size that reads 6.66 MB', () => {
  const exe = Buffer.alloc(TARGET_BYTES - zipOverhead(NAME), 1);
  const zip = zipStored(NAME, exe);
  assert.equal(zip.length, TARGET_BYTES);
  assert.deepEqual(readsAs(zip.length), { windows: '6.66 MB', github: '6.66 MB' });
  assert.deepEqual(readsAs(exe.length), { windows: '6.66 MB', github: '6.66 MB' }, 'and so does the installer inside it');
});

test('reading a zip back tells a compressed one, a crowded one and a broken one apart', () => {
  const zip = zipStored(NAME, bytes(4000));
  // Compressed: the method fields say 8. That is the kind Windows Defender flagged, so release.mjs
  // must be able to see it. The bytes are not handed back, since they are not the file's.
  const packed = Buffer.from(zip);
  packed.writeUInt16LE(8, 8);
  packed.writeUInt16LE(8, zip.length - 22 - 46 - NAME.length + 10);
  assert.deepEqual({ method: readOneFileZip(packed).method, data: readOneFileZip(packed).data }, { method: 8, data: null });
  // Two files: not the download this project ships.
  const two = Buffer.from(zip);
  two.writeUInt16LE(2, zip.length - 22 + 10);
  assert.throws(() => readOneFileZip(two), /holds 2 files/);
  // Damaged in the middle: the checksum no longer matches.
  const bad = Buffer.from(zip);
  bad[30 + NAME.length + 100] ^= 0xff;
  assert.equal(readOneFileZip(bad).crcOk, false);
  // Not a zip at all, and a zip cut short.
  assert.throws(() => readOneFileZip(bytes(500)), /not a one-file zip/);
  assert.throws(() => readOneFileZip(zip.subarray(0, zip.length - 5)), /not a one-file zip/);
});
