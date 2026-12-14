// The marketplace identity and the legacy-name scan. Only path lists, line numbers and counts leave this module.
import { isUtf8 } from 'node:buffer';
import { lstatSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readSelected } from './inspect.mts';

export interface MarketplaceDescriptor {
  /** GitHub repository that hosts the catalog. */
  readonly repository: string;
  /** Catalog name. Plugins install as `<plugin>@<name>`. */
  readonly name: string;
  /** Earlier catalog names that must no longer appear in an install suffix. */
  readonly legacyNames: readonly string[];
}

export const MARKETPLACE: MarketplaceDescriptor = {
  repository: 'Helms-AI/marketplace',
  name: 'helms-ai',
  legacyNames: ['ryanhelms'],
};

/** Finding code, repair selector and recorded migration identifier. */
export const legacyNameFinding = 'marketplace.legacy-name';

export interface LegacyNameRewrite {
  readonly after: string;
  /** One-based line numbers that contain a legacy name, in ascending order. */
  readonly lines: readonly number[];
  readonly count: number;
}

export interface LegacyNameMatch extends LegacyNameRewrite {
  readonly file: string;
  readonly before: string;
}

interface Rule {
  readonly pattern: RegExp;
  /** Offset of the legacy name inside the match. */
  readonly offset: (match: RegExpExecArray) => number;
}

function rules({ legacyNames }: MarketplaceDescriptor): readonly Rule[] {
  const names = legacyNames.map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  if (!names) return [];
  return [
    // `<plugin>@<name>` and a backticked `@<name>` selector. A following "/" is an npm scope,
    // ".<word>" is a mail or host name, and a quoted or bare "@<name>" is a scope or a mention.
    { pattern: new RegExp('(?<=[\\w.>}`-])@(' + names + ')(?![\\w/-]|\\.\\w)', 'g'), offset: () => 1 },
    // The site descriptors render the install suffix from this field.
    { pattern: new RegExp('("marketplaceAlias"\\s*:\\s*")(' + names + ')(?=")', 'g'), offset: match => match[1]?.length ?? 0 },
    // "the <name> catalog" and "a <name> marketplace plugin" in generated prose.
    { pattern: new RegExp('(?<![\\w@/.-])(' + names + ')(?= (?:catalog|marketplace)\\b)', 'g'), offset: () => 0 },
  ];
}

/** Replace only the legacy name inside each match. All other bytes stay as they are. */
export function rewriteLegacyNames(source: string, descriptor: MarketplaceDescriptor = MARKETPLACE): LegacyNameRewrite {
  const spans: number[][] = [];
  for (const { pattern, offset } of rules(descriptor)) {
    for (const match of source.matchAll(pattern)) {
      const start = match.index + offset(match);
      const name = descriptor.legacyNames.find(item => source.startsWith(item, start));
      if (name) spans.push([start, start + name.length]);
    }
  }
  spans.sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0));
  const lines = new Set<number>();
  let after = '';
  let cursor = 0;
  let line = 1;
  let count = 0;
  for (const [start = 0, end = 0] of spans) {
    if (start < cursor) continue;
    const kept = source.slice(cursor, start);
    line += kept.split('\n').length - 1;
    lines.add(line);
    after += kept + descriptor.name;
    cursor = end;
    count++;
  }
  return { after: after + source.slice(cursor), lines: [...lines], count };
}

const directories = ['docs', 'skills', 'commands', 'agents'];
const siteFiles = ['plugin.site.json', 'deploy.config.json', 'command-examples.json', 'index.html', 'README.md'];
const files = new Set([
  ...['claude', 'codex', 'antigravity', 'cursor'].map(harness => `.${harness}-plugin/plugin.json`),
  ...['', 'site/'].flatMap(root => siteFiles.map(file => root + file)),
]);
const skipped = new Set(['node_modules', 'dist', 'build', 'coverage']);
const maxDepth = 6;
const maxFiles = 2000;

/**
 * True for a relative path the scan may read and a reviewed repair may rewrite.
 * Release history and Rulebook projections belong to other owners and never qualify.
 */
export function isMarketplaceTextPath(file: string): boolean {
  if (files.has(file)) return true;
  const parts = file.split('/');
  const name = parts.at(-1) ?? '';
  if (parts.length < 2 || parts.length > maxDepth + 1 || !directories.includes(parts[0] ?? '')) return false;
  if (parts.some(part => !part || part.startsWith('.') || skipped.has(part) || part.startsWith('rule-'))) return false;
  if (file === 'docs/log.md' || name.toLowerCase() === 'changelog.md') return false;
  return /\.(?:md|mdx|json|html|txt|ya?ml)$/.test(name);
}

function walk(root: string, directory: string, found: string[]): void {
  let entries;
  try {
    entries = readdirSync(join(root, directory), { withFileTypes: true });
  } catch {
    return; // Absent or unreadable directories have nothing to report.
  }
  for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (found.length >= maxFiles) return;
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) {
      if (path.split('/').length <= maxDepth && !entry.name.startsWith('.') && !skipped.has(entry.name)) walk(root, path, found);
    } else if (entry.isFile() && isMarketplaceTextPath(path)) {
      found.push(path);
    }
  }
}

/** List every scanned file that still contains a legacy marketplace name. Never follows links. */
export function scanLegacyNames(repoDir: string, descriptor: MarketplaceDescriptor = MARKETPLACE): readonly LegacyNameMatch[] {
  const root = resolve(repoDir);
  if (!repoDir.trim() || !lstatSync(root, { throwIfNoEntry: false })?.isDirectory()) return [];
  const candidates = [...files];
  for (const directory of directories) {
    if (lstatSync(join(root, directory), { throwIfNoEntry: false })?.isDirectory()) walk(root, directory, candidates);
  }
  const matches: LegacyNameMatch[] = [];
  for (const file of candidates.sort()) {
    const bytes = readSelected(root, file, () => undefined);
    if (!bytes || !isUtf8(bytes)) continue;
    const before = bytes.toString('utf8');
    const rewrite = rewriteLegacyNames(before, descriptor);
    if (rewrite.count) matches.push({ file, before, ...rewrite });
  }
  return matches;
}

/** Describe the affected lines without quoting file contents. */
export function describeLegacyNames({ count, lines }: LegacyNameRewrite): string {
  const shown = lines.slice(0, 20).join(', ') + (lines.length > 20 ? ', …' : '');
  return `${count} legacy marketplace ${count === 1 ? 'name' : 'names'} on ${lines.length === 1 ? 'line' : 'lines'} ${shown}`;
}
