// T-21 (INV-09): the client bundle (what the browser downloads) contains no secret: no
// service_role key, no JWT, no Supabase secret key, no server-only variable name, and none of the
// secret VALUES present in this process's environment (CI exports throwaway ones before building).
// Usage: node scripts/check-client-secrets.mjs [dir ...]   (defaults to the client outputs)
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const targets = process.argv.slice(2).length
  ? process.argv.slice(2)
  : ['apps/web/.next/static', 'apps/web/public', 'apps/admin/.next/static', 'apps/admin/public'];

const SECRET_NAMES = [
  'SUPABASE_SERVICE_ROLE_KEY',
  'PHONE_HMAC_PEPPER',
  'JWT_SIGNING_SECRET',
  'JWT_PREVIOUS_SECRET',
  'WATERMARK_SECRET',
  'VAPID_PRIVATE_KEY',
  'PUSH_DISPATCH_SECRET',
  'OPS_HEALTH_SECRET',
  'WHATSAPP_ACCESS_TOKEN',
  'FAPSHI_API_KEY',
  'FAPSHI_WEBHOOK_SECRET',
  'RECONCILE_SECRET',
];
const PATTERNS = [
  { name: 'service_role', re: /service_role/ },
  { name: 'JWT', re: /eyJhbGciOi[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
  { name: 'Supabase secret key', re: /sb_secret_[A-Za-z0-9_-]{10,}/ },
  { name: 'Fapshi API key', re: /FAK_(TEST|LIVE)_[A-Za-z0-9]{8,}/ },
  ...SECRET_NAMES.map((n) => ({ name: n, re: new RegExp(`\\b${n}\\b`) })),
];
const values = SECRET_NAMES.map((n) => [n, process.env[n]]).filter(([, v]) => v && v.length >= 16);

function* walk(dir) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) yield* walk(path);
    else yield path;
  }
}

let scanned = 0;
const leaks = [];
for (const target of targets) {
  const dir = resolve(root, target);
  if (!existsSync(dir)) continue;
  for (const file of walk(dir)) {
    const text = readFileSync(file, 'latin1');
    scanned += 1;
    for (const { name, re } of PATTERNS) if (re.test(text)) leaks.push(`${name} in ${file}`);
    for (const [name, value] of values)
      if (text.includes(value)) leaks.push(`value of ${name} in ${file}`);
  }
}
if (scanned === 0) {
  console.error('T-21: nothing to scan, build first');
  process.exit(1);
}
if (leaks.length) {
  console.error(`T-21 FAILED:\n${leaks.join('\n')}`);
  process.exit(1);
}
console.log(`T-21 ok: ${scanned} client files, ${values.length} secret values checked`);
