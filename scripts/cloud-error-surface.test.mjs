import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(new URL('../browser/nashty-cloud.mjs', import.meta.url), 'utf8');

test('cloud function errors surface response body message instead of generic non-2xx text', () => {
  assert.match(source, /error\.context\?\.clone\?\.\(\)\.json\?\.\(\)/);
  assert.match(source, /details\?\.error\?\.message/);
  assert.match(source, /cause\.status = error\.context\?\.status/);
});

test('cloud exposes staff role so Backoffice can avoid repeated manager prompts', () => {
  assert.match(source, /function staffRole\(\) \{ return staffToken\(\) \? \(sessionStorage\.getItem\(staffRoleKey\) \|\| localStorage\.getItem\(staffRoleKey\)\) : null; \}/);
  assert.match(source, /function staffToken\(\) \{[\s\S]*staffSessionExpired\(\)[\s\S]*sessionStorage\.getItem\(staffTokenKey\)/);
  assert.match(source, /sessionStorage\.setItem\(staffTokenKey, result\.staffSessionToken\)/);
  assert.doesNotMatch(source, /localStorage\.setItem\(staffTokenKey, result\.staffSessionToken\)/);
  assert.match(source, /clearStaffSession\(\)/);
  assert.match(source, /localStorage\.removeItem\(staffTokenKey\)/);
});

test('cloud staff sessions expire after idle time and clear stale tokens', () => {
  assert.match(source, /const STAFF_IDLE_MS = 60 \* 60 \* 1000/);
  assert.match(source, /staffLastActiveKey = 'nashty_staff_last_active_at'/);
  assert.match(source, /now - lastActiveAt > STAFF_IDLE_MS/);
  assert.match(source, /window\.addEventListener\(eventName, touchStaffSession/);
  assert.match(source, /if \(sessionRejected\(cause\)\) clearStaffSession\(\)/);
  assert.match(source, /cause\.status === 401 \|\| \(cause\.status === 403 && !KEEP_SESSION_CODES\.has\(cause\.code\)\)/);
});

test('launcher auth migrates legacy login before enforcing idle timeout', async () => {
  const authSource = await readFile(new URL('../shared/auth.js', import.meta.url), 'utf8');
  assert.match(authSource, /LAST_ACTIVE: 'nashty_auth_last_active_at'/);
  assert.match(authSource, /function migrateLegacyAuthTimestamp\(\)/);
  assert.match(authSource, /if \(hasStoredAuthParts\(\) && !readNumber\(NASHTY_AUTH\.STORAGE_KEYS\.LAST_ACTIVE\)\)/);
  assert.match(authSource, /function hasValidAuth\(\) \{[\s\S]*migrateLegacyAuthTimestamp\(\);[\s\S]*hasStoredAuthParts\(\) && !isIdleExpired\(\)/);
  assert.match(authSource, /function initIdleTracking\(\) \{[\s\S]*migrateLegacyAuthTimestamp\(\)/);
});
