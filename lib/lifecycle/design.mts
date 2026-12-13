// The pinned data is the template section of sync-design.mts --check --json,
// excluding checkout-local dirty and shallow flags. No template checkout is needed at runtime.
import { createHash } from 'node:crypto';
import { lstatSync } from 'node:fs';
import { resolve } from 'node:path';
import baseline from './design-baseline.json' with { type: 'json' };
import { readSelected } from './inspect.mts';
import type { PlanFinding } from './plan.mts';

export const designRevision: string = baseline.revision;

export interface DesignComparison {
  readonly path: string;
  readonly status: 'current' | 'missing' | 'different' | 'unreadable';
}

export interface DesignReport {
  /** True only when all six files, shared imports and dependency ranges match. */
  readonly ok: boolean;
  readonly revision: string;
  readonly importsMatch: boolean;
  readonly dependencyDrift: readonly string[];
  readonly files: readonly DesignComparison[];
  readonly findings: readonly PlanFinding[];
}

function readDependencies(bytes: Buffer): ReadonlyMap<string, unknown> | undefined {
  try {
    const document: unknown = JSON.parse(bytes.toString('utf8'));
    if (document && typeof document === 'object' && 'dependencies' in document &&
        document.dependencies && typeof document.dependencies === 'object' && !Array.isArray(document.dependencies)) {
      return new Map<string, unknown>(Object.entries(document.dependencies));
    }
  } catch {
    // Never expose parse diagnostics or echoed dependency values.
  }
  return undefined;
}

// Match the canonical check: first five stylesheets plus font license imports in source order.
// Entry code, custom pages, branding and subsequent product styles stay site-owned.
function matchingImports(bytes: Buffer): boolean {
  const source = bytes.toString('utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const paths = source.matchAll(/^\s*import\s+(?:[\w$]+\s+from\s+)?['"]([^'"]+)['"]/gm);
  let sheets = 0;
  let count = 0;
  for (const match of paths) {
    const name = match[1] ?? '';
    if (name.endsWith('.css') ? ++sheets > 5 : !name.startsWith('@helms-ai/ui/css/fonts/OFL-')) continue;
    if (name !== baseline.imports[count]) return false;
    count++;
  }
  return count === baseline.imports.length;
}

function physicalDirectory(siteDir: string): boolean {
  try {
    return Boolean(siteDir.trim()) && lstatSync(resolve(siteDir)).isDirectory();
  } catch {
    return false;
  }
}

const review = 'Preview the selected site with sync-design.mts --check --json from the canonical template. Preserve local customizations.';

export function checkDesign(siteDir: string): DesignReport {
  const findings: PlanFinding[] = [];
  if (!physicalDirectory(siteDir)) {
    findings.push({
      code: 'design.directory', severity: 'error', file: '.', message: 'Cannot inspect this site directory.',
      remediation: 'Use a physical, accessible site directory.',
    });
    return { ok: false, revision: designRevision, importsMatch: false, dependencyDrift: [], files: [], findings };
  }
  const root = resolve(siteDir);
  const unreadable = new Set<string>();
  function read(file: string): Buffer | undefined {
    const bytes = readSelected(root, file, (id, path, message, remediation) => {
      unreadable.add(path);
      findings.push({ code: `design.${id}`, severity: 'error', file: path, message, remediation });
    });
    if (!bytes && !unreadable.has(file)) {
      findings.push({ code: 'design.missing', severity: 'warn', file, message: 'Shared site input is missing.', remediation: review });
    }
    return bytes;
  }

  const dependencyDrift: string[] = [];
  const pkg = read('package.json');
  if (pkg) {
    const dependencies = readDependencies(pkg);
    if (!dependencies) {
      findings.push({
        code: 'design.dependencies', severity: 'error', file: 'package.json',
        message: 'Expected a package manifest with dependencies.', remediation: 'Review the site package manifest.',
      });
    } else {
      for (const [name, range] of Object.entries(baseline.dependencies)) {
        if (dependencies.get(name) === range) continue;
        dependencyDrift.push(name);
        findings.push({
          code: 'design.range', severity: 'warn', file: 'package.json',
          message: `The pinned template declares ${name} at ${range}. The site declaration differs.`,
          remediation: 'Compare the site and template package ranges and lockfiles before synchronizing.',
        });
      }
    }
  }

  const main = read('src/main.tsx');
  const importsMatch = main !== undefined && matchingImports(main);
  if (main && !importsMatch) {
    findings.push({
      code: 'design.imports', severity: 'warn', file: 'src/main.tsx',
      message: 'Shared stylesheet or font license imports differ from the pinned order.',
      remediation: 'Review the five shared stylesheets and font license imports. Keep local styles after the shared styles.',
    });
  }
  const files = baseline.files.map(({ path, sha256 }): DesignComparison => {
    const bytes = read(path);
    if (!bytes) return { path, status: unreadable.has(path) ? 'unreadable' : 'missing' };
    if (createHash('sha256').update(bytes).digest('hex') === sha256) return { path, status: 'current' };
    findings.push({
      code: 'design.modified', severity: 'warn', file: path,
      message: 'File differs from the pinned template. It may contain local customizations.', remediation: review,
    });
    return { path, status: 'different' };
  });
  return { ok: !findings.length, revision: designRevision, importsMatch, dependencyDrift, files, findings };
}
