import { readFileSync, readdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const results = [];

function record(name, callback) {
  try {
    const detail = callback();
    results.push({ name, ok: true, detail: detail || 'ok' });
  } catch (error) {
    results.push({ name, ok: false, detail: error.message });
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function walk(directory, prefix = '') {
  const entries = readdirSync(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === '.DS_Store') continue;
    const relative = prefix ? prefix + '/' + entry.name : entry.name;
    if (entry.isDirectory()) files.push(...walk(path.join(directory, entry.name), relative));
    else files.push(relative);
  }
  return files;
}

const files = walk(root).sort();
const textCache = new Map();

function text(file) {
  if (!textCache.has(file)) {
    const buffer = readFileSync(path.join(root, file));
    textCache.set(file, buffer.includes(0) ? null : buffer.toString('utf8'));
  }
  return textCache.get(file);
}

const javascriptFiles = files.filter((file) => /\.m?js$/.test(file));
for (const file of javascriptFiles) {
  record('syntax ' + file, () => {
    const result = spawnSync(process.execPath, ['--check', path.join(root, file)], { encoding: 'utf8' });
    assert(result.status === 0, result.stderr || 'node --check failed');
    return 'node --check passed';
  });
}

const runtimeFiles = files.filter((file) => {
  return file === 'index.html' || file === 'styles.css' || file === 'sw.js' || file === 'manifest.webmanifest' || file.startsWith('src/');
});
const externalUrlPattern = new RegExp('https?' + '://', 'i');
for (const file of runtimeFiles) {
  record('no external runtime URL in ' + file, () => {
    const content = text(file);
    assert(content !== null, 'binary runtime file cannot be scanned');
    assert(!externalUrlPattern.test(content), 'external URL found');
    assert(!/\b(?:XMLHttpRequest|WebSocket|sendBeacon)\b/.test(content), 'network API found');
    return 'local runtime only';
  });
}

const unseededRandomNeedle = 'Math' + '.random()';
for (const file of javascriptFiles) {
  record('deterministic randomness in ' + file, () => {
    const content = text(file);
    assert(content !== null && !content.includes(unseededRandomNeedle), 'unseeded random call found');
    return 'seeded PRNG only';
  });
}

const homePathNeedle = '/' + 'Users' + '/';
for (const file of files) {
  const content = text(file);
  if (content === null) continue;
  record('no absolute home path in ' + file, () => {
    assert(!content.includes(homePathNeedle), 'absolute home path found');
    return 'relative paths only';
  });
}

const dashPattern = new RegExp('[' + String.fromCharCode(0x2013, 0x2014) + ']');
for (const file of files) {
  const content = text(file);
  if (content === null) continue;
  record('ASCII punctuation in ' + file, () => {
    assert(!dashPattern.test(content), 'em or en dash found');
    return 'no em or en dash';
  });
}

record('.nojekyll is zero bytes', () => {
  assert(statSync(path.join(root, '.nojekyll')).size === 0, '.nojekyll is not empty');
  return '0 bytes';
});

record('MIT license and copyright', () => {
  const license = text('LICENSE');
  assert(license.includes('MIT License'), 'MIT License text missing');
  assert(license.includes('Copyright (c) 2026 draarivpatel-ui'), 'required copyright missing');
  return 'MIT License verified';
});

record('package.json has zero dependencies', () => {
  const packageJson = JSON.parse(text('package.json'));
  for (const key of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    assert(!packageJson[key] || Object.keys(packageJson[key]).length === 0, key + ' must be empty');
  }
  assert(packageJson.type === 'module', 'package must use ES modules');
  return 'zero dependencies';
});

record('PWA manifest and offline cache exist', () => {
  const manifest = JSON.parse(text('manifest.webmanifest'));
  assert(manifest.start_url === './index.html', 'manifest start_url must be local');
  assert(Array.isArray(manifest.icons) && manifest.icons.length >= 2, 'manifest icons missing');
  assert(text('sw.js').includes('breezebell-v4'), 'cache prefix missing');
  return 'manifest and breezebell-v4 cache verified';
});

function exportedNames(source) {
  const names = new Set();
  const patterns = [
    /export\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/g,
    /export\s+(?:const|let|var|class)\s+([A-Za-z_$][\w$]*)/g
  ];
  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(source)) !== null) names.add(match[1]);
  }
  const exportList = /export\s*\{([^}]+)\}/g;
  let listMatch;
  while ((listMatch = exportList.exec(source)) !== null) {
    for (const entry of listMatch[1].split(',')) {
      const parts = entry.trim().split(/\s+as\s+/);
      if (parts[0]) names.add(parts[0].trim());
    }
  }
  return names;
}

let namedImportCount = 0;
for (const file of javascriptFiles) {
  const source = text(file);
  if (source === null) continue;
  const importPattern = /import\s+([^;]*?)\s+from\s+['"](\.[^'"]+)['"]/g;
  let match;
  while ((match = importPattern.exec(source)) !== null) {
    const clause = match[1];
    const namedBlock = clause.match(/\{([\s\S]*?)\}/);
    if (!namedBlock) continue;
    const specifier = match[2];
    const target = path.resolve(path.dirname(path.join(root, file)), specifier);
    const relativeTarget = path.relative(root, target);
    record('named import target ' + file + ' -> ' + specifier, () => {
      assert(relativeTarget && !relativeTarget.startsWith('..'), 'local import escapes repository');
      const targetSource = text(relativeTarget);
      assert(targetSource !== null, 'import target is missing or binary');
      const available = exportedNames(targetSource);
      for (const entry of namedBlock[1].split(',')) {
        const imported = entry.trim().split(/\s+as\s+/)[0].trim();
        if (!imported) continue;
        namedImportCount += 1;
        assert(available.has(imported), file + ' imports missing export ' + imported + ' from ' + specifier);
      }
      return 'named exports verified';
    });
  }
}

record('named import audit completed', () => {
  assert(namedImportCount > 0, 'no local named imports found');
  return namedImportCount + ' named imports verified';
});

const failed = results.filter((result) => !result.ok);
for (const result of results) {
  if (!result.ok) console.error('FAIL ' + result.name + ': ' + result.detail);
}
console.log('BreezeBell static checks: ' + (results.length - failed.length) + '/' + results.length + ' passed');
console.log('JavaScript files syntax checked: ' + javascriptFiles.length);
console.log('Local named imports verified: ' + namedImportCount);
if (failed.length > 0) {
  console.error('Static check failures: ' + failed.length);
  process.exitCode = 1;
} else {
  console.log('All static quality gates passed.');
}
