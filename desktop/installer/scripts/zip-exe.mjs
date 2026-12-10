// Wraps DopasPurifierSetup.exe in the .zip that friends download: one file, stored, NOT compressed.
//
// Why a zip at all: Microsoft Edge holds a bare .exe from a small unsigned project ("isn't commonly
// downloaded") and leaves the finished download in the folder as "Unconfirmed 123456.crdownload" until
// Keep is pressed. Double-clicking that file gives Windows' "pick an app" list, which reads as "it
// won't run". The same installer inside a zip arrives in Edge with no warning, Explorer opens the zip,
// and a double-click on the .exe inside starts it. Measured on 10 Dec 2026 with Edge 158, Chrome 158,
// Brave 159 and Firefox 159; desktop/README.md has the table.
//
// Why not compressed: the same test with a deflated zip ended in "Couldn't download - Virus detected".
// Windows Defender's cloud model called that zip Trojan:Script/Wacatac.B!ml, in Edge and in Chrome,
// while the stored zip and the bare .exe (the identical program) passed. So the file goes in as it
// is (method 0), and release.mjs refuses a zip whose entry is compressed.
//
// Written by hand because it is only headers around the file, and needs no dependency:
//   local header (30) + name + the file + central directory entry (46) + name + end record (22).
// For "DopasPurifierSetup.exe" that is 142 bytes, which pad-exe's target leaves room for, so the
// zip itself is exactly 6,986,666 bytes and reads 6.66 MB.
//
// Tested by zip-exe.test.mjs (node --test desktop/installer/scripts/zip-exe.test.mjs).
import zlib from 'node:zlib';

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;

/** How many bytes a one-file stored zip adds to the file it holds. */
export const zipOverhead = (name) => 30 + 46 + 22 + 2 * Buffer.byteLength(name, 'latin1');

/** A zip holding `data` as the single stored file `name`, dated `when`. */
export function zipStored(name, data, when = new Date()) {
  const nameBuf = Buffer.from(name, 'latin1');
  const crc = zlib.crc32(data);
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  const date = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();

  const local = Buffer.alloc(30);
  local.writeUInt32LE(LOCAL, 0);
  local.writeUInt16LE(20, 4); // version needed: 2.0
  local.writeUInt16LE(0, 8); // method 0: stored
  local.writeUInt16LE(time, 10);
  local.writeUInt16LE(date, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(data.length, 18); // size in the zip
  local.writeUInt32LE(data.length, 22); // size of the file
  local.writeUInt16LE(nameBuf.length, 26);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(CENTRAL, 0);
  central.writeUInt16LE(20, 4); // made by: 2.0, MS-DOS attributes
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(0, 10);
  central.writeUInt16LE(time, 12);
  central.writeUInt16LE(date, 14);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nameBuf.length, 28);
  central.writeUInt32LE(0x20, 38); // an ordinary file
  central.writeUInt32LE(0, 42); // its local header is at the start

  const end = Buffer.alloc(22);
  end.writeUInt32LE(END, 0);
  end.writeUInt16LE(1, 8); // one entry on this disk
  end.writeUInt16LE(1, 10); // one entry in all
  end.writeUInt32LE(central.length + nameBuf.length, 12);
  end.writeUInt32LE(local.length + nameBuf.length + data.length, 16);

  return Buffer.concat([local, nameBuf, data, central, nameBuf, end]);
}

/**
 * Reads a zip that should hold exactly one file. Returns { name, method, size, data, crcOk }:
 * `data` is the file's bytes when it is stored (method 0) and null when it is compressed, and
 * `crcOk` says whether those bytes match the zip's own checksum. Throws when it is not such a zip.
 */
export function readOneFileZip(zip) {
  const fail = (why) => { throw new Error(`not a one-file zip: ${why}`); };
  if (zip.length < 30 + 46 + 22) fail('too short');
  const end = zip.length - 22;
  if (zip.readUInt32LE(end) !== END) fail('no end record where one belongs');
  const count = zip.readUInt16LE(end + 10);
  if (count !== 1) fail(`it holds ${count} files`);
  const cd = zip.readUInt32LE(end + 16);
  if (cd + 46 > end || zip.readUInt32LE(cd) !== CENTRAL) fail('no directory entry');
  const method = zip.readUInt16LE(cd + 10);
  const crc = zip.readUInt32LE(cd + 16);
  const packed = zip.readUInt32LE(cd + 20);
  const size = zip.readUInt32LE(cd + 24);
  const nameLen = zip.readUInt16LE(cd + 28);
  if (cd + 46 + nameLen > end) fail('the name runs past the end');
  const name = zip.toString('latin1', cd + 46, cd + 46 + nameLen);
  const local = zip.readUInt32LE(cd + 42);
  if (local + 30 > cd || zip.readUInt32LE(local) !== LOCAL) fail('no file header');
  const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  if (start + packed > cd) fail('the file runs past the directory');
  const data = method === 0 ? zip.subarray(start, start + packed) : null;
  return { name, method, size, data, crcOk: data ? data.length === size && zlib.crc32(data) === crc : null };
}
