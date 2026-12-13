// Keep the original ESM entry point for CLI, MCP and SPI consumers.
export { MANIFEST_PATHS, bumpVersion, computeNextVersion, isValidSemver, readVersionState } from './lifecycle/version.mts';
