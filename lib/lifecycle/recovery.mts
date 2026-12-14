// Only hashes and allowlisted paths live in the worktree-private Git directory.
// Recovery reads original bytes from the same commit and never changes Git history.
import { isUtf8 } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { adoptionPaths, readAdoption, type AdoptionState } from './adoption.mts';
import { inspectPlugin, inspectionPaths } from './inspect.mts';
import { isMarketplaceTextPath } from './marketplace.mts';
import { fileTransaction, type FileChange } from './transaction.mts';

interface Checkout {
  readonly repo: string;
  readonly gitDir: string;
  readonly head: string;
}

interface Fingerprint {
  readonly file: string;
  readonly before: string;
  readonly after: string;
}

interface Receipt {
  readonly schemaVersion: 1;
  readonly head: string;
  readonly plugin: string;
  readonly planDigest: string;
  readonly changes: readonly Fingerprint[];
}

export interface RollbackRequest {
  readonly repoDir: string;
  readonly apply: boolean;
  readonly digest?: string;
}

interface RollbackItem {
  readonly path: string;
  readonly action: 'update';
}

export interface RollbackReport {
  readonly ok: boolean;
  readonly planDigest: string | null;
  readonly changes: readonly RollbackItem[];
  readonly changedFiles: readonly string[];
  readonly error?: string;
}

const journal = 'plugin-forge-recovery.json';
const sha = (text: string): string => createHash('sha256').update(text).digest('hex');
const digest = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

function git(repo: string, ...args: string[]): string {
  try {
    const bytes = execFileSync('git', ['--no-optional-locks', '--no-replace-objects', ...args], {
      cwd: repo, stdio: ['ignore', 'pipe', 'ignore'], timeout: 15_000, maxBuffer: 16 * 1024 * 1024,
      env: { PATH: process.env['PATH'], GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0' },
    });
    if (isUtf8(bytes)) return bytes.toString('utf8');
  } catch {
    // Avoid forwarding Git errors that contain local paths or target file data.
  }
  throw new Error('Recovery requires a local Git commit and accessible UTF-8 blobs.');
}

function checkout(repoDir: string): Checkout | null {
  if (!repoDir.trim() || !lstatSync(resolve(repoDir)).isDirectory()) throw new Error('Expected a physical directory.');
  const repo = realpathSync(repoDir);
  const dotGit = lstatSync(join(repo, '.git'), { throwIfNoEntry: false });
  if (!dotGit) return null;
  if (!dotGit.isFile() && !dotGit.isDirectory()) throw new Error('Invalid Git directory.');
  const [top, gitDir, head] = git(repo, 'rev-parse', '--show-toplevel', '--absolute-git-dir', '--verify', 'HEAD').trimEnd().split('\n');
  if (top !== repo || !gitDir || realpathSync(gitDir) !== gitDir || !head || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(head)) {
    throw new Error('Unexpected Git worktree or revision.');
  }
  return { repo, gitDir, head };
}

function textAt(dir: string, file: string): string {
  let path = dir;
  const parts = file.split('/');
  for (const [index, segment] of parts.entries()) {
    path = join(path, segment);
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat || (index + 1 < parts.length ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1)) {
      throw new Error('Recovery requires regular, unlinked files.');
    }
  }
  const bytes = readFileSync(path);
  if (!isUtf8(bytes)) throw new Error('Expected UTF-8 file contents.');
  return bytes.toString('utf8');
}

function readReceipt(dir: string): string | null {
  return lstatSync(join(dir, journal), { throwIfNoEntry: false }) ? textAt(dir, journal) : null;
}

function fingerprint(item: unknown): item is Fingerprint {
  return typeof item === 'object' && item !== null && 'file' in item && typeof item.file === 'string'
    && 'before' in item && digest(item.before) && 'after' in item && digest(item.after) && item.before !== item.after;
}

function decode(raw: string): Receipt {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error('Invalid migration receipt.');
  }
  if (value && typeof value === 'object' && 'schemaVersion' in value && value.schemaVersion === 1
      && 'head' in value && typeof value.head === 'string' && 'plugin' in value && typeof value.plugin === 'string'
      && 'planDigest' in value && digest(value.planDigest)
      && 'changes' in value && Array.isArray(value.changes) && value.changes.length && value.changes.every(fingerprint)) {
    const changes: readonly Fingerprint[] = value.changes;
    if (new Set(changes.map(item => item.file)).size === changes.length) {
      return { schemaVersion: 1, head: value.head, plugin: value.plugin, planDigest: value.planDigest, changes };
    }
  }
  throw new Error('Invalid migration receipt.');
}

function managed(state: AdoptionState, file: string): boolean {
  if (adoptionPaths.includes(file)) return file !== '.forge/policy.json';
  const baseline = state.baseline.files.find(entry => entry.path === file);
  if (state.policy.excluded.includes(file)) return false;
  const owner = state.policy.owners[file] ?? baseline?.owner;
  if (inspectionPaths.includes(file) && !!baseline && owner !== 'plugin') return true;
  // A reviewed marketplace-name repair may also replace the name in scanned text without a recorded owner.
  return isMarketplaceTextPath(file) && owner !== 'plugin' && owner !== 'rulebook' && owner !== 'template';
}

function adopted(repo: string): AdoptionState {
  const state = readAdoption(repo);
  const inspection = inspectPlugin({ repoDir: repo });
  if (!state || state.manifest.plugin !== inspection.plugin ||
      inspection.findings.some(finding => finding.id === 'plugin.mismatch' || finding.id === 'plugin.invalid')) {
    throw new Error('Expected a matching adopted plugin.');
  }
  return state;
}

/** Require every affected file and adoption document to match the original Git tree and index. */
function originals(check: Checkout, files: readonly string[]): Map<string, string> {
  const paths = [...new Set([...adoptionPaths, ...files])];
  const rows = git(check.repo, 'ls-tree', '-z', check.head, '--', ...paths).split('\0').filter(Boolean);
  const staged = new Set(git(check.repo, 'ls-files', '--stage', '-z', '--', ...paths).split('\0').filter(Boolean));
  const blobs = new Map<string, string>();
  for (const row of rows) {
    const [, mode, id, file] = /^(100644|100755) blob ([a-f0-9]+)\t(.+)$/.exec(row) ?? [];
    if (!id || !file || !paths.includes(file) || !staged.has(`${mode} ${id} 0\t${file}`)) {
      throw new Error('Commit or unstage the affected files before migration or rollback.');
    }
    blobs.set(file, git(check.repo, 'cat-file', 'blob', id));
  }
  if (blobs.size !== paths.length || staged.size !== paths.length) {
    throw new Error('Commit all adoption documents and managed inputs before migrating.');
  }
  return blobs;
}

function inverse(check: Checkout, receipt: Receipt, state: AdoptionState): FileChange[] {
  if (check.head !== receipt.head || state.manifest.plugin !== receipt.plugin) {
    throw new Error('The checked-out commit or adopted identity changed. Rollback is unavailable.');
  }
  if (!receipt.changes.every(change => managed(state, change.file))) throw new Error('Unsupported migration path.');
  const inputs = new Map(receipt.changes.map(change => [change.file, change]));
  const changes: FileChange[] = [];
  for (const [file, original] of originals(check, [...inputs.keys()])) {
    const current = textAt(check.repo, file);
    const change = inputs.get(file);
    if (change && change.before !== sha(original)) throw new Error('The original Git blob differs from the receipt.');
    if (current === original) continue; // Not yet written, or already restored.
    if (!change || sha(current) !== change.after) throw new Error('Newer edits conflict with the migration receipt.');
    changes.push({ file, before: current, after: original });
  }
  return changes;
}

export function applyRecoverable(repoDir: string, edits: readonly FileChange[], planDigest: string): void {
  if (!digest(planDigest)) throw new Error('Expected a reviewed migration digest.');
  const check = checkout(repoDir);
  const state = adopted(repoDir);
  const updates = edits.filter(edit => edit.before !== edit.after);
  const changes: Fingerprint[] = updates.map(({ file, before, after }) => {
    if (!managed(state, file) || before === null || after === null) throw new Error('Expected managed file updates.');
    if (textAt(repoDir, file) !== before) throw new Error('Stale file contents before migration.');
    return { file, before: sha(before), after: sha(after) };
  });
  if (!check || !changes.length) return fileTransaction.apply(repoDir, edits);
  if (new Set(changes.map(change => change.file)).size !== changes.length) throw new Error('Duplicate migration paths.');
  const previous = readReceipt(check.gitDir);
  if (previous) {
    const active = decode(previous);
    if (active.head === check.head && inverse(check, active, state).length) {
      throw new Error('Commit or roll back the previous migration first.');
    }
  }
  const receipt: Receipt = { schemaVersion: 1, head: check.head, plugin: state.manifest.plugin, planDigest, changes };
  if (inverse(check, receipt, state).length) throw new Error('Commit local changes before migrating.');
  // Publish the receipt before the first managed write. Recovery works at any subset of completed writes.
  fileTransaction.apply(check.gitDir, [{ file: journal, before: previous, after: JSON.stringify(receipt) + '\n' }]);
  fileTransaction.apply(check.repo, edits);
}

export function rollbackPlugin({ repoDir, apply, digest: approved }: RollbackRequest): RollbackReport {
  try {
    const check = checkout(repoDir);
    if (!check) throw new Error('Persistent rollback requires a Git worktree.');
    const raw = readReceipt(check.gitDir);
    if (!raw) throw new Error('No migration receipt is available.');
    const receipt = decode(raw);
    const edits = inverse(check, receipt, adopted(check.repo));
    const changes = edits.map(({ file }) => ({ path: file, action: 'update' } as const));
    const planDigest = sha(JSON.stringify({ repo: check.repo, receipt, changes }));
    if (typeof apply !== 'boolean' || (apply ? approved !== planDigest : approved !== undefined)) {
      throw new Error('Preview rollback and supply the matching digest before applying.');
    }
    if (apply) fileTransaction.apply(check.repo, edits);
    return { ok: true, planDigest, changes, changedFiles: apply ? edits.map(edit => edit.file) : [] };
  } catch (error) {
    return {
      ok: false, planDigest: null, changes: [], changedFiles: [],
      error: error instanceof Error && !('code' in error) ? error.message : 'Unable to read or restore the migration.',
    };
  }
}
