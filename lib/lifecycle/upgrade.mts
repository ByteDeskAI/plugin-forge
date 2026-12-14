import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readAdoption, readAdoptionFiles, type AdoptionState } from './adoption.mts';
import { inspectPlugin, type InspectionFile } from './inspect.mts';
import { describeLegacyNames, legacyNameFinding, rewriteLegacyNames, scanLegacyNames, MARKETPLACE } from './marketplace.mts';
import { migrateDocument } from './migrations.mts';
import { migrateWorkflow } from './workflow-migrations.mts';
import type { PlanRequest, PlanFinding, Proposal } from './plan.mts';
import type { FileChange } from './transaction.mts';
import { isValidSemver } from './version.mts';

const parity = '008-version-parity';
const hash = (text: string): string => createHash('sha256').update(text).digest('hex');
const print = (value: object): string => JSON.stringify(value, null, 2) + '\n';

function alignVersion(file: string, source: string, version: string): string {
  const json: unknown = JSON.parse(source);
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw new Error('Invalid version document');
  let changed = false;
  function update(document: object): void {
    if ('version' in document && document.version !== version) {
      if (!isValidSemver(document.version)) throw new Error('Invalid version field');
      document.version = version;
      changed = true;
    }
  }
  update(json);
  if (/^(.+\/)?(package-lock|npm-shrinkwrap)\.json$/.test(file) && 'packages' in json) {
    const packages = json.packages;
    if (!packages || typeof packages !== 'object' || !('' in packages) ||
        !packages[''] || typeof packages[''] !== 'object') throw new Error('Missing package root');
    update(packages['']);
  }
  return changed ? print(json) : source;
}

export function recordMigration(repoDir: string, state: AdoptionState, edits: readonly FileChange[], ids: readonly string[]): FileChange[] {
  if (!edits.length) return [];
  const files = state.baseline.files.map(file => {
    const edit = edits.find(item => item.file === file.path);
    return typeof edit?.after === 'string' ? { ...file, sha256: hash(edit.after) } : file;
  });
  const updates = new Map([
    ['.forge/baseline.json', print({ ...state.baseline, files })],
    ['.forge/migrations.json', print({ ...state.migrations, applied: [...new Set([...state.migrations.applied, ...ids])].sort() })],
  ]);
  return readAdoptionFiles(repoDir).flatMap(item => {
    const after = updates.get(item.file);
    return after && after !== item.before ? [{ ...item, after }] : [];
  });
}

interface Candidate {
  readonly file: InspectionFile;
  readonly original: InspectionFile;
}

export function planMigration(request: PlanRequest): Proposal {
  const { repoDir, findingCodes } = request;
  const state = readAdoption(repoDir);
  if (!state) return { edits: [], conflicts: ['Adopt the plugin and review its ownership policy first.'] };
  const inspection = inspectPlugin({ repoDir });
  if (inspection.plugin !== state.manifest.plugin) return { edits: [], conflicts: ['The adopted identity differs from the plugin.'] };
  const edits: FileChange[] = [];
  const findings: PlanFinding[] = [];
  const conflicts: string[] = [];
  const ids = new Set<string>();
  const selected = (id: string): boolean => findingCodes === undefined || findingCodes.includes(id);
  const mismatches = new Set(inspection.findings.filter(item => item.id === 'version.mismatch').map(item => item.path));
  const candidates: Candidate[] = [];
  for (const file of inspection.files) {
    const original = state.baseline.files.find(entry => entry.path === file.path);
    if (!original || state.policy.excluded.includes(file.path)) continue;
    const owner = state.policy.owners[file.path] ?? original.owner;
    if (owner === 'plugin') continue;
    candidates.push({ file: { ...file, owner }, original });
  }
  for (const { file, original } of candidates) {
    const path = file.path;
    const workflow = path.startsWith('.github/') || path.startsWith('.githooks/');
    if (!workflow && !path.endsWith('.json')) continue;
    const before = readFileSync(join(repoDir, path), 'utf8');
    if (hash(before) !== file.sha256) throw new Error('Input changed during planning');
    const result = workflow ? migrateWorkflow(path, before, repoDir, file.owner) : migrateDocument(path, before);
    const relevant = result.applied.filter(selected);
    findings.push(...result.findings.filter(item => selected(item.code)));
    if ('conflicts' in result && Array.isArray(result.conflicts)) {
      const id = path.includes('dependabot') ? '005-dependabot' :
        path.startsWith('.githooks/') ? '006-pre-commit' : '004-deploy-workflow';
      if (selected(id)) conflicts.push(...result.conflicts);
    }
    if (relevant.length && relevant.length !== result.applied.length) {
      conflicts.push(`Review all related migrations together for ${path}.`);
      continue;
    }
    let after = relevant.length ? result.after : before;
    const fixVersion = mismatches.has(path) && (selected(parity) || selected('version.mismatch'));
    if (fixVersion && (!inspection.version || !isValidSemver(inspection.version) || inspection.version !== state.manifest.version)) {
      conflicts.push(`Review the changed primary version before aligning ${path}.`);
      continue;
    }
    if (fixVersion && inspection.version) {
      after = alignVersion(path, after, inspection.version);
      relevant.push(parity);
    }
    if (before === after) continue;
    if (file.owner === 'rulebook' || file.owner === 'template') {
      conflicts.push(`Use the ${file.owner} integration for ${path}.`);
      continue;
    }
    if (original.sha256 !== file.sha256 && !workflow && !fixVersion) {
      conflicts.push(`Local changes in ${path} require review before upgrading.`);
      continue;
    }
    if (original.sha256 !== file.sha256 && fixVersion && relevant.length > 1) {
      conflicts.push(`Repair version drift separately in ${path} before upgrading.`);
      continue;
    }
    edits.push({ file: path, before, after });
    for (const id of relevant) ids.add(id);
  }
  if (selected(legacyNameFinding)) {
    // The default upgrade rewrites only unedited shared or Forge files. A repair that names this
    // finding also rewrites edited and unrecorded files. Each rewrite replaces the name alone.
    const requested = findingCodes !== undefined;
    for (const match of scanLegacyNames(repoDir)) {
      const file = match.file;
      if (state.policy.excluded.includes(file)) continue;
      const original = state.baseline.files.find(entry => entry.path === file);
      const owner = state.policy.owners[file] ?? original?.owner;
      const found = `Found ${describeLegacyNames(match)}.`;
      if (owner === 'plugin' || owner === 'rulebook' || owner === 'template') {
        findings.push({
          code: legacyNameFinding, severity: 'warn', file, message: `${found} Preserved under ${owner} ownership.`,
          remediation: `Replace the name with ${MARKETPLACE.name} by hand or through the owning integration.`,
        });
        continue;
      }
      if (!requested && original?.sha256 !== hash(match.before)) {
        findings.push({
          code: legacyNameFinding, severity: 'warn', file,
          message: `${found} Preserved because the file has local changes or no recorded owner.`,
          remediation: `Preview forge_repair with finding ${legacyNameFinding} to rewrite only the matched names.`,
        });
        continue;
      }
      const index = edits.findIndex(edit => edit.file === file);
      const planned = edits[index];
      const after = typeof planned?.after === 'string' ? rewriteLegacyNames(planned.after).after : match.after;
      if (planned) edits[index] = { ...planned, after };
      else edits.push({ file, before: match.before, after });
      findings.push({
        code: legacyNameFinding, severity: 'info', file,
        message: `Replace ${describeLegacyNames(match)} with ${MARKETPLACE.name}.`,
      });
      ids.add(legacyNameFinding);
    }
  }
  for (const id of ids) findings.push({ code: id, severity: 'info', message: `Planned migration ${id}.` });
  return { edits: [...edits, ...recordMigration(repoDir, state, edits, [...ids])], conflicts, findings };
}
