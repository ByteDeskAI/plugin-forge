// Offline CI diagnostics only. Never invoke the inspected repository's hooks or scripts.
import { checkPluginSite } from './site.mts';
import { join } from 'node:path';
import { lstatSync } from 'node:fs';
import { readAdoption } from './adoption.mts';
import { statusPlugin, type StatusReport } from './drift.mts';
import { describeLegacyNames, legacyNameFinding, scanLegacyNames, MARKETPLACE } from './marketplace.mts';
import type { PlanFinding } from './plan.mts';
import { planMigration } from './upgrade.mts';

export type FailOn = 'error' | 'warn' | 'never';

export interface CheckRequest {
  readonly repoDir: string;
  readonly failOn?: FailOn;
}

export interface CheckReport extends Pick<StatusReport, 'plugin' | 'version' | 'adoption' | 'state' | 'capabilities'> {
  /** The outcome of the configured gate. Advisory mode retains errors in findings and counts. */
  readonly ok: boolean;
  readonly failOn: FailOn;
  readonly counts: Readonly<Record<PlanFinding['severity'], number>>;
  readonly findings: readonly PlanFinding[];
  readonly summary: string;
}

function migrationFindings(repoDir: string): PlanFinding[] {
  const result: PlanFinding[] = [];
  try {
    // Preserve the current inspection errors even if the preview could repair them.
    // Use only the proposal, so policy exclusions stay in force.
    const proposal = planMigration({ repoDir, intent: 'upgrade' });
    for (const finding of proposal.findings ?? []) {
      if (finding.code === legacyNameFinding) continue; // Reported for every repository by legacyNames.
      result.push({
        ...finding,
        remediation: finding.remediation ?? 'Preview the migration with forge_plan and review affected files.',
      });
    }
    for (const message of proposal.conflicts ?? []) {
      result.push({
        code: 'upgrade.conflict', severity: 'error', message,
        remediation: 'Review local changes and ownership before planning the upgrade again.',
      });
    }
    for (const edit of proposal.edits) {
      if (edit.file.startsWith('.forge/') || edit.before === edit.after) continue;
      result.push({
        code: 'upgrade.available', severity: 'warn', file: edit.file,
        message: 'A migration can update this file.',
        remediation: 'Review the proposed change with forge_plan before applying it.',
      });
    }
  } catch {
    result.push({
      code: 'upgrade.unavailable', severity: 'error',
      message: 'Could not preview migrations for this checkout.',
      remediation: 'Check file access and adoption metadata, then retry on a stable checkout.',
    });
  }
  return result;
}

/** Report each scanned file that still installs from a legacy marketplace name. Honors adoption exclusions. */
function legacyNames(repoDir: string, adopted: boolean): PlanFinding[] {
  const excluded = adopted ? readAdoption(repoDir)?.policy.excluded ?? [] : [];
  return scanLegacyNames(repoDir).filter(match => !excluded.includes(match.file)).map(match => ({
    code: legacyNameFinding, severity: 'warn', file: match.file,
    message: `Found ${describeLegacyNames(match)}. The marketplace name is ${MARKETPLACE.name}.`,
    remediation: `${adopted ? 'Preview' : 'Adopt the plugin, then preview'} forge_repair with finding ${legacyNameFinding} and apply the reviewed plan.`,
  }));
}

// Numeric references keep Markdown, HTML, mentions and table delimiters inert in GitHub summaries.
function cell(text: string): string {
  const value = text.replace(/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g, ' ');
  const bounded = value.length > 500 ? value.slice(0, 499) + '…' : value;
  return bounded.replace(/[^a-zA-Z0-9 .,/()-]/gu, char => `&#${char.codePointAt(0)};`);
}

function markdown(report: Omit<CheckReport, 'summary'>): string {
  const { adoption, counts, failOn, findings, ok, plugin, state, version } = report;
  const gate = failOn === 'never' ? 'Advisory' : ok ? 'Passed' : 'Failed';
  const lines = [
    '## Plugin Forge lifecycle check',
    '',
    `**${gate}** · ${cell(plugin ?? 'Unknown plugin')} ${cell(version ?? '')}`.trimEnd(),
    '',
    `Adoption **${adoption}** · Drift **${state}** · Fail on **${failOn}**`,
    '',
    `${counts.error} errors · ${counts.warn} warnings · ${counts.info} informational findings`,
  ];
  if (findings.length) {
    lines.push('', '| Severity | Code | File | Finding | Suggested action |', '| --- | --- | --- | --- | --- |');
    for (const item of findings) {
      const cells = [item.severity, item.code, item.file ?? '—', item.message, item.remediation ?? '—'];
      lines.push(`| ${cells.map(cell).join(' | ')} |`);
    }
  }
  return lines.join('\n') + '\n';
}

const priority = { error: 0, warn: 1, info: 2 } as const;

export function checkPlugin({ repoDir, failOn = 'error' }: CheckRequest): CheckReport {
  if (failOn !== 'error' && failOn !== 'warn' && failOn !== 'never') throw new TypeError('Unknown lifecycle check threshold.');
  const status = statusPlugin({ repoDir });
  const { plugin, version, adoption, state, capabilities } = status;
  const findings: PlanFinding[] = [...status.findings];
  if (adoption === 'adopted') findings.push(...migrationFindings(repoDir));
  findings.push(...legacyNames(repoDir, adoption === 'adopted'));
  if (capabilities.site && lstatSync(join(repoDir, 'site'), { throwIfNoEntry: false })?.isDirectory()) {
    findings.push(...checkPluginSite({ repoDir }).findings);
  }
  findings.sort((a, b) => priority[a.severity] - priority[b.severity]);
  const counts = { error: 0, warn: 0, info: 0 };
  for (const finding of findings) counts[finding.severity]++;
  const ok = failOn === 'never' || (counts.error === 0 && (failOn !== 'warn' || counts.warn === 0));
  const report = { ok, failOn, plugin, version, adoption, state, capabilities, counts, findings };
  return { ...report, summary: markdown(report) };
}
