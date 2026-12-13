// Construct a single reviewed transaction. Nothing here writes to disk or publishes a release.
import { isUtf8 } from 'node:buffer';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readAdoption, readAdoptionFiles, type AdoptionState } from './adoption.mts';
import { inspectPlugin } from './inspect.mts';
import type { PlanFinding, PlanRequest, Proposal } from './plan.mts';
import type { FileChange } from './transaction.mts';
import { recordMigration } from './upgrade.mts';
import { computeNextVersion, isValidSemver, planVersionBump, readVersionState } from './version.mts';

interface Release {
  readonly version: string;
  readonly date: string;
  readonly summary: string;
}

interface Document {
  readonly [key: string]: unknown;
}

class Conflict extends Error {}

function ensure(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Conflict(message);
}

function text(repo: string, file: string): string | null {
  let current = repo;
  const parts = file.split('/');
  for (const [index, part] of parts.entries()) {
    current = join(current, part);
    const stat = lstatSync(current, { throwIfNoEntry: false });
    if (!stat) return null;
    ensure(index + 1 < parts.length ? stat.isDirectory() : stat.isFile() && stat.nlink === 1,
      `Review linked or non-regular release input ${file}.`);
  }
  const bytes = readFileSync(current);
  ensure(isUtf8(bytes), `Expected UTF-8 text in ${file}.`);
  return bytes.toString('utf8');
}

function isDocument(value: unknown): value is Document {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function document(before: string, file: string): Document {
  const value: unknown = JSON.parse(before);
  ensure(isDocument(value), `Review malformed ${file}.`);
  return value;
}

function forward(from: string, to: string): boolean {
  const parts = from.split('.').map(BigInt);
  for (const [index, number] of to.split('.').map(BigInt).entries()) {
    const old = parts[index];
    if (old !== undefined && old !== number) return number > old;
  }
  return false;
}

function siteRelease(data: Document, release: Release, file: string): Document {
  const prior = data['releases'] ?? [];
  ensure(Array.isArray(prior), `Review the custom release list in ${file}.`);
  const releases: readonly unknown[] = prior;
  for (const item of releases) {
    ensure(isDocument(item) && typeof item['version'] === 'string'
      && item['version'].replace(/^v/, '') !== release.version, `Review existing release entries in ${file}.`);
  }
  return { ...data, releases: [release, ...releases] };
}

function appendSection(before: string, index: number, section: string): string {
  const newline = before.includes('\r\n') ? '\r\n' : '\n';
  const prefix = before.slice(0, index).replace(/(?:\r?\n)+$/, '');
  const suffix = before.slice(index).replace(/^(?:\r?\n)+/, '');
  return prefix + newline.repeat(2) + section.replaceAll('\n', newline) + newline + (suffix ? newline + suffix : '');
}

function changelog(repo: string, release: Release): FileChange {
  const file = 'CHANGELOG.md';
  const before = text(repo, file);
  const source = before ?? '# Changelog\n';
  ensure(/^#\s+[^\r\n]+/.test(source), 'Review the custom CHANGELOG.md layout.');
  const headings = [...source.matchAll(/^##[ \t]+(.+)$/gm)];
  let index = source.length;
  for (const match of headings) {
    const heading = match[1]?.trim() ?? '';
    if (/^\[?Unreleased\]?$/i.test(heading)) continue;
    const found = /^\[?v?(\d+\.\d+\.\d+)(?:\]|\s|$)/.exec(heading)?.[1];
    ensure(found && forward(found, release.version), 'Review duplicate, newer or custom CHANGELOG.md sections.');
    index = Math.min(index, match.index);
  }
  const entry = `## ${release.version} (${release.date})\n\n- ${release.summary}`;
  return { file, before, after: appendSection(source, index, entry) };
}

function docsLog(repo: string, release: Release): FileChange | null {
  const file = 'docs/log.md';
  const before = text(repo, file);
  if (before === null && !lstatSync(join(repo, 'docs'), { throwIfNoEntry: false })) return null;
  const index = text(repo, 'docs/index.md');
  ensure(before !== null || index !== null, 'Review the docs directory before adding an OKF log.');
  const source = before ?? '# Documentation Log\n';
  ensure(/^#\s+[^\r\n]+/.test(source), 'Review the custom docs/log.md layout.');
  const headings = [...source.matchAll(/^##[ \t]+(.+)$/gm)];
  let previous: string | undefined;
  for (const match of headings) {
    const date = match[1]?.trim();
    ensure(date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= release.date && (!previous || date < previous),
      'Check date headings and newest-first order in docs/log.md.');
    previous = date;
  }
  const first = headings[0];
  const sameDay = first?.[1]?.trim() === release.date;
  const position = first ? first.index + (sameDay ? first[0].length : 0) : source.length;
  const label = index ? `[Version ${release.version}](index.md)` : `Version ${release.version}`;
  const entry = (sameDay ? '' : '## ' + release.date + '\n\n') + `- ${label} — ${release.summary}`;
  return { file, before, after: appendSection(source, position, entry) };
}

function adoptionEdits(repo: string, state: AdoptionState, updates: readonly FileChange[], version: string): FileChange[] {
  for (const { file } of updates) {
    const original = state.baseline.files.find(item => item.path === file);
    const owner = state.policy.owners[file] ?? original?.owner;
    ensure(original && !state.policy.excluded.includes(file) && (owner === 'shared' || owner === 'forge'),
      `Review adoption ownership and exclusions for ${file} before preparing a release.`);
  }
  const baseline = recordMigration(repo, state, updates, []).filter(edit => edit.file === '.forge/baseline.json');
  const current = readAdoptionFiles(repo).find(item => item.file === '.forge/manifest.json');
  ensure(current, 'Missing adoption manifest.');
  return [...baseline, { ...current, after: JSON.stringify({ ...state.manifest, version }, null, 2) + '\n' }];
}

function checkLayout(repo: string, plugin: string): void {
  const custom = 'Review multiple or custom site roots before preparing a release.';
  ensure(!lstatSync(join(repo, 'sites'), { throwIfNoEntry: false }), custom);
  let found = false;
  for (const root of ['.', 'site']) {
    const file = join(root, 'deploy.config.json');
    const config = text(repo, file);
    if (config === null && text(repo, join(root, 'plugin.site.json')) === null) continue;
    ensure(!found, custom);
    found = true;
    if (config === null) continue;
    const data = document(config, file);
    const docs = data['docs'];
    ensure((data['pluginPath'] ?? '.') === '.' && (data['sitePath'] ?? root) === root &&
      (data['pluginName'] ?? plugin) === plugin &&
      (docs === undefined || (isDocument(docs) && (docs['root'] ?? 'docs') === 'docs')), custom);
  }
}

function prepare(request: PlanRequest): Proposal {
  const { repoDir, version, note } = request;
  ensure(request.intent === 'prepare-release' && version, 'Specify a release version or bump.');
  ensure(note === undefined || typeof note === 'string' && !!note.trim() && !/[\r\n\0]|\]\s*\(/.test(note),
    'Use a single plain-text line for the release summary.');
  ensure(lstatSync(repoDir).isDirectory(), 'Use a physical repository directory.');
  const inspection = inspectPlugin({ repoDir });
  ensure(inspection.ok, 'Resolve inspection and version errors before preparing a release.');
  const state = readAdoption(repoDir);
  const extra = new Map<string, string>();
  for (const file of ['plugin.json', '.cursor-plugin/plugin.json', 'plugin.site.json']) {
    const content = text(repoDir, file);
    if (content !== null) extra.set(file, content);
  }
  const root = extra.get('plugin.json');
  const identity = root === undefined ? undefined : document(root, 'plugin.json');
  const plugin = inspection.plugin ?? identity?.['name'];
  ensure(typeof plugin === 'string' && /^[\w.-]+$/.test(plugin) && (!state || state.manifest.plugin === plugin),
    'Identify one plugin before preparing a release.');
  checkLayout(repoDir, plugin);

  const versions = readVersionState(repoDir);
  const from = versions.primaryVersion ?? inspection.version ?? identity?.['version'];
  ensure(versions.inSync && typeof from === 'string' && isValidSemver(from), 'Align manifest versions before preparing a release.');
  const to = computeNextVersion(from, version);
  ensure(forward(from, to), 'Choose a version newer than the current release.');
  const release: Release = { version: to, date: new Date().toISOString().slice(0, 10), summary: note?.trim() ?? `Release ${to}.` };
  const edits: FileChange[] = [];
  const changes = versions.primaryVersion ? planVersionBump({ repoDir, bump: to }).changes : [];
  for (const change of changes) {
    ensure(change.before !== null && change.after !== null && text(repoDir, change.file) === change.before,
      'Release inputs changed while planning.');
    if (change.file !== 'site/plugin.site.json') {
      edits.push(change);
      continue;
    }
    extra.set(change.file, change.before);
  }
  for (const [file, before] of extra) {
    const data = document(before, file);
    ensure(data['version'] === from && (data['name'] === plugin || file.endsWith('plugin.site.json') && !('name' in data)),
      `Review the identity and version in ${file}.`);
    const updated = file.endsWith('plugin.site.json') ? siteRelease(data, release, file) : data;
    edits.push({ file, before, after: JSON.stringify({ ...updated, version: to }, null, 2) + '\n' });
  }
  if (state) edits.push(...adoptionEdits(repoDir, state, edits, to));
  edits.push(changelog(repoDir, release));
  const log = docsLog(repoDir, release);
  const findings: PlanFinding[] = [{ code: 'release.version', severity: 'info', message: `Prepare version ${to} from ${from}.` }];
  if (log) edits.push(log);
  else findings.push({ code: 'release.docs.absent', severity: 'info', message: 'No documentation bundle exists to update.' });
  return { edits, findings };
}

export function prepareRelease(request: PlanRequest): Proposal {
  try {
    return prepare(request);
  } catch (error) {
    return { edits: [], conflicts: [error instanceof Conflict ? error.message : 'Review malformed or unsupported release inputs.'] };
  }
}
