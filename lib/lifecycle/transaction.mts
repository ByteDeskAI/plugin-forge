import { isUtf8 } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface TransactionPort<TChange> {
  apply(repoDir: string, changes: readonly TChange[]): void;
}

/** UTF-8 file replacement. A null snapshot means the file must be absent. */
export interface FileChange {
  readonly file: string;
  readonly before: string | null;
  readonly after: string | null;
}

interface Snapshot {
  readonly contents: string | null;
  readonly mode: number | null;
}

interface PreparedChange extends FileChange {
  readonly mode: number | null;
}

function inspect(repo: string, file: string): Snapshot {
  if (!file || typeof file !== 'string' || /[\\:\0]/.test(file)) throw new Error('Invalid transaction path');
  let current = repo;
  const parts = file.split('/');
  for (const [index, segment] of parts.entries()) {
    if (!segment || segment === '.' || segment === '..' || segment.toLowerCase() === '.git') {
      throw new Error(`Invalid transaction path: ${file}`);
    }
    current = path.join(current, segment);
    const stat = fs.lstatSync(current, { throwIfNoEntry: false });
    if (!stat) continue;
    if (index < parts.length - 1) {
      if (!stat.isDirectory()) throw new Error(`Expected a regular directory in ${file}`);
      continue;
    }
    if (!stat.isFile()) throw new Error(`Expected a regular file: ${file}`);
    const bytes = fs.readFileSync(current);
    if (!isUtf8(bytes)) throw new Error(`Expected UTF-8 text: ${file}`);
    return { contents: bytes.toString('utf8'), mode: stat.mode & 0o777 };
  }
  return { contents: null, mode: null };
}

function assertCurrent(repo: string, file: string, expected: string | null): Snapshot {
  const snapshot = inspect(repo, file);
  if (snapshot.contents !== expected) throw new Error(`Stale file contents: ${file}`);
  return snapshot;
}

function replace(repo: string, change: PreparedChange, createdDirs: Set<string>): void {
  const { file, before, after, mode } = change;
  const target = path.join(repo, file);
  const current = assertCurrent(repo, file, before);
  if (before !== null && mode !== null && current.mode !== mode) throw new Error(`Stale file mode: ${file}`);
  if (after === null) {
    fs.unlinkSync(target);
    return;
  }

  let dir = repo;
  for (const part of file.split('/').slice(0, -1)) {
    dir = path.join(dir, part);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir);
      createdDirs.add(dir);
    }
  }

  const staged = path.join(dir, `.forge-${randomUUID()}.tmp`);
  const fd = fs.openSync(staged, 'wx', 0o600);
  try {
    try {
      fs.writeFileSync(fd, after, 'utf8');
      if (mode !== null) fs.fchmodSync(fd, mode);
    } finally {
      fs.closeSync(fd);
    }
    assertCurrent(repo, file, before);
    fs.renameSync(staged, target);
  } catch (error) {
    fs.rmSync(staged, { force: true });
    throw error;
  }
}

/** Replace one path atomically at a time, restoring only our own writes on failure. */
function apply(repoDir: string, changes: readonly FileChange[]): void {
  const repo = fs.realpathSync(repoDir);
  if (!fs.statSync(repo).isDirectory()) throw new Error('Expected a repository directory');
  const seen = new Set<string>();
  const plan: PreparedChange[] = [];
  for (const { file, before, after } of changes) {
    if (seen.has(file)) throw new Error(`Duplicate transaction path: ${file}`);
    seen.add(file);
    if (after !== null && typeof after !== 'string') throw new Error(`Invalid file content: ${file}`);
    const { mode } = assertCurrent(repo, file, before);
    if (before !== after) plan.push({ file, before, after, mode });
  }

  const createdDirs = new Set<string>();
  const applied: PreparedChange[] = [];
  try {
    for (const change of plan) {
      replace(repo, change, createdDirs);
      applied.push(change);
    }
    for (const { file, after } of plan) assertCurrent(repo, file, after);
  } catch (error) {
    const failures: unknown[] = [];
    for (const change of applied.reverse()) {
      try {
        replace(repo, { ...change, before: change.after, after: change.before }, createdDirs);
      } catch (failure) {
        failures.push(failure);
      }
    }
    for (const dir of [...createdDirs].reverse()) {
      try {
        if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
      } catch (failure) {
        failures.push(failure);
      }
    }
    if (failures.length) {
      throw new AggregateError([error, ...failures], 'Transaction failed and rollback was incomplete', { cause: error });
    }
    throw error;
  }
}

export const fileTransaction: TransactionPort<FileChange> = { apply };
