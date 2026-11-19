// T-05 (INV-02), build half: the VIP canary from the dev seed must not appear in any build
// artifact (client and server bundles, prerendered HTML, service worker, public files).
// The served-HTML half lives in apps/web/e2e/canary.spec.ts.
// Usage: node scripts/check-canary.mjs [dir ...]   (defaults to the web app build outputs)
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const CANARY = 'CANARY_VIP_7f3a';
const root = resolve(import.meta.dirname, '..');
const targets = process.argv.slice(2).length
  ? process.argv.slice(2)
  : ['apps/web/.next', 'apps/web/public'];

function* walk(dir) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    const stat = statSync(path);
    if (stat.isDirectory()) yield* walk(path);
    else yield path;
  }
}

let scanned = 0;
const leaks = [];
for (const target of targets) {
  const dir = resolve(root, target);
  if (!existsSync(dir)) {
    console.error(`check-canary: ${target} does not exist (run the build first)`);
    process.exit(2);
  }
  for (const file of walk(dir)) {
    scanned += 1;
    if (readFileSync(file).includes(CANARY)) leaks.push(file);
  }
}

if (scanned === 0) {
  console.error('check-canary: nothing scanned');
  process.exit(2);
}
if (leaks.length > 0) {
  console.error(`check-canary: VIP canary found in ${leaks.length} build file(s):`);
  for (const file of leaks) console.error(`  ${file}`);
  process.exit(1);
}
console.log(`check-canary: ${scanned} files scanned, no VIP canary`);
