# Architecture Documentation

## Abuja Heavy Machinery & Mobilisation Platform

---

## 1. System Context (C4 Level 1)

```mermaid
C4Context
title System Context Diagram - Abuja Heavy Machinery Platform

Person(customer, "Customer/Contractor", "Books machinery, tracks dispatches, makes payments")
Person(supplier, "Machine Owner/Supplier", "Lists machines, manages availability, confirms bookings")
Person(operator, "Operator", "Accepts assignments, daily check-ins, submits evidence")
Person(lowbed, "Lowbed Provider", "Confirms mobilisation, updates dispatch milestones")
Person(technician, "PDI Technician", "Performs pre-delivery inspections, uploads evidence")
Person(opsAgent, "Operations Agent", "Coordinates confirmations, manages exceptions, dispatch board")
Person(financeAgent, "Finance Agent", "Reconciles payments, manages escrow, approves payouts")
Person(compliance, "Compliance/Admin", "Verifies suppliers, documents, sanctions screening")
Person(superAdmin, "Super Admin", "Configures pricing, policies, feature flags, integrations")

System_Boundary(platform, "Abuja Heavy Machinery Platform") {
    System(api, "Backend API", "Fastify/TypeScript - Booking orchestration, payments, dispatch, RBAC, audit")
    System(web, "Web Frontend", "Next.js 15/React - Customer, supplier, field, admin UIs")
    SystemDb(db, "PostgreSQL", "Prisma ORM - Transactional data, audit logs, feature flags, job queue")
    System_Ext(storage, "Object Storage (S3/R2)", "Photos, documents, PDI videos, invoices, evidence")
    System_Ext(queue, "Job Queue (pg-boss)", "Background jobs: expiry timers, notifications, reconciliation, KPI aggregation")
}

System_Ext(twilio, "Twilio", "WhatsApp Business API + SMS notifications")
System_Ext(payment, "Payment Gateway (Paystack/Flutterwave)", "Collection, webhooks, refunds, reconciliation")
System_Ext(maps, "Maps/Geospatial (Google Maps/Mapbox)", "Geocoding, distance matrix, corridor polygons, geofencing")
System_Ext(email, "Email (SendGrid)", "Transactional emails, reports")
System_Ext(monitoring, "Monitoring (Sentry/Datadog)", "Error tracking, metrics, logs")
System_Ext(analytics, "Analytics Replica", "Operational and financial dashboards")

Rel(customer, web, "HTTPS", "Books, pays, tracks")
Rel(supplier, web, "HTTPS", "Lists machines, manages availability")
Rel(operator, web, "HTTPS", "Check-ins, evidence submission")
Rel(lowbed, web, "HTTPS", "Dispatch milestones")
Rel(technician, web, "HTTPS", "PDI checklists")
Rel(opsAgent, web, "HTTPS", "Command centre, booking board")
Rel(financeAgent, web, "HTTPS", "Escrow, payouts, reconciliation")
Rel(compliance, web, "HTTPS", "Verification queue")
Rel(superAdmin, web, "HTTPS", "Platform configuration")

Rel(web, api, "REST/JSON", "All frontend requests")
Rel(api, db, "SQL", "Prisma ORM")
Rel(api, storage, "Signed URLs", "Media upload/download")
Rel(api, queue, "SQL", "Job scheduling")
Rel(api, twilio, "HTTPS", "WhatsApp/SMS notifications")
Rel(api, payment, "HTTPS", "Payment processing, webhooks")
Rel(api, maps, "HTTPS", "Geocoding, distances, corridors")
Rel(api, email, "HTTPS", "Email notifications")
Rel(api, monitoring, "HTTPS", "Errors, metrics")
Rel(queue, db, "SQL", "Job persistence")
Rel(analytics, db, "SQL", "Read replica for reporting")
```

---

## 2. Container Diagram (C4 Level 2)

```mermaid
C4Container
title Container Diagram - Abuja Heavy Machinery Platform

Container_Boundary(platform, "Abuja Heavy Machinery Platform") {
    Container(web, "Web Application", "Next.js 15, React 19, Tailwind CSS, PWA", "Responsive customer, supplier, field, and admin UIs with offline support")
    
    Container(api, "Backend API", "Fastify 5, TypeScript, Node.js 22", "REST API with 17 domain modules: auth, bookings, quotes, operations, payments, admin, etc.")
    
    ContainerDb(db, "Primary Database", "PostgreSQL 16, Prisma ORM", "Transactional data: users, bookings, machines, payments, audit events, feature flags, job queue")
    
    ContainerDb(queue, "Job Queue", "pg-boss (PostgreSQL-backed)", "At-least-once delivery, idempotent handlers: expiry, notifications, reconciliation, KPI aggregation")
    
    Container(storage, "Object Storage", "AWS S3 / Cloudflare R2", "Private storage with signed URLs: identity docs, machine photos, PDI videos, invoices, evidence")
}

Container_Ext(twilio, "Twilio", "WhatsApp Business API + SMS", "Notification delivery, webhook reception")
Container_Ext(payment, "Payment Gateway", "Paystack / Flutterwave", "Payment collection, authorisation, capture, refunds, webhooks")
Container_Ext(maps, "Maps Provider", "Google Maps Platform / Mapbox", "Geocoding, distance matrix, corridor polygons, geofencing")
Container_Ext(email, "Email Provider", "SendGrid", "Transactional emails, scheduled reports")
Container_Ext(monitoring, "Monitoring Stack", "Sentry (errors), Datadog/Grafana (metrics/logs)", "Observability")
Container_Ext(analytics, "Analytics Replica", "PostgreSQL Read Replica", "Operational and financial dashboards")

Rel(web, api, "HTTPS/REST/JSON", "API calls with correlation IDs")
Rel(api, db, "PostgreSQL Protocol", "Prisma Client - connection pooled")
Rel(api, queue, "PostgreSQL Protocol", "Job scheduling via pg-boss")
Rel(api, storage, "HTTPS/S3 API", "Presigned URLs for upload/download")
Rel(api, twilio, "HTTPS/REST", "WhatsApp templates, SMS, webhook verification")
Rel(api, payment, "HTTPS/REST", "Payment intents, webhooks (HMAC verified)")
Rel(api, maps, "HTTPS/REST", "Geocoding, distance, corridors")
Rel(api, email, "HTTPS/REST", "Email sending")
Rel(api, monitoring, "HTTPS", "Error reporting, metrics push")
Rel(queue, db, "PostgreSQL Protocol", "Job persistence in same DB")
Rel(analytics, db, "PostgreSQL Replication", "Async read replica")
```

---

## 3. Component Diagram - API Module Structure (C4 Level 3)

```mermaid
C4Component
title Component Diagram - Backend API Domain Modules

Container_Boundary(api, "Backend API (Fastify)") {
    Component(auth, "Auth Module", "JWT, phone verification, session management, MFA")
    Component(orgs, "Organisations Module", "Multi-tenant orgs, membership, invitations, settings")
    Component(rbac, "RBAC Module", "12 roles, 69 permissions, role assignment, policy evaluation")
    Component(supplier, "Supplier Compliance Module", "KYC, document verification, verification queue, sanctions")
    Component(machines, "Machines Module", "Catalogue, specs, attachments, rate cards, availability blocks, photos")
    Component(operators, "Operators Module", "Profiles, credentials, competencies, daily rates, service areas")
    Component(lowbeds, "Lowbeds Module", "Vehicles, capacity, routes, rate cards, availability")
    Component(locations, "Locations Module", "Site locations, corridors, geocoding, distance calculation")
    Component(availability, "Availability Module", "Multi-resource intersection, holds, conflict detection")
    Component(pricing, "Pricing Module", "Quote calculation, rate-card versioning, policy-driven pricing, fees")
    Component(quotes, "Quotes Module", "5-step configurator, session management, hold/expiry, itemised breakdown")
    Component(bookings, "Bookings Module", "State machine (27 states), participants, milestones, overrides, contracts")
    Component(pdi, "PDI Module", "Orders, checklists, evidence, pass/fail, waiver, technician assignment")
    Component(dispatch, "Dispatch Module", "12-step milestones, SLA timers, evidence, exceptions, breakdowns")
    Component(checkins, "Daily Check-ins Module", "Offline queue, sync, hour-meter, GPS, 3 statuses")
    Component(payments, "Payments Module", "Payment intents, escrow ledger, payouts, refunds, invoices, webhooks")
    Component(disputes, "Disputes Module", "Cases, evidence, resolution, admin review, escalation")
    Component(notifications, "Notifications Module", "WhatsApp/SMS/email templates, delivery, webhook handling")
    Component(reporting, "Reporting Module", "KPI dashboards, GMV, take-rate, supplier scorecards, exports")
    Component(audit, "Audit Module", "Append-only events: actor, timestamp, old/new, reason, channel")
    Component(flags, "Feature Flags Module", "DB-driven, percentage rollouts, kill switches, scoped overrides")
    Component(jobs, "Background Jobs Module", "Queue workers: expiry, reminders, reconciliation, aggregation, cleanup")
    Component(admin, "Admin Module", "Command centre, supplier verification, booking board, config management")
    Component(health, "Health Module", "Liveness, readiness, dependency checks, metrics endpoint")
}

Rel(auth, rbac, "Uses", "Permission evaluation")
Rel(orgs, rbac, "Uses", "Org-scoped roles")
Rel(supplier, auth, "Uses", "Verified supplier identity")
Rel(machines, supplier, "Uses", "Owner verification")
Rel(operators, supplier, "Uses", "Operator belongs to supplier")
Rel(lowbeds, supplier, "Uses", "Lowbed belongs to supplier")
Rel(locations, maps, "Uses", "Geocoding, corridors")
Rel(availability, machines, "Uses", "Machine blocks")
Rel(availability, operators, "Uses", "Operator schedules")
Rel(availability, lowbeds, "Uses", "Lowbed schedules")
Rel(availability, pdi, "Uses", "Technician schedules")
Rel(pricing, machines, "Uses", "Rate cards")
Rel(pricing, operators, "Uses", "Operator rates")
Rel(pricing, lowbeds, "Uses", "Lowbed rates")
Rel(pricing, locations, "Uses", "Distance calculation")
Rel(quotes, availability, "Uses", "Hold creation")
Rel(quotes, pricing, "Uses", "Itemised calculation")
Rel(bookings, quotes, "Uses", "Quote → booking")
Rel(bookings, auth, "Uses", "Participant confirmation")
Rel(bookings, pdi, "Uses", "PDI workflow")
Rel(bookings, dispatch, "Uses", "Milestone chain")
Rel(bookings, payments, "Uses", "Escrow, payouts")
Rel(bookings, audit, "Uses", "State transitions")
Rel(pdi, machines, "Uses", "Machine inspection")
Rel(pdi, notifications, "Uses", "Technician assignment")
Rel(dispatch, lowbeds, "Uses", "Lowbed assignment")
Rel(dispatch, notifications, "Uses", "Milestone updates")
Rel(checkins, bookings, "Uses", "Active rental check-ins")
Rel(payments, bookings, "Uses", "Booking-linked intents")
Rel(payments, audit, "Uses", "Financial audit trail")
Rel(disputes, bookings, "Uses", "Booking-linked cases")
Rel(notifications, twilio, "Uses", "Delivery")
Rel(reporting, db, "Reads", "Analytics queries")
Rel(flags, db, "Reads/Writes", "Flag definitions")
Rel(jobs, all, "Triggers", "Scheduled work")
Rel(admin, all, "Manages", "Platform operations")
```

---

## 4. Data Flow - Booking Lifecycle

```mermaid
flowchart TD
    subgraph "Customer Journey"
        C1[Customer opens web app]
        C2[5-step configurator\nBase → Operator → Schedule → Add-ons → Checkout]
        C3[Quote generated with\nitemised breakdown]
        C4[Customer reviews &\nconfirms quote]
        C5[Availability hold created\n30-60 min window]
    end
    
    subgraph "Supplier Confirmation (Ping-to-Confirm)"
        S1[Secure links sent via\nWhatsApp/SMS to all parties]
        S2[Machine owner confirms]
        S3[Operator confirms]
        S4[Lowbed provider confirms]
        S5[PDI technician confirms\n(if selected)]
        S6[All mandatory confirmed?]
        S7[AWAITING_PAYMENT]
        S8[Any decline/expiry →\nRelease hold, offer alternatives]
    end
    
    subgraph "Payment & Escrow"
        P1[Customer initiates payment]
        P2[Payment gateway\nauthorises/captures]
        P3[Escrow ledger entry\nCREATED]
        P4[Booking → PAID]
        P5[PDI_PENDING\n(if PDI selected)]
    end
    
    subgraph "PDI & Dispatch"
        D1[PDI assigned to technician]
        D2[Technician completes\nchecklist + evidence]
        D3{PDI Pass?}
        D4[PDI_FAILED →\nSwap/Refund/Revise]
        D5[PDI_PASSED →\nDISPATCH_READY]
        D6[12-step milestone chain\nYard → Load → Depart → Arrive → Unload → Operator → Accept → Active]
    end
    
    subgraph "Active Rental"
        A1[Daily check-ins\n(offline-capable)]
        A2[Hour-meter photos\n+ optional GPS]
        A3[3 statuses: Active/Standby/Breakdown]
        A4[Breakdown →\nPause/adjust billable time]
    end
    
    subgraph "Completion & Settlement"
        F1[Customer accepts handover]
        F2[COMPLETION_PENDING]
        F3[Dispute window\n(24-48h)]
        F4[Milestone evidence verified]
        F5[Payout released to supplier]
        F6[Booking → COMPLETED]
        F7[Escrow → RELEASED]
    end
    
    C1 --> C2 --> C3 --> C4 --> C5
    C5 --> S1 --> S2 & S3 & S4 & S5
    S2 & S3 & S4 & S5 --> S6
    S6 -->|Yes| S7
    S6 -->|No| S8
    S7 --> P1 --> P2 --> P3 --> P4 --> P5
    P5 --> D1 --> D2 --> D3
    D3 -->|Fail| D4
    D3 -->|Pass| D5 --> D6
    D6 --> A1 --> A2 --> A3
    A3 -->|Breakdown| A4
    A3 --> F1 --> F2 --> F3 --> F4 --> F5 --> F6 --> F7
```

---

## 5. Deployment Architecture

```mermaid
C4Deployment
title Deployment Diagram - Abuja Heavy Machinery Platform

Node_Ext(user, "User Devices", "Mobile browsers, desktop") {
    Container(web, "Web App", "Next.js SSR + PWA")
}

Node(apiServer, "API Server", "Node.js 22, Fastify") {
    Container(api, "Backend API", "17 domain modules")
    Container(jobs, "Job Workers", "pg-boss consumers")
}

Node(dbServer, "Database Server", "PostgreSQL 16") {
    ContainerDb(primary, "Primary DB", "Read/Write")
    ContainerDb(replica, "Read Replica", "Analytics/Reporting")
    ContainerDb(queueDb, "Job Queue Tables", "pg-boss schema")
}

Node(storageNode, "Object Storage", "AWS S3 / Cloudflare R2") {
    Container(storage, "Buckets", "Private, signed URLs")
}

Node_Ext(twilio, "Twilio", "WhatsApp/SMS")
Node_Ext(payment, "Payment Gateway", "Paystack/Flutterwave")
Node_Ext(maps, "Maps Provider", "Google Maps/Mapbox")
Node_Ext(email, "Email", "SendGrid")
Node_Ext(monitoring, "Monitoring", "Sentry/Datadog")

Rel(user, web, "HTTPS/WSS", "Browser requests")
Rel(web, api, "HTTPS", "API calls")
Rel(api, primary, "PostgreSQL", "Prisma pooled connections")
Rel(api, queueDb, "PostgreSQL", "Job scheduling")
Rel(jobs, queueDb, "PostgreSQL", "Job processing")
Rel(primary, replica, "Async Replication", "Read scaling")
Rel(api, storage, "HTTPS/S3 API", "Presigned URLs")
Rel(api, twilio, "HTTPS", "Notifications")
Rel(api, payment, "HTTPS", "Payments + webhooks")
Rel(api, maps, "HTTPS", "Geospatial")
Rel(api, email, "HTTPS", "Emails")
Rel(api, monitoring, "HTTPS", "Telemetry")
```

---

## 6. Security Boundaries

```mermaid
graph TB
    subgraph "Public Internet"
        CDN[CDN / WAF\nRate limiting, bot protection]
    end
    
    subgraph "DMZ / Edge"
        LB[Load Balancer\nTLS termination]
        API_GW[API Gateway\nAuth validation, correlation IDs]
    end
    
    subgraph "Application Zone (Private)"
        API[Backend API\nFastify]
        WORKERS[Background Workers]
        WEB[Next.js Web\nSSR]
    end
    
    subgraph "Data Zone (Private, No Internet)"
        PG_PRIMARY[(PostgreSQL Primary)]
        PG_REPLICA[(Read Replica)]
        REDIS[(Redis - if used)]
        S3[(S3/R2\nPrivate buckets)]
    end
    
    subgraph "External Services (Trusted)"
        TWILIO[Twilio\nWhatsApp/SMS]
        PAYMENT[Payment Gateway\nPaystack/Flutterwave]
        MAPS[Maps Provider]
        EMAIL[SendGrid]
        MONITORING[Sentry/Datadog]
    end
    
    CDN --> LB
    LB --> API_GW
    API_GW --> API
    API_GW --> WEB
    API --> PG_PRIMARY
    API --> S3
    API --> TWILIO
    API --> PAYMENT
    API --> MAPS
    API --> EMAIL
    API --> MONITORING
    WORKERS --> PG_PRIMARY
    PG_PRIMARY -.->|Async replication| PG_REPLICA
    
    classDef public fill:#ffe6e6,stroke:#cc0000
    classDef dmz fill:#fff3e0,stroke:#e65100
    classDef app fill:#e8f5e9,stroke:#2e7d32
    classDef data fill:#e3f2fd,stroke:#1565c0
    classDef ext fill:#f3e5f5,stroke:#7b1fa2
    
    class CDN public
    class LB,API_GW dmz
    class API,WORKERS,WEB app
    class PG_PRIMARY,PG_REPLICA,REDIS,S3 data
    class TWILIO,PAYMENT,MAPS,EMAIL,MONITORING ext
```

---

## 7. Key Architectural Decisions

| Decision | Rationale | Trade-offs |
|----------|-----------|------------|
| **Modular Monolith** | Business rules still validating; premature splitting adds coordination cost | Scaling requires vertical then horizontal; eventual extraction path planned |
| **PostgreSQL + Prisma** | Strong JSONB, mature, financial ledger proven, single DB for queue (pg-boss) | Single writer bottleneck; read replica for analytics |
| **pg-boss over BullMQ** | Fewer infrastructure deps (no Redis), same DB, transactional job scheduling | Less mature ecosystem; Redis would offer more features |
| **Append-only Audit** | Regulatory compliance, dispute resolution, debugging | Storage growth; partitioning/archiving strategy needed |
| **Money as BigInt (minor units)** | No floating-point errors, exact arithmetic | Application-level formatting required |
| **Feature Flags in DB** | No external deps, percentage rollouts, kill switches, scoped overrides | Requires DB read on each flag check; caching strategy needed |
| **Offline-first Check-ins** | Weak connectivity at sites (2G/3G) | Conflict resolution on sync; late-sync flagging |
| **Dual-control Finance** | Escrow/payouts above threshold require different-user approval | Slower operations; audit trail mandatory |

---

## 8. Scalability & Performance Targets

| Metric | Target | Strategy |
|--------|--------|----------|
| API p95 latency | < 200ms | Connection pooling, query optimization, read replicas |
| Quote calculation | < 500ms | Cached rate cards, pre-computed distance matrix |
| Hold creation | < 100ms | Optimistic locking, minimal DB writes |
| Payment webhook processing | < 1s | Idempotent handlers, async job for heavy work |
| Daily check-in sync | < 2s batch | Batch upserts, conflict resolution |
| Concurrent bookings (pilot) | 50 | Cap enforced by PilotConfig |
| Concurrent bookings (scale) | 1000+ | Horizontal API scaling, read replicas, queue partitioning |
| Database size (Year 1) | ~50GB | Partitioning audit/events, archive old bookings |

---

## 9. Observability

```mermaid
graph LR
    subgraph "API Layer"
        REQ[Request\nCorrelation ID]
        TRACE[Distributed Tracing\nOpenTelemetry]
        METRICS[Prometheus Metrics\nRED + USE]
        LOGS[Structured Logs\nJSON, level, context]
        ERRORS[Sentry\nError tracking]
    end
    
    subgraph "Business Events"
        AUDIT[Audit Events\nAppend-only]
        ANALYTICS[Analytics Events\nFunnel, conversion]
        KPI[KPI Aggregation\nHourly/daily rollups]
    end
    
    subgraph "Infrastructure"
        HEALTH[Health Endpoints\nLiveness/Readiness]
        DB_METRICS[DB Metrics\nConnections, query time]
        QUEUE_METRICS[Queue Metrics\nDepth, latency, failures]
    end
    
    REQ --> TRACE
    REQ --> METRICS
    REQ --> LOGS
    TRACE --> ERRORS
    METRICS --> MONITORING[Datadog/Grafana]
    LOGS --> MONITORING
    AUDIT --> ANALYTICS_DB[(Analytics Replica)]
    ANALYTICS --> ANALYTICS_DB
    KPI --> ANALYTICS_DB
    HEALTH --> LB[Load Balancer]
    DB_METRICS --> MONITORING
    QUEUE_METRICS --> MONITORING
```

---

*Generated from codebase audit - Abuja Heavy Machinery & Mobilisation Platform*
*Last updated: 2026-12-03*