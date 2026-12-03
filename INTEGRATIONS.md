# Integrations & External Dependencies

This document maps all external system integrations for the Abuja Heavy Machinery & Mobilisation Platform.

---

## 1. Integration Overview Diagram

```mermaid
flowchart TB
    subgraph "Platform Core"
        API[Fastify API\nPort 3000]
        Jobs[Background Workers]
        Web[Next.js Web App\nPort 3001]
    end

    subgraph "Data Layer"
        PG[(PostgreSQL 16\nPrimary)]
        Redis[(Redis 7\nCache/Sessions/Queue)]
    end

    subgraph "Payment Gateway"
        PS[Paystack\nProduction]
        PM[Mock Provider\nDevelopment]
    end

    subgraph "Messaging & Comms"
        TW[Twilio\nSMS/WhatsApp]
        WA[WhatsApp Business API]
        EM[Email Provider\nResend/SendGrid]
    end

    subgraph "Geospatial & Routing"
        GM[Google Maps Platform\nDistance Matrix / Places]
        OSM[OpenStreetMap\nNominatim / OSRM]
    end

    subgraph "Storage"
        S3[AWS S3 / MinIO\nObject Storage]
        Local[Local FS\nDevelopment]
    end

    subgraph "Observability"
        Prom[Prometheus\nMetrics]
        Grafana[Grafana\nDashboards]
        Tempo[Tempo\nTraces]
        Loki[Loki\nLogs]
    end

    subgraph "Identity & Auth"
        JWT[JWT Tokens\nRS256]
        OTP[OTP Service\nInternal]
    end

    %% Core connections
    API --> PG
    API --> Redis
    API --> Jobs
    Web --> API

    %% Payments
    API --> PS
    API --> PM
    PS -.->|Webhook| API
    PM -.->|Webhook| API

    %% Messaging
    API --> TW
    API --> WA
    API --> EM
    TW -.->|Inbound SMS Webhook| API
    WA -.->|Status Webhook| API

    %% Geospatial
    API --> GM
    API --> OSM
    Jobs --> GM
    Jobs --> OSM

    %% Storage
    API --> S3
    API --> Local
    Web --> S3

    %% Observability
    API --> Prom
    API --> Tempo
    API --> Loki
    Jobs --> Prom
    Jobs --> Tempo
    Jobs --> Loki
    Prom --> Grafana
    Tempo --> Grafana
    Loki --> Grafana

    %% Auth
    API --> JWT
    API --> OTP
```

---

## 2. Payment Gateway: Paystack

### 2.1 Integration Details

| Aspect | Configuration |
|--------|---------------|
| **Provider** | Paystack (Nigeria's leading payment gateway) |
| **Environment** | `PAYMENTS_PROVIDER=paystack` (production) / `mock` (dev) |
| **API Base** | `https://api.paystack.co` |
| **Webhook URL** | `POST /v1/webhooks/paystack` |
| **Signature** | HMAC-SHA256 via `X-Paystack-Signature` header |
| **Idempotency** | `event:reference` key in `idempotency_keys` table |

### 2.2 Supported Flows

```mermaid
sequenceDiagram
    participant Customer
    participant API
    participant Paystack
    participant Webhook
    participant Jobs

    Customer->>API: POST /bookings/:id/payment-intent
    API->>Paystack: Create transaction (amount, reference, callback)
    Paystack-->>API: { authorizationUrl, reference, accessCode }
    API-->>Customer: Redirect to authorizationUrl
    Customer->>Paystack: Complete payment (card/bank/USSD)
    Paystack->>Webhook: POST /v1/webhooks/paystack (charge.success)
    Webhook->>Jobs: Enqueue payment.webhook_apply
    Jobs->>API: Apply payment → escrow ledger
    API->>Booking: transitionBooking(..., "PAID")
    Paystack-->>Customer: Redirect to callback URL
    Customer->>API: GET /v1/payments/intents/:id/verify
    API->>Paystack: Verify transaction
    API-->>Customer: { status: "SUCCESS", bookingId }
```

### 2.3 Webhook Events Handled

| Event | Action |
|-------|--------|
| `charge.success` | Enqueue `payment.webhook_apply` job |
| `transfer.success` | Record payout completion |
| `transfer.failed` | Mark payout failed, alert finance |

### 2.4 Security

- Raw body preserved for signature verification
- Per-IP rate limit: 600/min
- Payload cap: `WEBHOOK_MAX_BYTES` (default 128KB)
- Idempotency key prevents double-processing

### 2.5 Mock Provider (Development)

When `PAYMENTS_PROVIDER=mock` and not in production:
- `GET /v1/payments/mock-checkout` serves a test page
- No real money moves
- Simulates success/failure for testing

---

## 3. Messaging: Twilio (SMS + WhatsApp)

### 3.1 Integration Details

| Aspect | Configuration |
|--------|---------------|
| **Provider** | Twilio |
| **Channels** | SMS, WhatsApp Business API |
| **Account SID** | `TWILIO_ACCOUNT_SID` |
| **Auth Token** | `TWILIO_AUTH_TOKEN` |
| **From Number** | `TWILIO_MESSAGING_SERVICE_SID` |
| **WhatsApp Template SIDs** | Configured per template |

### 3.2 Outbound Flows

```mermaid
flowchart LR
    subgraph "Triggers"
        T1[Booking Created]
        T2[Participant Ping]
        T3[Booking Confirmed]
        T4[Milestone Update]
        T5[Check-in Reminder]
        T6[Payment Receipt]
    end

    subgraph "Notification Service"
        N1[renderTemplate]
        N2[dispatchNotification]
    end

    subgraph "Twilio"
        W1[(WhatsApp)]
        S1[(SMS)]
    end

    T1 --> N1
    T2 --> N1
    T3 --> N1
    T4 --> N1
    T5 --> N1
    T6 --> N1
    N1 --> N2
    N2 --> W1
    N2 --> S1
```

### 3.3 Templates (WhatsApp)

| Key | Channel | Use Case |
|-----|---------|----------|
| `supplier.confirm` | WhatsApp | New booking request to supplier |
| `booking.confirmed` | WhatsApp | All parties confirmed → customer |
| `pdi.scheduled` | WhatsApp | PDI appointment to technician |
| `dispatch.milestone` | WhatsApp | Milestone updates to parties |
| `checkin.reminder` | WhatsApp/SMS | Daily check-in reminder |
| `payment.receipt` | WhatsApp | Payment confirmation |
| `breakdown.alert` | WhatsApp/SMS | Breakdown notification |

### 3.4 Inbound SMS Webhook

```mermaid
sequenceDiagram
    participant Operator
    participant Twilio
    participant API
    participant Jobs

    Operator->>Twilio: SMS "CHECKIN BK123 8.5 120 OK"
    Twilio->>API: POST /v1/bookings/operations/webhooks/sms
    API->>API: Verify HMAC-SHA256 signature
    API->>API: Rate limit (300/min)
    API->>Jobs: Enqueue check-in processing
    Jobs->>API: Parse SMS, create DailyCheckIn
    API-->>Twilio: 200 OK
    Twilio-->>Operator: Reply SMS "Check-in recorded ✓"
```

**SMS Format**: `CHECKIN <bookingRef> <hours> <fuelLitres> <condition> [notes]`  
**Rate Limit**: 300 requests/minute per IP  
**Signature**: `X-Twilio-Signature` (HMAC-SHA256 over raw body + URL)

---

## 4. Geospatial & Routing

### 4.1 Providers

| Provider | Purpose | Environment |
|----------|---------|-------------|
| **Google Maps Platform** | Distance Matrix, Places Autocomplete, Geocoding | Production |
| **OpenStreetMap (Nominatim + OSRM)** | Distance Matrix, Geocoding | Development / Fallback |

### 4.2 Distance Calculation Flow

```mermaid
flowchart TD
    A[Quote: startAt, endAt, city, site] --> B{Distance Source?}
    B -->|ROUTING_API| C[Google Distance Matrix]
    B -->|MANUAL| D[Customer override distanceKm]
    C --> E[origin: supplier city centroid]
    C --> F[destination: site lat/lng or city centroid]
    E --> G[driving distance + duration]
    F --> G
    G --> H[pricing: mobilisation = base + perKm × km]
    D --> H
```

### 4.3 Configuration

```env
# Google Maps (Production)
GOOGLE_MAPS_API_KEY=AIza...
GOOGLE_MAPS_ENABLED=true

# OSRM (Development/Fallback)
OSRM_BASE_URL=http://localhost:5000  # self-hosted
OSRM_ENABLED=true

# Nominatim (Geocoding)
NOMINATIM_BASE_URL=https://nominatim.openstreetmap.org
NOMINATIM_EMAIL=ops@abuja-machinery.ng
```

### 4.4 Caching

- Distance results cached in Redis: `distance:{origin}:{dest}` (TTL 24h)
- Geocoding results cached: `geocode:{query}` (TTL 7d)
- Rate limits respected: Google 100k/day, OSRM unlimited (self-hosted)

---

## 5. Object Storage

### 5.1 Providers

| Environment | Provider | Config |
|-------------|----------|--------|
| **Production** | AWS S3 | `STORAGE_DRIVER=s3`, `S3_BUCKET`, `S3_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` |
| **Development** | Local FS | `STORAGE_DRIVER=local`, `LOCAL_STORAGE_ROOT=/data/uploads` |
| **Testing** | MinIO (S3-compatible) | `STORAGE_DRIVER=s3`, `S3_ENDPOINT=http://minio:9000` |

### 5.2 Asset Kinds & Access Control

| Kind | Access | Scan | Use Case |
|------|--------|------|----------|
| `PHOTO` | Public (after clean scan) | ClamAV | Machine photos, operator avatars |
| `DOCUMENT` | Private (uploader + platform staff) | ClamAV | KYC docs, compliance certificates |
| `REPORT` | Participants + platform | ClamAV | PDI reports, breakdown photos |
| `OTHER` | Context-dependent | ClamAV | Miscellaneous |

### 5.3 Upload Flow

```mermaid
sequenceDiagram
    participant Client
    participant API
    participant Storage
    participant ClamAV
    participant DB

    Client->>API: POST /v1/assets (base64 + metadata)
    API->>Storage: persistUpload (stream to S3/local)
    Storage-->>API: { storageKey, mimeType, size, checksum, scanStatus }
    API->>DB: CREATE Asset record
    API-->>Client: { id, url: /v1/assets/:id/content }
    
    par Async Scan
        Storage->>ClamAV: Scan object
        ClamAV-->>Storage: CLEAN / INFECTED
        Storage->>DB: UPDATE Asset scanStatus
    end
```

### 5.4 Download Flow

```mermaid
sequenceDiagram
    participant Client
    participant API
    participant Storage

    Client->>API: GET /v1/assets/:id/url
    API->>API: assertAssetReadable (auth + scan check)
    API->>Storage: createSignedUrl(storageKey, TTL=3600s)
    Storage-->>API: Signed URL
    API-->>Client: { url, expiresInSeconds: 3600 }
    Client->>Storage: GET signed URL (direct, no API)
    Storage-->>Client: File bytes
```

---

## 6. Email

### 6.1 Provider

| Environment | Provider | Config |
|-------------|----------|--------|
| **Production** | Resend | `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `EMAIL_FROM=noreply@abuja-machinery.ng` |
| **Development** | Console log | `EMAIL_PROVIDER=console` |

### 6.2 Email Types

| Template | Trigger | Recipient |
|----------|---------|-----------|
| `welcome` | User registration | New user |
| `booking.confirmation` | Booking confirmed | Customer |
| `payment.receipt` | Payment captured | Customer |
| `payout.notification` | Payout released | Supplier/Operator/Lowbed/Technician |
| `refund.confirmation` | Refund processed | Customer |
| `verification.decision` | Supplier/operator verified/rejected | Applicant |
| `pilot.intervention` | Pilot intervention recorded | Platform ops |
| `audit.digest` | Daily audit summary | Compliance admins |

---

## 7. Observability Stack

### 7.1 Components

| Component | Purpose | Port | Retention |
|-----------|---------|------|-----------|
| **Prometheus** | Metrics collection | 9090 | 30d |
| **Grafana** | Dashboards & alerting | 3000 | — |
| **Tempo** | Distributed traces | 3200 | 7d |
| **Loki** | Log aggregation | 3100 | 14d |
| **Alertmanager** | Alert routing | 9093 | — |

### 7.2 Instrumentation

```mermaid
flowchart LR
    API[Fastify API] -->|Prometheus Client| P[Prometheus]
    API -->|OpenTelemetry| T[Tempo]
    API -->|Pino + Loki Transport| L[Loki]
    
    Jobs[Background Workers] -->|Prometheus Client| P
    Jobs -->|OpenTelemetry| T
    Jobs -->|Pino + Loki Transport| L
    
    Web[Next.js Web] -->|Next.js OTel| T
    Web -->|Console/Structured| L
    
    P --> G[Grafana]
    T --> G
    L --> G
```

### 7.3 Key Metrics

| Metric | Type | Labels | Description |
|--------|------|--------|-------------|
| `http_requests_total` | Counter | method, path, status | API request volume |
| `http_request_duration_seconds` | Histogram | method, path | Latency percentiles |
| `booking_created_total` | Counter | city, status | Booking funnel |
| `payment_webhook_events` | Counter | provider, event, result | Payment webhook processing |
| `job_queue_depth` | Gauge | type, status | Background job backlog |
| `job_duration_seconds` | Histogram | type | Job processing time |
| `cache_hit_ratio` | Gauge | cache_name | Redis cache effectiveness |
| `db_pool_usage` | Gauge | | Prisma connection pool |

### 7.4 Key Dashboards

- **API Golden Signals**: Rate, Errors, Duration, Saturation
- **Booking Lifecycle**: Funnel from quote → completed
- **Payment Flow**: Intent → capture → release → refund
- **Dispatch Operations**: Milestone completion rates
- **System Health**: DB, Redis, queue, external APIs

---

## 8. Database: PostgreSQL

### 8.1 Connection

| Parameter | Value |
|-----------|-------|
| **Version** | 16 |
| **Pool** | Prisma (default 10 connections) |
| **Extensions** | `pgcrypto`, `uuid-ossp`, `btree_gin`, `pg_trgm` |
| **Timezone** | UTC (stored), Africa/Lagos (display) |

### 8.2 Read Replicas (Future)

```env
# Primary (writes)
DATABASE_URL=postgresql://user:pass@primary:5432/abuja

# Replica (reads) - optional
DATABASE_READ_URL=postgresql://user:pass@replica:5432/abuja
```

Prisma middleware routes `findMany`/`findUnique` to read replica when available.

---

## 9. Cache & Queue: Redis

### 9.1 Usage

| Database | Purpose | TTL |
|----------|---------|-----|
| **0** | Sessions, rate limits, idempotency keys | Session: 15min / Rate: window / Idempotency: 24h |
| **1** | Catalogue cache (categories, attachments, doc requirements) | 60s |
| **2** | Distance/geocode cache | 24h / 7d |
| **3** | Background job queue (BullMQ) | Job TTL: 7d |

### 9.2 Queue Configuration

```typescript
// BullMQ queues (apps/api/src/plugins/jobs.ts)
const queues = {
  default: { concurrency: 10 },
  payments: { concurrency: 5 },      // webhook processing
  notifications: { concurrency: 20 }, // SMS/WhatsApp/Email
  operations: { concurrency: 8 },    // check-ins, milestones
  reporting: { concurrency: 2 },     // heavy exports
  maintenance: { concurrency: 1 },   // cleanup, reconciliation
};
```

### 9.3 Job Types

| Type | Queue | Max Attempts | Idempotency |
|------|-------|--------------|-------------|
| `payment.webhook_apply` | payments | 8 | `payment.webhook_apply:{event}:{reference}` |
| `notification.dispatch` | notifications | 5 | `notification:{template}:{to}:{relatedId}` |
| `checkin.process` | operations | 3 | `checkin:{bookingId}:{date}:{source}` |
| `milestone.complete` | operations | 3 | `milestone:{bookingId}:{step}` |
| `payout.release` | payments | 5 | `payout:{payoutId}:release` |
| `refund.process` | payments | 5 | `refund:{refundId}:process` |
| `reconciliation.daily` | maintenance | 1 | `reconciliation:daily:{date}` |
| `audit.retention` | maintenance | 1 | `audit:retention:{date}` |

---

## 10. Feature Flags (Database-Driven)

### 10.1 Evaluation Flow

```mermaid
flowchart TD
    A[Request Context\nuserId, orgId, cityCode] --> B{Flag Exists?}
    B -->|No| C[Default: false]
    B -->|Yes| D{Enabled?}
    D -->|No| C
    D -->|Yes| E{Kill Switch?}
    E -->|Yes| C
    E -->|No| F{Percentage Rollout}
    F -->|In Rollout| G[Hash(userId) < percentage]
    F -->|Full| H[Enabled]
    G -->|Yes| H
    G -->|No| C
    H --> I{Scoped Override?}
    I -->|Match| J[Override Value]
    I -->|No Match| H
```

### 10.2 Flag Lifecycle

| State | Description |
|-------|-------------|
| `DRAFT` | Created, not active |
| `ACTIVE` | Live, evaluating |
| `PAUSED` | Temporarily disabled |
| `ARCHIVED` | Retired, preserved for audit |

---

## 11. Security & Compliance

### 11.1 Network Boundaries

```mermaid
flowchart TB
    subgraph "Public Internet"
        Client[Customers, Suppliers]
        Providers[Paystack, Twilio, Google]
    end

    subgraph "DMZ / Edge"
        WAF[WAF / Cloudflare]
        LB[Load Balancer\nTLS Termination]
    end

    subgraph "Private Network"
        API[Fastify API\nPort 3000]
        Web[Next.js Web\nPort 3001]
        Workers[Background Workers]
    end

    subgraph "Data Tier"
        PG[(PostgreSQL)]
        Redis[(Redis)]
        S3[(S3/MinIO)]
    end

    subgraph "Observability"
        Prom[Prometheus]
        Tempo[Tempo]
        Loki[Loki]
    end

    Client --> WAF
    Providers -.->|Webhooks| WAF
    WAF --> LB
    LB --> API
    LB --> Web
    API --> PG
    API --> Redis
    API --> S3
    Workers --> PG
    Workers --> Redis
    API --> Prom
    API --> Tempo
    API --> Loki
    Workers --> Prom
    Workers --> Tempo
    Workers --> Loki
```

### 11.2 Secrets Management

| Secret | Source | Rotation |
|--------|--------|----------|
| `DATABASE_URL` | Kubernetes Secret / .env | 90 days |
| `JWT_PRIVATE_KEY` | KMS / File | 180 days |
| `PAYSTACK_SECRET_KEY` | Kubernetes Secret | 90 days |
| `TWILIO_AUTH_TOKEN` | Kubernetes Secret | 90 days |
| `GOOGLE_MAPS_API_KEY` | Kubernetes Secret | 180 days |
| `RESEND_API_KEY` | Kubernetes Secret | 90 days |
| `S3_ACCESS_KEY/SECRET` | IAM Role / Kubernetes Secret | 90 days |

### 11.3 Audit Requirements

All integrations that mutate financial or safety-critical data MUST:
1. Record `AuditEvent` with `sourceChannel` = `WEBHOOK` | `API` | `SMS` | `SCHEDULER`
2. Include correlation ID (`requestId`) for traceability
3. Preserve raw request/response for forensic analysis
4. Enforce idempotency to prevent duplicate processing

---

## 12. Local Development Stack

```yaml
# docker-compose.yml (simplified)
services:
  postgres:
    image: postgres:16
    environment:
      POSTGRES_DB: abuja
      POSTGRES_USER: dev
      POSTGRES_PASSWORD: dev
    ports: ["5432:5432"]
    volumes: [pgdata:/var/lib/postgresql/data]

  redis:
    image: redis:7-alpine
    ports: ["6379:6379"]
    volumes: [redisdata:/data]

  minio:
    image: minio/minio:latest
    command: server /data --console-address ":9001"
    ports: ["9000:9000", "9001:9001"]
    environment:
      MINIO_ROOT_USER: minioadmin
      MINIO_ROOT_PASSWORD: minioadmin
    volumes: [miniodata:/data]

  # Mock services for development
  mock-paystack:
    image: abuja/mock-paystack:latest
    ports: ["4000:4000"]

  mock-twilio:
    image: abuja/mock-twilio:latest
    ports: ["4001:4001"]

  # Observability (optional)
  prometheus:
    image: prom/prometheus:v2.48
    ports: ["9090:9090"]
    volumes: [./observability/prometheus.yml:/etc/prometheus/prometheus.yml]

  grafana:
    image: grafana/grafana:10.2
    ports: ["3000:3000"]
    volumes: [./observability/dashboards:/etc/grafana/provisioning/dashboards]
```

---

## 13. Integration Health Checks

### 13.1 Readiness Probe (`/health/ready`)

```typescript
// Checks performed:
- PostgreSQL: SELECT 1 (pool healthy)
- Redis: PING (read/write)
- Paystack: GET /transaction/verify/:testRef (if configured)
- Twilio: Account fetch (if configured)
- S3: HeadBucket (if configured)
- Google Maps: Distance Matrix test query (if configured)
```

### 13.2 Circuit Breakers

| Integration | Failure Threshold | Timeout | Fallback |
|-------------|-------------------|---------|----------|
| Paystack | 5 errors/30s | 30s | Queue webhook, alert |
| Twilio | 10 errors/60s | 10s | Log, retry via queue |
| Google Maps | 20 errors/60s | 5s | Fallback to OSRM |
| S3 | 5 errors/30s | 10s | Return 503, alert |

---

## 14. Version Compatibility Matrix

| Component | Version | Compatible Platform Version |
|-----------|---------|----------------------------|
| Node.js | 22.x (LTS) | ≥ 1.0.0 |
| PostgreSQL | 16.x | ≥ 1.0.0 |
| Redis | 7.x | ≥ 1.0.0 |
| Prisma | 5.x | ≥ 1.0.0 |
| Fastify | 4.x | ≥ 1.0.0 |
| Next.js | 15.x | ≥ 1.0.0 |
| React | 18.x | ≥ 1.0.0 |
| Paystack API | 2023-08-01 | ≥ 1.0.0 |
| Twilio API | 2010-04-01 | ≥ 1.0.0 |
| Google Maps | Distance Matrix v1 | ≥ 1.0.0 |
| BullMQ | 5.x | ≥ 1.0.0 |