-- CreateIndex
CREATE INDEX "audit_event_createdAt_idx" ON "audit_event"("createdAt");

-- CreateIndex
CREATE INDEX "booking_customerUserId_createdAt_idx" ON "booking"("customerUserId", "createdAt");

-- CreateIndex
CREATE INDEX "booking_createdAt_idx" ON "booking"("createdAt");

-- CreateIndex
CREATE INDEX "lowbed_vehicle_status_primaryCityId_idx" ON "lowbed_vehicle"("status", "primaryCityId");

-- CreateIndex
CREATE INDEX "machine_status_createdAt_idx" ON "machine"("status", "createdAt");

-- CreateIndex
CREATE INDEX "operator_profile_primaryCityId_status_idx" ON "operator_profile"("primaryCityId", "status");

-- CreateIndex
CREATE INDEX "payout_status_createdAt_idx" ON "payout"("status", "createdAt");

-- CreateIndex
CREATE INDEX "supplier_profile_organisationId_createdAt_idx" ON "supplier_profile"("organisationId", "createdAt");
