import type { FastifyInstance } from "fastify";
import {
  unauthorized,
  newOtp,
  permissionsForRoles,
  type OrganisationType,
  type Permission,
  type Role,
} from "@abuja/shared";
import { env, isProduction, isStaging } from "../../env.js";
import { hashSecret, newOpaqueToken, normalisePhone, sha256Hex, verifySecret } from "../../lib/crypto.js";
import { dispatchNotification, renderTemplate } from "../../lib/notifications.js";
import type { SignupIntent, VerifyOtpInput } from "./schemas.js";

const REFRESH_TTL_DAYS = 30;
const MAX_OTP_ATTEMPTS = 5;

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
}

function tokensFor(app: FastifyInstance, userId: string, sessionId: string, refreshToken: string): AuthTokens {
  const accessToken = app.jwt.sign({ sub: userId, sid: sessionId });
  return { accessToken, refreshToken, expiresIn: env.JWT_EXPIRES_IN };
}

export async function requestOtp(app: FastifyInstance, phoneRaw: string) {
  const phone = normalisePhone(phoneRaw);

  // Invalidate any outstanding codes for this phone so only the newest works.
  await app.prisma.otpChallenge.updateMany({
    where: { phoneE164: phone, purpose: "LOGIN", consumedAt: null },
    data: { consumedAt: new Date() },
  });

  const code = newOtp(env.OTP_LENGTH);
  await app.prisma.otpChallenge.create({
    data: {
      phoneE164: phone,
      codeHash: await hashSecret(code),
      purpose: "LOGIN",
      expiresAt: new Date(Date.now() + env.OTP_TTL_SECONDS * 1000),
    },
  });

  const template = await app.prisma.notificationTemplate.findUnique({
    where: { key_channel: { key: "otp.login", channel: "SMS" } },
  });
  const body = renderTemplate(template?.body ?? "Your verification code is {{code}}.", {
    code,
    minutes: Math.round(env.OTP_TTL_SECONDS / 60),
  });

  await dispatchNotification(app, {
    channel: "SMS",
    to: phone,
    body,
    templateKey: "otp.login",
    relatedType: "OtpChallenge",
  });

  // Never leak the OTP outside a local/dev machine (staging included).
  const devEcho = env.OTP_DEV_ECHO && !isProduction && !isStaging;
  return { sent: true, expiresInSeconds: env.OTP_TTL_SECONDS, ...(devEcho ? { devCode: code } : {}) };
}

export async function verifyOtp(app: FastifyInstance, input: VerifyOtpInput) {
  const phone = normalisePhone(input.phone);

  const challenge = await app.prisma.otpChallenge.findFirst({
    where: { phoneE164: phone, purpose: "LOGIN", consumedAt: null },
    orderBy: { createdAt: "desc" },
  });

  if (!challenge || challenge.expiresAt.getTime() < Date.now()) {
    throw unauthorized("No active verification code for this number");
  }
  if (challenge.attempts >= MAX_OTP_ATTEMPTS) {
    throw unauthorized("Too many incorrect attempts. Request a new code.");
  }

  const ok = await verifySecret(input.code, challenge.codeHash);
  if (!ok) {
    await app.prisma.otpChallenge.update({
      where: { id: challenge.id },
      data: { attempts: { increment: 1 } },
    });
    throw unauthorized("Incorrect verification code");
  }

  await app.prisma.otpChallenge.update({
    where: { id: challenge.id },
    data: { consumedAt: new Date() },
  });

  let user = await app.prisma.user.findUnique({ where: { phoneE164: phone } });
  let created = false;
  if (!user) {
    created = true;
    user = await createUserAccount(app, {
      phone,
      fullName: input.fullName ?? "New Contractor",
      email: input.email ?? null,
      intent: input.intent ?? "CUSTOMER",
      companyName: input.companyName ?? null,
    });
  } else {
    user = await app.prisma.user.update({
      where: { id: user.id },
      data: { phoneVerifiedAt: user.phoneVerifiedAt ?? new Date(), lastLoginAt: new Date() },
    });
  }

  const refreshToken = newOpaqueToken();
  const session = await app.prisma.authSession.create({
    data: {
      userId: user.id,
      refreshTokenHash: sha256Hex(refreshToken),
      expiresAt: new Date(Date.now() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000),
    },
  });

  await app.audit.record({
    actorUserId: user.id,
    organisationId: user.defaultOrgId,
    action: created ? "user.registered" : "user.logged_in",
    entityType: "User",
    entityId: user.id,
    sourceChannel: "API",
  });

  if (created) {
    await app.track.event({
      event: "sign_up_completed",
      actorUserId: user.id,
      organisationId: user.defaultOrgId ?? undefined,
      properties: { intent: input.intent ?? "CUSTOMER" },
    });
  }

  return { user, tokens: tokensFor(app, user.id, session.id, refreshToken), created };
}

/**
 * Registration: create the user, the organisation that matches their stated
 * intent, their membership and their role. A contractor gets an INDIVIDUAL org
 * with the CUSTOMER role; a machinery owner gets a SUPPLIER org with
 * MACHINE_OWNER; an operator and a PDI technician each get an INDIVIDUAL org
 * with their own role. All retain `onboarding:self` so they can still self-serve
 * their supply/professional profile.
 *
 * Note (Part 2 §3): creating the account does NOT create or publish a
 * professional profile. The technician must still self-onboard and pass review.
 */
const INTENT_ACCOUNT: Record<SignupIntent, { type: OrganisationType; role: Role }> = {
  CUSTOMER: { type: "INDIVIDUAL", role: "CUSTOMER" },
  SUPPLIER: { type: "SUPPLIER", role: "MACHINE_OWNER" },
  OPERATOR: { type: "INDIVIDUAL", role: "OPERATOR" },
  PDI_TECHNICIAN: { type: "INDIVIDUAL", role: "PDI_TECHNICIAN" },
};

async function createUserAccount(
  app: FastifyInstance,
  input: { phone: string; fullName: string; email: string | null; intent: SignupIntent; companyName: string | null },
) {
  const country = await app.prisma.country.findFirst({ where: { isActive: true } });
  if (!country) throw new Error("No active country configured — run the seed");

  const { type, role } = INTENT_ACCOUNT[input.intent];

  const user = await app.prisma.user.create({
    data: {
      phoneE164: input.phone,
      fullName: input.fullName,
      email: input.email,
      phoneVerifiedAt: new Date(),
      lastLoginAt: new Date(),
    },
  });

  const orgName = input.intent === "CUSTOMER" ? input.fullName : input.companyName ?? input.fullName;
  const org = await app.prisma.organisation.create({
    data: { type, name: orgName, countryId: country.id },
  });

  await app.prisma.orgMembership.create({
    data: { organisationId: org.id, userId: user.id, status: "ACTIVE", title: "Owner" },
  });
  await app.prisma.roleAssignment.create({
    data: { userId: user.id, organisationId: org.id, role },
  });

  return app.prisma.user.update({ where: { id: user.id }, data: { defaultOrgId: org.id } });
}

export async function refreshSession(app: FastifyInstance, refreshToken: string): Promise<AuthTokens> {
  const hash = sha256Hex(refreshToken);
  const session = await app.prisma.authSession.findUnique({ where: { refreshTokenHash: hash } });
  if (!session || session.revokedAt !== null || session.expiresAt.getTime() < Date.now()) {
    throw unauthorized("Invalid or expired refresh token");
  }

  // Rotate: revoke the presented token and issue a fresh one.
  const nextToken = newOpaqueToken();
  await app.prisma.$transaction([
    app.prisma.authSession.update({
      where: { id: session.id },
      data: { revokedAt: new Date() },
    }),
    app.prisma.authSession.create({
      data: {
        userId: session.userId,
        refreshTokenHash: sha256Hex(nextToken),
        expiresAt: new Date(Date.now() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000),
      },
    }),
  ]);

  const created = await app.prisma.authSession.findUniqueOrThrow({
    where: { refreshTokenHash: sha256Hex(nextToken) },
  });
  return tokensFor(app, session.userId, created.id, nextToken);
}

export async function logoutSession(app: FastifyInstance, sessionId: string) {
  await app.prisma.authSession.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function getCurrentUser(app: FastifyInstance, userId: string) {
  const user = await app.prisma.user.findUniqueOrThrow({
    where: { id: userId },
    include: {
      memberships: { include: { organisation: true } },
      roleAssignments: true,
    },
  });

  const roles = [...new Set(user.roleAssignments.map((a) => a.role as Role))];
  const permissions = [...permissionsForRoles(roles)] as Permission[];

  return {
    id: user.id,
    phoneE164: user.phoneE164,
    email: user.email,
    fullName: user.fullName,
    status: user.status,
    defaultOrgId: user.defaultOrgId,
    phoneVerifiedAt: user.phoneVerifiedAt,
    organisations: user.memberships.map((m) => ({
      id: m.organisation.id,
      name: m.organisation.name,
      type: m.organisation.type,
      title: m.title,
      status: m.status,
    })),
    roles,
    permissions,
  };
}
