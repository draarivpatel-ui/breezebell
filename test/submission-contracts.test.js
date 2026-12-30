import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

const DISCLOSURE = 'AI coding tools wrote most of the code and tests under solo human direction.';
const DOC_FILES = ['index.html', 'README.md', 'DEVPOST_SUBMISSION_PACK.md'];
const FIRST_NAME = 'Aa' + 'riv';
const OLD_CACHE_PREFIX = 'breezebell-v' + '3';

function walk(directoryUrl, prefix = '') {
  const entries = readdirSync(directoryUrl, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === '.DS_Store') continue;
    const relative = prefix ? prefix + '/' + entry.name : entry.name;
    if (entry.isDirectory()) files.push(...walk(new URL(relative + '/', root), relative));
    else files.push(relative);
  }
  return files;
}

function textOrNull(relative) {
  const buffer = readFileSync(new URL(relative, root));
  return buffer.includes(0) ? null : buffer.toString('utf8');
}

test('AI assistance disclosure appears in the app and both docs with the exact required sentence', () => {
  for (const file of DOC_FILES) {
    assert.ok(read(file).includes(DISCLOSURE), file + ' is missing the AI assistance disclosure sentence');
  }
});

test('disclosure surfaces carry no author first name', () => {
  for (const file of DOC_FILES) {
    const content = read(file);
    assert.ok(!content.includes(FIRST_NAME + "'s"), file + ' contains the author first name possessive');
    assert.ok(!content.includes('under ' + FIRST_NAME), file + ' names the author in the disclosure');
  }
});

test('app footer renders the disclosure next to the educational non-medical framing', () => {
  const html = read('index.html');
  const footerStart = html.indexOf('<footer');
  assert.ok(footerStart >= 0, 'footer missing from index.html');
  const footer = html.slice(footerStart);
  assert.ok(footer.includes(DISCLOSURE), 'disclosure must render inside the footer');
  assert.ok(footer.includes('not medical advice'), 'educational framing must render inside the footer');
});

test('service worker cache prefix is v4 and no old prefix reference remains anywhere', () => {
  assert.ok(read('sw.js').includes("const CACHE_PREFIX = 'breezebell-v4';"), 'cache prefix must be breezebell-v4');
  for (const file of walk(root)) {
    const content = textOrNull(file);
    if (content === null) continue;
    assert.ok(!content.includes(OLD_CACHE_PREFIX), file + ' still references the old cache prefix');
  }
});

test('service worker precache covers every runtime file', () => {
  const sw = read('sw.js');
  const shellMatch = sw.match(/const SHELL = \[([\s\S]*?)\];/);
  assert.ok(shellMatch, 'SHELL list missing from sw.js');
  const shell = new Set([...shellMatch[1].matchAll(/'([^']+)'/g)].map((match) => match[1]));
  assert.ok(shell.has('./'), 'precache must include the root entry');
  const runtimeFiles = ['index.html', 'styles.css', 'manifest.webmanifest'];
  for (const file of walk(new URL('src/', root), 'src')) {
    if (file.endsWith('.js')) runtimeFiles.push(file);
  }
  for (const file of walk(new URL('icons/', root), 'icons')) {
    runtimeFiles.push(file);
  }
  assert.ok(runtimeFiles.length >= 10, 'runtime file enumeration looks wrong');
  for (const file of runtimeFiles) {
    assert.ok(shell.has('./' + file), 'precache is missing ./' + file);
  }
});

test('guided tour applies the scenario reset before the step setup', () => {
  const source = read('src/app.js');
  const start = source.indexOf('function applyWalkthroughStep()');
  assert.ok(start >= 0, 'applyWalkthroughStep not found in src/app.js');
  const end = source.indexOf('\n}', start);
  assert.ok(end > start, 'applyWalkthroughStep body not found');
  const body = source.slice(start, end);
  const resetIndex = body.indexOf('setScenario(step.scenario');
  const setupIndex = body.indexOf('step.setup()');
  assert.ok(resetIndex >= 0, 'scenario reset call missing from applyWalkthroughStep');
  assert.ok(setupIndex >= 0, 'step setup call missing from applyWalkthroughStep');
  assert.ok(resetIndex < setupIndex, 'scenario reset must run before the step setup so filtration settings survive');
});

test('guided tour filtration step still configures two portable units', () => {
  const source = read('src/app.js');
  assert.ok(source.includes('state.portableUnits = 2'), 'tour filtration step must set two portable units');
  assert.ok(source.includes('state.filtrationTouched = true'), 'tour filtration step must mark filtration as touched');
});

test('status title and chart caption both use the day-boundary aware time label', () => {
  const source = read('src/app.js');
  const uses = source.split('dayTimeLabel(state.selectedMinutes)').length - 1;
  assert.equal(uses, 2, 'both the status title and the chart caption must use dayTimeLabel');
  assert.ok(source.includes('dayTimeLabel,'), 'dayTimeLabel must be imported from the scheduler engine');
});

test('inspect time slider can still reach the 24:00 day boundary', () => {
  const html = read('index.html');
  assert.ok(/id="chart-time"[^>]*max="1440"/.test(html), 'chart-time slider must keep max 1440 so the day boundary stays inspectable');
});
