import { lstatSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { checkDesign, type DesignReport } from './design.mts';
import { checkSitePackages } from './site-packages.mts';
import type { InspectionRequest } from './inspect.mts';
import type { PlanFinding } from './plan.mts';

export interface SiteReport extends DesignReport {
  readonly site: 'site' | '.';
  readonly findings: readonly PlanFinding[];
}

export function checkPluginSite({ repoDir }: InspectionRequest): SiteReport {
  const repo = resolve(repoDir);
  if (!lstatSync(repo).isDirectory()) throw new Error('Expected a physical repository root');
  const site = lstatSync(join(repo, 'site'), { throwIfNoEntry: false }) ? 'site' : '.';
  const dir = join(repo, site);
  if (!lstatSync(dir).isDirectory()) throw new Error('Expected a physical site directory');
  const report = checkDesign(dir);
  const findings: PlanFinding[] = report.findings.map(item =>
    site === 'site' && item.file ? { ...item, file: 'site/' + item.file } : item);
  findings.push(...checkSitePackages(dir));
  return { ...report, site, findings, ok: report.ok && !findings.some(item => item.severity === 'error') };
}
