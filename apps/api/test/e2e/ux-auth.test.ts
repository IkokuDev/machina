import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { startE2EEnv, type E2EEnv } from "./helpers/e2e-env.js";

/**
 * Sign-up / account-entry regression suite (UX correction §1–§2, §9).
 *
 * Locked BEFORE navigation and step state changed. Proves that:
 *  - first-time verification creates the account (user + org + role),
 *  - registration intent routes to the right organisation and role,
 *  - full name and email supplied at sign-up are persisted,
 *  - returning sign-in is idempotent (no duplicate org/role),
 *  - protected routes still reject anonymous callers.
 *
 * Self-contained: boots its own seeded database on its own port.
 */

let envObj: E2EEnv | null = null;
let envError: Error | null = null;

function app(): FastifyInstance {
  assert.ok(envObj, "e2e environment must be started");
  return envObj.app;
}

function expect(res: LightMyRequestResponse, status: number, ctx: string): any {
  assert.equal(res.statusCode, status, `${ctx}: expected ${status}, got ${res.statusCode} — ${res.body}`);
  return res.statusCode === 204 ? null : res.json();
}

// Unique, obviously-non-seed numbers so each run registers a fresh account.
let seq = 0;
function freshPhone(): string {
  seq += 1;
  return `+23490${String(Date.now()).slice(-6)}${String(seq).padStart(2, "0")}`;
}

/**
 * The OTP endpoints are rate-limited to 5/min per IP (a security control we keep).
 * These tests legitimately exercise many sign-ups, so each inject presents a
 * distinct client address and therefore its own bucket.
 */
let ipSeq = 0;
function clientIp(): string {
  ipSeq += 1;
  return `10.99.${Math.floor(ipSeq / 250)}.${ipSeq % 250}`;
}

async function signup(phone: string, body: Record<string, unknown> = {}): Promise<any> {
  const otp = expect(
    await app().inject({
      method: "POST",
      url: "/auth/request-otp",
      payload: { phone },
      remoteAddress: clientIp(),
    }),
    200,
    "request-otp",
  );
  assert.ok(otp.devCode, "OTP must be echoed in local/test environments");
  return expect(
    await app().inject({
      method: "POST",
      url: "/auth/verify-otp",
      payload: { phone, code: otp.devCode, ...body },
      remoteAddress: clientIp(),
    }),
    200,
    "verify-otp",
  );
}

before(async () => {
  try {
    envObj = await startE2EEnv();
  } catch (err) {
    envError = err as Error;
  }
});

after(async () => {
  await envObj?.stop();
});

test("first-time verification registers a contractor with an org and the CUSTOMER role", async () => {
  assert.ifError(envError);
  const phone = freshPhone();

  const res = await signup(phone, { fullName: "Ada Obi", email: `ada.${Date.now()}@example.com` });
  assert.ok(res.tokens?.accessToken, "registration must return a token");
  assert.equal(res.created, true, "first-time verification reports a new account");

  const user = await app().prisma.user.findUniqueOrThrow({
    where: { phoneE164: phone },
    include: { memberships: { include: { organisation: true } }, roleAssignments: true },
  });
  assert.equal(user.fullName, "Ada Obi", "full name supplied at sign-up must persist");
  assert.ok(user.email, "email supplied at sign-up must persist");
  assert.equal(user.memberships.length, 1, "exactly one organisation is created");
  assert.equal(user.memberships[0]!.organisation.type, "INDIVIDUAL");
  assert.ok(
    user.roleAssignments.some((r) => r.role === "CUSTOMER"),
    "a contractor is granted the CUSTOMER role",
  );

  const tracked = await app().prisma.analyticsEvent.findFirst({ where: { event: "sign_up_completed" } });
  assert.ok(tracked, "sign_up_completed must be recorded");
});

test("supplier intent creates a SUPPLIER organisation with the MACHINE_OWNER role", async () => {
  assert.ifError(envError);
  const phone = freshPhone();
  const res = await signup(phone, { fullName: "Owner Musa", companyName: "Musa Heavy Plant Ltd", intent: "SUPPLIER" });
  assert.ok(res.tokens?.accessToken);

  const user = await app().prisma.user.findUniqueOrThrow({
    where: { phoneE164: phone },
    include: { memberships: { include: { organisation: true } }, roleAssignments: true },
  });
  assert.equal(user.memberships[0]!.organisation.type, "SUPPLIER");
  assert.equal(user.memberships[0]!.organisation.name, "Musa Heavy Plant Ltd", "company name names the org");
  assert.ok(user.roleAssignments.some((r) => r.role === "MACHINE_OWNER"));
});

test("operator intent creates an INDIVIDUAL organisation with the OPERATOR role", async () => {
  assert.ifError(envError);
  const phone = freshPhone();
  const res = await signup(phone, { fullName: "Operator Bala", intent: "OPERATOR" });
  assert.ok(res.tokens?.accessToken);

  const user = await app().prisma.user.findUniqueOrThrow({
    where: { phoneE164: phone },
    include: { memberships: { include: { organisation: true } }, roleAssignments: true },
  });
  assert.equal(user.memberships[0]!.organisation.type, "INDIVIDUAL");
  assert.ok(user.roleAssignments.some((r) => r.role === "OPERATOR"));
});

test("returning sign-in does not create a second organisation or duplicate role", async () => {
  assert.ifError(envError);
  const phone = freshPhone();
  const first = await signup(phone, { fullName: "Repeat Customer", intent: "CUSTOMER" });
  assert.ok(first.tokens?.accessToken);
  assert.equal(first.created, true, "the first verify registers");

  // Second verify = sign-in, not registration.
  const second = await signup(phone, { fullName: "Ignored On Return" });
  assert.ok(second.tokens?.accessToken);
  assert.equal(second.created, false, "a returning verify is a sign-in, not a new account");

  const user = await app().prisma.user.findUniqueOrThrow({
    where: { phoneE164: phone },
    include: { memberships: true, roleAssignments: true },
  });
  assert.equal(user.memberships.length, 1, "no duplicate organisation on return");
  assert.equal(user.roleAssignments.length, 1, "no duplicate role on return");
  assert.equal(user.fullName, "Repeat Customer", "returning verify must not overwrite the name");
});

test("default intent (omitted) still registers as a contractor", async () => {
  assert.ifError(envError);
  const phone = freshPhone();
  const res = await signup(phone, { fullName: "No Intent" });
  assert.ok(res.tokens?.accessToken);

  const user = await app().prisma.user.findUniqueOrThrow({
    where: { phoneE164: phone },
    include: { roleAssignments: true },
  });
  assert.ok(user.roleAssignments.some((r) => r.role === "CUSTOMER"));
});

test("protected routes still reject anonymous callers", async () => {
  assert.ifError(envError);
  const res = await app().inject({ method: "GET", url: "/me" });
  assert.equal(res.statusCode, 401);
});
