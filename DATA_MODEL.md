# Data Model Documentation

## Abuja Heavy Machinery & Mobilisation Platform

---

## 1. Entity Relationship Diagram (ERD) - Overview

```mermaid
erDiagram
    %% Core Identity
    USER ||--o{ ORG_MEMBERSHIP : "belongs to"
    USER ||--o{ ROLE_ASSIGNMENT : "has"
    ORGANISATION ||--o{ ORG_MEMBERSHIP : "has members"
    ORGANISATION ||--o| SUPPLIER_PROFILE : "may be supplier"
    
    %% Supplier & Compliance
    SUPPLIER_PROFILE ||--o{ COMPLIANCE_DOCUMENT : "submits"
    SUPPLIER_PROFILE ||--o{ MACHINE : "owns"
    SUPPLIER_PROFILE ||--o{ OPERATOR_PROFILE : "employs"
    SUPPLIER_PROFILE ||--o{ LOWBED_VEHICLE : "operates"
    SUPPLIER_PROFILE ||--o{ TECHNICIAN_PROFILE : "employs"
    SUPPLIER_PROFILE ||--o{ PAYOUT : "receives"
    
    %% Machine Catalogue
    MACHINE_CATEGORY ||--o{ MACHINE_CLASS : "has classes"
    MACHINE_CATEGORY ||--o{ MACHINE : "categorises"
    MACHINE_CLASS ||--o{ MACHINE : "classifies"
    MACHINE_CATEGORY ||--o{ SPEC_DEFINITION : "defines specs"
    MACHINE ||--o{ MACHINE_ATTACHMENT : "has attachments"
    MACHINE ||--o{ MACHINE_SPEC_VALUE : "has spec values"
    MACHINE ||--o{ MACHINE_PHOTO : "has photos"
    MACHINE ||--o{ MACHINE_RATE_CARD : "has rate cards"
    MACHINE ||--o{ MACHINE_AVAILABILITY_BLOCK : "has blocks"
    MACHINE ||--o{ AVAILABILITY_HOLD : "reserved by"
    MACHINE ||--o{ BOOKING : "booked in"
    ATTACHMENT_TYPE ||--o{ MACHINE_ATTACHMENT : "types"
    SPEC_DEFINITION ||--o{ MACHINE_SPEC_VALUE : "defines"
    
    %% Operators
    OPERATOR_PROFILE ||--o{ OPERATOR_CREDENTIAL : "has credentials"
    OPERATOR_PROFILE ||--o{ OPERATOR_SERVICE_AREA : "serves areas"
    OPERATOR_PROFILE ||--o{ OPERATOR_MACHINE_CLASS : "qualified for"
    OPERATOR_PROFILE ||--o{ OPERATOR_RATE : "has rates"
    OPERATOR_PROFILE ||--o{ OPERATOR_EXPERIENCE : "has experience"
    OPERATOR_PROFILE ||--o{ OPERATOR_REVIEW : "receives reviews"
    OPERATOR_PROFILE ||--o{ AVAILABILITY_HOLD : "reserved by"
    OPERATOR_PROFILE ||--o{ BOOKING : "assigned to"
    
    %% Lowbeds
    LOWBED_VEHICLE ||--o{ LOWBED_AVAILABILITY_BLOCK : "has blocks"
    LOWBED_VEHICLE ||--o{ LOWBED_RATE_CARD : "has rate cards"
    LOWBED_VEHICLE ||--o{ AVAILABILITY_HOLD : "reserved by"
    LOWBED_VEHICLE ||--o{ BOOKING : "assigned to"
    
    %% Technicians
    TECHNICIAN_PROFILE ||--o{ TECHNICIAN_SERVICE_AREA : "serves areas"
    TECHNICIAN_PROFILE ||--o{ AVAILABILITY_HOLD : "reserved by"
    TECHNICIAN_PROFILE ||--o{ BOOKING : "assigned to"
    TECHNICIAN_PROFILE ||--o{ PDI_ORDER : "performs"
    
    %% Locations & Geography
    COUNTRY ||--o{ REGION : "contains"
    REGION ||--o{ CITY : "contains"
    CITY ||--o{ SERVICE_AREA : "has areas"
    CITY ||--o{ CORRIDOR : "has corridors"
    CITY ||--o{ DISTANCE_ZONE : "has zones"
    CITY ||--o{ OPERATING_HOURS : "has hours"
    CITY ||--o{ POLICY_SET : "has policies"
    CITY ||--o{ SITE_LOCATION : "has sites"
    SERVICE_AREA ||--o{ OPERATOR_SERVICE_AREA : "served by"
    SERVICE_AREA ||--o{ TECHNICIAN_SERVICE_AREA : "served by"
    
    %% Pricing & Policy
    POLICY_SET ||--o{ POLICY_RULE : "contains rules"
    POLICY_KEY ||--o{ POLICY_RULE : "referenced by"
    
    %% Quotes & Availability
    QUOTE_SESSION ||--o{ QUOTE_LINE_ITEM : "has line items"
    QUOTE_SESSION ||--o| AVAILABILITY_HOLD : "creates hold"
    AVAILABILITY_HOLD }|--|| MACHINE : "holds"
    AVAILABILITY_HOLD }o--o| OPERATOR_PROFILE : "holds"
    AVAILABILITY_HOLD }o--o| LOWBED_VEHICLE : "holds"
    AVAILABILITY_HOLD }o--o| TECHNICIAN_PROFILE : "holds"
    
    %% Bookings
    BOOKING ||--o{ BOOKING_PARTICIPANT : "requires confirmation from"
    BOOKING ||--o{ BOOKING_MILESTONE : "tracks via"
    BOOKING ||--o{ PDI_ORDER : "may require"
    BOOKING ||--o{ DAILY_CHECK_IN : "generates"
    BOOKING ||--o{ BREAKDOWN_INCIDENT : "may have"
    BOOKING ||--o{ DISPUTE_CASE : "may have"
    BOOKING ||--o{ PAYMENT_INTENT : "initiates"
    BOOKING ||--o{ ESCROW_LEDGER_ENTRY : "tracks via"
    BOOKING ||--o{ PAYOUT : "generates"
    BOOKING ||--o{ REFUND : "may generate"
    BOOKING ||--o{ INVOICE : "generates"
    BOOKING ||--o{ PILOT_DEBRIEF : "collects"
    BOOKING ||--o{ PILOT_INTERVENTION : "logs"
    BOOKING ||--o| OPERATOR_REVIEW : "generates"
    
    %% PDI
    PDI_ORDER ||--o{ PDI_CHECKLIST_ITEM : "contains"
    
    %% Payments & Finance
    PAYMENT_INTENT ||--o{ ESCROW_LEDGER_ENTRY : "generates"
    PAYOUT }o--|| SUPPLIER_PROFILE : "paid to"
    REFUND }o--|| PAYMENT_INTENT : "refunds"
    
    %% Assets & Media
    ASSET ||--o{ MACHINE_PHOTO : "used in"
    ASSET ||--o{ COMPLIANCE_DOCUMENT : "backs"
    ASSET ||--o{ OPERATOR_CREDENTIAL : "backs"
    ASSET ||--o| OPERATOR_PROFILE : "photo for"
    
    %% Audit & Analytics
    USER ||--o{ AUDIT_EVENT : "performs actions"
    ORGANISATION ||--o{ AUDIT_EVENT : "scoped to"
    ANALYTICS_EVENT }|--|| USER : "tracked by"
    
    %% Background Jobs & Feature Flags
    FEATURE_FLAG ||--o{ FEATURE_FLAG_OVERRIDE : "has overrides"
    BACKGROUND_JOB }|--|| USER : "locked by"
```

---

## 2. Core Domain Models

### 2.1 Identity & Access

```mermaid
erDiagram
    USER {
        string id PK
        string phoneE164 UK
        string email UK
        string fullName
        UserStatus status
        string defaultOrgId FK
        datetime lastLoginAt
        datetime createdAt
        datetime updatedAt
    }
    
    ORGANISATION {
        string id PK
        OrganisationType type
        string name
        string countryId FK
        string cityId FK
        string registrationNumber
        string taxId
        OrgStatus status
        datetime createdAt
        datetime updatedAt
    }
    
    ORG_MEMBERSHIP {
        string id PK
        string organisationId FK
        string userId FK
        OrgMembershipStatus status
        string title
        datetime createdAt
    }
    
    ROLE_ASSIGNMENT {
        string id PK
        string userId FK
        string organisationId FK "null = platform-scoped"
        RoleCode role
        string grantedById FK
        datetime createdAt
    }
    
    OTP_CHALLENGE {
        string id PK
        string phoneE164
        string codeHash
        OtpPurpose purpose
        datetime expiresAt
        datetime consumedAt
        int attempts
        datetime createdAt
    }
    
    AUTH_SESSION {
        string id PK
        string userId FK
        string refreshTokenHash UK
        string userAgent
        string ip
        datetime expiresAt
        datetime revokedAt
        datetime lastUsedAt
        datetime createdAt
    }
```

### 2.2 Supplier & Compliance

```mermaid
erDiagram
    SUPPLIER_PROFILE {
        string id PK
        string organisationId FK UK
        string displayName
        SupplierType type
        VerificationStatus status
        string primaryCityId FK
        datetime verifiedAt
        string verifiedById FK
        string notes
        datetime createdAt
        datetime updatedAt
    }
    
    COMPLIANCE_DOCUMENT {
        string id PK
        string supplierProfileId FK
        string docCode "references DocumentRequirement.code"
        string number
        datetime issuedAt
        datetime expiresAt
        string assetId FK
        DocumentReviewStatus status
        string reviewedById FK
        datetime reviewedAt
        string rejectionReason
        datetime createdAt
    }
    
    DOCUMENT_REQUIREMENT {
        string id PK
        DocumentScope scope
        string code
        string name
        string description
        boolean isRequired
        string appliesToCategoryId FK
        int sortOrder
    }
```

### 2.3 Machine Catalogue

```mermaid
erDiagram
    MACHINE_CATEGORY {
        string id PK
        string code UK
        string name
        string description
        int sortOrder
        boolean isActive
    }
    
    MACHINE_CLASS {
        string id PK
        string categoryId FK
        string code
        string name
        decimal tonnageMin
        decimal tonnageMax
        int sortOrder
        boolean isActive
    }
    
    ATTACHMENT_TYPE {
        string id PK
        string code UK
        string name
        string description
        boolean isActive
    }
    
    SPEC_DEFINITION {
        string id PK
        string categoryId FK
        string code UK
        string name
        string unit
        SpecDataType dataType
        json enumOptions
        boolean isRequired
        int sortOrder
    }
    
    MACHINE {
        string id PK
        string supplierProfileId FK
        string categoryId FK
        string classId FK
        string title
        string description
        int year
        string serialNumber
        MachineListingStatus status
        OperatorLockRule operatorLockRule
        int minRentalDays
        string primaryCityId FK
        string currentServiceAreaId FK
        string preferredLowbedVehicleId FK
        datetime publishedAt
        datetime createdAt
        datetime updatedAt
    }
    
    MACHINE_ATTACHMENT {
        string id PK
        string machineId FK
        string attachmentTypeId FK
        bigint surchargePerDayMinor
        boolean isIncluded
    }
    
    MACHINE_SPEC_VALUE {
        string id PK
        string machineId FK
        string specDefinitionId FK
        string valueText
        decimal valueNumber
        boolean valueBool
    }
    
    MACHINE_PHOTO {
        string id PK
        string machineId FK
        string assetId FK
        string caption
        int sortOrder
    }
    
    MACHINE_RATE_CARD {
        string id PK
        string machineId FK
        string currencyCode FK
        bigint dailyRateMinor
        bigint weeklyRateMinor
        bigint monthlyRateMinor
        int minRentalDays
        datetime effectiveFrom
        datetime effectiveTo
        string createdById FK
        datetime createdAt
    }
    
    MACHINE_AVAILABILITY_BLOCK {
        string id PK
        string machineId FK
        datetime startAt
        datetime endAt
        string reason
        AvailabilitySource source
        string createdById FK
        datetime createdAt
    }
```

### 2.4 Operators, Lowbeds & Technicians

```mermaid
erDiagram
    OPERATOR_PROFILE {
        string id PK
        string supplierProfileId FK
        string userId FK
        string fullName
        string phoneE164
        VerificationStatus status
        string ownerLockedBySupplierId FK
        string primaryCityId FK
        string headline
        string summary
        string photoAssetId FK
        string[] languages
        int yearsExperience
        OperatorAvailability availabilityStatus
        boolean isPublic
        int completedJobs
        int ratingSum
        int ratingCount
        int onTimeArrivals
        int responseMinutes
        datetime lastActiveAt
        datetime verifiedAt
        string adminNotes
        datetime createdAt
        datetime updatedAt
    }
    
    OPERATOR_CREDENTIAL {
        string id PK
        string operatorProfileId FK
        string credentialType
        string number
        string issuedBy
        datetime issuedAt
        datetime expiresAt
        string assetId FK
        DocumentReviewStatus status
        datetime createdAt
    }
    
    OPERATOR_SERVICE_AREA {
        string operatorProfileId FK
        string serviceAreaId FK
    }
    
    OPERATOR_MACHINE_CLASS {
        string operatorProfileId FK
        string classId FK
    }
    
    OPERATOR_RATE {
        string id PK
        string operatorProfileId FK
        string currencyCode FK
        bigint dailyRateMinor
        datetime effectiveFrom
        datetime effectiveTo
        string createdById FK
        datetime createdAt
    }
    
    OPERATOR_EXPERIENCE {
        string id PK
        string operatorProfileId FK
        string projectType
        string role
        datetime startedAt
        datetime endedAt
        string[] machineClasses
        string description
        boolean verified
        datetime createdAt
    }
    
    OPERATOR_REVIEW {
        string id PK
        string operatorProfileId FK
        string bookingId FK UK
        string customerUserId FK
        int rating
        string comment
        datetime createdAt
    }
    
    LOWBED_VEHICLE {
        string id PK
        string supplierProfileId FK
        string plateNumber UK
        decimal payloadTons
        VerificationStatus status
        string primaryCityId FK
        datetime createdAt
        datetime updatedAt
    }
    
    LOWBED_AVAILABILITY_BLOCK {
        string id PK
        string lowbedVehicleId FK
        datetime startAt
        datetime endAt
        string reason
        AvailabilitySource source
        string createdById FK
        datetime createdAt
    }
    
    LOWBED_RATE_CARD {
        string id PK
        string cityId FK
        string lowbedVehicleId FK
        string fromDistanceZoneId FK
        string toDistanceZoneId FK
        string currencyCode FK
        bigint baseMinor
        bigint perKmMinor
        bigint perTonMinor
        datetime effectiveFrom
        datetime effectiveTo
        string createdById FK
        datetime createdAt
    }
    
    TECHNICIAN_PROFILE {
        string id PK
        string supplierProfileId FK
        string userId FK
        string fullName
        string phoneE164
        VerificationStatus status
        string primaryCityId FK
        bigint pdiFeeMinor
        datetime createdAt
    }
    
    TECHNICIAN_SERVICE_AREA {
        string technicianProfileId FK
        string serviceAreaId FK
    }
```

### 2.5 Locations & Geography

```mermaid
erDiagram
    COUNTRY {
        string id PK
        string code UK "ISO 3166-1 alpha-2"
        string name
        string currencyCode FK
        string defaultTimeZoneCode FK
        boolean isActive
        datetime createdAt
    }
    
    REGION {
        string id PK
        string countryId FK
        string code
        string name
        boolean isActive
    }
    
    CITY {
        string id PK
        string regionId FK
        string code
        string name
        string timeZoneCode FK
        string currencyCode FK
        decimal latitude
        decimal longitude
        boolean isActive
        datetime createdAt
    }
    
    SERVICE_AREA {
        string id PK
        string cityId FK
        string code
        string name
        ServiceAreaType type
        decimal latitude
        decimal longitude
        decimal radiusKm
        boolean isActive
        datetime createdAt
    }
    
    CORRIDOR {
        string id PK
        string cityId FK
        string code
        string name
        string description
        boolean isActive
        datetime createdAt
    }
    
    DISTANCE_ZONE {
        string id PK
        string cityId FK
        string code
        string name
        decimal minKm
        decimal maxKm
        int sortOrder
        boolean isActive
    }
    
    OPERATING_HOURS {
        string id PK
        string cityId FK
        string serviceAreaId FK
        int dayOfWeek "0=Sun..6=Sat"
        int openMinute
        int closeMinute
        boolean isClosed
    }
    
    SITE_LOCATION {
        string id PK
        string organisationId FK
        string createdById FK
        string label
        string addressLine
        string serviceAreaId FK
        string cityId FK
        decimal latitude
        decimal longitude
        string accessNotes
        boolean isActive
        datetime createdAt
    }
```

### 2.6 Pricing & Policy Engine

```mermaid
erDiagram
    POLICY_KEY {
        string id PK
        string code UK "e.g. CUSTOMER_CONVENIENCE_FEE_PCT"
        string domain "PRICING|BOOKING|PAYOUT"
        PolicyValueType valueType
        string description
        json defaultValueJson
        json minJson
        json maxJson
        boolean isActive
    }
    
    POLICY_SET {
        string id PK
        string cityId FK
        string name
        int version
        PolicySetStatus status
        string currencyCode FK
        datetime effectiveFrom
        datetime effectiveTo
        string createdById FK
        string notes
        datetime createdAt
    }
    
    POLICY_RULE {
        string id PK
        string policySetId FK
        string key FK "references PolicyKey.key"
        json valueJson
        string description
    }
```

### 2.7 Quote Sessions & Availability

```mermaid
erDiagram
    QUOTE_SESSION {
        string id PK
        string customerUserId FK
        string customerOrgId FK
        string cityId FK
        QuoteStatus status
        int currentStep
        
        %% Step 1 - Base
        string serviceAreaId FK
        string corridorId FK
        string siteLocationId FK
        string siteAddress
        decimal siteLatitude
        decimal siteLongitude
        decimal distanceKm
        string distanceZoneId FK
        DistanceSource distanceSource
        string machineCategoryId FK
        string machineClassId FK
        json attachmentTypeIds
        string machineId FK
        
        %% Step 2 - Operator
        OperatorSource operatorSource
        string operatorProfileId FK
        json customerOperatorJson
        
        %% Step 3 - Schedule
        datetime startAt
        datetime endAt
        int rentalDays
        FuelMode fuelMode
        
        %% Step 4 - Add-ons
        boolean includeLowbed
        string lowbedVehicleId FK
        boolean includePdi
        string technicianProfileId FK
        
        %% Step 5 - Checkout
        string policySetId FK
        string policyVersion
        json estimatorJson
        datetime expiryAt
        string notes
        
        datetime createdAt
        datetime updatedAt
    }
    
    QUOTE_LINE_ITEM {
        string id PK
        string quoteSessionId FK
        string code "MACHINE_RENTAL|OPERATOR_FEE|FUEL|LOWBED|PDI|CUSTOMER_FEE|..."
        string label
        decimal quantity
        bigint unitAmountMinor
        bigint amountMinor
        json metaJson
        int sortOrder
    }
    
    AVAILABILITY_HOLD {
        string id PK
        string cityId FK
        string quoteSessionId FK UK
        string bookingId FK UK
        string machineId FK
        string operatorProfileId FK
        string lowbedVehicleId FK
        string technicianProfileId FK
        datetime startAt
        datetime endAt
        HoldStatus status
        datetime expiresAt
        string reason
        string createdById FK
        datetime createdAt
        datetime updatedAt
    }
```

### 2.8 Bookings, Participants & Milestones

```mermaid
erDiagram
    BOOKING {
        string id PK
        string reference UK
        string customerUserId FK
        string customerOrgId FK
        string cityId FK
        string quoteSessionId FK
        string serviceAreaId FK
        string siteLocationId FK
        string siteAddress
        
        string machineId FK
        OperatorSource operatorSource
        string operatorProfileId FK
        json customerOperatorJson
        string lowbedVehicleId FK
        string technicianProfileId FK
        
        datetime startAt
        datetime endAt
        int rentalDays
        FuelMode fuelMode
        BookingStatus status
        boolean pdiRequired
        
        string currencyCode FK
        string policySetId FK
        string policyVersion
        json pricingSnapshotJson
        bigint subtotalMinor
        bigint customerTotalMinor
        bigint depositMinor
        bigint platformFeeMinor
        bigint supplierPayoutMinor
        json cancellationPolicyJson
        
        datetime confirmedAt
        datetime paidAt
        datetime dispatchedAt
        datetime activatedAt
        datetime completedAt
        datetime cancelledAt
        string cancelReason
        
        datetime createdAt
        datetime updatedAt
    }
    
    BOOKING_PARTICIPANT {
        string id PK
        string bookingId FK
        ParticipantType partyType
        string partyRefId
        string userId FK
        string phoneE164
        string displayName
        ParticipantStatus status
        string token UK
        datetime notifiedAt
        datetime respondedAt
        string reason
        datetime createdAt
    }
    
    BOOKING_MILESTONE {
        string id PK
        string bookingId FK
        DispatchMilestone step
        MilestoneStatus status
        int sortOrder
        datetime dueAt
        datetime completedAt
        string completedById FK
        json evidenceJson
        string notes
        datetime createdAt
    }
```

### 2.9 PDI (Pre-Delivery Inspection)

```mermaid
erDiagram
    PDI_ORDER {
        string id PK
        string bookingId FK
        string technicianProfileId FK
        PdiStatus status
        datetime scheduledAt
        datetime startedAt
        datetime completedAt
        string summary
        json resultJson
        string waiverReason
        string approvedById FK
        datetime createdAt
        datetime updatedAt
    }
    
    PDI_CHECKLIST_ITEM {
        string id PK
        string pdiOrderId FK
        string code
        string label
        boolean passed
        string note
        string assetId FK
        int sortOrder
    }
```

### 2.10 Daily Operations

```mermaid
erDiagram
    DAILY_CHECK_IN {
        string id PK
        string bookingId FK
        date occurredOn
        DailyStatus status
        decimal hoursWorked
        decimal hourMeterReading
        string standbyReason
        string breakdownNote
        string clientReference
        string notes
        string photoAssetId FK
        string submittedById FK
        SyncState syncState
        string clientGeneratedId
        datetime clientSubmittedAt
        boolean lateSync
        string sourceChannel "API|WEB|SYNC|SMS_FALLBACK"
        datetime submittedAt
        datetime createdAt
    }
    
    BREAKDOWN_INCIDENT {
        string id PK
        string bookingId FK
        string reportedById FK
        datetime occurredAt
        string category
        string description
        IncidentStatus status
        string resolution
        json resolutionJson
        decimal downtimeHours
        json evidenceJson
        string resolvedById FK
        datetime resolvedAt
        datetime createdAt
    }
    
    DISPUTE_CASE {
        string id PK
        string bookingId FK
        string openedById FK
        string category
        string description
        DisputeStatus status
        string resolution
        json resolutionJson
        string resolvedById FK
        datetime resolvedAt
        datetime createdAt
        datetime updatedAt
    }
```

### 2.11 Payments, Escrow & Finance

```mermaid
erDiagram
    PAYMENT_INTENT {
        string id PK
        string bookingId FK
        string provider "paystack|mock"
        string reference UK
        string providerRef
        bigint amountMinor
        string currencyCode FK
        PaymentStatus status
        string authorizationUrl
        json metadataJson
        datetime createdAt
        datetime updatedAt
    }
    
    ESCROW_LEDGER_ENTRY {
        string id PK
        string bookingId FK
        string paymentIntentId FK
        LedgerEntryType entryType
        LedgerDirection direction
        bigint amountMinor
        string currencyCode FK
        string reversesEntryId FK
        string description
        json metadataJson
        string actorUserId FK
        datetime occurredAt
        datetime createdAt
    }
    
    PAYOUT {
        string id PK
        string bookingId FK
        string supplierProfileId FK
        PayoutPayeeType payeeType
        string payeeRefId
        bigint amountMinor
        string currencyCode FK
        PayoutStatus status
        string reference
        string requestedById FK
        string approvedById FK
        datetime approvedAt
        datetime paidAt
        string notes
        datetime createdAt
        datetime updatedAt
    }
    
    REFUND {
        string id PK
        string bookingId FK
        string paymentIntentId FK
        bigint amountMinor
        string currencyCode FK
        RefundStatus status
        string reason
        string providerRef
        string requestedById FK
        string approvedById FK
        datetime approvedAt
        datetime processedAt
        datetime createdAt
        datetime updatedAt
    }
    
    INVOICE {
        string id PK
        string bookingId FK
        string number UK
        InvoiceStatus status
        string currencyCode FK
        bigint subtotalMinor
        bigint feeMinor
        bigint totalMinor
        json lineItemsJson
        datetime issuedAt
        datetime dueAt
        datetime paidAt
        datetime createdAt
    }
```

### 2.12 Controlled Pilot

```mermaid
erDiagram
    PILOT_CONFIG {
        string id PK @default("default")
        int concurrentBookingCap
        boolean requireVerifiedSupplier
        bigint pdiRequiredAboveMinor
        string updatedById FK
        datetime createdAt
        datetime updatedAt
    }
    
    PILOT_DEBRIEF {
        string id PK
        string bookingId FK
        DebriefParty partyType
        int rating
        boolean wouldRecommend
        string notes
        string recordedById FK
        datetime createdAt
    }
    
    PILOT_INTERVENTION {
        string id PK
        string bookingId FK
        string kind
        string summary
        string detail
        string actorUserId FK
        datetime createdAt
    }
```

### 2.13 Audit, Analytics & Background Jobs

```mermaid
erDiagram
    AUDIT_EVENT {
        string id PK
        string actorUserId FK
        string organisationId FK
        string action "e.g. machine.published"
        string entityType "e.g. Machine"
        string entityId
        json beforeJson
        json afterJson
        string reason
        AuditSourceChannel sourceChannel
        string requestId
        string ip
        string userAgent
        datetime createdAt
    }
    
    ANALYTICS_EVENT {
        string id PK
        string event "e.g. quote_generated"
        string actorUserId FK
        string organisationId FK
        string cityId FK
        json propertiesJson
        datetime occurredAt
        datetime createdAt
    }
    
    IDEMPOTENCY_KEY {
        string id PK
        string scope "e.g. paystack.webhook"
        string key "provider event id"
        string requestHash
        json responseJson
        datetime createdAt
    }
    
    BACKGROUND_JOB {
        string id PK
        string queue @default("default")
        string type "handler key, e.g. sweep.hold_expiry"
        json payloadJson
        JobStatus status
        int priority @default(0)
        datetime runAt @default(now())
        int attempts @default(0)
        int maxAttempts @default(5)
        string idempotencyKey UK
        datetime lockedAt
        string lockedBy
        string lastError
        json resultJson
        datetime startedAt
        datetime finishedAt
        datetime createdAt
        datetime updatedAt
    }
```

### 2.14 Feature Flags

```mermaid
erDiagram
    FEATURE_FLAG {
        string id PK
        string key UK "e.g. geo.live_provider"
        string description
        boolean enabled @default(false)
        boolean killSwitch @default(false)
        int rolloutPct @default(100)
        string[] environments @default([])
        string createdById FK
        string updatedById FK
        datetime createdAt
        datetime updatedAt
    }
    
    FEATURE_FLAG_OVERRIDE {
        string id PK
        string flagKey FK
        FlagScopeType scopeType "USER|ORGANISATION|CITY|CORRIDOR"
        string scopeId
        boolean enabled
        string note
        datetime createdAt
        datetime updatedAt
    }
```

### 2.15 Assets (Media Storage)

```mermaid
erDiagram
    ASSET {
        string id PK
        AssetKind kind "PHOTO|VIDEO|DOCUMENT"
        string storageKey UK
        string fileName
        string mimeType
        bigint sizeBytes
        string checksum
        string uploadedById FK
        string provider @default("local")
        AssetScanStatus scanStatus @default(PENDING)
        string scanDetail
        datetime retentionUntil
        datetime deletedAt
        datetime createdAt
    }
```

---

## 3. Key Enumerations

```mermaid
erDiagram
    %% Core Enums
    OrganisationType {
        INDIVIDUAL
        CONTRACTOR
        SUPPLIER
        PLATFORM
    }
    
    OrgStatus {
        ACTIVE
        SUSPENDED
    }
    
    UserStatus {
        ACTIVE
        SUSPENDED
    }
    
    OrgMembershipStatus {
        INVITED
        ACTIVE
        SUSPENDED
    }
    
    RoleCode {
        SUPER_ADMIN
        OPERATIONS_AGENT
        FINANCE_ADMIN
        COMPLIANCE_ADMIN
        COMPANY_ADMIN
        CUSTOMER
        MACHINE_OWNER
        OPERATOR
        LOWBED_PROVIDER
        PDI_TECHNICIAN
    }
    
    SupplierType {
        MACHINE_OWNER
        LOWBED_OPERATOR
        OPERATOR_AGENCY
        PDI_PROVIDER
        TURNKEY
    }
    
    VerificationStatus {
        DRAFT
        PENDING_VERIFICATION
        VERIFIED
        REJECTED
        SUSPENDED
    }
    
    DocumentReviewStatus {
        PENDING
        APPROVED
        REJECTED
        EXPIRED
    }
    
    MachineListingStatus {
        DRAFT
        PENDING_VERIFICATION
        PUBLISHED
        SUSPENDED
        RETIRED
    }
    
    OperatorLockRule {
        NONE
        OWNER_MANDATED
        PLATFORM_REQUIRED
    }
    
    AvailabilitySource {
        MANUAL
        BOOKING_HOLD
        MAINTENANCE
    }
    
    SpecDataType {
        NUMBER
        TEXT
        BOOLEAN
        ENUM
    }
    
    DocumentScope {
        SUPPLIER
        MACHINE
        OPERATOR
        LOWBED
        TECHNICIAN
    }
    
    ServiceAreaType {
        NEIGHBOURHOOD
        CORRIDOR_YARD
        INDUSTRIAL_PARK
        OTHER
    }
    
    PolicySetStatus {
        DRAFT
        ACTIVE
        RETIRED
    }
    
    PolicyValueType {
        NUMBER
        PERCENTAGE
        BOOLEAN
        STRING
        JSON
    }
    
    AuditSourceChannel {
        WEB
        WHATSAPP
        SMS
        EMAIL
        API
        SYSTEM
    }
    
    NotificationChannel {
        WHATSAPP
        SMS
        EMAIL
        IN_APP
    }
    
    NotificationStatus {
        QUEUED
        SENT
        FAILED
        DELIVERED
    }
    
    AssetKind {
        PHOTO
        VIDEO
        DOCUMENT
    }
    
    AssetScanStatus {
        PENDING
        CLEAN
        INFECTED
        FAILED
        SKIPPED
    }
    
    %% Transaction Enums
    QuoteStatus {
        DRAFT
        QUOTED
        HOLD_CREATED
        CONVERTED
        EXPIRED
        ABANDONED
    }
    
    FuelMode {
        DRY
        WET
    }
    
    OperatorSource {
        PLATFORM
        OWNER_MANDATED
        CUSTOMER_PROVIDED
    }
    
    DistanceSource {
        PROVIDER
        MANUAL
    }
    
    DebriefParty {
        CUSTOMER
        SUPPLIER
    }
    
    HoldStatus {
        ACTIVE
        CONFIRMED
        RELEASED
        EXPIRED
        CONVERTED
    }
    
    BookingStatus {
        DRAFT
        QUOTED
        PENDING_CONFIRMATION
        AWAITING_PAYMENT
        PAID
        PDI_PENDING
        DISPATCH_READY
        IN_TRANSIT
        DELIVERED
        ACTIVE
        COMPLETION_PENDING
        COMPLETED
        EXPIRED
        DECLINED
        CANCELLED
        PDI_FAILED
        SWAP_REQUIRED
        BREAKDOWN
        DISPUTED
        REFUNDED
    }
    
    PaymentStatus {
        INITIATED
        REQUIRES_ACTION
        AUTHORISED
        CAPTURED
        HELD
        PARTIALLY_RELEASED
        RELEASED
        FAILED
        CANCEL_PENDING
        REFUND_PENDING
        REFUNDED
        RECONCILIATION_REQUIRED
    }
    
    ParticipantType {
        SUPPLIER
        OPERATOR
        LOWBED
        TECHNICIAN
    }
    
    ParticipantStatus {
        PENDING
        NOTIFIED
        CONFIRMED
        DECLINED
        TIMEOUT
        CANCELLED
    }
    
    MilestoneStatus {
        PENDING
        IN_PROGRESS
        COMPLETED
        SKIPPED
        FAILED
    }
    
    DispatchMilestone {
        BOOKING_CONFIRMED
        PDI_SCHEDULED
        PDI_PASSED
        YARD_RELEASE
        LOWBED_ASSIGNED
        LOADING_STARTED
        MACHINE_DEPARTED
        MACHINE_ARRIVED
        MACHINE_UNLOADED
        OPERATOR_ARRIVED
        HANDOVER_ACCEPTED
        RENTAL_ACTIVE
    }
    
    PdiStatus {
        NOT_REQUIRED
        SCHEDULED
        IN_PROGRESS
        PASSED
        FAILED
        WAIVED
    }
    
    DailyStatus {
        ACTIVE_WORK
        CLIENT_STANDBY
        MACHINE_BREAKDOWN
    }
    
    SyncState {
        SYNCED
        PENDING_SYNC
    }
    
    IncidentStatus {
        OPEN
        INVESTIGATING
        RESOLVED
        REJECTED
    }
    
    DisputeStatus {
        OPEN
        UNDER_REVIEW
        RESOLVED
        REJECTED
        ESCALATED
    }
    
    LedgerEntryType {
        CUSTOMER_CHARGE
        CUSTOMER_CONVENIENCE_FEE
        PLATFORM_FEE
        SUPPLIER_COMMISSION
        OPERATOR_FEE
        PDI_AMOUNT
        LOWBED_AMOUNT
        DEPOSIT
        TAX
        REFUND
        PAYOUT
        MANUAL_ADJUSTMENT
    }
    
    LedgerDirection {
        DEBIT
        CREDIT
    }
    
    PayoutPayeeType {
        SUPPLIER
        OPERATOR
        LOWBED
        TECHNICIAN
        PLATFORM
    }
    
    PayoutStatus {
        PENDING
        APPROVED
        PAID
        FAILED
        CANCELLED
    }
    
    RefundStatus {
        PENDING
        APPROVED
        PAID
        FAILED
        REJECTED
    }
    
    InvoiceStatus {
        DRAFT
        ISSUED
        PAID
        VOID
    }
    
    JobStatus {
        PENDING
        RUNNING
        SUCCEEDED
        FAILED
        DEAD_LETTER
        CANCELLED
    }
    
    FlagScopeType {
        USER
        ORGANISATION
        CITY
        CORRIDOR
    }
```

---

## 4. Relationship Cardinalities Summary

| Parent Entity | Child Entity | Cardinality | Notes |
|---------------|--------------|-------------|-------|
| User | OrgMembership | 1:N | User can belong to multiple orgs |
| Organisation | OrgMembership | 1:N | Org can have many members |
| User | RoleAssignment | 1:N | Platform + org-scoped roles |
| Organisation | RoleAssignment | 1:N | Org-scoped role assignments |
| Organisation | SupplierProfile | 1:1 | Only SUPPLIER type orgs |
| SupplierProfile | Machine | 1:N | Machines owned by supplier |
| SupplierProfile | OperatorProfile | 1:N | Operators employed by supplier |
| SupplierProfile | LowbedVehicle | 1:N | Lowbeds operated by supplier |
| SupplierProfile | TechnicianProfile | 1:N | Technicians employed by supplier |
| MachineCategory | MachineClass | 1:N | Hierarchical classification |
| MachineCategory | Machine | 1:N | Machines belong to category |
| MachineClass | Machine | 1:N | Machines belong to class |
| Machine | MachineAttachment | 1:N | Attachments on machine |
| Machine | MachineSpecValue | 1:N | Spec values per machine |
| Machine | MachinePhoto | 1:N | Photos of machine |
| Machine | MachineRateCard | 1:N | Historical rate cards |
| Machine | MachineAvailabilityBlock | 1:N | Calendar blocks |
| Machine | AvailabilityHold | 1:N | Active holds |
| Machine | Booking | 1:N | Bookings using machine |
| OperatorProfile | OperatorCredential | 1:N | Credentials |
| OperatorProfile | OperatorServiceArea | N:M | Many-to-many via join |
| OperatorProfile | OperatorMachineClass | N:M | Competencies |
| OperatorProfile | OperatorRate | 1:N | Rate history |
| OperatorProfile | OperatorExperience | 1:N | Work history |
| OperatorProfile | OperatorReview | 1:N | Customer reviews |
| OperatorProfile | AvailabilityHold | 1:N | Holds on operator |
| OperatorProfile | Booking | 1:N | Assigned bookings |
| LowbedVehicle | LowbedAvailabilityBlock | 1:N | Calendar blocks |
| LowbedVehicle | LowbedRateCard | 1:N | Rate cards per zone |
| LowbedVehicle | AvailabilityHold | 1:N | Active holds |
| LowbedVehicle | Booking | 1:N | Assigned bookings |
| TechnicianProfile | TechnicianServiceArea | N:M | Service areas |
| TechnicianProfile | AvailabilityHold | 1:N | Active holds |
| TechnicianProfile | Booking | 1:N | Assigned bookings |
| TechnicianProfile | PDIOrder | 1:N | Inspections performed |
| QuoteSession | QuoteLineItem | 1:N | Itemised breakdown |
| QuoteSession | AvailabilityHold | 1:1 | Hold created from quote |
| Booking | BookingParticipant | 1:N | 4 mandatory participants |
| Booking | BookingMilestone | 1:N | 12-step chain |
| Booking | PDIOrder | 1:N | PDI if required |
| Booking | DailyCheckIn | 1:N | One per day per booking |
| Booking | BreakdownIncident | 1:N | Incidents during rental |
| Booking | DisputeCase | 1:N | Disputes raised |
| Booking | PaymentIntent | 1:N | Payment attempts |
| Booking | EscrowLedgerEntry | 1:N | Financial ledger |
| Booking | Payout | 1:N | Milestone payouts |
| Booking | Refund | 1:N | Refunds processed |
| Booking | Invoice | 1:N | Invoices generated |
| Booking | PilotDebrief | 1:N | Post-booking feedback |
| Booking | PilotIntervention | 1:N | Manual interventions |
| PDIOrder | PDIChecklistItem | 1:N | Checklist items |
| PaymentIntent | EscrowLedgerEntry | 1:N | Ledger entries from payment |
| FeatureFlag | FeatureFlagOverride | 1:N | Scoped overrides |
| Asset | MachinePhoto | 1:N | Machine photos |
| Asset | ComplianceDocument | 1:N | Document scans |
| Asset | OperatorCredential | 1:N | Credential scans |
| Asset | OperatorProfile | 1:1 | Profile photo |

---

## 5. Indexing Strategy

### 5.1 Primary Query Patterns & Indexes

| Model | Key Indexes | Query Pattern |
|-------|-------------|---------------|
| User | `@@unique([phoneE164])`, `@@unique([email])` | Login, lookup |
| OrgMembership | `@@unique([organisationId, userId])` | Membership check |
| RoleAssignment | `@@index([userId])`, `@@index([organisationId])` | Permission eval |
| Machine | `@@index([status, primaryCityId])`, `@@index([categoryId, classId])` | Search, listing |
| MachineAvailabilityBlock | `@@index([machineId, startAt, endAt])` | Availability check |
| AvailabilityHold | `@@index([machineId, startAt, endAt])`, `@@index([status, expiresAt])` | Conflict detection, expiry sweep |
| Booking | `@@index([customerUserId, status])`, `@@index([machineId, startAt, endAt])`, `@@index([status, createdAt])` | My bookings, resource conflict, dashboard |
| BookingParticipant | `@@unique([bookingId, partyType, partyRefId])`, `@@index([bookingId])` | Confirmation lookup |
| BookingMilestone | `@@unique([bookingId, step])`, `@@index([bookingId])` | Milestone tracking |
| DailyCheckIn | `@@unique([bookingId, occurredOn])`, `@@index([lateSync])` | Daily upsert, late sync review |
| PaymentIntent | `@@index([bookingId])`, `@@index([status])` | Booking payments, reconciliation |
| EscrowLedgerEntry | `@@index([bookingId])`, `@@index([entryType, occurredAt])` | Ledger queries, reporting |
| Payout | `@@index([bookingId])`, `@@index([status])`, `@@index([status, createdAt])` | Payout tracking, scheduled processing |
| AuditEvent | `@@index([entityType, entityId])`, `@@index([actorUserId, createdAt])`, `@@index([action, createdAt])`, `@@index([createdAt])` | Entity audit trail, user activity, action analytics |
| AnalyticsEvent | `@@index([event, occurredAt])` | Funnel analysis |
| BackgroundJob | `@@index([status, runAt])`, `@@index([queue, status, runAt])`, `@@index([type, status])` | Job polling, queue management |
| FeatureFlag | `@@unique([key])` | Flag evaluation |
| FeatureFlagOverride | `@@unique([flagKey, scopeType, scopeId])`, `@@index([scopeType, scopeId])` | Override lookup |

---

## 6. Data Integrity Rules

### 6.1 Referential Integrity
- All foreign keys enforced at DB level via Prisma relations
- Cascade deletes on: QuoteSession → QuoteLineItem, Booking → child entities, PDIOrder → PDIChecklistItem
- SetNull on: PilotIntervention.bookingId (interventions persist after booking delete)

### 6.2 Business Rule Constraints (Enforced in Application Layer)
- **Money**: All amounts stored as BigInt minor units (kobo), never floats
- **Availability**: Overlap checked against MachineAvailabilityBlock + AvailabilityHold + Booking (12 occupying statuses)
- **Hold Expiry**: Automatic release via background job (hold_expiry)
- **Booking State**: Transitions validated against BOOKING_TRANSITIONS (27 states)
- **Payment State**: Transitions validated against PAYMENT_TRANSITIONS (13 states)
- **Dual Control**: Payouts/Refunds above threshold require different-user approval
- **PDI Requirement**: Enforced by PilotConfig.pdiRequiredAboveMinor + booking.pdiRequired
- **Concurrency Cap**: PilotConfig.concurrentBookingCap limits active bookings

### 6.3 Audit Requirements
- Every sensitive action creates AuditEvent with: actor, timestamp, old/new values, reason, sourceChannel
- Financial ledger (EscrowLedgerEntry) is append-only; corrections are new reversing entries
- Idempotency keys on all webhook handlers and critical mutations

---

## 7. Migration & Versioning

```mermaid
graph LR
    subgraph "Prisma Migrate"
        M1[Initial Schema\n2016 lines]
        M2[Phase 3: Supply & Catalogue]
        M3[Phase 4: Quotes & Availability]
        M4[Phase 5: Bookings & Payments]
        M5[Phase 6: PDI & Dispatch]
        M6[Phase 7: Reporting]
        M7[Phase 8: Pilot Config]
    end
    
    M1 --> M2 --> M3 --> M4 --> M5 --> M6 --> M7
    
    style M1 fill:#e3f2fd
    style M7 fill:#fff3e0
```

### 7.1 Seed Data Requirements
- Countries: NG (Nigeria)
- Currencies: NGN (Nigerian Naira, minorUnits=2)
- TimeZones: Africa/Lagos
- Regions: FCT, Nasarawa, Niger, Kogi (satellite corridors)
- Cities: Abuja (FCT), Gwagwalada, Kuje, Bwari, Lugbe, Kubwa
- Service Areas: Idu Industrial, Airport Road, Kubwa, Gwagwalada, etc.
- Corridors: Airport Road, Kubwa Expressway, Gwagwalada Road, etc.
- Distance Zones: Zone 1 (0-10km), Zone 2 (10-25km), Zone 3 (25-50km), Zone 4 (50km+)
- Machine Categories: Excavator, Bulldozer, Crane, Dumper, Grader, Roller, Loader
- Document Requirements: CAC Certificate, Tax Clearance, Insurance, Operator Licences, etc.
- Policy Keys: Customer convenience fee %, Supplier commission %, Operator floor prices, etc.
- Feature Flags: Default flags from registry.ts
- Roles: 12 RoleCode enum values

---

*Generated from codebase audit - Abuja Heavy Machinery & Mobilisation Platform*
*Prisma Schema: 2016 lines, 60+ models, 40+ enums*
*Last updated: 2026-12-03*