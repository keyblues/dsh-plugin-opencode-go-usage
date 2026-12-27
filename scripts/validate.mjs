#!/usr/bin/env node
/**
 * Package validation for `dsh-plugin-opencode-go-usage`.
 *
 * Runs offline and prints one line per check. Non-zero exit means a packaging
 * defect that would either break the DSH loader or publish an unusable tarball.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];

function check(label, fn) {
  try {
    const detail = fn();
    console.log(`ok   ${label}${detail ? ` — ${detail}` : ''}`);
  } catch (error) {
    failures.push(label);
    console.log(`FAIL ${label} — ${error instanceof Error ? error.message : String(error)}`);
  }
}

function readJson(path) {
  return JSON.parse(readFileSync(join(root, path), 'utf8'));
}

let manifest;
check('package.json parses', () => {
  manifest = readJson('package.json');
  return `${manifest.name}@${manifest.version}`;
});

check('manifest fields', () => {
  const required = ['name', 'version', 'license', 'exports', 'files', 'dsh'];
  for (const field of required) {
    if (manifest[field] === undefined) throw new Error(`missing "${field}"`);
  }
  if (!manifest.exports['./client']) throw new Error('exports["./client"] is required for the browser half');
  if (!manifest.exports['./locale/*.json']) throw new Error('exports["./locale/*.json"] is required for display metadata');
  if (!manifest.exports['./icon']) throw new Error('exports["./icon"] is required for the plugin icon');
  if (manifest.exports['./package.json'] !== './package.json') {
    throw new Error('exports["./package.json"] must be "./package.json" for DSH metadata lookup');
  }
  if (typeof manifest.engines?.dsh !== 'string' || manifest.engines.dsh.trim() === '') {
    throw new Error('engines.dsh must be a non-empty SemVer range string');
  }
  if (manifest.dsh.bundle?.patch === undefined) throw new Error('dsh.bundle.patch is required');
  if (manifest.dsh.client?.platform !== 'web') throw new Error('dsh.client.platform must be "web"');
  if (manifest.dsh.client?.immediately === true) {
    throw new Error('dsh.client.immediately must not be true for feature plugins');
  }
  return manifest.name;
});

check('runtime files listed in "files"', () => {
  const required = ['index.js', 'client.js', 'cordis.patch.yml', 'icon.svg'];
  for (const file of required) {
    if (!manifest.files.some((entry) => entry === file || entry.startsWith(file))) {
      throw new Error(`"files" does not cover ${file}`);
    }
  }
  if (!manifest.files.some((entry) => entry.startsWith('locale/'))) throw new Error('"files" does not cover locale/*.json');
  return manifest.files.length + ' entries';
});

check('host and client syntax', () => {
  for (const file of ['index.js', 'client.js']) {
    execFileSync(process.execPath, ['--check', join(root, file)], { stdio: 'pipe' });
  }
  return 'node --check passed';
});

check('cordis patch inserts this package', () => {
  const patch = readFileSync(join(root, manifest.dsh.bundle.patch), 'utf8');
  if (!patch.includes(manifest.name)) throw new Error(`patch does not reference ${manifest.name}`);
  return manifest.dsh.bundle.patch;
});

check('client module id equals the package name', () => {
  const client = readFileSync(join(root, 'client.js'), 'utf8');
  if (!client.includes(`id: '${manifest.name}'`)) throw new Error(`client.js must register id: '${manifest.name}'`);
  if (!client.includes('meta:') || !client.includes('stylesheets:')) {
    throw new Error('client.js must expose meta().stylesheets for DSH 0.3+/0.4 DocumentStyles');
  }
  return manifest.name;
});

check('host route enforces required auth', () => {
  const host = readFileSync(join(root, 'index.js'), 'utf8');
  if (!host.includes("auth: 'required'")) {
    throw new Error("index.js must register its route with auth: 'required'");
  }
  return "auth: 'required'";
});

check('locale metadata', () => {
  for (const locale of ['en', 'zh']) {
    const dictionary = readJson(`locale/${locale}.json`);
    if (!dictionary.meta?.title) throw new Error(`locale/${locale}.json meta.title is empty`);
    if (!dictionary.meta?.description) throw new Error(`locale/${locale}.json meta.description is empty`);
  }
  return 'en + zh';
});

check('icon', () => {
  const path = join(root, 'icon.svg');
  const size = statSync(path).size;
  const head = readFileSync(path, 'utf8').trimStart();
  if (size > 256 * 1024) throw new Error(`icon.svg is ${size} bytes (limit 256 KiB)`);
  if (!head.startsWith('<svg')) throw new Error('icon.svg is not an SVG document');
  return `${size} bytes`;
});

check('client CSS uses theme tokens only', () => {
  const client = readFileSync(join(root, 'client.js'), 'utf8');
  const start = client.indexOf('const CSS = `');
  const end = start === -1 ? -1 : client.indexOf('\n`;', start);
  if (start === -1 || end <= start) throw new Error('could not locate const CSS template literal in client.js');
  const css = client.slice(start, end);
  const literalColors = css.match(/#[0-9a-fA-F]{3,8}\b|\b(?:rgb|hsl)a?\(/g) ?? [];
  if (literalColors.length > 0) throw new Error(`literal colors in plugin CSS: ${[...new Set(literalColors)].join(', ')}`);
  if (/@(?:import|namespace)\b/i.test(css)) {
    throw new Error('plugin CSS must not contain top-level @import or @namespace rules (breaks CSS @scope)');
  }
  return 'no literal colors or @import/@namespace';
});

if (failures.length > 0) {
  console.log(`\n${failures.length} check(s) failed`);
  process.exit(1);
}
console.log('\nall checks passed');
