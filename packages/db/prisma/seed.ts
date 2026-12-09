/**
 * Seed — Abuja pilot data.
 *
 * Idempotent: safe to run repeatedly (upserts on natural / deterministic keys).
 * Deliberately Abuja-only in data, but every value lives in a table that could
 * just as easily hold Lagos or Port Harcourt tomorrow (brief §10.1).
 *
 *   pnpm db:seed
 */
import { PrismaClient, type Prisma } from "@prisma/client";
import { createHash } from "node:crypto";

const prisma = new PrismaClient();

const ADMIN_PHONE = process.env.SEED_ADMIN_PHONE ?? "+2348000000001";
const CONTRACTOR_PHONE = process.env.SEED_CONTRACTOR_PHONE ?? "+2348000000002";
const SUPPLIER_PHONE = process.env.SEED_SUPPLIER_PHONE ?? "+2348000000003";
// A second platform finance user so dual-control approvals (Workstream F) can be
// exercised: one user requests a payout release / refund, a different one approves.
const FINANCE_PHONE = process.env.SEED_FINANCE_PHONE ?? "+2348000000012";
// Customer-organisation teammates (multi-user accounts): distinct roles on the
// synthetic customer organisation so the workspace, permission matrix and
// maker-checker rules are demonstrable with more than one user.
const ORG_FINANCE_PHONE = process.env.SEED_ORG_FINANCE_PHONE ?? "+2348000000021";
const ORG_STAKEHOLDER_PHONE = process.env.SEED_ORG_STAKEHOLDER_PHONE ?? "+2348000000022";

/** Every role the seeder may grant (platform + self-service + organisation). */
type SeedRole =
  | "SUPER_ADMIN"
  | "FINANCE_ADMIN"
  | "COMPANY_ADMIN"
  | "CUSTOMER"
  | "MACHINE_OWNER"
  | "OPERATOR"
  | "LOWBED_PROVIDER"
  | "PDI_TECHNICIAN"
  | "ORGANISATION_OWNER"
  | "PROJECT_MANAGER"
  | "SITE_MANAGER"
  | "PROCUREMENT_REQUESTER"
  | "PROCUREMENT_APPROVER"
  | "OPERATIONS_COORDINATOR"
  | "FINANCE_REVIEWER"
  | "READ_ONLY_STAKEHOLDER";

async function seedLocations() {
  await prisma.currency.upsert({
    where: { code: "NGN" },
    update: {},
    create: { code: "NGN", name: "Nigerian Naira", symbol: "₦", minorUnits: 2 },
  });

  await prisma.timeZone.upsert({
    where: { code: "Africa/Lagos" },
    update: {},
    create: { code: "Africa/Lagos", name: "West Africa Time", utcOffsetMinutes: 60 },
  });

  const country = await prisma.country.upsert({
    where: { code: "NG" },
    update: {},
    create: {
      code: "NG",
      name: "Nigeria",
      currencyCode: "NGN",
      defaultTimeZoneCode: "Africa/Lagos",
    },
  });

  const region = await prisma.region.upsert({
    where: { countryId_code: { countryId: country.id, code: "FCT" } },
    update: {},
    create: { countryId: country.id, code: "FCT", name: "Federal Capital Territory" },
  });

  const city = await prisma.city.upsert({
    where: { regionId_code: { regionId: region.id, code: "ABUJA" } },
    update: {},
    create: {
      regionId: region.id,
      code: "ABUJA",
      name: "Abuja",
      timeZoneCode: "Africa/Lagos",
      currencyCode: "NGN",
      latitude: 9.0765,
      longitude: 7.3986,
    },
  });

  // Service-area centroids (Workstream E) drive derived membership: a geocoded
  // point belongs to the nearest area whose radius covers it. Coordinates are
  // approximate Abuja centroids to be field-validated during the pilot.
  const serviceAreas: Array<{
    code: string;
    name: string;
    type: "NEIGHBOURHOOD" | "CORRIDOR_YARD" | "INDUSTRIAL_PARK" | "OTHER";
    latitude: number;
    longitude: number;
    radiusKm: number;
  }> = [
    { code: "IDU", name: "Idu Industrial District", type: "INDUSTRIAL_PARK", latitude: 9.0367, longitude: 7.3924, radiusKm: 6 },
    { code: "KARMO", name: "Karmo", type: "NEIGHBOURHOOD", latitude: 9.0667, longitude: 7.4167, radiusKm: 5 },
    { code: "GUDU", name: "Gudu", type: "NEIGHBOURHOOD", latitude: 9.0333, longitude: 7.45, radiusKm: 5 },
    { code: "KUGBO", name: "Kugbo", type: "CORRIDOR_YARD", latitude: 9.0167, longitude: 7.4667, radiusKm: 5 },
    { code: "AIRPORT_ROAD", name: "Airport Road", type: "CORRIDOR_YARD", latitude: 9.0167, longitude: 7.3833, radiusKm: 6 },
    { code: "LUGBE", name: "Lugbe", type: "NEIGHBOURHOOD", latitude: 8.9667, longitude: 7.3667, radiusKm: 5 },
    { code: "SABON_LUGBE", name: "Sabon Lugbe", type: "NEIGHBOURHOOD", latitude: 8.95, longitude: 7.35, radiusKm: 5 },
    { code: "KUBWA", name: "Kubwa", type: "NEIGHBOURHOOD", latitude: 9.15, longitude: 7.3333, radiusKm: 6 },
    { code: "KUJE", name: "Kuje", type: "NEIGHBOURHOOD", latitude: 8.8833, longitude: 7.2333, radiusKm: 6 },
    { code: "BWARI", name: "Bwari", type: "NEIGHBOURHOOD", latitude: 9.2667, longitude: 7.3833, radiusKm: 6 },
    { code: "GWAGWALADA", name: "Gwagwalada", type: "NEIGHBOURHOOD", latitude: 8.95, longitude: 7.0833, radiusKm: 6 },
  ];
  for (const sa of serviceAreas) {
    await prisma.serviceArea.upsert({
      where: { cityId_code: { cityId: city.id, code: sa.code } },
      update: { name: sa.name, type: sa.type, latitude: sa.latitude, longitude: sa.longitude, radiusKm: sa.radiusKm },
      create: {
        cityId: city.id,
        code: sa.code,
        name: sa.name,
        type: sa.type,
        latitude: sa.latitude,
        longitude: sa.longitude,
        radiusKm: sa.radiusKm,
      },
    });
  }

  const corridors = [
    { code: "NORTH", name: "Northern Corridor", description: "Kubwa, Bwari, Airport Road" },
    { code: "WEST", name: "Western Corridor", description: "Kuje, Gwagwalada" },
    { code: "CENTRAL", name: "Central Corridor", description: "Idu, Karmo, Gudu, Kugbo" },
    { code: "SOUTH", name: "Southern Corridor", description: "Lugbe, Sabon Lugbe, Airport Road" },
  ];
  for (const c of corridors) {
    await prisma.corridor.upsert({
      where: { cityId_code: { cityId: city.id, code: c.code } },
      update: { name: c.name, description: c.description },
      create: { cityId: city.id, code: c.code, name: c.name, description: c.description },
    });
  }

  const distanceZones = [
    { code: "ZONE_1", name: "0–15 km", minKm: 0, maxKm: 15, sortOrder: 1 },
    { code: "ZONE_2", name: "15–35 km", minKm: 15, maxKm: 35, sortOrder: 2 },
    { code: "ZONE_3", name: "35–60 km", minKm: 35, maxKm: 60, sortOrder: 3 },
    { code: "ZONE_4", name: "60+ km", minKm: 60, maxKm: null, sortOrder: 4 },
  ];
  for (const z of distanceZones) {
    await prisma.distanceZone.upsert({
      where: { cityId_code: { cityId: city.id, code: z.code } },
      update: { name: z.name, minKm: z.minKm, maxKm: z.maxKm, sortOrder: z.sortOrder },
      create: {
        cityId: city.id,
        code: z.code,
        name: z.name,
        minKm: z.minKm,
        maxKm: z.maxKm,
        sortOrder: z.sortOrder,
      },
    });
  }

  // Mon–Sat 07:00–18:00, Sunday closed.
  for (let day = 0; day <= 6; day += 1) {
    const id = `op_hours_${city.id}_${day}`;
    const isClosed = day === 0;
    await prisma.operatingHours.upsert({
      where: { id },
      update: { openMinute: 7 * 60, closeMinute: 18 * 60, isClosed },
      create: {
        id,
        cityId: city.id,
        dayOfWeek: day,
        openMinute: 7 * 60,
        closeMinute: 18 * 60,
        isClosed,
      },
    });
  }

  return city;
}

async function seedCatalogue() {
  const categories = [
    { code: "EXCAVATOR", name: "Excavator", sortOrder: 1 },
    { code: "BULLDOZER", name: "Bulldozer", sortOrder: 2 },
    { code: "WHEEL_LOADER", name: "Wheel Loader", sortOrder: 3 },
    { code: "MOTOR_GRADER", name: "Motor Grader", sortOrder: 4 },
    { code: "ROLLER", name: "Compactor / Roller", sortOrder: 5 },
    { code: "CRANE", name: "Mobile Crane", sortOrder: 6 },
    { code: "DUMP_TRUCK", name: "Dump Truck", sortOrder: 7 },
    { code: "BACKHOE_LOADER", name: "Backhoe Loader", sortOrder: 8 },
  ];
  const categoryByCode = new Map<string, string>();
  for (const c of categories) {
    const cat = await prisma.machineCategory.upsert({
      where: { code: c.code },
      update: { name: c.name, sortOrder: c.sortOrder },
      create: c,
    });
    categoryByCode.set(c.code, cat.id);
  }

  const classes: Array<{ category: string; code: string; name: string; tonnageMin?: number; tonnageMax?: number }> = [
    { category: "EXCAVATOR", code: "20T", name: "20-ton class", tonnageMin: 18, tonnageMax: 24 },
    { category: "EXCAVATOR", code: "30T", name: "30-ton class", tonnageMin: 28, tonnageMax: 34 },
    { category: "BULLDOZER", code: "D6", name: "D6 class", tonnageMin: 18, tonnageMax: 22 },
    { category: "BULLDOZER", code: "D8", name: "D8 class", tonnageMin: 34, tonnageMax: 40 },
    { category: "WHEEL_LOADER", code: "3CBM", name: "3 m³ bucket", tonnageMin: 15, tonnageMax: 20 },
    { category: "WHEEL_LOADER", code: "5CBM", name: "5 m³ bucket", tonnageMin: 24, tonnageMax: 30 },
    { category: "MOTOR_GRADER", code: "140G", name: "140G class", tonnageMin: 13, tonnageMax: 18 },
    { category: "ROLLER", code: "10T", name: "10-ton roller", tonnageMin: 9, tonnageMax: 12 },
    { category: "CRANE", code: "25T", name: "25-ton crane", tonnageMin: 24, tonnageMax: 30 },
    { category: "CRANE", code: "50T", name: "50-ton crane", tonnageMin: 45, tonnageMax: 55 },
    { category: "DUMP_TRUCK", code: "20T", name: "20-ton payload", tonnageMin: 18, tonnageMax: 24 },
    { category: "DUMP_TRUCK", code: "30T", name: "30-ton payload", tonnageMin: 28, tonnageMax: 34 },
    { category: "BACKHOE_LOADER", code: "STD", name: "Standard backhoe loader", tonnageMin: 6, tonnageMax: 9 },
  ];
  for (const cl of classes) {
    const categoryId = categoryByCode.get(cl.category);
    if (!categoryId) continue;
    await prisma.machineClass.upsert({
      where: { categoryId_code: { categoryId, code: cl.code } },
      update: { name: cl.name, tonnageMin: cl.tonnageMin, tonnageMax: cl.tonnageMax },
      create: {
        categoryId,
        code: cl.code,
        name: cl.name,
        tonnageMin: cl.tonnageMin,
        tonnageMax: cl.tonnageMax,
      },
    });
  }

  const attachments = [
    { code: "BUCKET", name: "Standard Bucket" },
    { code: "HYDRAULIC_HAMMER", name: "Hydraulic Hammer" },
    { code: "BREAKER", name: "Rock Breaker" },
    { code: "RIPPER", name: "Ripper" },
    { code: "GRAPPLE", name: "Grapple" },
    { code: "AUGER", name: "Auger" },
    { code: "QUICK_COUPLER", name: "Quick Coupler" },
    { code: "BLADE", name: "Dozer Blade" },
  ];
  for (const a of attachments) {
    await prisma.attachmentType.upsert({
      where: { code: a.code },
      update: { name: a.name },
      create: a,
    });
  }

  const excavatorId = categoryByCode.get("EXCAVATOR");
  const specs: Array<{ categoryId?: string; code: string; name: string; unit?: string; dataType: "NUMBER" | "TEXT" | "BOOLEAN" | "ENUM"; sortOrder: number }> = [
    { categoryId: excavatorId, code: "BUCKET_CAPACITY_M3", name: "Bucket capacity", unit: "m³", dataType: "NUMBER", sortOrder: 1 },
    { categoryId: excavatorId, code: "OPERATING_WEIGHT_T", name: "Operating weight", unit: "t", dataType: "NUMBER", sortOrder: 2 },
    { categoryId: excavatorId, code: "MAX_DIG_DEPTH_M", name: "Max dig depth", unit: "m", dataType: "NUMBER", sortOrder: 3 },
  ];
  for (const s of specs) {
    await prisma.specDefinition.upsert({
      where: { code: s.code },
      update: { name: s.name, unit: s.unit, dataType: s.dataType, sortOrder: s.sortOrder },
      create: s,
    });
  }

  const docReqs: Array<{ scope: "SUPPLIER" | "MACHINE" | "OPERATOR" | "LOWBED" | "TECHNICIAN"; code: string; name: string; isRequired?: boolean; sortOrder: number }> = [
    { scope: "SUPPLIER", code: "CAC_CERTIFICATE", name: "CAC Certificate of Incorporation", sortOrder: 1 },
    { scope: "SUPPLIER", code: "TIN", name: "Tax Identification Number", sortOrder: 2 },
    { scope: "SUPPLIER", code: "PUBLIC_LIABILITY_INSURANCE", name: "Public Liability Insurance", sortOrder: 3 },
    { scope: "MACHINE", code: "PROOF_OF_OWNERSHIP", name: "Proof of Ownership", sortOrder: 1 },
    { scope: "MACHINE", code: "MACHINE_INSURANCE", name: "Machinery Insurance", sortOrder: 2 },
    { scope: "OPERATOR", code: "HEAVY_EQUIPMENT_LICENCE", name: "Heavy Equipment Operator Licence", sortOrder: 1 },
    { scope: "OPERATOR", code: "GOVERNMENT_ID", name: "Government-issued ID", sortOrder: 2 },
    { scope: "OPERATOR", code: "MEDICAL_FITNESS", name: "Medical Fitness Certificate", isRequired: false, sortOrder: 3 },
    { scope: "LOWBED", code: "VEHICLE_REGISTRATION", name: "Vehicle Registration", sortOrder: 1 },
    { scope: "LOWBED", code: "HAULAGE_INSURANCE", name: "Haulage Insurance", sortOrder: 2 },
    { scope: "TECHNICIAN", code: "TECHNICIAN_CERTIFICATION", name: "Technician Certification", sortOrder: 1 },
  ];
  for (const d of docReqs) {
    await prisma.documentRequirement.upsert({
      where: { scope_code: { scope: d.scope, code: d.code } },
      update: { name: d.name, isRequired: d.isRequired ?? true, sortOrder: d.sortOrder },
      create: {
        scope: d.scope,
        code: d.code,
        name: d.name,
        isRequired: d.isRequired ?? true,
        sortOrder: d.sortOrder,
      },
    });
  }

  return { categoryByCode };
}

const POLICY_KEYS: Array<{
  key: string;
  domain: string;
  valueType: "NUMBER" | "PERCENTAGE" | "BOOLEAN" | "STRING" | "JSON";
  description: string;
  defaultValue: unknown;
  min?: unknown;
  max?: unknown;
}> = [
  { key: "CUSTOMER_CONVENIENCE_FEE_PCT", domain: "PRICING", valueType: "PERCENTAGE", description: "Customer convenience fee", defaultValue: 4, min: 3, max: 5 },
  { key: "SUPPLIER_COMMISSION_PCT", domain: "PRICING", valueType: "PERCENTAGE", description: "Supplier commission", defaultValue: 7, min: 5, max: 8 },
  { key: "OPERATOR_SERVICE_FEE_DAILY_MINOR", domain: "PRICING", valueType: "NUMBER", description: "Platform operator service fee per day (kobo)", defaultValue: 250000 },
  { key: "OPERATOR_MIN_FLOOR_DAILY_MINOR", domain: "PRICING", valueType: "NUMBER", description: "Operator minimum floor price per day (kobo)", defaultValue: 2000000 },
  { key: "WET_LEASE_FUEL_MARKUP_PCT", domain: "PRICING", valueType: "PERCENTAGE", description: "Wet-lease fuel markup", defaultValue: 10 },
  { key: "DIESEL_REFERENCE_PRICE_MINOR", domain: "PRICING", valueType: "NUMBER", description: "Diesel reference price per litre (kobo)", defaultValue: 120000 },
  { key: "PDI_FEE_MINOR", domain: "PRICING", valueType: "NUMBER", description: "Pre-delivery inspection fee (kobo)", defaultValue: 3500000 },
  { key: "PDI_TECHNICIAN_PAYOUT_MINOR", domain: "PRICING", valueType: "NUMBER", description: "PDI technician payout (kobo)", defaultValue: 2000000 },
  { key: "MIN_RENTAL_DAYS_DEFAULT", domain: "PRICING", valueType: "NUMBER", description: "Default minimum rental duration (days)", defaultValue: 1 },
  { key: "DEPOSIT_PCT", domain: "PRICING", valueType: "PERCENTAGE", description: "Security deposit as % of rental", defaultValue: 30 },
  { key: "BOOKING_HOLD_MINUTES", domain: "BOOKING", valueType: "NUMBER", description: "Temporary booking hold duration (minutes)", defaultValue: 45, min: 30, max: 60 },
  { key: "QUOTE_EXPIRY_HOURS", domain: "BOOKING", valueType: "NUMBER", description: "Quote validity window (hours)", defaultValue: 72 },
  { key: "CANCELLATION_FREE_HOURS", domain: "BOOKING", valueType: "NUMBER", description: "Free-cancellation window before start (hours)", defaultValue: 48 },
  { key: "CANCELLATION_FEE_PCT", domain: "BOOKING", valueType: "PERCENTAGE", description: "Cancellation fee beyond the free window", defaultValue: 20 },
  { key: "STANDBY_RATE_PCT", domain: "BOOKING", valueType: "PERCENTAGE", description: "Client-standby billing rate", defaultValue: 50 },
  { key: "BREAKDOWN_PAUSE_ENABLED", domain: "BOOKING", valueType: "BOOLEAN", description: "Pause billing during verified breakdowns", defaultValue: true },
  { key: "APPROVAL_DISCOUNT_MAX_PCT", domain: "APPROVAL", valueType: "PERCENTAGE", description: "Max discount ops may apply without finance approval", defaultValue: 10 },
  { key: "APPROVAL_REFUND_MAX_MINOR", domain: "APPROVAL", valueType: "NUMBER", description: "Max refund ops may issue without finance approval (kobo)", defaultValue: 50000000 },
  { key: "APPROVAL_PAYOUT_RELEASE_MAX_MINOR", domain: "APPROVAL", valueType: "NUMBER", description: "Max payout release without finance approval (kobo)", defaultValue: 100000000 },
];

async function seedPolicies(cityId: string, createdById: string) {
  for (const p of POLICY_KEYS) {
    await prisma.policyKey.upsert({
      where: { key: p.key },
      update: {
        domain: p.domain,
        valueType: p.valueType,
        description: p.description,
        defaultValueJson: p.defaultValue as Prisma.InputJsonValue,
        minJson: (p.min ?? null) as Prisma.InputJsonValue,
        maxJson: (p.max ?? null) as Prisma.InputJsonValue,
      },
      create: {
        key: p.key,
        domain: p.domain,
        valueType: p.valueType,
        description: p.description,
        defaultValueJson: p.defaultValue as Prisma.InputJsonValue,
        minJson: (p.min ?? null) as Prisma.InputJsonValue,
        maxJson: (p.max ?? null) as Prisma.InputJsonValue,
      },
    });
  }

  const policySet = await prisma.policySet.upsert({
    where: { cityId_name_version: { cityId, name: "abuja-default", version: 1 } },
    update: { status: "ACTIVE" },
    create: {
      cityId,
      name: "abuja-default",
      version: 1,
      status: "ACTIVE",
      currencyCode: "NGN",
      effectiveFrom: new Date(),
      createdById,
      notes: "Initial Abuja pilot pricing & policy set.",
    },
  });

  for (const p of POLICY_KEYS) {
    await prisma.policyRule.upsert({
      where: { policySetId_key: { policySetId: policySet.id, key: p.key } },
      update: { valueJson: p.defaultValue as Prisma.InputJsonValue },
      create: {
        policySetId: policySet.id,
        key: p.key,
        valueJson: p.defaultValue as Prisma.InputJsonValue,
        description: p.description,
      },
    });
  }

  return policySet;
}

async function seedNotificationTemplates() {
  const templates: Array<{ key: string; channel: "SMS" | "WHATSAPP" | "EMAIL"; subject?: string; body: string }> = [
    { key: "otp.login", channel: "SMS", body: "Your Groundline verification code is {{code}}. It expires in {{minutes}} minutes." },
    { key: "supplier.confirm", channel: "WHATSAPP", body: "New booking request {{reference}} for {{machine}}. Reply to confirm or open {{link}}." },
    { key: "booking.confirmed", channel: "WHATSAPP", body: "Booking {{reference}} is confirmed. Dispatch details will follow." },
    { key: "pdi.scheduled", channel: "WHATSAPP", body: "Pre-delivery inspection for {{reference}} is scheduled for {{scheduledAt}}. Details: {{link}}" },
    // Organisation membership (multi-user accounts).
    { key: "org.invitation", channel: "EMAIL", subject: "You've been invited to a Groundline organisation", body: "You have been invited to join {{organisation}} as {{role}}. Accept the invitation here: {{link}}" },
    { key: "org.invitation_accepted", channel: "EMAIL", subject: "Your organisation invitation was accepted", body: "{{member}} accepted your invitation to join {{organisation}}." },
    { key: "org.invitation_revoked", channel: "EMAIL", subject: "An organisation invitation was revoked", body: "The invitation for {{email}} to join {{organisation}} has been revoked." },
    { key: "org.role_changed", channel: "EMAIL", subject: "Your organisation role changed", body: "Your role in {{organisation}} is now {{role}}." },
    { key: "org.member_removed", channel: "EMAIL", subject: "Your organisation membership ended", body: "Your membership of {{organisation}} has been closed." },
  ];
  for (const t of templates) {
    await prisma.notificationTemplate.upsert({
      where: { key_channel: { key: t.key, channel: t.channel } },
      update: { body: t.body, subject: t.subject },
      create: { key: t.key, channel: t.channel, body: t.body, subject: t.subject },
    });
  }
}

async function seedOrganisationsAndUsers() {
  const country = await prisma.country.findUniqueOrThrow({ where: { code: "NG" } });
  const city = await prisma.city.findFirstOrThrow({ where: { code: "ABUJA" } });

  const platformOrg = await prisma.organisation.upsert({
    where: { id: "org_platform" },
    update: {},
    create: {
      id: "org_platform",
      type: "PLATFORM",
      name: "Abuja Machinery Platform",
      countryId: country.id,
      cityId: city.id,
    },
  });

  const adminUser = await prisma.user.upsert({
    where: { phoneE164: ADMIN_PHONE },
    update: { fullName: "Platform Super Admin", defaultOrgId: platformOrg.id },
    create: {
      phoneE164: ADMIN_PHONE,
      fullName: "Platform Super Admin",
      phoneVerifiedAt: new Date(),
      defaultOrgId: platformOrg.id,
    },
  });
  await prisma.orgMembership.upsert({
    where: { organisationId_userId: { organisationId: platformOrg.id, userId: adminUser.id } },
    update: { status: "ACTIVE" },
    create: { organisationId: platformOrg.id, userId: adminUser.id, title: "Super Admin" },
  });
  await ensureRoleAssignment(adminUser.id, null, "SUPER_ADMIN");

  // Second platform finance user (dual control, Workstream F): a distinct
  // approver for payout releases / refunds at or above the approval threshold.
  const financeUser = await prisma.user.upsert({
    where: { phoneE164: FINANCE_PHONE },
    update: { fullName: "Platform Finance Approver", defaultOrgId: platformOrg.id },
    create: {
      phoneE164: FINANCE_PHONE,
      fullName: "Platform Finance Approver",
      phoneVerifiedAt: new Date(),
      defaultOrgId: platformOrg.id,
    },
  });
  await prisma.orgMembership.upsert({
    where: { organisationId_userId: { organisationId: platformOrg.id, userId: financeUser.id } },
    update: { status: "ACTIVE" },
    create: { organisationId: platformOrg.id, userId: financeUser.id, title: "Finance Approver" },
  });
  await ensureRoleAssignment(financeUser.id, null, "FINANCE_ADMIN");

  // Demo contractor + customer
  const contractorOrg = await prisma.organisation.upsert({
    where: { id: "org_contractor_demo" },
    update: {},
    create: {
      id: "org_contractor_demo",
      type: "CONTRACTOR",
      name: "Demo Contractor Ltd",
      countryId: country.id,
      cityId: city.id,
      registrationNumber: "RC-1234567",
    },
  });
  const customerUser = await prisma.user.upsert({
    where: { phoneE164: CONTRACTOR_PHONE },
    update: { fullName: "Demo Project Manager", defaultOrgId: contractorOrg.id },
    create: {
      phoneE164: CONTRACTOR_PHONE,
      fullName: "Demo Project Manager",
      phoneVerifiedAt: new Date(),
      defaultOrgId: contractorOrg.id,
    },
  });
  await prisma.orgMembership.upsert({
    where: { organisationId_userId: { organisationId: contractorOrg.id, userId: customerUser.id } },
    update: { status: "ACTIVE" },
    create: { organisationId: contractorOrg.id, userId: customerUser.id, title: "Project Manager" },
  });
  await ensureRoleAssignment(customerUser.id, contractorOrg.id, "COMPANY_ADMIN");
  await ensureRoleAssignment(customerUser.id, contractorOrg.id, "CUSTOMER");

  // Demo supplier + machines
  const supplierOrg = await prisma.organisation.upsert({
    where: { id: "org_supplier_demo" },
    update: {},
    create: {
      id: "org_supplier_demo",
      type: "SUPPLIER",
      name: "Demo Machinery Rentals Ltd",
      countryId: country.id,
      cityId: city.id,
      registrationNumber: "RC-7654321",
    },
  });
  const supplierUser = await prisma.user.upsert({
    where: { phoneE164: SUPPLIER_PHONE },
    update: { fullName: "Demo Fleet Owner", defaultOrgId: supplierOrg.id },
    create: {
      phoneE164: SUPPLIER_PHONE,
      fullName: "Demo Fleet Owner",
      phoneVerifiedAt: new Date(),
      defaultOrgId: supplierOrg.id,
    },
  });
  await prisma.orgMembership.upsert({
    where: { organisationId_userId: { organisationId: supplierOrg.id, userId: supplierUser.id } },
    update: { status: "ACTIVE" },
    create: { organisationId: supplierOrg.id, userId: supplierUser.id, title: "Fleet Owner" },
  });
  await ensureRoleAssignment(supplierUser.id, supplierOrg.id, "MACHINE_OWNER");

  const supplierProfile = await prisma.supplierProfile.upsert({
    where: { organisationId: supplierOrg.id },
    update: { status: "VERIFIED", verifiedAt: new Date(), verifiedById: adminUser.id },
    create: {
      organisationId: supplierOrg.id,
      displayName: "Demo Machinery Rentals",
      type: "MACHINE_OWNER",
      status: "VERIFIED",
      primaryCityId: city.id,
      verifiedAt: new Date(),
      verifiedById: adminUser.id,
    },
  });

  await seedMachines(supplierProfile.id, city.id, adminUser.id);
  await seedOperatorsLowbedsAndTechnicians(supplierProfile.id, city.id, adminUser.id);

  return { adminUser, platformOrg, contractorOrg, supplierOrg, supplierProfile, customerUser, supplierUser };
}

async function ensureRoleAssignment(userId: string, organisationId: string | null, role: SeedRole) {
  const existing = await prisma.roleAssignment.findFirst({
    where: { userId, organisationId, role },
  });
  if (existing) return existing;
  return prisma.roleAssignment.create({ data: { userId, organisationId, role } });
}

async function seedMachines(supplierProfileId: string, cityId: string, adminUserId: string) {
  const excavator = await prisma.machineCategory.findUniqueOrThrow({ where: { code: "EXCAVATOR" } });
  const class20 = await prisma.machineClass.findFirstOrThrow({
    where: { categoryId: excavator.id, code: "20T" },
  });

  const machine = await prisma.machine.upsert({
    where: { id: "machine_demo_cat320" },
    update: { status: "PUBLISHED" },
    create: {
      id: "machine_demo_cat320",
      supplierProfileId,
      categoryId: excavator.id,
      classId: class20.id,
      title: "CAT 320 Excavator (20-ton)",
      description: "Well-maintained 20-ton excavator, ideal for bulk earthworks and trenching.",
      year: 2021,
      serialNumber: "CAT320-DEMO-001",
      status: "PUBLISHED",
      operatorLockRule: "OWNER_MANDATED",
      minRentalDays: 3,
      primaryCityId: cityId,
      publishedAt: new Date(),
    },
  });

  await prisma.machineRateCard.upsert({
    where: { id: "rate_demo_cat320" },
    update: {},
    create: {
      id: "rate_demo_cat320",
      machineId: machine.id,
      currencyCode: "NGN",
      dailyRateMinor: 35000000n, // ₦350,000
      weeklyRateMinor: 210000000n,
      monthlyRateMinor: 800000000n,
      minRentalDays: 3,
      effectiveFrom: new Date(),
      createdById: adminUserId,
    },
  });

  const loaderCat = await prisma.machineCategory.findUniqueOrThrow({ where: { code: "WHEEL_LOADER" } });
  const loaderClass = await prisma.machineClass.findFirstOrThrow({
    where: { categoryId: loaderCat.id, code: "3CBM" },
  });
  const loader = await prisma.machine.upsert({
    where: { id: "machine_demo_loader" },
    update: { status: "PUBLISHED" },
    create: {
      id: "machine_demo_loader",
      supplierProfileId,
      categoryId: loaderCat.id,
      classId: loaderClass.id,
      title: "3 m³ Wheel Loader",
      description: "Versatile wheel loader for loading and stockpiling.",
      year: 2020,
      status: "PUBLISHED",
      operatorLockRule: "NONE",
      minRentalDays: 2,
      primaryCityId: cityId,
      publishedAt: new Date(),
    },
  });
  await prisma.machineRateCard.upsert({
    where: { id: "rate_demo_loader" },
    update: {},
    create: {
      id: "rate_demo_loader",
      machineId: loader.id,
      currencyCode: "NGN",
      dailyRateMinor: 22000000n, // ₦220,000
      minRentalDays: 2,
      effectiveFrom: new Date(),
      createdById: adminUserId,
    },
  });
}

async function seedOperatorsLowbedsAndTechnicians(
  supplierProfileId: string,
  cityId: string,
  adminUserId: string,
) {
  const excavator = await prisma.machineCategory.findUniqueOrThrow({ where: { code: "EXCAVATOR" } });
  const class20 = await prisma.machineClass.findFirstOrThrow({
    where: { categoryId: excavator.id, code: "20T" },
  });
  const idu = await prisma.serviceArea.findFirstOrThrow({ where: { cityId, code: "IDU" } });

  // Owner-mandated operator locked to the supplier's CAT 320 (brief §3).
  const operator = await prisma.operatorProfile.upsert({
    where: { id: "operator_demo_cat320" },
    update: {
      status: "VERIFIED",
      ownerLockedBySupplierId: supplierProfileId,
      isPublic: true,
      headline: "Excavator operator · 20T class",
      summary:
        "Owner-mandated operator for the CAT 320 excavator. Fifteen years on Abuja earthworks and civil projects.",
      yearsExperience: 15,
      languages: ["English", "Hausa"],
      verifiedAt: new Date(),
    },
    create: {
      id: "operator_demo_cat320",
      supplierProfileId,
      ownerLockedBySupplierId: supplierProfileId,
      fullName: "Musa Ibrahim",
      phoneE164: "+2348000000010",
      status: "VERIFIED",
      isPublic: true,
      headline: "Excavator operator · 20T class",
      summary:
        "Owner-mandated operator for the CAT 320 excavator. Fifteen years on Abuja earthworks and civil projects.",
      yearsExperience: 15,
      languages: ["English", "Hausa"],
      availabilityStatus: "AVAILABLE",
      verifiedAt: new Date(),
      primaryCityId: cityId,
    },
  });
  await prisma.operatorRate.upsert({
    where: { id: "rate_operator_demo_cat320" },
    update: {},
    create: {
      id: "rate_operator_demo_cat320",
      operatorProfileId: operator.id,
      currencyCode: "NGN",
      dailyRateMinor: 3000000n, // ₦30,000/day
      effectiveFrom: new Date(),
      createdById: adminUserId,
    },
  });
  await prisma.operatorMachineClass.upsert({
    where: { operatorProfileId_classId: { operatorProfileId: operator.id, classId: class20.id } },
    update: {},
    create: { operatorProfileId: operator.id, classId: class20.id },
  });
  await prisma.operatorServiceArea.upsert({
    where: { operatorProfileId_serviceAreaId: { operatorProfileId: operator.id, serviceAreaId: idu.id } },
    update: {},
    create: { operatorProfileId: operator.id, serviceAreaId: idu.id },
  });

  // Lowbed vehicle + corridor rate (brief §4.2). The configurator resolves the
  // city-wide card (lowbedVehicleId = null) unless a specific vehicle is chosen.
  await prisma.lowbedVehicle.upsert({
    where: { plateNumber: "ABJ-123-XA" },
    update: { status: "VERIFIED" },
    create: {
      id: "lowbed_demo_01",
      supplierProfileId,
      plateNumber: "ABJ-123-XA",
      payloadTons: 40,
      status: "VERIFIED",
      primaryCityId: cityId,
    },
  });
  await prisma.lowbedRateCard.upsert({
    where: { id: "rate_lowbed_abuja_city" },
    update: {},
    create: {
      id: "rate_lowbed_abuja_city",
      cityId,
      lowbedVehicleId: null,
      currencyCode: "NGN",
      baseMinor: 50000000n, // ₦500,000 round-trip base
      perKmMinor: 0n,
      perTonMinor: 500000n, // ₦5,000 per ton
      effectiveFrom: new Date(),
      createdById: adminUserId,
    },
  });

  // PDI technician (brief §4.2) — required for PDI-enabled quotes.
  const technician = await prisma.technicianProfile.upsert({
    where: { id: "technician_demo_01" },
    update: { status: "VERIFIED" },
    create: {
      id: "technician_demo_01",
      supplierProfileId,
      fullName: "Grace Okoro",
      phoneE164: "+2348000000011",
      status: "VERIFIED",
      primaryCityId: cityId,
      pdiFeeMinor: 3500000n,
    },
  });
  await prisma.technicianServiceArea.upsert({
    where: { technicianProfileId_serviceAreaId: { technicianProfileId: technician.id, serviceAreaId: idu.id } },
    update: {},
    create: { technicianProfileId: technician.id, serviceAreaId: idu.id },
  });
}

/**
 * Seed the feature flags declared in code (Workstream I). Existing rows are
 * left untouched (`update: {}`) so re-seeding never resets an operator's toggle.
 * Keep this list in step with `apps/api/src/lib/flags/registry.ts`.
 */
async function seedFlags() {
  const flags = [
    {
      key: "geo.live_provider",
      description:
        "Use the live geocoding/routing provider (Google/Mapbox) instead of the offline gazetteer + haversine estimate.",
      enabled: false,
      rolloutPct: 100,
      environments: [] as string[],
    },
    {
      key: "org.workspaces",
      description:
        "Customer-organisation workspaces and multi-user accounts. Server-enforced: gates organisation creation and invitations.",
      enabled: true,
      rolloutPct: 100,
      environments: [] as string[],
    },
  ];
  for (const f of flags) {
    await prisma.featureFlag.upsert({
      where: { key: f.key },
      update: {},
      create: {
        key: f.key,
        description: f.description,
        enabled: f.enabled,
        rolloutPct: f.rolloutPct,
        environments: f.environments,
      },
    });
  }
}

/**
 * Arm the controlled-pilot controls (Workstream K, brief Phase 8). Idempotent:
 * an existing row is left as the operator set it (`update: {}`) so re-seeding
 * never resets a decision made in the pilot console. The cap and the PDI
 * threshold are deliberately small — the pilot goal is to learn, not to scale.
 */
async function seedPilotConfig(adminUserId: string) {
  await prisma.pilotConfig.upsert({
    where: { id: "default" },
    update: {},
    create: {
      id: "default",
      concurrentBookingCap: 5,
      requireVerifiedSupplier: true,
      pdiRequiredAboveMinor: 50_000_000n, // ₦500,000 — force PDI on high-value machines
      updatedById: adminUserId,
    },
  });
}

/**
 * Synthetic login personas for Presentation / demo mode (opt-in).
 *
 * The base seed already provides synthetic customer, supplier and platform-staff
 * logins. This adds the operator, lowbed-provider and PDI-technician logins so
 * those role experiences can be demonstrated without creating real accounts, and
 * links the existing synthetic operator/technician profiles to them.
 *
 * It is OFF unless `SEED_DEMO_PERSONAS=true`, so a production database is never
 * populated with extra demo logins by a routine `pnpm db:seed`.
 */
async function seedDemoPersonas(cityId: string) {
  console.log("[seed] demo personas (Presentation Mode)…");
  const country = await prisma.country.findFirstOrThrow({ where: { code: "NG" } });

  async function upsertPersona(input: {
    orgId: string;
    orgType: "INDIVIDUAL" | "SUPPLIER";
    orgName: string;
    phone: string;
    fullName: string;
    title: string;
    role: "OPERATOR" | "LOWBED_PROVIDER" | "PDI_TECHNICIAN";
  }) {
    const org = await prisma.organisation.upsert({
      where: { id: input.orgId },
      update: { name: input.orgName },
      create: {
        id: input.orgId,
        type: input.orgType,
        name: input.orgName,
        countryId: country.id,
        cityId,
      },
    });
    const user = await prisma.user.upsert({
      where: { phoneE164: input.phone },
      update: { fullName: input.fullName, defaultOrgId: org.id },
      create: {
        phoneE164: input.phone,
        fullName: input.fullName,
        phoneVerifiedAt: new Date(),
        defaultOrgId: org.id,
      },
    });
    await prisma.orgMembership.upsert({
      where: { organisationId_userId: { organisationId: org.id, userId: user.id } },
      update: { status: "ACTIVE" },
      create: { organisationId: org.id, userId: user.id, title: input.title },
    });
    await ensureRoleAssignment(user.id, org.id, input.role);
    return user;
  }

  const operator = await upsertPersona({
    orgId: "org_operator_demo",
    orgType: "INDIVIDUAL",
    orgName: "Demo Operator (individual)",
    phone: "+2348000000010",
    fullName: "Demo Operator — Musa Ibrahim",
    title: "Operator",
    role: "OPERATOR",
  });
  await prisma.operatorProfile.updateMany({
    where: { id: "operator_demo_cat320" },
    data: { userId: operator.id },
  });

  const technician = await upsertPersona({
    orgId: "org_technician_demo",
    orgType: "INDIVIDUAL",
    orgName: "Demo PDI Technician (individual)",
    phone: "+2348000000011",
    fullName: "Demo PDI Technician — Grace Okoro",
    title: "PDI Technician",
    role: "PDI_TECHNICIAN",
  });
  await prisma.technicianProfile.updateMany({
    where: { id: "technician_demo_01" },
    data: { userId: technician.id },
  });

  await upsertPersona({
    orgId: "org_lowbed_demo",
    orgType: "SUPPLIER",
    orgName: "Demo Lowbed Provider Ltd",
    phone: "+2348000000013",
    fullName: "Demo Lowbed Provider",
    title: "Lowbed Provider",
    role: "LOWBED_PROVIDER",
  });
}

/**
 * Mining operating vertical fixtures (synthetic).
 *
 * Extends the platform's existing customer / supplier / operator / lowbed / PDI /
 * booking entities with a mining project, a mine site, structured site
 * requirements, mining-eligible machines, mining-capable operators, a shift
 * template, an active booking with shift / production / downtime records, a
 * compliance blocker, a maintenance event, an open change order and a completed
 * operation. Every record is clearly labelled synthetic and created by id /
 * natural key so the seed stays idempotent.
 */
async function seedMining(input: {
  cityId: string;
  adminUserId: string;
  customerOrgId: string;
  customerUserId: string;
  supplierProfileId: string;
}) {
  const { cityId, adminUserId, customerOrgId, customerUserId, supplierProfileId } = input;
  const now = Date.now();
  const day = 86_400_000;

  const excavatorCat = await prisma.machineCategory.findUniqueOrThrow({ where: { code: "EXCAVATOR" } });
  const excavatorClass = await prisma.machineClass.findFirstOrThrow({ where: { categoryId: excavatorCat.id, code: "20T" } });

  // --- Mining equipment categories & classes --------------------------------
  const adtCat = await prisma.machineCategory.upsert({
    where: { code: "ARTICULATED_DUMP_TRUCK" },
    update: { name: "Articulated Dump Truck", sortOrder: 20 },
    create: { code: "ARTICULATED_DUMP_TRUCK", name: "Articulated Dump Truck", sortOrder: 20 },
  });
  const drillCat = await prisma.machineCategory.upsert({
    where: { code: "DRILL_RIG" },
    update: { name: "Drill Rig", sortOrder: 21 },
    create: { code: "DRILL_RIG", name: "Drill Rig", sortOrder: 21 },
  });
  const adtClass = await prisma.machineClass.upsert({
    where: { categoryId_code: { categoryId: adtCat.id, code: "40T" } },
    update: { name: "40-ton payload", tonnageMin: 36, tonnageMax: 44 },
    create: { categoryId: adtCat.id, code: "40T", name: "40-ton payload", tonnageMin: 36, tonnageMax: 44 },
  });
  const drillClass = await prisma.machineClass.upsert({
    where: { categoryId_code: { categoryId: drillCat.id, code: "STD" } },
    update: { name: "Standard production drill" },
    create: { categoryId: drillCat.id, code: "STD", name: "Standard production drill" },
  });

  // Unit-aware capability definitions (never a bare "capacity").
  const payloadSpec = await prisma.specDefinition.upsert({
    where: { code: "PAYLOAD_CAPACITY_T" },
    update: { name: "Payload capacity", unit: "t", dataType: "NUMBER", sortOrder: 10 },
    create: { code: "PAYLOAD_CAPACITY_T", name: "Payload capacity", unit: "t", dataType: "NUMBER", sortOrder: 10 },
  });
  const powerSpec = await prisma.specDefinition.upsert({
    where: { code: "ENGINE_POWER_KW" },
    update: { name: "Engine power", unit: "kW", dataType: "NUMBER", sortOrder: 11 },
    create: { code: "ENGINE_POWER_KW", name: "Engine power", unit: "kW", dataType: "NUMBER", sortOrder: 11 },
  });

  // --- Mining-eligible machines --------------------------------------------
  // Reuse the demo excavator as mining-eligible (it already has an
  // owner-mandated operator) rather than duplicating a construction listing.
  await prisma.machine.updateMany({
    where: { id: "machine_demo_cat320" },
    data: {
      availableForMining: true,
      miningNotes: "Synthetic — suitable for open-pit loading; wet-season access subject to haul-road condition.",
    },
  });

  const adt = await prisma.machine.upsert({
    where: { id: "machine_mining_adt40" },
    update: { status: "PUBLISHED", availableForMining: true },
    create: {
      id: "machine_mining_adt40",
      supplierProfileId,
      categoryId: adtCat.id,
      classId: adtClass.id,
      title: "40-ton Articulated Dump Truck (Synthetic)",
      description: "Six-wheel-drive ADT for wet and dry-season haulage on mine sites.",
      year: 2022,
      serialNumber: "ADT40-DEMO-001",
      status: "PUBLISHED",
      operatorLockRule: "NONE",
      minRentalDays: 7,
      primaryCityId: cityId,
      availableForConstruction: false,
      availableForMining: true,
      miningNotes: "Synthetic — best suited to sealed or well-graded haul roads.",
      publishedAt: new Date(),
    },
  });
  await prisma.machineRateCard.upsert({
    where: { id: "rate_mining_adt40" },
    update: {},
    create: {
      id: "rate_mining_adt40",
      machineId: adt.id,
      currencyCode: "NGN",
      dailyRateMinor: 52000000n, // ₦520,000
      weeklyRateMinor: 320000000n,
      minRentalDays: 7,
      effectiveFrom: new Date(),
      createdById: adminUserId,
    },
  });
  for (const [specId, value] of [
    [payloadSpec.id, 40],
    [powerSpec.id, 380],
  ] as const) {
    await prisma.machineSpecValue.upsert({
      where: { machineId_specDefinitionId: { machineId: adt.id, specDefinitionId: specId } },
      update: { valueNumber: value },
      create: { machineId: adt.id, specDefinitionId: specId, valueNumber: value },
    });
  }

  const drill = await prisma.machine.upsert({
    where: { id: "machine_mining_drill" },
    update: { status: "PUBLISHED" },
    create: {
      id: "machine_mining_drill",
      supplierProfileId,
      categoryId: drillCat.id,
      classId: drillClass.id,
      title: "Production Blast-hole Drill Rig (Synthetic)",
      description: "Crawler-mounted production drill for open-pit blast-hole patterns.",
      year: 2021,
      status: "PUBLISHED",
      operatorLockRule: "NONE",
      minRentalDays: 14,
      primaryCityId: cityId,
      availableForConstruction: false,
      availableForMining: true,
      miningNotes: "Synthetic — open-pit benches only; needs drill-operator certification.",
      publishedAt: new Date(),
    },
  });
  await prisma.machineRateCard.upsert({
    where: { id: "rate_mining_drill" },
    update: {},
    create: {
      id: "rate_mining_drill",
      machineId: drill.id,
      currencyCode: "NGN",
      dailyRateMinor: 78000000n, // ₦780,000
      weeklyRateMinor: 480000000n,
      minRentalDays: 14,
      effectiveFrom: new Date(),
      createdById: adminUserId,
    },
  });

  // --- Mining-capable operators --------------------------------------------
  const haulOperator = await prisma.operatorProfile.upsert({
    where: { id: "operator_mining_haul01" },
    update: { status: "VERIFIED", isPublic: true, primaryCityId: cityId },
    create: {
      id: "operator_mining_haul01",
      fullName: "Demo Mining Operator — Haulage (Synthetic)",
      phoneE164: "+2348000000030",
      status: "VERIFIED",
      isPublic: true,
      headline: "Articulated dump truck operator · open-pit haulage",
      summary: "Synthetic profile — nine years of open-pit haulage on granite and limestone operations.",
      yearsExperience: 9,
      miningExperienceYears: 7,
      remoteSiteAvailable: true,
      miningSiteTypes: ["OPEN_PIT", "QUARRY"],
      languages: ["English", "Hausa"],
      availabilityStatus: "AVAILABLE",
      primaryCityId: cityId,
      verifiedAt: new Date(),
    },
  });
  await prisma.operatorMachineClass.upsert({
    where: { operatorProfileId_classId: { operatorProfileId: haulOperator.id, classId: adtClass.id } },
    update: {},
    create: { operatorProfileId: haulOperator.id, classId: adtClass.id },
  });
  await prisma.operatorRate.upsert({
    where: { id: "rate_operator_mining_haul01" },
    update: {},
    create: {
      id: "rate_operator_mining_haul01",
      operatorProfileId: haulOperator.id,
      currencyCode: "NGN",
      dailyRateMinor: 4200000n, // ₦42,000/day
      effectiveFrom: new Date(),
      createdById: adminUserId,
    },
  });
  await prisma.operatorMiningExperience.upsert({
    where: { id: "opexp_haul01" },
    update: {},
    create: {
      id: "opexp_haul01",
      operatorProfileId: haulOperator.id,
      siteType: "OPEN_PIT",
      role: "Haul truck operator",
      machineClasses: ["ARTICULATED_DUMP_TRUCK"],
      startedAt: new Date("2017-01-01"),
      verified: true,
    },
  });

  const loadOperator = await prisma.operatorProfile.upsert({
    where: { id: "operator_mining_load01" },
    update: { status: "VERIFIED", isPublic: true, primaryCityId: cityId },
    create: {
      id: "operator_mining_load01",
      fullName: "Demo Mining Operator — Loading (Synthetic)",
      phoneE164: "+2348000000032",
      status: "VERIFIED",
      isPublic: true,
      headline: "Excavator operator · mine loading & earthworks",
      summary: "Synthetic profile — eleven years loading ore and overburden on quarry benches.",
      yearsExperience: 11,
      miningExperienceYears: 6,
      remoteSiteAvailable: true,
      miningSiteTypes: ["QUARRY", "OPEN_PIT"],
      languages: ["English"],
      availabilityStatus: "AVAILABLE",
      primaryCityId: cityId,
      verifiedAt: new Date(),
    },
  });
  await prisma.operatorMachineClass.upsert({
    where: { operatorProfileId_classId: { operatorProfileId: loadOperator.id, classId: excavatorClass.id } },
    update: {},
    create: { operatorProfileId: loadOperator.id, classId: excavatorClass.id },
  });
  await prisma.operatorMiningExperience.upsert({
    where: { id: "opexp_load01" },
    update: {},
    create: {
      id: "opexp_load01",
      operatorProfileId: loadOperator.id,
      siteType: "QUARRY",
      role: "Loading unit operator",
      machineClasses: ["EXCAVATOR"],
      startedAt: new Date("2015-06-01"),
      verified: true,
    },
  });

  // --- Mining project & site -----------------------------------------------
  const project = await prisma.miningProject.upsert({
    where: { id: "mining_project_demo" },
    update: { status: "ACTIVE" },
    create: {
      id: "mining_project_demo",
      reference: "MP-DEMO01",
      name: "Demo Granite Quarry Expansion (Synthetic)",
      customerOrgId,
      status: "ACTIVE",
      currencyCode: "NGN",
      startDate: new Date(now - 5 * day),
      expectedEndDate: new Date(now + 85 * day),
      cityId,
      procApprovalRequired: true,
      primaryContactName: "Demo Project Manager",
      primaryContactPhone: CONTRACTOR_PHONE,
      operationalContactName: "Demo Operations Coordinator",
      operationalContactPhone: "+2348000000033",
      notes: "Synthetic demonstration project — not a real customer engagement.",
      constraints: "Blasting windows 12:00–14:00 only; no haulage on wet haul roads.",
      createdById: customerUserId,
    },
  });

  const site = await prisma.mineSite.upsert({
    where: { id: "mine_site_demo" },
    update: {},
    create: {
      id: "mine_site_demo",
      projectId: project.id,
      organisationId: customerOrgId,
      name: "Demo Quarry Site (Synthetic)",
      addressLine: "Off Kuje Road, Federal Capital Territory",
      cityId,
      region: "FCT",
      countryCode: "NG",
      latitude: 8.8833,
      longitude: 7.2333,
      accessInstructions: "Report to the gatehouse; escort required beyond the weighbridge.",
      restrictedAccess: true,
      operatingHours: "06:00–18:00, Mon–Sat",
      shiftWindows: "Day 06:00–18:00; Night 18:00–06:00",
      emergencyContactName: "Demo Site Safety Officer",
      emergencyContactPhone: "+2348000000031",
      inductionRequired: true,
      ppeRequirements: ["Hard hat", "Hi-vis vest", "Steel-toe boots", "Safety glasses"],
      medicalRequirements: "Site medical fitness certificate",
      permitRequirements: "Valid blast-hole drilling permit for drill rigs",
      accommodationNotes: "Site camp accommodation available on request",
      transportNotes: "4x4 crew transport from Abuja recommended",
      connectivityNotes: "Patchy mobile coverage; record capture should tolerate intermittent sync",
      ownership: "CUSTOMER_OWNED",
      createdById: customerUserId,
    },
  });

  // --- Structured site requirements (incl. deliberate compliance blockers) --
  const requirements: Array<{
    id: string;
    requirementType: "INDUCTION" | "PPE" | "MEDICAL_FITNESS" | "EQUIPMENT_PERMIT" | "SAFETY_CERTIFICATE";
    title: string;
    status: "PENDING" | "VERIFIED" | "EXPIRED" | "REJECTED";
    isMandatory: boolean;
    expiresAt?: Date;
  }> = [
    { id: "req_demo_induction", requirementType: "INDUCTION", title: "Site induction (Synthetic)", status: "PENDING", isMandatory: true },
    { id: "req_demo_ppe", requirementType: "PPE", title: "PPE compliance (Synthetic)", status: "VERIFIED", isMandatory: true },
    { id: "req_demo_medical", requirementType: "MEDICAL_FITNESS", title: "Medical fitness (Synthetic)", status: "EXPIRED", isMandatory: true, expiresAt: new Date(now - 10 * day) },
    { id: "req_demo_permit", requirementType: "EQUIPMENT_PERMIT", title: "Drill rig blast-hole permit (Synthetic)", status: "PENDING", isMandatory: false },
  ];
  for (const r of requirements) {
    await prisma.mineSiteRequirement.upsert({
      where: { id: r.id },
      update: { status: r.status, isMandatory: r.isMandatory, expiresAt: r.expiresAt ?? null },
      create: {
        id: r.id,
        mineSiteId: site.id,
        requirementType: r.requirementType,
        scope: "SITE",
        title: r.title,
        isMandatory: r.isMandatory,
        status: r.status,
        expiresAt: r.expiresAt ?? null,
      },
    });
  }

  // --- Shift templates ------------------------------------------------------
  await prisma.miningShiftTemplate.upsert({
    where: { id: "shift_tpl_day" },
    update: {},
    create: {
      id: "shift_tpl_day",
      projectId: project.id,
      organisationId: customerOrgId,
      name: "Day shift",
      startTime: "06:00",
      endTime: "18:00",
      breakMinutes: 60,
      isNight: false,
      overtimeAfterHours: 10,
      shiftPremiumPct: 0,
      maxScheduledHours: 12,
    },
  });
  await prisma.miningShiftTemplate.upsert({
    where: { id: "shift_tpl_night" },
    update: {},
    create: {
      id: "shift_tpl_night",
      projectId: project.id,
      organisationId: customerOrgId,
      name: "Night shift",
      startTime: "18:00",
      endTime: "06:00",
      breakMinutes: 45,
      isNight: true,
      overtimeAfterHours: 9,
      shiftPremiumPct: 15,
      maxScheduledHours: 12,
    },
  });

  // Live demo operations (an active booking with shift / production / downtime
  // records, an open change order and a completed operation) are opt-in, exactly
  // like the demo personas. A routine seed — and the end-to-end test fixture —
  // must not pre-create a non-terminal booking: that would hold the shared demo
  // lowbed / technician and consume the pilot's concurrent-booking cap, blocking
  // real construction bookings.
  if (process.env.SEED_DEMO_PERSONAS !== "true") {
    console.log("[seed] mining vertical seeded (reference data; demo operations opt-in via SEED_DEMO_PERSONAS=true).");
    return;
  }

  // --- Active mining booking + operational records --------------------------
  const activeBooking = await prisma.booking.upsert({
    where: { id: "booking_mining_demo_active" },
    update: { status: "DELIVERED" },
    create: {
      id: "booking_mining_demo_active",
      reference: "ABJ-MIN001",
      customerUserId,
      customerOrgId,
      cityId,
      vertical: "MINING",
      miningProjectId: project.id,
      mineSiteId: site.id,
      machineId: adt.id,
      operatorSource: "PLATFORM",
      operatorProfileId: haulOperator.id,
      lowbedVehicleId: "lowbed_demo_01",
      technicianProfileId: "technician_demo_01",
      startAt: new Date(now - 2 * day),
      endAt: new Date(now + 28 * day),
      rentalDays: 30,
      fuelMode: "DRY",
      status: "DELIVERED",
      pdiRequired: true,
      currencyCode: "NGN",
      pricingSnapshotJson: {
        vertical: "MINING",
        pricingBasis: "PER_SHIFT",
        lines: [
          { code: "MINING_EQUIPMENT_HIRE", label: "Equipment hire", quantity: 30, unitAmountMinor: "26000000", amountMinor: "780000000" },
          { code: "MINING_OPERATOR", label: "Operator / crew", quantity: 30, unitAmountMinor: "4200000", amountMinor: "126000000" },
          { code: "MINING_MOBILISATION", label: "Lowbed & mobilisation", quantity: 1, unitAmountMinor: "60000000", amountMinor: "60000000" },
        ],
      },
      subtotalMinor: 966000000n,
      customerTotalMinor: 1004640000n,
      depositMinor: 234000000n,
      platformFeeMinor: 62660000n,
      supplierPayoutMinor: 725400000n,
      cancellationPolicyJson: { freeCancellationHours: 48, cancellationFeePct: 20 },
    },
  });
  await prisma.miningBookingProfile.upsert({
    where: { bookingId: activeBooking.id },
    update: {},
    create: {
      bookingId: activeBooking.id,
      pricingBasis: "PER_SHIFT",
      shiftTemplateId: "shift_tpl_day",
      shiftsPerDay: 2,
      expectedHoursPerDay: 22,
      standbyRateMinor: 1800000n,
      overtimeRateMinorPerHour: 4000000n,
      notes: "Synthetic mining booking for demonstration.",
    },
  });

  await prisma.miningShiftLog.upsert({
    where: { id: "shiftlog_demo_01" },
    update: {},
    create: {
      id: "shiftlog_demo_01",
      bookingId: activeBooking.id,
      machineId: adt.id,
      operatorProfileId: haulOperator.id,
      shiftTemplateId: "shift_tpl_day",
      shiftDate: new Date(now),
      shiftName: "Day",
      startAt: new Date(now),
      endAt: new Date(now + 12 * 3_600_000),
      breakMinutes: 60,
      operatingHours: 10.5,
      idleHours: 0.5,
      standbyHours: 1,
      meterStart: 1200,
      meterEnd: 1210.5,
      fuelIssuedLitres: 320,
      fuelConsumedLitres: 300,
      workArea: "Pit 2 — North face",
      weatherCondition: "Dry",
      safetyIncident: false,
      breakdownFlag: false,
      recordedById: customerUserId,
    },
  });
  await prisma.miningProductionRecord.upsert({
    where: { id: "prod_demo_01" },
    update: {},
    create: {
      id: "prod_demo_01",
      shiftLogId: "shiftlog_demo_01",
      bookingId: activeBooking.id,
      machineId: adt.id,
      productionDate: new Date(now),
      quantity: 1850.5,
      unit: "TONNES",
      workArea: "Pit 2 — North face",
      notes: "Synthetic production record.",
      recordedById: customerUserId,
    },
  });
  await prisma.miningDowntimeRecord.upsert({
    where: { id: "downtime_demo_01" },
    update: {},
    create: {
      id: "downtime_demo_01",
      bookingId: activeBooking.id,
      machineId: adt.id,
      type: "UNPLANNED",
      status: "RESOLVED",
      faultDescription: "Hydraulic hose failure on the hoist circuit (Synthetic).",
      severity: "MEDIUM",
      startedAt: new Date(now - 6 * 3_600_000),
      endedAt: new Date(now - 3.5 * 3_600_000),
      durationMinutes: 150,
      reportedById: adminUserId,
      acknowledgedById: adminUserId,
      technicianProfileId: "technician_demo_01",
      replacementDecided: false,
      customerNotified: true,
      resolutionNotes: "Hose replaced; machine returned to service.",
    },
  });
  // Planned maintenance on the drill (no booking) — demonstrates maintenance-due.
  await prisma.miningDowntimeRecord.upsert({
    where: { id: "downtime_demo_maintenance" },
    update: {},
    create: {
      id: "downtime_demo_maintenance",
      bookingId: null,
      machineId: drill.id,
      type: "PLANNED",
      status: "IN_PROGRESS",
      faultDescription: "Scheduled 500-hour service (Synthetic).",
      severity: "LOW",
      startedAt: new Date(now - 2 * 3_600_000),
      reportedById: adminUserId,
      replacementDecided: false,
      customerNotified: false,
    },
  });

  const events: Array<{ id: string; type: "DISPATCH_CONFIRMED" | "ARRIVED_MINE_SITE" | "SITE_INDUCTION_COMPLETED" | "SHIFT_START" | "SHIFT_END"; status: "DONE" | "PENDING"; reason?: string }> = [
    { id: "minevt_dispatch", type: "DISPATCH_CONFIRMED", status: "DONE", reason: "Mobilised from the Abuja yard." },
    { id: "minevt_arrived", type: "ARRIVED_MINE_SITE", status: "DONE" },
    { id: "minevt_induction", type: "SITE_INDUCTION_COMPLETED", status: "PENDING", reason: "Induction booking pending with the site safety officer." },
    { id: "minevt_shiftstart", type: "SHIFT_START", status: "DONE" },
    { id: "minevt_shiftend", type: "SHIFT_END", status: "DONE" },
  ];
  for (const e of events) {
    await prisma.miningOperationalEvent.upsert({
      where: { id: e.id },
      update: { status: e.status },
      create: {
        id: e.id,
        bookingId: activeBooking.id,
        projectId: project.id,
        mineSiteId: site.id,
        type: e.type,
        status: e.status,
        actorUserId: adminUserId,
        reason: e.reason ?? null,
      },
    });
  }

  // Open change order / extension request awaiting customer approval.
  await prisma.miningChangeOrder.upsert({
    where: { id: "co_demo_01" },
    update: {},
    create: {
      id: "co_demo_01",
      reference: "MCO-DEMO01",
      bookingId: activeBooking.id,
      projectId: project.id,
      requestedById: customerUserId,
      reason: "Extend the hire by 7 days and add a night shift.",
      status: "AWAITING_CUSTOMER",
      changeJson: { fields: ["endAt", "shiftsPerDay"], endAt: new Date(now + 35 * day) } as Prisma.InputJsonValue,
      originalSnapshotJson: {
        startAt: new Date(now - 2 * day),
        endAt: new Date(now + 28 * day),
        customerTotalMinor: "1004640000",
      } as Prisma.InputJsonValue,
      paymentImpactMinor: 234000000n,
    },
  });
  await prisma.miningChangeOrderEvent.upsert({
    where: { id: "coev_demo_01" },
    update: {},
    create: { id: "coev_demo_01", changeOrderId: "co_demo_01", actorUserId: customerUserId, action: "requested", note: "Extend the hire by 7 days and add a night shift." },
  });

  // --- Completed mining operation (for utilisation / finance reporting) ------
  const completedBooking = await prisma.booking.upsert({
    where: { id: "booking_mining_demo_completed" },
    update: { status: "COMPLETED" },
    create: {
      id: "booking_mining_demo_completed",
      reference: "ABJ-MIN002",
      customerUserId,
      customerOrgId,
      cityId,
      vertical: "MINING",
      miningProjectId: project.id,
      mineSiteId: site.id,
      machineId: drill.id,
      operatorSource: "PLATFORM",
      operatorProfileId: loadOperator.id,
      lowbedVehicleId: "lowbed_demo_01",
      startAt: new Date(now - 40 * day),
      endAt: new Date(now - 12 * day),
      rentalDays: 28,
      fuelMode: "DRY",
      status: "COMPLETED",
      pdiRequired: true,
      currencyCode: "NGN",
      pricingSnapshotJson: {
        vertical: "MINING",
        pricingBasis: "DAILY",
        lines: [
          { code: "MINING_EQUIPMENT_HIRE", label: "Equipment hire", quantity: 28, unitAmountMinor: "78000000", amountMinor: "2184000000" },
          { code: "MINING_MOBILISATION", label: "Lowbed & mobilisation", quantity: 1, unitAmountMinor: "90000000", amountMinor: "90000000" },
        ],
      },
      subtotalMinor: 2274000000n,
      customerTotalMinor: 2364960000n,
      depositMinor: 655200000n,
      platformFeeMinor: 242882000n,
      supplierPayoutMinor: 2031120000n,
      completedAt: new Date(now - 12 * day),
      cancellationPolicyJson: { freeCancellationHours: 48, cancellationFeePct: 20 },
    },
  });
  await prisma.miningBookingProfile.upsert({
    where: { bookingId: completedBooking.id },
    update: {},
    create: {
      bookingId: completedBooking.id,
      pricingBasis: "DAILY",
      shiftsPerDay: 1,
      expectedHoursPerDay: 11,
      notes: "Synthetic completed mining booking.",
    },
  });

  console.log("[seed] mining vertical seeded.");
}

/**
 * Synthetic customer-organisation workspace (multi-user accounts). Additive and
 * idempotent: it attaches organisation roles and teammates to the existing
 * synthetic `org_contractor_demo` organisation so the member-management,
 * permission-matrix and maker-checker flows are demonstrable.
 *
 * Clearly labelled synthetic: the pending invitation uses a fixed, non-secret
 * token hash and an example.com email that no real user can authenticate as.
 */
async function seedOrganisationWorkspace(input: {
  cityId: string;
  ownerUserId: string;
  contractorOrgId: string;
}) {
  const { cityId, ownerUserId, contractorOrgId } = input;
  const day = 86_400_000;

  // The existing demo customer becomes the organisation owner.
  await prisma.orgMembership.update({
    where: { organisationId_userId: { organisationId: contractorOrgId, userId: ownerUserId } },
    data: {
      role: "ORGANISATION_OWNER",
      title: "Organisation Owner",
      acceptedAt: new Date(),
      joinedAt: new Date(),
    },
  });
  await ensureRoleAssignment(ownerUserId, contractorOrgId, "ORGANISATION_OWNER");

  // A finance reviewer: can view financials, may never move money.
  const financeUser = await prisma.user.upsert({
    where: { phoneE164: ORG_FINANCE_PHONE },
    update: { fullName: "Demo Finance Reviewer", defaultOrgId: contractorOrgId },
    create: {
      phoneE164: ORG_FINANCE_PHONE,
      fullName: "Demo Finance Reviewer",
      phoneVerifiedAt: new Date(),
      defaultOrgId: contractorOrgId,
    },
  });
  await prisma.orgMembership.upsert({
    where: { organisationId_userId: { organisationId: contractorOrgId, userId: financeUser.id } },
    update: { status: "ACTIVE", role: "FINANCE_REVIEWER" },
    create: {
      organisationId: contractorOrgId,
      userId: financeUser.id,
      status: "ACTIVE",
      role: "FINANCE_REVIEWER",
      title: "Finance Reviewer",
      acceptedAt: new Date(),
      joinedAt: new Date(),
    },
  });
  await ensureRoleAssignment(financeUser.id, contractorOrgId, "FINANCE_REVIEWER");

  // A read-only stakeholder: sees the workspace, approves nothing.
  const stakeholderUser = await prisma.user.upsert({
    where: { phoneE164: ORG_STAKEHOLDER_PHONE },
    update: { fullName: "Demo Stakeholder (Read-only)", defaultOrgId: contractorOrgId },
    create: {
      phoneE164: ORG_STAKEHOLDER_PHONE,
      fullName: "Demo Stakeholder (Read-only)",
      phoneVerifiedAt: new Date(),
      defaultOrgId: contractorOrgId,
    },
  });
  await prisma.orgMembership.upsert({
    where: { organisationId_userId: { organisationId: contractorOrgId, userId: stakeholderUser.id } },
    update: { status: "ACTIVE", role: "READ_ONLY_STAKEHOLDER" },
    create: {
      organisationId: contractorOrgId,
      userId: stakeholderUser.id,
      status: "ACTIVE",
      role: "READ_ONLY_STAKEHOLDER",
      title: "Read-only Stakeholder",
      acceptedAt: new Date(),
      joinedAt: new Date(),
    },
  });
  await ensureRoleAssignment(stakeholderUser.id, contractorOrgId, "READ_ONLY_STAKEHOLDER");

  // One pending invitation (synthetic). The raw token is not stored; this fixed
  // hash is a labelled fixture and cannot be accepted without the matching email.
  const invitationTokenHash = createHash("sha256").update("seed-org-invitation-pending").digest("hex");
  await prisma.organisationInvitation.upsert({
    where: { tokenHash: invitationTokenHash },
    update: { status: "PENDING", expiresAt: new Date(Date.now() + 14 * day) },
    create: {
      organisationId: contractorOrgId,
      email: "seed.invitee@demo-contractor.example",
      role: "PROJECT_MANAGER",
      tokenHash: invitationTokenHash,
      invitedById: ownerUserId,
      expiresAt: new Date(Date.now() + 14 * day),
    },
  });

  // A quote awaiting organisation approval (inert: no hold, no shared resource).
  await prisma.quoteSession.upsert({
    where: { id: "quote_org_demo_01" },
    update: {},
    create: {
      id: "quote_org_demo_01",
      customerUserId: ownerUserId,
      customerOrgId: contractorOrgId,
      cityId,
      status: "QUOTED",
      currentStep: 5,
      vertical: "MINING",
      miningProjectId: "mining_project_demo",
      pricingBasis: "DAILY",
      rentalDays: 14,
    },
  });

  console.log("[seed] organisation workspace seeded (synthetic).");
}

async function main() {
  console.log("[seed] locations…");
  const city = await seedLocations();
  console.log("[seed] catalogue…");
  await seedCatalogue();

  console.log("[seed] organisations & users…");
  const { adminUser, contractorOrg, supplierProfile, customerUser } = await seedOrganisationsAndUsers();

  console.log("[seed] policies…");
  await seedPolicies(city.id, adminUser.id);

  console.log("[seed] notification templates…");
  await seedNotificationTemplates();

  console.log("[seed] feature flags…");
  await seedFlags();

  console.log("[seed] pilot controls…");
  await seedPilotConfig(adminUser.id);

  // Mining operating vertical — clearly synthetic fixtures so the mining
  // dashboards, order builder and operations boards always have demonstrable
  // data. Idempotent (deterministic ids / natural keys).
  console.log("[seed] mining vertical…");
  await seedMining({
    cityId: city.id,
    adminUserId: adminUser.id,
    customerOrgId: contractorOrg.id,
    customerUserId: customerUser.id,
    supplierProfileId: supplierProfile.id,
  });

  // Customer-organisation workspace & multi-user accounts (additive; the
  // existing demo customer organisation gains roles, teammates and a pending
  // invitation so the workspace is demonstrable).
  console.log("[seed] organisation workspace…");
  await seedOrganisationWorkspace({
    cityId: city.id,
    ownerUserId: customerUser.id,
    contractorOrgId: contractorOrg.id,
  });

  // Presentation / demo personas are opt-in only, so a routine production seed
  // never creates extra demo logins.
  if (process.env.SEED_DEMO_PERSONAS === "true") {
    await seedDemoPersonas(city.id);
  }

  await prisma.auditEvent.create({
    data: {
      actorUserId: adminUser.id,
      action: "system.seeded",
      entityType: "System",
      entityId: "seed",
      sourceChannel: "SYSTEM",
      afterJson: { city: "ABUJA", serviceAreas: 11, policySet: "abuja-default@1" },
    },
  });

  console.log("[seed] done.");
}

main()
  .catch((err) => {
    console.error("[seed] failed", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
