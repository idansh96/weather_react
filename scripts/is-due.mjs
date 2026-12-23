#!/usr/bin/env node
// Prints run=true|false for the scan workflow. Pushes and manual runs always go through;
// hourly scheduled attempts only when the last scan is old enough.
import { readFileSync } from 'node:fs';

export const MIN_HOURS = 3.5;
export function isDue(event, generatedAt, now = Date.now()) {
  if (event !== 'schedule') return true;
  const last = Date.parse(generatedAt);
  return !Number.isFinite(last) || now - last >= MIN_HOURS * 3600e3;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let generatedAt;
  try { ({ generatedAt } = JSON.parse(readFileSync(new URL('../public/data/latest.json', import.meta.url), 'utf8'))); } catch { /* no data yet: scan */ }
  console.log(`run=${isDue(process.env.EVENT, generatedAt)}`);
}
