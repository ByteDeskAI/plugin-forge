// Compare the local inspection allowlist with a validated adoption snapshot.
// Never evaluate repository scripts or follow a path supplied by the baseline.
import { readAdoption, type AdoptionState } from './adoption.mts';
import {
  inspectPlugin, type FileOwner, type InspectionCapabilities, type InspectionFinding,
  type InspectionId, type InspectionRequest, type InspectionResult,
} from './inspect.mts';

export type ChangeKind = 'added' | 'removed' | 'changed';
export interface DriftChange {
  readonly file: string;
  readonly kind: ChangeKind;
  readonly owner: FileOwner;
  /** SHA-256 only, null when the file was absent. */
  readonly before: string | null;
  readonly after: string | null;
}

export interface DriftFinding {
  readonly code: InspectionId | 'adoption.missing' | 'adoption.invalid' | 'adoption.mismatch' | `drift.${ChangeKind}`;
  readonly severity: 'error' | 'warn' | 'info';
  readonly message: string;
  readonly file?: string;
  readonly remediation: string;
}

interface Report {
  readonly ok: boolean;
  readonly state: 'clean' | 'drifted' | 'unknown';
  readonly findings: readonly DriftFinding[];
}

export interface DriftReport extends Report {
  readonly changes: readonly DriftChange[];
}

export interface StatusReport extends Report {
  readonly adoption: 'adopted' | 'unmanaged' | 'invalid';
  readonly plugin: string | null;
  readonly version: string | null;
  readonly capabilities: InspectionCapabilities;
  readonly summary: Readonly<Record<ChangeKind, number>>;
}

interface Review {
  readonly adoption: StatusReport['adoption'];
  readonly report: DriftReport;
}

const remedies: Readonly<Record<FileOwner, string>> = {
  plugin: 'Preserve authored content and review the change with the plugin owner.',
  shared: 'Compare the local change with the baseline before merging shared configuration.',
  rulebook: 'Review the canonical Rulebook source and check the generated projections.',
  template: 'Review the site template change and preserve local customizations.',
  forge: 'Review the Forge-generated file against the recorded scaffold.',
};

function diagnostic({ id, severity, path, message, remediation }: InspectionFinding): DriftFinding {
  return { code: id, severity: severity === 'warning' ? 'warn' : severity, file: path, message, remediation };
}

function compare(inspection: InspectionResult, adopted: AdoptionState): DriftReport {
  const excluded = new Set(adopted.policy.excluded);
  const findings = inspection.findings.filter(({ path }) => !excluded.has(path)).map(diagnostic);
  const unreadable = new Set(inspection.findings
    .filter(({ id, path }) => !excluded.has(path) && (id === 'file.unsafe' || id === 'file.unreadable'))
    .map(({ path }) => path));
  const before = new Map(adopted.baseline.files.map((file) => [file.path, file]));
  const after = new Map(inspection.files.map((file) => [file.path, file]));
  const changes: DriftChange[] = [];
  for (const file of [...new Set([...before.keys(), ...after.keys()])].sort()) {
    if (excluded.has(file) || unreadable.has(file)) continue;
    const original = before.get(file);
    const current = after.get(file);
    if (original?.sha256 === current?.sha256) continue;
    const kind = !original ? 'added' : !current ? 'removed' : 'changed';
    const owner = adopted.policy.owners[file] ?? original?.owner ?? current?.owner ?? 'plugin';
    changes.push({ file, kind, owner, before: original?.sha256 ?? null, after: current?.sha256 ?? null });
    findings.push({
      code: `drift.${kind}`, file, severity: owner === 'plugin' ? 'info' : 'warn',
      message: `File ${kind} since adoption (${owner} ownership).`, remediation: remedies[owner],
    });
  }
  const ok = !findings.some(({ severity }) => severity === 'error');
  return { ok, state: unreadable.size ? 'unknown' : changes.length ? 'drifted' : 'clean', findings, changes };
}

function review(repoDir: string, inspection: InspectionResult): Review {
  const findings = inspection.findings.map(diagnostic);
  const unknown = (adoption: StatusReport['adoption']): Review => ({
    adoption, report: { ok: false, state: 'unknown', findings, changes: [] },
  });
  if (findings.some(({ code }) => code === 'repository.invalid')) return unknown('invalid');
  let adopted: AdoptionState | null;
  try {
    adopted = readAdoption(repoDir);
  } catch {
    findings.push({
      code: 'adoption.invalid', severity: 'error', message: 'Cannot read a complete, valid adoption snapshot.',
      remediation: 'Review the four .forge files and restore a valid snapshot from version control.',
    });
    return unknown('invalid');
  }
  if (!adopted) {
    findings.push({
      code: 'adoption.missing', severity: 'warn', message: 'No local adoption baseline is available.',
      remediation: 'Review the inspection findings and preview adoption before comparing files.',
    });
    return unknown('unmanaged');
  }
  if (inspection.plugin && adopted.manifest.plugin !== inspection.plugin) {
    findings.push({
      code: 'adoption.mismatch', severity: 'error', message: 'The recorded plugin and inspected plugin differ.',
      remediation: 'Confirm this snapshot belongs to the current repository.',
    });
    return unknown('invalid');
  }
  return { adoption: 'adopted', report: compare(inspection, adopted) };
}

export function diffPlugin(request: InspectionRequest): DriftReport {
  return review(request.repoDir, inspectPlugin(request)).report;
}

export function statusPlugin(request: InspectionRequest): StatusReport {
  const inspection = inspectPlugin(request);
  const { adoption, report } = review(request.repoDir, inspection);
  const { ok, state, findings, changes } = report;
  const summary = { added: 0, changed: 0, removed: 0 };
  for (const { kind } of changes) summary[kind]++;
  const { plugin, version, capabilities } = inspection;
  return { ok: adoption === 'unmanaged' ? inspection.ok : ok, state, findings, adoption, plugin, version, capabilities, summary };
}
