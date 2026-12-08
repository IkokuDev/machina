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

const prisma = new PrismaClient();

const ADMIN_PHONE = process.env.SEED_ADMIN_PHONE ?? "+2348000000001";
const CONTRACTOR_PHONE = process.env.SEED_CONTRACTOR_PHONE ?? "+2348000000002";
const SUPPLIER_PHONE = process.env.SEED_SUPPLIER_PHONE ?? "+2348000000003";
// A second platform finance user so dual-control approvals (Workstream F) can be
// exercised: one user requests a payout release / refund, a different one approves.
const FINANCE_PHONE = process.env.SEED_FINANCE_PHONE ?? "+2348000000012";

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

  return { adminUser, platformOrg, contractorOrg, supplierOrg, supplierProfile };
}

async function ensureRoleAssignment(userId: string, organisationId: string | null, role: "SUPER_ADMIN" | "FINANCE_ADMIN" | "COMPANY_ADMIN" | "CUSTOMER" | "MACHINE_OWNER" | "OPERATOR" | "LOWBED_PROVIDER" | "PDI_TECHNICIAN") {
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

async function main() {
  console.log("[seed] locations…");
  const city = await seedLocations();
  console.log("[seed] catalogue…");
  await seedCatalogue();

  console.log("[seed] organisations & users…");
  const { adminUser } = await seedOrganisationsAndUsers();

  console.log("[seed] policies…");
  await seedPolicies(city.id, adminUser.id);

  console.log("[seed] notification templates…");
  await seedNotificationTemplates();

  console.log("[seed] feature flags…");
  await seedFlags();

  console.log("[seed] pilot controls…");
  await seedPilotConfig(adminUser.id);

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
