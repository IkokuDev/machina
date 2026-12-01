-- Workstream E: geospatial (service-area centroids, site pinning, mobilisation
-- distance). Additive only. Existing rows keep NULL coordinates / distance and
-- are treated as "not yet geocoded" — no behaviour change until a site is pinned.

-- CreateEnum
CREATE TYPE "DistanceSource" AS ENUM ('PROVIDER', 'MANUAL');

-- AlterTable: service-area centroid + coverage radius enable derived membership.
ALTER TABLE "service_area"
  ADD COLUMN "latitude" DECIMAL(9,6),
  ADD COLUMN "longitude" DECIMAL(9,6),
  ADD COLUMN "radiusKm" DECIMAL(6,2);

-- AlterTable: pinned site coordinates + resolved mobilisation distance on a quote.
ALTER TABLE "quote_session"
  ADD COLUMN "siteLatitude" DECIMAL(9,6),
  ADD COLUMN "siteLongitude" DECIMAL(9,6),
  ADD COLUMN "distanceKm" DECIMAL(8,2),
  ADD COLUMN "distanceZoneId" TEXT,
  ADD COLUMN "distanceSource" "DistanceSource";
