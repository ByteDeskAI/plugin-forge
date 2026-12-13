#!/usr/bin/env node
import { existsSync, realpathSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { handleLifecycleRequest } from '../lib/lifecycle/spi.mts';

// Handle one-shot exec and pooled requests in order without awaiting end-of-file.
async function serve(): Promise<void> {
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line.trim()) continue;
    let request: unknown;
    try { request = JSON.parse(line); }
    catch { request = null; }
    process.stdout.write(JSON.stringify(handleLifecycleRequest(request)) + '\n');
  }
}

const main = import.meta.main ?? (process.argv[1] && existsSync(process.argv[1])
  && realpathSync(process.argv[1]) === realpathSync(new URL(import.meta.url)));
if (main) await serve();
