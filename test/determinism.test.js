import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { mulberry32, seededShuffle, seedFromString } from '../src/engine/rng.js';
import { runPreset } from '../src/engine/scheduler.js';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test('mulberry32 repeats the same sequence for a seed', () => {
  const first = mulberry32(12345);
  const second = mulberry32(12345);
  assert.deepEqual(Array.from({ length: 12 }, () => first()), Array.from({ length: 12 }, () => second()));
});

test('mulberry32 produces values in the unit interval', () => {
  const random = mulberry32(9);
  for (let index = 0; index < 100; index += 1) {
    const value = random();
    assert.ok(value >= 0 && value < 1);
  }
});

test('different seeds produce different sequences', () => {
  const first = mulberry32(1);
  const second = mulberry32(2);
  assert.notDeepEqual(Array.from({ length: 8 }, () => first()), Array.from({ length: 8 }, () => second()));
});

test('seeded shuffle is repeatable', () => {
  const input = Array.from({ length: 20 }, (_, index) => index);
  assert.deepEqual(seededShuffle(input, 44), seededShuffle(input, 44));
});

test('seeded shuffle preserves every item', () => {
  const input = Array.from({ length: 20 }, (_, index) => index);
  assert.deepEqual([...seededShuffle(input, 44)].sort((a, b) => a - b), input);
});

test('string seeds are stable', () => {
  assert.equal(seedFromString('breezebell'), seedFromString('breezebell'));
  assert.notEqual(seedFromString('breezebell'), seedFromString('breezebell-2'));
});

test('schedule optimization is repeatable across calls', () => {
  assert.deepEqual(runPreset('wildfire'), runPreset('wildfire'));
});

test('package has no runtime or development dependencies', () => {
  const packageJson = JSON.parse(read('package.json'));
  assert.equal(packageJson.dependencies, undefined);
  assert.equal(packageJson.devDependencies, undefined);
  assert.equal(packageJson.type, 'module');
});

test('test script uses the Node test runner', () => {
  const packageJson = JSON.parse(read('package.json'));
  assert.match(packageJson.scripts.test, /node --test/);
});

test('nojekyll is present and zero bytes', () => {
  assert.equal(statSync(new URL('.nojekyll', root)).size, 0);
});

test('license is MIT with the required copyright', () => {
  const license = read('LICENSE');
  assert.match(license, /MIT License/);
  assert.match(license, /Copyright \(c\) 2026 draarivpatel-ui/);
});

test('manifest is local and has both icon sizes', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.start_url, './index.html');
  assert.deepEqual(manifest.icons.map((icon) => icon.sizes), ['192x192', '512x512']);
  assert.ok(manifest.icons.every((icon) => icon.src.startsWith('./icons/')));
});

test('service worker uses the required cache prefix', () => {
  assert.match(read('sw.js'), /breezebell-v3/);
});

test('runtime files contain no external web URLs', () => {
  const files = ['index.html', 'styles.css', 'src/app.js', 'sw.js', 'manifest.webmanifest'];
  for (const file of files) assert.doesNotMatch(read(file), /https?:\/\//);
});

test('runtime files contain no unseeded random call', () => {
  const needle = 'Math' + '.random()';
  const files = ['index.html', 'styles.css', 'src/app.js', 'src/engine/aqi.js', 'src/engine/exposure.js', 'src/engine/scheduler.js', 'src/engine/ml-model.js', 'src/engine/exports.js', 'src/engine/rng.js', 'sw.js'];
  for (const file of files) assert.equal(read(file).includes(needle), false, file);
});

test('tracked text contains no absolute home path', () => {
  const needle = '/' + 'Users' + '/';
  const files = ['index.html', 'styles.css', 'src/app.js', 'src/engine/aqi.js', 'src/engine/exposure.js', 'src/engine/scheduler.js', 'src/engine/ml-model.js', 'src/engine/exports.js', 'src/engine/rng.js', 'sw.js', 'package.json', 'README.md', 'DEVPOST_SUBMISSION_PACK.md'];
  for (const file of files) assert.equal(read(file).includes(needle), false, file);
});

test('docs and UI contain no em or en dash characters', () => {
  const dashes = new RegExp('[' + String.fromCharCode(0x2013, 0x2014) + ']');
  for (const file of ['index.html', 'styles.css', 'src/app.js', 'README.md', 'DEVPOST_SUBMISSION_PACK.md']) {
    assert.doesNotMatch(read(file), dashes, file);
  }
});

test('manifest and service worker reference only local shell files', () => {
  const sw = read('sw.js');
  assert.doesNotMatch(sw, /https?:\/\//);
  assert.match(sw, /\.\/src\/app\.js/);
  assert.match(sw, /\.\/icons\/icon-192\.png/);
});

test('all four scenario IDs are available to the offline app', () => {
  const app = read('src/app.js');
  for (const id of ['wildfire', 'ozone', 'dust', 'clean']) assert.ok(app.includes(id));
});

test('app includes all three local export builders', () => {
  const app = read('src/app.js');
  assert.match(app, /buildActionCard/);
  assert.match(app, /serializeAuditBundle/);
  assert.match(app, /buildCsvDoseLog/);
});

test('app includes reduced-motion and keyboard zone behavior', () => {
  const css = read('styles.css');
  const app = read('src/app.js');
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(app, /event\.key !== 'Enter'/);
});
