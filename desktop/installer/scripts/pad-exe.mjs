// Pads the built DopasPurifierSetup.exe, so that the download friends get reads "6.66 MB".
//
// Windows, GitHub's release page and Discord all count 1 MB as 1,048,576 bytes. Windows cuts the
// figure off after two decimals (Properties), GitHub and Discord round it. A size reads 6.66 MB in
// all three from 6,983,517 to 6,988,759 bytes. TARGET_BYTES is one of those that also ends in 666,
// so Properties says "6.66 MB (6,986,666 bytes)".
//
// The download is DopasPurifierSetup.zip, which holds the .exe uncompressed (zip-exe.mjs says why).
// TARGET_BYTES is the size of that zip, so build-exe.mjs pads the .exe to 142 bytes less, the room
// the zip's own headers take. The .exe inside reads 6.66 MB as well.
//
// The padding goes after the end of the program (what a PE file calls an overlay). Windows loads
// what the file's headers describe and reads nothing past it, so the program is byte for byte what
// cargo built. The padding opens with a plain-text note saying what it is, for anyone who looks
// inside the file; the rest is zeros. A build already bigger than its target is left exactly as it
// is: the caller decides whether that is an error (build-exe.mjs --strict-size) or only a pity.
//
// Tested by pad-exe.test.mjs (node --test desktop/installer/scripts/pad-exe.test.mjs).
import fs from 'node:fs';

/** The size of the download, DopasPurifierSetup.zip. */
export const TARGET_BYTES = 6_986_666;

// ASCII only, so one character is one byte.
export const NOTE = '\r\n\r\n[DopasPurifierSetup.exe ends above. From here on the file is padding: this note, then zeros, '
  + `so that the download, DopasPurifierSetup.zip, is exactly ${TARGET_BYTES.toLocaleString('en-US')} bytes and reads 6.66 MB. `
  + 'Nothing reads these bytes. How and why: desktop/installer/scripts/pad-exe.mjs in https://github.com/codemaker66/discord-stuff]\r\n';

// How a size is shown to a friend: Windows cuts after two decimals, GitHub and Discord round to
// three figures.
export function readsAs(bytes) {
  const mb = bytes / 1_048_576;
  return { windows: `${(Math.floor(mb * 100) / 100).toFixed(2)} MB`, github: `${Number(mb.toPrecision(3))} MB` };
}

// Pads `file` up to `target` bytes. Returns { built, size, added, over }: the size before, the size
// now, the bytes added, and how far over the target the build was (0 unless it was too big to pad).
export function padExe(file, target) {
  if (!Number.isInteger(target) || target <= 0) throw new Error(`padExe needs a size to pad to, got ${target}`);
  const built = fs.statSync(file).size;
  if (built >= target) return { built, size: built, added: 0, over: built - target };
  const pad = Buffer.alloc(target - built); // zeros
  pad.write(NOTE.slice(0, pad.length), 0, 'latin1');
  fs.appendFileSync(file, pad);
  return { built, size: target, added: pad.length, over: 0 };
}
