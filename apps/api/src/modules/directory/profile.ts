/**
 * Customer-safe operator profile projections (UX correction §5.3, §5.4, §7).
 *
 * These mappers exist so the public directory can never accidentally leak
 * private fields: whatever a caller selects from the database, only the fields
 * whitelisted here reach a customer. Phone numbers, credential documents
 * (`assetId`/`number`) and admin-only `adminNotes` are deliberately absent.
 */

/** A rating is only meaningful once an operator has completed enough jobs. */
export const MIN_RATED_JOBS = 3;

export interface OperatorReliabilityInput {
  completedJobs: number;
  ratingSum: number;
  ratingCount: number;
}

export interface PublicRating {
  rating: number | null;
  ratingLabel: string | null;
  reviewCount: number;
}

/**
 * Publish a rating only when there is enough evidence; otherwise return an
 * honest "not yet rated" label rather than implying a zero-quality score.
 */
export function publicRating(o: OperatorReliabilityInput): PublicRating {
  if (o.completedJobs < MIN_RATED_JOBS || o.ratingCount <= 0) {
    return { rating: null, ratingLabel: o.completedJobs === 0 ? "New operator" : "Not yet rated", reviewCount: o.ratingCount };
  }
  return { rating: Math.round((o.ratingSum / o.ratingCount) * 10) / 10, ratingLabel: null, reviewCount: o.ratingCount };
}

export interface OperatorCardSource extends OperatorReliabilityInput {
  id: string;
  fullName: string;
  headline: string | null;
  status: string;
  availabilityStatus: string;
  yearsExperience: number | null;
  photoAssetId: string | null;
  supplierProfile: { displayName: string } | null;
  rates: { dailyRateMinor: bigint; currencyCode: string }[];
  competencies: { class: { code: string; name: string } }[];
  serviceAreas: { serviceArea: { code: string; name: string } }[];
}

export interface OperatorProfileSource extends OperatorCardSource {
  summary: string | null;
  languages: string[];
  responseMinutes: number | null;
  lastActiveAt: Date | null;
  verifiedAt: Date | null;
  experiences: {
    projectType: string;
    role: string;
    startedAt: Date | null;
    endedAt: Date | null;
    machineClasses: string[];
    description: string | null;
    verified: boolean;
  }[];
  credentials: { credentialType: string; status: string; expiresAt: Date | null }[];
  reviews: { rating: number; comment: string | null; createdAt: Date }[];
}

/** The compact card shown in operator lists and the order builder (§5.3). */
export function operatorCard(o: OperatorCardSource) {
  const rating = publicRating(o);
  return {
    id: o.id,
    fullName: o.fullName,
    headline: o.headline,
    status: o.status,
    verified: o.status === "VERIFIED",
    availabilityStatus: o.availabilityStatus,
    yearsExperience: o.yearsExperience,
    photoUrl: o.photoAssetId ? `/v1/assets/${o.photoAssetId}/content` : null,
    supplier: o.supplierProfile?.displayName ?? null,
    dailyRateMinor: o.rates[0]?.dailyRateMinor ?? null,
    currencyCode: o.rates[0]?.currencyCode ?? "NGN",
    competencies: o.competencies.map((c) => ({ code: c.class.code, name: c.class.name })),
    serviceAreas: o.serviceAreas.map((s) => ({ code: s.serviceArea.code, name: s.serviceArea.name })),
    rating: rating.rating,
    ratingLabel: rating.ratingLabel,
    reviewCount: rating.reviewCount,
    completedJobs: o.completedJobs,
  };
}

/**
 * The full customer-facing profile (§5.2). Only safe, customer-relevant
 * information is exposed: credential *type* and verification state, never the
 * document itself or the operator's private contact details.
 */
export function operatorProfile(o: OperatorProfileSource) {
  const rating = publicRating(o);
  return {
    ...operatorCard(o),
    summary: o.summary,
    languages: o.languages,
    responseMinutes: o.responseMinutes,
    lastActiveAt: o.lastActiveAt,
    verifiedAt: o.verifiedAt,
    reliability: {
      completedJobs: o.completedJobs,
      reviewCount: rating.reviewCount,
      rating: rating.rating,
      ratingLabel: rating.ratingLabel,
    },
    experiences: o.experiences.map((e) => ({
      projectType: e.projectType,
      role: e.role,
      startedAt: e.startedAt,
      endedAt: e.endedAt,
      machineClasses: e.machineClasses,
      description: e.description,
      verified: e.verified,
    })),
    credentials: o.credentials.map((c) => ({
      credentialType: c.credentialType,
      verified: c.status === "APPROVED",
      expiresAt: c.expiresAt,
      expired: c.expiresAt !== null && c.expiresAt.getTime() < Date.now(),
    })),
    reviews: o.reviews.map((r) => ({ rating: r.rating, comment: r.comment, createdAt: r.createdAt })),
  };
}
