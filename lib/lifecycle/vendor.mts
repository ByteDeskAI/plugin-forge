import fs from 'node:fs';
import path from 'node:path';

export interface VendorManifest {
  readonly output: readonly string[];
  readonly enabled?: boolean;
  readonly build?: string;
  readonly test?: string;
}

export interface VendorRequest {
  readonly repoDir: string;
  readonly checkOnly?: boolean;
}

export interface VendorFailure {
  readonly ok: false;
  readonly error: string;
  readonly missingOutputs?: readonly string[];
}

export type VendorInspection =
  | { readonly ok: true; readonly manifest: VendorManifest }
  | VendorFailure;

// Only the marketplace workflow copies files. This provider can verify inputs.
interface VendorReceipt {
  readonly vendoredCount: 0;
  readonly updatedFiles: readonly [];
}

export type VendorCheck = VendorReceipt & (
  | { readonly checkOnly: true; readonly ok: true }
  | (VendorFailure & { readonly checkOnly: boolean })
);

function isVendorPath(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 &&
    !value.includes('\0') && !value.includes('\\') && !path.win32.parse(value).root &&
    value.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
}

export function isVendorManifest(value: unknown): value is VendorManifest {
  return typeof value === 'object' && value !== null &&
    (!('enabled' in value) || typeof value.enabled === 'boolean') &&
    (!('build' in value) || typeof value.build === 'string') &&
    (!('test' in value) || typeof value.test === 'string') &&
    'output' in value && Array.isArray(value.output) && value.output.length > 0 &&
    value.output.every(isVendorPath);
}

function isLocalOutput(root: string, relativePath: string): boolean {
  try {
    const target = fs.realpathSync(path.join(root, relativePath));
    const local = path.relative(root, target);
    return local !== '' && local !== '..' && !local.startsWith('..' + path.sep) && !path.isAbsolute(local);
  } catch {
    return false;
  }
}

export function inspectVendorManifest(repoDir: string): VendorInspection {
  if (typeof repoDir !== 'string' || !repoDir.trim()) {
    return { ok: false, error: 'Missing repository directory' };
  }
  const vendorPath = path.resolve(repoDir, 'vendor.json');
  if (!fs.existsSync(vendorPath)) return { ok: false, error: 'Missing vendor.json' };
  let manifest: unknown;
  let root: string;
  try {
    root = fs.realpathSync(repoDir);
    manifest = JSON.parse(fs.readFileSync(vendorPath, 'utf8'));
  } catch {
    return { ok: false, error: 'Cannot read or parse vendor.json' };
  }
  if (!isVendorManifest(manifest)) return { ok: false, error: 'Invalid vendor.json fields or output paths' };
  if (manifest.enabled === false) return { ok: false, error: 'Vendoring disabled in vendor.json' };
  if (!manifest.output.includes('.claude-plugin')) {
    return { ok: false, error: 'vendor.json output must include ".claude-plugin"' };
  }
  if (manifest.output.some((rel) => rel === 'bin' || rel.startsWith('bin/'))) {
    return { ok: false, error: 'vendor.json output includes "bin/", which claude.ai refuses' };
  }
  const missingOutputs = manifest.output.filter((rel) => !isLocalOutput(root, rel));
  return missingOutputs.length
    ? { ok: false, missingOutputs, error: 'Missing or non-local vendor.json outputs: ' + missingOutputs.join(', ') }
    : { ok: true, manifest };
}

export function vendorPlugin(request: VendorRequest): VendorCheck {
  const receipt: VendorReceipt = { vendoredCount: 0, updatedFiles: [] };
  if (request?.checkOnly !== true) {
    return {
      ...receipt, checkOnly: false, ok: false,
      error: 'Forge only verifies vendor.json outputs with checkOnly: true. Use the marketplace workflow to vendor them.',
    };
  }
  const inspection = inspectVendorManifest(request.repoDir);
  return inspection.ok
    ? { ...receipt, checkOnly: true, ok: true }
    : { ...receipt, checkOnly: true, ...inspection };
}
