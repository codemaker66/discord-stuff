// Builds the release DopasPurifierSetup.exe (no MSI/NSIS bundle) and puts two files in dist-exe/:
//   DopasPurifierSetup.zip   the download friends get: the .exe inside, uncompressed (zip-exe.mjs
//                            says why), exactly 6,986,666 bytes, which reads 6.66 MB (pad-exe.mjs)
//   DopasPurifierSetup.exe   the same .exe on its own, as it is inside the zip
// Respects CARGO_TARGET_DIR when it is set.
//   npm run build:exe                    a build too big to pad is left as it is, with a warning
//   npm run build:exe -- --strict-size   ...and that is an error (what a pull request's build uses)
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { padExe, readsAs, TARGET_BYTES } from './pad-exe.mjs';
import { zipOverhead, zipStored } from './zip-exe.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exeName = 'DopasPurifierSetup.exe';
const zipName = 'DopasPurifierSetup.zip';

const r = spawnSync('npx', ['tauri', 'build', '--no-bundle'], { cwd: root, stdio: 'inherit', shell: true });
if (r.status !== 0) {
  console.error(`tauri build failed (exit ${r.status})`);
  process.exit(r.status || 1);
}

const targetDir = process.env.CARGO_TARGET_DIR
  ? path.resolve(process.env.CARGO_TARGET_DIR)
  : path.join(root, 'src-tauri', 'target');
const built = path.join(targetDir, 'release', exeName);
if (!fs.existsSync(built)) {
  console.error(`Expected ${built} after the build, but it is not there.`);
  process.exit(1);
}

const outDir = path.join(root, 'dist-exe');
fs.mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, exeName);
fs.copyFileSync(built, out);
// It is the zip that is exactly TARGET_BYTES, so the .exe is padded to what is left once the zip's
// own headers are counted. Cargo's own output is never touched, so building twice pads once.
const pad = padExe(out, TARGET_BYTES - zipOverhead(exeName));
const bytes = fs.readFileSync(out);
const zip = zipStored(exeName, bytes);
const zipOut = path.join(outDir, zipName);
fs.writeFileSync(zipOut, zip);
const about = (file, b, what) => {
  const shown = readsAs(b.length);
  return `${path.relative(process.cwd(), file)}  ${b.length} bytes  (${what}; reads ${shown.windows} in Windows, ${shown.github} on GitHub and in Discord)\n  sha256 ${createHash('sha256').update(b).digest('hex')}`;
};
console.log(`\n${about(zipOut, zip, 'the download')}`);
console.log(about(out, bytes, 'inside it, uncompressed'));
console.log(`built ${pad.built} bytes, ${pad.added ? `padded with ${pad.added}` : 'not padded'}`);
if (pad.over) {
  const msg = `the build is ${pad.over} bytes too big for a download of ${TARGET_BYTES} bytes, so ${zipName} does not read 6.66 MB. Make it smaller, or see scripts/pad-exe.mjs`;
  if (process.argv.includes('--strict-size')) {
    console.error(`\nbuild:exe: ${msg}`);
    process.exit(1);
  }
  // A release is never held up for this: say so where it will be seen, and carry on.
  console.warn(`\n! ${msg}`);
  if (process.env.GITHUB_ACTIONS) console.log(`::warning title=Installer size::${msg}`);
}
