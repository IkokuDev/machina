-- CreateIndex
CREATE INDEX "quote_session_customerUserId_updatedAt_idx" ON "quote_session"("customerUserId", "updatedAt");

-- CreateIndex
CREATE INDEX "quote_session_updatedAt_idx" ON "quote_session"("updatedAt");

-- CreateIndex
CREATE INDEX "site_location_organisationId_createdAt_idx" ON "site_location"("organisationId", "createdAt");

-- CreateIndex
CREATE INDEX "site_location_createdById_createdAt_idx" ON "site_location"("createdById", "createdAt");
