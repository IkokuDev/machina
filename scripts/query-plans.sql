-- ---------------------------------------------------------------------------
-- Query-plan inspection (Workstream L).
--
-- Run against a database seeded with a REALISTIC row volume — on a near-empty
-- dev database the planner will (correctly) prefer sequential scans, which tells
-- you nothing. Usage:
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/query-plans.sql
--
-- What to look for in each plan:
--   * "Index Scan" / "Index Only Scan" on the named index (not "Seq Scan") once
--     the table has thousands of rows.
--   * "Heap Fetches: 0" on an Index Only Scan (visibility map warm).
--   * The estimated row count roughly matching the actual row count.
-- ---------------------------------------------------------------------------

\echo '== 1. Availability: machine booking conflict (findConflicts -> bookingConflict) =='
\echo '   expect Index Scan using booking_machineId_startAt_endAt_idx (or KeyLookup)'
EXPLAIN (ANALYZE, BUFFERS)
SELECT b.id, b.reference
FROM booking b
WHERE b."machineId" = (SELECT id FROM machine ORDER BY "createdAt" DESC LIMIT 1)
  AND b.status IN (
    'PENDING_CONFIRMATION','AWAITING_PAYMENT','PAID','PDI_PENDING',
    'DISPATCH_READY','IN_TRANSIT','DELIVERED','ACTIVE','COMPLETION_PENDING'
  )
  AND b."startAt" < now() + interval '30 days'
  AND b."endAt" > now()
LIMIT 1;

\echo '== 2. Availability: active hold conflict (findConflicts -> holdConflict) =='
\echo '   expect Index Scan using availability_hold_machineId_startAt_endAt_idx'
EXPLAIN (ANALYZE, BUFFERS)
SELECT h.id
FROM availability_hold h
WHERE h."machineId" = (SELECT id FROM machine ORDER BY "createdAt" DESC LIMIT 1)
  AND h.status IN ('ACTIVE','CONFIRMED')
  AND h."startAt" < now() + interval '30 days'
  AND h."endAt" > now()
LIMIT 1;

\echo '== 3. Public machine search (status + verified supplier, newest first) =='
\echo '   expect Index Scan using machine_status_createdAt_idx + nested loop to supplier_profile'
EXPLAIN (ANALYZE, BUFFERS)
SELECT m.id
FROM machine m
JOIN supplier_profile sp ON sp.id = m."supplierProfileId"
WHERE m.status = 'PUBLISHED'
  AND sp.status = 'VERIFIED'
ORDER BY m."createdAt" DESC, m.id DESC
LIMIT 21;

\echo '== 4. Customer booking list (cursor order: createdAt desc, id desc) =='
\echo '   expect Index Scan using booking_customerUserId_createdAt_idx'
EXPLAIN (ANALYZE, BUFFERS)
SELECT b.id
FROM booking b
WHERE b."customerUserId" = (
  SELECT "customerUserId" FROM booking GROUP BY 1 ORDER BY count(*) DESC LIMIT 1
)
ORDER BY b."createdAt" DESC, b.id DESC
LIMIT 21;

\echo '== 5. Customer quote list (cursor order: updatedAt desc, id desc) =='
\echo '   expect Index Scan using quote_session_customerUserId_updatedAt_idx'
EXPLAIN (ANALYZE, BUFFERS)
SELECT q.id
FROM quote_session q
WHERE q."customerUserId" = (
  SELECT "customerUserId" FROM quote_session GROUP BY 1 ORDER BY count(*) DESC LIMIT 1
)
ORDER BY q."updatedAt" DESC, q.id DESC
LIMIT 21;

\echo '== 6. Admin payout queue (status filter + newest first) =='
\echo '   expect Index Scan using payout_status_createdAt_idx'
EXPLAIN (ANALYZE, BUFFERS)
SELECT p.id
FROM payout p
WHERE p.status = 'PENDING'
ORDER BY p."createdAt" DESC, p.id DESC
LIMIT 21;

\echo '== 7. Lowbed availability by city (status + primaryCity) =='
\echo '   expect Index Scan using lowbed_vehicle_status_primaryCityId_idx'
EXPLAIN (ANALYZE, BUFFERS)
SELECT l.id
FROM lowbed_vehicle l
WHERE l.status = 'AVAILABLE'
  AND l."primaryCityId" IS NOT NULL
ORDER BY l."createdAt" DESC, l.id DESC
LIMIT 21;
