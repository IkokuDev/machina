import test from "node:test";
import assert from "node:assert/strict";
import {
  PERMISSIONS,
  ROLE_PERMISSIONS,
  permissionsForRoles,
  roleHasPermission,
  isPlatformRole,
} from "@abuja/shared";

test("every role's permissions are drawn from the known permission set", () => {
  const known = new Set<string>(PERMISSIONS);
  for (const [role, perms] of Object.entries(ROLE_PERMISSIONS)) {
    for (const p of perms) {
      assert.ok(known.has(p), `role ${role} references unknown permission ${p}`);
    }
  }
});

test("SUPER_ADMIN has every permission", () => {
  const all = permissionsForRoles(["SUPER_ADMIN"]);
  for (const p of PERMISSIONS) assert.ok(all.has(p), `missing ${p}`);
});

test("CUSTOMER can onboard supply and quote but cannot configure the platform", () => {
  assert.equal(roleHasPermission("CUSTOMER", "onboarding:self"), true);
  assert.equal(roleHasPermission("CUSTOMER", "quote:create"), true);
  assert.equal(roleHasPermission("CUSTOMER", "config:manage"), false);
  assert.equal(roleHasPermission("CUSTOMER", "payout:release"), false);
});

test("only platform staff are treated as cross-tenant", () => {
  assert.equal(isPlatformRole("OPERATIONS_AGENT"), true);
  assert.equal(isPlatformRole("FINANCE_ADMIN"), true);
  assert.equal(isPlatformRole("MACHINE_OWNER"), false);
});
