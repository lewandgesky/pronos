// Bootstrap of the FIRST super admin (M2). Never exposed as a route: run by hand on a trusted
// machine, as documented in docs/runbooks/create-super-admin.md.
//
// Usage (PowerShell), from apps/admin:
//   $env:SUPABASE_URL = "..."; $env:SUPABASE_SERVICE_ROLE_KEY = "..."
//   $env:ADMIN_BOOTSTRAP_PASSWORD = "<16+ characters>"
//   node scripts/create-super-admin.mjs admin@example.com
//   Remove-Item Env:ADMIN_BOOTSTRAP_PASSWORD, Env:SUPABASE_SERVICE_ROLE_KEY
//
// It refuses to run if a super admin already exists: later admins are managed from the admin.
import { createClient } from '@supabase/supabase-js';

const email = process.argv[2];
const {
  SUPABASE_URL: url,
  SUPABASE_SERVICE_ROLE_KEY: key,
  ADMIN_BOOTSTRAP_PASSWORD: password,
} = process.env;
const SYSTEM_ACTOR = '00000000-0000-0000-0000-000000000000';

function fail(message) {
  console.error(`create-super-admin: ${message}`);
  process.exit(1);
}

if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
  fail('give the admin email as the first argument');
if (!url || !key) fail('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set');
if (!password || password.length < 16)
  fail('ADMIN_BOOTSTRAP_PASSWORD must be set (16 characters minimum)');

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const existing = await db.from('admin_users').select('user_id').eq('role', 'super_admin').limit(1);
if (existing.error) fail(`cannot read admin_users (${existing.error.code})`);
if (existing.data.length > 0)
  fail('a super admin already exists; manage admins from the admin app');

const created = await db.auth.admin.createUser({ email, password, email_confirm: true });
if (created.error) fail(`cannot create the auth user (${created.error.message})`);
const userId = created.data.user.id;

const role = await db.from('admin_users').insert({ user_id: userId, role: 'super_admin' });
if (role.error) {
  await db.auth.admin.deleteUser(userId);
  fail(`cannot grant the role (${role.error.code}); the auth user was removed`);
}

// INV-07: the bootstrap itself is audited. The email is not stored, only the user id.
const audit = await db.from('admin_audit_log').insert({
  admin_id: SYSTEM_ACTOR,
  action: 'admin_user.bootstrap_super_admin',
  entity: 'admin_user',
  entity_id: userId,
  after_data: { role: 'super_admin' },
});
if (audit.error)
  console.error(`create-super-admin: warning, audit row not written (${audit.error.code})`);

console.log(`create-super-admin: super admin created (user id ${userId}).`);
console.log(
  'Next: sign in to the admin, enrol TOTP when asked, then clear the environment variables.',
);
