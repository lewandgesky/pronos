// T-20 (INV-03), log half: no Cameroon mobile number in clear in the given log files (web server,
// Edge Functions, test runners). The database half is supabase/tests/15_no_plain_phone.test.sql
// and the stored-data scan run by CI after the e2e and load tests.
// Usage: node scripts/check-no-phone.mjs <file> [file ...]
import { existsSync, readFileSync } from 'node:fs';

// 6XXXXXXXX with an optional +237 / 237 / 00237 prefix, possibly spaced, not inside a longer token.
const PHONE = /(?<![\w-])(?:(?:\+|00)?237[\s.]?)?6(?:[\s.]?\d){8}(?![\w-])/g;
const files = process.argv.slice(2);
if (files.length === 0) {
  console.error('usage: check-no-phone.mjs <file> [file ...]');
  process.exit(2);
}
const leaks = [];
let lines = 0;
for (const file of files) {
  if (!existsSync(file)) {
    console.error(`T-20: missing log ${file}`);
    process.exit(1);
  }
  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      lines += 1;
      // Show where, never the number itself.
      if (PHONE.test(line)) leaks.push(`${file}:${String(i + 1)}`);
      PHONE.lastIndex = 0;
    });
}
if (leaks.length) {
  console.error(`T-20 FAILED, phone number in clear at:\n${leaks.slice(0, 50).join('\n')}`);
  process.exit(1);
}
console.log(`T-20 ok: ${String(lines)} log lines, no phone number`);
