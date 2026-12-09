import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { startE2EEnv, type E2EEnv } from "./helpers/e2e-env.js";

/**
 * Customer-organisation workspaces & multi-user accounts — end-to-end suite
 * (brief §19, §20).
 *
 * Proves, on the real application and the real migrations:
 *  * the organisation surface is authenticated;
 *  * an owner sees their organisation, workspace and members, and no raw
 *    invitation token is ever exposed;
 *  * workspace resources are scoped to the active organisation;
 *  * cross-organisation access is refused (IDOR);
 *  * read-only and finance roles cannot manage members, and finance can view
 *    money but not move it;
 *  * the full invitation lifecycle (invite → sign up → accept once → reuse,
 *    duplicate, wrong-user and revocation all refused);
 *  * a multi-organisation user switches and cannot reach the inactive one;
 *  * platform staff and existing individual/provider flows still work.
 *
 * Fixtures come from the seed: `org_contractor_demo` (owner `+2348000000002`,
 * finance reviewer `+2348000000021`, read-only stakeholder `+2348000000022`),
 * `org_supplier_demo` and the mining fixtures (`mining_project_demo`,
 * `mine_site_demo`, `quote_org_demo_01`).
 */

const OWNER_PHONE = "+2348000000002";
const ADMIN_PHONE = "+2348000000001";
const ORG_FINANCE_PHONE = "+2348000000021";
const ORG_STAKEHOLDER_PHONE = "+2348000000022";
const SUPPLIER_PHONE = "+2348000000003";

const CONTRACTOR_ORG = "org_contractor_demo";
const SUPPLIER_ORG = "org_supplier_demo";
const MINING_PROJECT = "mining_project_demo";
const MINE_SITE = "mine_site_demo";
const ORG_QUOTE = "quote_org_demo_01";

let envObj: E2EEnv | null = null;
let envError: Error | null = null;

let ownerToken = "";
let adminToken = "";
let financeToken = "";
let stakeholderToken = "";
let supplierToken = "";
let invitedPmToken = "";

let ownerMemberId = "";

function app(): FastifyInstance {
  assert.ok(envObj, "e2e environment must be started");
  return envObj.app;
}

function auth(token: string) {
  return { authorization: `Bearer ${token}` };
}

function expect(res: LightMyRequestResponse, status: number, ctx: string): any {
  assert.equal(res.statusCode, status, `${ctx}: expected ${status}, got ${res.statusCode} — ${res.body}`);
  return res.statusCode === 204 ? null : res.json();
}

// The OTP endpoints are rate-limited per IP; present a distinct client per call.
let ipSeq = 0;
function clientIp(): string {
  ipSeq += 1;
  return `10.77.${Math.floor(ipSeq / 250)}.${ipSeq % 250}`;
}

// Distinct, obviously-non-seed numbers so every run registers fresh accounts.
let phoneSeq = 0;
function freshPhone(): string {
  phoneSeq += 1;
  return `+23494${String(Date.now()).slice(-6)}${String(phoneSeq).padStart(2, "0")}`;
}

/** Sign in an existing (seeded) account by phone. */
async function login(phone: string): Promise<string> {
  const otp = expect(
    await app().inject({ method: "POST", url: "/auth/request-otp", payload: { phone }, remoteAddress: clientIp() }),
    200,
    `request-otp ${phone}`,
  );
  assert.ok(otp.devCode, "OTP must be echoed in local/test environments");
  const verify = expect(
    await app().inject({
      method: "POST",
      url: "/auth/verify-otp",
      payload: { phone, code: otp.devCode },
      remoteAddress: clientIp(),
    }),
    200,
    `verify-otp ${phone}`,
  );
  assert.ok(verify.tokens?.accessToken, "login must return a token");
  return verify.tokens.accessToken as string;
}

/** Register a brand-new individual account carrying a known email. */
async function signupWithEmail(email: string, fullName: string): Promise<string> {
  const phone = freshPhone();
  const otp = expect(
    await app().inject({ method: "POST", url: "/auth/request-otp", payload: { phone }, remoteAddress: clientIp() }),
    200,
    "request-otp",
  );
  const res = expect(
    await app().inject({
      method: "POST",
      url: "/auth/verify-otp",
      payload: { phone, code: otp.devCode, fullName, email, intent: "CUSTOMER" },
      remoteAddress: clientIp(),
    }),
    200,
    "verify-otp signup",
  );
  assert.ok(res.tokens?.accessToken, "sign-up must return an access token");
  return res.tokens.accessToken as string;
}

before(async () => {
  try {
    envObj = await startE2EEnv();
  } catch (err) {
    envError = err as Error;
  }
});

after(async () => {
  if (envObj) await envObj.stop();
});

test("the organisation surface requires authentication", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  for (const url of [
    "/v1/organisations",
    "/v1/me/organisations",
    "/v1/me/active-organisation",
    `/v1/organisations/${CONTRACTOR_ORG}/members`,
    `/v1/organisations/${CONTRACTOR_ORG}/overview`,
  ]) {
    const res = await app().inject({ method: "GET", url });
    assert.equal(res.statusCode, 401, `${url} must require authentication`);
  }

  ownerToken = await login(OWNER_PHONE);
  adminToken = await login(ADMIN_PHONE);
  financeToken = await login(ORG_FINANCE_PHONE);
  stakeholderToken = await login(ORG_STAKEHOLDER_PHONE);
  supplierToken = await login(SUPPLIER_PHONE);
});

test("an owner sees their organisation, workspace and members; no raw invitation token is ever exposed", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const mine = expect(
    await app().inject({ method: "GET", url: "/v1/me/organisations", headers: auth(ownerToken) }),
    200,
    "my organisations",
  ) as any[];
  assert.ok(Array.isArray(mine));
  const contractor = mine.find((o) => o.id === CONTRACTOR_ORG);
  assert.ok(contractor, "the owner must belong to the seeded contractor organisation");
  assert.equal(contractor.role, "ORGANISATION_OWNER");
  assert.equal(contractor.isActive, true);
  assert.equal(contractor.membershipStatus, "ACTIVE");

  const active = expect(
    await app().inject({ method: "GET", url: "/v1/me/active-organisation", headers: auth(ownerToken) }),
    200,
    "active organisation",
  );
  assert.equal(active.organisation.id, CONTRACTOR_ORG);
  assert.ok(active.permissions.includes("member:manage"), "owner holds member:manage");
  assert.ok(active.permissions.includes("finance:view"), "owner holds finance:view");

  const overview = expect(
    await app().inject({ method: "GET", url: `/v1/organisations/${CONTRACTOR_ORG}/overview`, headers: auth(ownerToken) }),
    200,
    "overview",
  );
  assert.equal(overview.organisation.id, CONTRACTOR_ORG);
  assert.equal(overview.role, "ORGANISATION_OWNER");
  assert.ok(overview.counts.projects >= 1, "the seeded mining project is counted");
  assert.ok(overview.counts.members >= 3, "owner, finance reviewer and stakeholder are counted");
  assert.equal(overview.finance.visible, true, "the owner may see finance");

  const members = expect(
    await app().inject({ method: "GET", url: `/v1/organisations/${CONTRACTOR_ORG}/members`, headers: auth(ownerToken) }),
    200,
    "members",
  );
  assert.ok(Array.isArray(members.items));
  assert.ok(members.items.length >= 3);
  for (const m of members.items) {
    assert.equal(typeof m.id, "string");
    assert.ok(!("token" in m) && !("tokenHash" in m), "member rows must never carry a token");
    if (m.phone) assert.ok(String(m.phone).startsWith("***"), "phones are masked unless the caller may reveal PII");
  }
  const ownerRow = members.items.find((m: any) => m.role === "ORGANISATION_OWNER");
  assert.ok(ownerRow, "the owner membership must be listed");
  ownerMemberId = ownerRow.id;

  const invitations = expect(
    await app().inject({ method: "GET", url: `/v1/organisations/${CONTRACTOR_ORG}/invitations`, headers: auth(ownerToken) }),
    200,
    "invitations",
  );
  assert.ok(Array.isArray(invitations.items));
  for (const inv of invitations.items) {
    assert.ok(!("token" in inv) && !("tokenHash" in inv), "invitations must never expose a raw token");
  }
});

test("workspace resources are scoped to the active organisation and include seeded fixtures", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const get = (path: string) => app().inject({ method: "GET", url: path, headers: auth(ownerToken) });

  const projects = expect(await get(`/v1/organisations/${CONTRACTOR_ORG}/projects`), 200, "projects");
  assert.ok(projects.items.some((p: any) => p.id === MINING_PROJECT), "the owned mining project is listed");

  const sites = expect(await get(`/v1/organisations/${CONTRACTOR_ORG}/sites`), 200, "sites");
  assert.ok(sites.items.some((s: any) => s.id === MINE_SITE), "the mine site is listed");

  const quotes = expect(await get(`/v1/organisations/${CONTRACTOR_ORG}/quotes`), 200, "quotes");
  assert.ok(quotes.items.some((q: any) => q.id === ORG_QUOTE), "the quote awaiting approval is listed");

  const bookings = expect(await get(`/v1/organisations/${CONTRACTOR_ORG}/bookings`), 200, "bookings");
  assert.ok(Array.isArray(bookings.items));

  const changeOrders = expect(await get(`/v1/organisations/${CONTRACTOR_ORG}/change-orders`), 200, "change orders");
  assert.ok(Array.isArray(changeOrders.items));

  const audits = expect(await get(`/v1/organisations/${CONTRACTOR_ORG}/audit-events`), 200, "audit events");
  assert.ok(Array.isArray(audits.items), "the owner (audit:read) may read organisation audit events");
});

test("cross-organisation access is refused (IDOR): one organisation cannot read another", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  for (const path of [
    `/v1/organisations/${SUPPLIER_ORG}`,
    `/v1/organisations/${SUPPLIER_ORG}/overview`,
    `/v1/organisations/${SUPPLIER_ORG}/members`,
    `/v1/organisations/${SUPPLIER_ORG}/projects`,
    `/v1/organisations/${SUPPLIER_ORG}/quotes`,
    `/v1/organisations/${SUPPLIER_ORG}/audit-events`,
  ]) {
    const res = await app().inject({ method: "GET", url: path, headers: auth(ownerToken) });
    assert.equal(res.statusCode, 403, `${path} must refuse a member of a different organisation`);
  }
});

test("an organisation role never satisfies a platform administrative route", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  // The owner holds `audit:read` *through an organisation role*. It must not
  // open the platform-wide audit trail or any other platform-admin surface.
  for (const url of ["/v1/admin/audit-events", "/v1/admin/approvals", "/v1/admin/ledger/accounts"]) {
    const res = await app().inject({ method: "GET", url, headers: auth(ownerToken) });
    assert.equal(res.statusCode, 403, `${url} must refuse an organisation owner`);
  }

  // Platform staff still read the same surface.
  assert.equal(
    (await app().inject({ method: "GET", url: "/v1/admin/audit-events", headers: auth(adminToken) })).statusCode,
    200,
    "platform staff retain the platform audit trail",
  );
});

test("role separation: read-only and finance roles read the organisation but cannot manage it", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  // Read-only stakeholder: sees the workspace and the member directory (a base
  // member capability) but can neither see finance nor touch members.
  const stOverview = expect(
    await app().inject({ method: "GET", url: `/v1/organisations/${CONTRACTOR_ORG}/overview`, headers: auth(stakeholderToken) }),
    200,
    "stakeholder overview",
  );
  assert.equal(stOverview.finance.visible, false, "a read-only stakeholder must not see finance");
  assert.ok(stOverview.counts.members >= 1, "directory read is a base member capability");
  assert.equal(
    (await app().inject({ method: "GET", url: `/v1/organisations/${CONTRACTOR_ORG}/members`, headers: auth(stakeholderToken) })).statusCode,
    200,
    "a member can read the organisation directory",
  );
  assert.equal(
    (
      await app().inject({
        method: "POST",
        url: `/v1/organisations/${CONTRACTOR_ORG}/invitations`,
        headers: auth(stakeholderToken),
        payload: { email: "nobody@example.test", role: "READ_ONLY_STAKEHOLDER" },
      })
    ).statusCode,
    403,
    "stakeholder cannot invite members",
  );
  assert.equal(
    (
      await app().inject({
        method: "POST",
        url: `/v1/organisations/${CONTRACTOR_ORG}/members/${ownerMemberId}/role`,
        headers: auth(stakeholderToken),
        payload: { role: "PROJECT_MANAGER" },
      })
    ).statusCode,
    403,
    "stakeholder cannot change a member's role",
  );

  // Finance reviewer: sees finance, still cannot manage members.
  const finOverview = expect(
    await app().inject({ method: "GET", url: `/v1/organisations/${CONTRACTOR_ORG}/overview`, headers: auth(financeToken) }),
    200,
    "finance overview",
  );
  assert.equal(finOverview.finance.visible, true, "the finance reviewer may see finance");
  assert.equal(
    (await app().inject({ method: "GET", url: `/v1/organisations/${CONTRACTOR_ORG}/members`, headers: auth(financeToken) })).statusCode,
    200,
    "the finance reviewer can read the directory",
  );
  assert.equal(
    (
      await app().inject({
        method: "POST",
        url: `/v1/organisations/${CONTRACTOR_ORG}/members/${ownerMemberId}/remove`,
        headers: auth(financeToken),
        payload: {},
      })
    ).statusCode,
    403,
    "the finance reviewer cannot remove a member",
  );
});

test("a user can create an organisation and becomes its owner", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const founderToken = await signupWithEmail("founder.e2e@example.test", "Founder E2E");
  const created = expect(
    await app().inject({
      method: "POST",
      url: "/v1/organisations",
      headers: auth(founderToken),
      payload: { name: "Founder E2E Contractors", type: "CONTRACTOR", region: "FCT" },
    }),
    201,
    "create organisation",
  );
  assert.equal(created.type, "CONTRACTOR");
  assert.equal(created.status, "ACTIVE");
  assert.equal(created.verificationStatus, "UNVERIFIED");

  const after = expect(
    await app().inject({ method: "GET", url: "/v1/me/organisations", headers: auth(founderToken) }),
    200,
    "founder organisations",
  ) as any[];
  const owned = after.find((o) => o.id === created.id);
  assert.ok(owned, "the created organisation appears in the founder's organisations");
  assert.equal(owned.role, "ORGANISATION_OWNER", "the creator is the organisation owner");
});

test("invitation lifecycle: invite → sign up → accept once → reuse and duplicate membership refused", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const PM_EMAIL = "invited.pm@example.test";
  const inv = expect(
    await app().inject({
      method: "POST",
      url: `/v1/organisations/${CONTRACTOR_ORG}/invitations`,
      headers: auth(ownerToken),
      payload: { email: PM_EMAIL, role: "PROJECT_MANAGER" },
    }),
    201,
    "invite",
  );
  assert.ok(typeof inv.token === "string" && inv.token.length > 0, "create returns the raw token exactly once");
  assert.ok(!("tokenHash" in inv.invitation), "the invitation object never carries the token hash");
  assert.equal(inv.invitation.status, "PENDING");
  assert.equal(inv.invitation.role, "PROJECT_MANAGER");
  assert.equal(inv.invitation.email, PM_EMAIL);

  // The invitee registers with the invited email, then accepts.
  invitedPmToken = await signupWithEmail(PM_EMAIL, "Invited Project Manager");
  const accepted = expect(
    await app().inject({ method: "POST", url: `/v1/invitations/${inv.token}/accept`, headers: auth(invitedPmToken) }),
    200,
    "accept invitation",
  );
  assert.equal(accepted.organisationId, CONTRACTOR_ORG);
  assert.equal(accepted.role, "PROJECT_MANAGER");
  assert.equal(accepted.membershipStatus, "ACTIVE");

  // Single-use: the same token cannot be accepted again.
  assert.equal(
    (await app().inject({ method: "POST", url: `/v1/invitations/${inv.token}/accept`, headers: auth(invitedPmToken) })).statusCode,
    403,
    "an accepted invitation cannot be reused",
  );

  // Duplicate membership: the now-active member cannot be invited again.
  assert.equal(
    (
      await app().inject({
        method: "POST",
        url: `/v1/organisations/${CONTRACTOR_ORG}/invitations`,
        headers: auth(ownerToken),
        payload: { email: PM_EMAIL, role: "SITE_MANAGER" },
      })
    ).statusCode,
    409,
    "an active member cannot be invited to create a duplicate membership",
  );
});

test("an invitation cannot be accepted by the wrong user, nor after revocation", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  // Wrong user: invitation named for one email, accepted by a different account.
  const inv = expect(
    await app().inject({
      method: "POST",
      url: `/v1/organisations/${CONTRACTOR_ORG}/invitations`,
      headers: auth(ownerToken),
      payload: { email: "intended@example.test", role: "READ_ONLY_STAKEHOLDER" },
    }),
    201,
    "invite (wrong user)",
  );
  const otherToken = await signupWithEmail("someone.else@example.test", "Someone Else");
  assert.equal(
    (await app().inject({ method: "POST", url: `/v1/invitations/${inv.token}/accept`, headers: auth(otherToken) })).statusCode,
    403,
    "a forwarded invitation cannot be accepted by a different user",
  );

  // Revocation: the token is destroyed, so it can no longer be accepted.
  const inv2 = expect(
    await app().inject({
      method: "POST",
      url: `/v1/organisations/${CONTRACTOR_ORG}/invitations`,
      headers: auth(ownerToken),
      payload: { email: "revoked@example.test", role: "READ_ONLY_STAKEHOLDER" },
    }),
    201,
    "invite (revoke)",
  );
  const revoked = expect(
    await app().inject({
      method: "POST",
      url: `/v1/organisations/${CONTRACTOR_ORG}/invitations/${inv2.invitation.id}/revoke`,
      headers: auth(ownerToken),
      payload: { reason: "e2e revoke" },
    }),
    200,
    "revoke",
  );
  assert.equal(revoked.status, "REVOKED");
  const revokedUserToken = await signupWithEmail("revoked@example.test", "Revoked E2E");
  assert.equal(
    (await app().inject({ method: "POST", url: `/v1/invitations/${inv2.token}/accept`, headers: auth(revokedUserToken) })).statusCode,
    404,
    "a revoked invitation's token no longer resolves",
  );
});

test("a multi-organisation user switches active organisations and cannot reach the inactive one", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const mine = expect(
    await app().inject({ method: "GET", url: "/v1/me/organisations", headers: auth(invitedPmToken) }),
    200,
    "invited PM organisations",
  ) as any[];
  assert.ok(mine.length >= 2, "the invited PM belongs to their own organisation and the contractor organisation");
  const own = mine.find((o) => o.id !== CONTRACTOR_ORG);
  assert.ok(own, "the invited PM's own organisation is present");

  const active0 = expect(
    await app().inject({ method: "GET", url: "/v1/me/active-organisation", headers: auth(invitedPmToken) }),
    200,
    "active before switch",
  );
  assert.equal(active0.organisation.id, CONTRACTOR_ORG);

  expect(
    await app().inject({ method: "POST", url: `/v1/me/organisations/${own.id}/switch`, headers: auth(invitedPmToken) }),
    200,
    "switch to own organisation",
  );
  const active1 = expect(
    await app().inject({ method: "GET", url: "/v1/me/active-organisation", headers: auth(invitedPmToken) }),
    200,
    "active after switch",
  );
  assert.equal(active1.organisation.id, own.id);

  // A browser-supplied organisation id cannot widen access to the inactive one.
  assert.equal(
    (await app().inject({ method: "GET", url: `/v1/organisations/${CONTRACTOR_ORG}/projects`, headers: auth(invitedPmToken) })).statusCode,
    403,
    "the inactive organisation's records are refused after a switch",
  );

  // Switch back and the organisation's records are reachable again.
  expect(
    await app().inject({ method: "POST", url: `/v1/me/organisations/${CONTRACTOR_ORG}/switch`, headers: auth(invitedPmToken) }),
    200,
    "switch back",
  );
  const projects = expect(
    await app().inject({ method: "GET", url: `/v1/organisations/${CONTRACTOR_ORG}/projects`, headers: auth(invitedPmToken) }),
    200,
    "projects after switching back",
  );
  assert.ok(projects.items.some((p: any) => p.id === MINING_PROJECT));
});

test("an owner cannot change their own role or remove themselves", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);
  assert.ok(ownerMemberId, "the owner membership id must have been captured");

  assert.equal(
    (
      await app().inject({
        method: "POST",
        url: `/v1/organisations/${CONTRACTOR_ORG}/members/${ownerMemberId}/role`,
        headers: auth(ownerToken),
        payload: { role: "PROJECT_MANAGER" },
      })
    ).statusCode,
    403,
    "an owner cannot change their own role",
  );
  assert.equal(
    (
      await app().inject({
        method: "POST",
        url: `/v1/organisations/${CONTRACTOR_ORG}/members/${ownerMemberId}/remove`,
        headers: auth(ownerToken),
        payload: {},
      })
    ).statusCode,
    403,
    "an owner cannot remove their own membership",
  );
});

test("platform staff retain cross-organisation access", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  expect(
    await app().inject({ method: "GET", url: `/v1/organisations/${SUPPLIER_ORG}/overview`, headers: auth(adminToken) }),
    200,
    "platform staff overview",
  );
  expect(
    await app().inject({ method: "GET", url: `/v1/organisations/${SUPPLIER_ORG}/members`, headers: auth(adminToken) }),
    200,
    "platform staff members",
  );
});

test("individual and provider flows remain intact (no organisation membership required)", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const supplierActive = expect(
    await app().inject({ method: "GET", url: "/v1/me/active-organisation", headers: auth(supplierToken) }),
    200,
    "supplier active organisation",
  );
  assert.equal(supplierActive.organisation.id, SUPPLIER_ORG, "the provider keeps their own organisation");
  assert.equal(
    supplierActive.permissions.includes("member:manage"),
    false,
    "a provider is not an org manager",
  );

  // The provider still holds their self-service role and capability.
  const supplierMe = expect(
    await app().inject({ method: "GET", url: "/me", headers: auth(supplierToken) }),
    200,
    "supplier /me",
  );
  assert.ok((supplierMe.roles as string[]).includes("MACHINE_OWNER"));
  assert.ok((supplierMe.permissions as string[]).includes("machine:read"));

  // A provider cannot reach an unrelated customer organisation's workspace.
  assert.equal(
    (await app().inject({ method: "GET", url: `/v1/organisations/${CONTRACTOR_ORG}/overview`, headers: auth(supplierToken) })).statusCode,
    403,
    "a provider cannot read an unrelated customer organisation",
  );
});
