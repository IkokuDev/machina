# Deployment Documentation

## Abuja Heavy Machinery & Mobilisation Platform

---

## 1. Deployment Architecture (C4 Level 2)

```mermaid
C4Deployment
title Deployment Diagram - Production Environment

Node_Ext(user, "Users", "Mobile browsers, desktop") {
    Container(web, "Web App", "Next.js 15 SSR + PWA", "Vercel / Cloudflare Pages")
}

Node(apiServer, "API Server", "Node.js 22, Fastify", "Railway / Render / AWS ECS") {
    Container(api, "Backend API", "17 domain modules")
    Container(jobs, "Job Workers", "pg-boss consumers")
}

Node(dbServer, "Database Server", "PostgreSQL 16", "Railway / Render / AWS RDS") {
    ContainerDb(primary, "Primary DB", "Read/Write, Connection Pooler")
    ContainerDb(replica, "Read Replica", "Analytics/Reporting")
    ContainerDb(queueDb, "Job Queue Tables", "pg-boss schema in same DB")
}

Node(storageNode, "Object Storage", "AWS S3 / Cloudflare R2", "Private buckets, signed URLs") {
    Container(storage, "Buckets", "Assets, documents, evidence")
}

Node_Ext(twilio, "Twilio", "WhatsApp Business API + SMS")
Node_Ext(payment, "Payment Gateway", "Paystack / Flutterwave")
Node_Ext(maps, "Maps Provider", "Google Maps Platform / Mapbox")
Node_Ext(email, "Email", "SendGrid")
Node_Ext(monitoring, "Monitoring", "Sentry (errors), Datadog/Grafana (metrics/logs)")
Node_Ext(analytics, "Analytics", "PostgreSQL Read Replica / Materialized Views")

Rel(user, web, "HTTPS/WSS", "Browser requests")
Rel(web, api, "HTTPS", "API calls with correlation IDs")
Rel(api, primary, "PostgreSQL", "Prisma pooled connections (PgBouncer)")
Rel(api, queueDb, "PostgreSQL", "Job scheduling")
Rel(jobs, queueDb, "PostgreSQL", "Job processing")
Rel(primary, replica, "Async Replication", "Read scaling for analytics")
Rel(api, storage, "HTTPS/S3 API", "Presigned URLs for upload/download")
Rel(api, twilio, "HTTPS", "WhatsApp templates, SMS, webhook verification")
Rel(api, payment, "HTTPS", "Payment intents, webhooks (HMAC)")
Rel(api, maps, "HTTPS", "Geocoding, distance, corridors")
Rel(api, email, "HTTPS", "Transactional emails")
Rel(api, monitoring, "HTTPS", "Error tracking, metrics, logs")
Rel(replica, analytics, "SQL", "Reporting queries")
```

---

## 2. Environment Strategy

```mermaid
graph TB
    subgraph "Local Development"
        DEV_API[API: localhost:3001]
        DEV_WEB[Web: localhost:3000]
        DEV_DB[(PostgreSQL: localhost:5432)]
        DEV_STORAGE[MinIO: localhost:9000]
        DEV_MOCKS[Mock Services\nTwilio, Payment, Maps]
    end
    
    subgraph "Staging (Pre-Production)"
        STG_API[API: staging-api.heavymachinery.ng]
        STG_WEB[Web: staging.heavymachinery.ng]
        STG_DB[(PostgreSQL: managed)]
        STG_STORAGE[S3/R2: staging bucket]
        STG_TWILIO[Twilio: test credentials]
        STG_PAYMENT[Payment: sandbox]
        STG_MAPS[Maps: test keys]
    end
    
    subgraph "Production"
        PROD_API[API: api.heavymachinery.ng]
        PROD_WEB[Web: app.heavymachinery.ng]
        PROD_DB[(PostgreSQL: managed, HA)]
        PROD_REPLICA[(Read Replica)]
        PROD_STORAGE[S3/R2: prod bucket]
        PROD_TWILIO[Twilio: live credentials]
        PROD_PAYMENT[Payment: live]
        PROD_MAPS[Maps: live keys]
        PROD_MONITORING[Sentry + Datadog]
    end
    
    DEV_API --> STG_API
    DEV_WEB --> STG_WEB
    STG_API --> PROD_API
    STG_WEB --> PROD_WEB
    
    classDef dev fill:#e3f2fd,stroke:#1565c0
    classDef stg fill:#fff3e0,stroke:#e65100
    classDef prod fill:#e8f5e9,stroke:#2e7d32
    
    class DEV_API,DEV_WEB,DEV_DB,DEV_STORAGE,DEV_MOCKS dev
    class STG_API,STG_WEB,STG_DB,STG_STORAGE,STG_TWILIO,STG_PAYMENT,STG_MAPS stg
    class PROD_API,PROD_WEB,PROD_DB,PROD_REPLICA,PROD_STORAGE,PROD_TWILIO,PROD_PAYMENT,PROD_MAPS,PROD_MONITORING prod
```

---

## 3. Infrastructure as Code (Docker Compose - Local)

```yaml
# docker-compose.yml (Local Development)
version: '3.8'

services:
  postgres:
    image: postgres:16-alpine
    container_name: abuja-postgres
    environment:
      POSTGRES_DB: abuja_machinery
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: postgres
    ports:
      - "5432:5432"
    volumes:
      - postgres_data:/var/lib/postgresql/data
      - ./packages/db/prisma/seed.sql:/docker-entrypoint-initdb.d/seed.sql
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U postgres"]
      interval: 5s
      timeout: 5s
      retries: 5

  minio:
    image: minio/minio:latest
    container_name: abuja-minio
    command: server /data --console-address ":9001"
    environment:
      MINIO_ROOT_USER: minioadmin
      MINIO_ROOT_PASSWORD: minioadmin
    ports:
      - "9000:9000"
      - "9001:9001"
    volumes:
      - minio_data:/data
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:9000/minio/health/live"]
      interval: 30s
      timeout: 20s
      retries: 3

  # Mock services for local development
  mock-twilio:
    image: wiremock/wiremock:latest
    container_name: abuja-mock-twilio
    ports:
      - "8081:8080"
    volumes:
      - ./mocks/twilio:/home/wiremock/mappings

  mock-payment:
    image: wiremock/wiremock:latest
    container_name: abuja-mock-payment
    ports:
      - "8082:8080"
    volumes:
      - ./mocks/payment:/home/wiremock/mappings

  mock-maps:
    image: wiremock/wiremock:latest
    container_name: abuja-mock-maps
    ports:
      - "8083:8080"
    volumes:
      - ./mocks/maps:/home/wiremock/mappings

volumes:
  postgres_data:
  minio_data:
```

---

## 4. Kubernetes Deployment (Production)

```yaml
# k8s/api-deployment.yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: abuja-api
  namespace: abuja-production
  labels:
    app: abuja-api
    version: v1.0.0
spec:
  replicas: 3
  selector:
    matchLabels:
      app: abuja-api
  template:
    metadata:
      labels:
        app: abuja-api
      annotations:
        prometheus.io/scrape: "true"
        prometheus.io/port: "3001"
        prometheus.io/path: "/metrics"
    spec:
      containers:
      - name: api
        image: ghcr.io/abuja-machinery/api:v1.0.0
        ports:
        - containerPort: 3001
          name: http
        envFrom:
        - configMapRef:
            name: abuja-api-config
        - secretRef:
            name: abuja-api-secrets
        resources:
          requests:
            memory: "512Mi"
            cpu: "250m"
          limits:
            memory: "1Gi"
            cpu: "1000m"
        livenessProbe:
          httpGet:
            path: /health/live
            port: 3001
          initialDelaySeconds: 30
          periodSeconds: 10
        readinessProbe:
          httpGet:
            path: /health/ready
            port: 3001
          initialDelaySeconds: 10
          periodSeconds: 5
        lifecycle:
          preStop:
            exec:
              command: ["sh", "-c", "sleep 10"]
      - name: pgbouncer
        image: edoburu/pgbouncer:latest
        ports:
        - containerPort: 6432
        envFrom:
        - configMapRef:
            name: pgbouncer-config
        - secretRef:
            name: pgbouncer-secrets
---
apiVersion: v1
kind: Service
metadata:
  name: abuja-api
  namespace: abuja-production
spec:
  selector:
    app: abuja-api
  ports:
  - port: 80
    targetPort: 3001
  type: ClusterIP
---
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: abuja-api-hpa
  namespace: abuja-production
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: abuja-api
  minReplicas: 3
  maxReplicas: 20
  metrics:
  - type: Resource
    resource:
      name: cpu
      target:
        type: Utilization
        averageUtilization: 70
  - type: Resource
    resource:
      name: memory
      target:
        type: Utilization
        averageUtilization: 80
  behavior:
    scaleDown:
      stabilizationWindowSeconds: 300
      policies:
      - type: Percent
        value: 10
        periodSeconds: 60
    scaleUp:
      stabilizationWindowSeconds: 60
      policies:
      - type: Percent
        value: 50
        periodSeconds: 60
      - type: Pods
        value: 4
        periodSeconds: 60
      selectPolicy: Max
```

```yaml
# k8s/jobs-deployment.yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: abuja-jobs
  namespace: abuja-production
spec:
  replicas: 2
  selector:
    matchLabels:
      app: abuja-jobs
  template:
    metadata:
      labels:
        app: abuja-jobs
    spec:
      containers:
      - name: worker
        image: ghcr.io/abuja-machinery/api:v1.0.0
        command: ["node", "dist/jobs/worker.js"]
        envFrom:
        - configMapRef:
            name: abuja-api-config
        - secretRef:
            name: abuja-api-secrets
        resources:
          requests:
            memory: "256Mi"
            cpu: "100m"
          limits:
            memory: "512Mi"
            cpu: "500m"
```

---

## 5. Database Migration Strategy

```mermaid
flowchart TD
    subgraph "CI Pipeline"
        A[Code Push] --> B[Run Tests]
        B --> C[Build Docker Images]
        C --> D[Push to Registry]
    end
    
    subgraph "Migration Process"
        D --> E[Deploy Migration Job]
        E --> F[Prisma Migrate Deploy]
        F --> G{Success?}
        G -->|No| H[Rollback Deploy]
        G -->|Yes| I[Health Checks]
        I --> J[Switch Traffic]
    end
    
    subgraph "Rollback Plan"
        H --> K[Revert DB Migration\n(if reversible)]
        K --> L[Deploy Previous Image]
        L --> M[Verify Health]
    end
    
    subgraph "Zero-Downtime Rules"
        N[Backward-compatible schema\nchanges only]
        O[Add columns/tables,\nnever remove in same PR]
        P[Multi-step for breaking\nchanges: add -> migrate -> remove]
    end
```

### 5.1 Migration Commands

```bash
# Development
pnpm db:migrate dev          # Create & apply migration
pnpm db:migrate reset        # Reset DB & reapply all
pnpm db:seed                 # Seed reference data

# Staging/Production (CI/CD)
pnpm db:migrate deploy       # Apply pending migrations
pnpm db:migrate status       # Check migration status

# Emergency rollback (if migration is reversible)
pnpm db:migrate resolve --rolled-back "migration_name"
```

---

## 6. Configuration Management

### 6.1 Environment Variables

```bash
# .env.example (Required for all environments)

# Application
NODE_ENV=production
APP_ENV=production
LOG_LEVEL=info
API_PORT=3001
WEB_PORT=3000

# Database
DATABASE_URL=postgresql://user:pass@host:5432/db?schema=public&connection_limit=20
DATABASE_URL_REPLICA=postgresql://user:pass@replica:5432/db?schema=public
DATABASE_POOL_SIZE=20

# Auth
JWT_SECRET=your-super-secret-jwt-key-min-32-chars
JWT_EXPIRY=15m
REFRESH_TOKEN_EXPIRY=7d
OTP_TTL_MINUTES=10
OTP_MAX_ATTEMPTS=3

# Feature Flags
FEATURE_FLAG_CACHE_TTL=30000

# Object Storage (S3/R2)
S3_ENDPOINT=https://your-account.r2.cloudflarestorage.com
S3_ACCESS_KEY_ID=your-access-key
S3_SECRET_ACCESS_KEY=your-secret-key
S3_BUCKET=abuja-machinery-prod
S3_REGION=auto
S3_PUBLIC_URL=https://assets.heavymachinery.ng

# Twilio (WhatsApp/SMS)
TWILIO_ACCOUNT_SID=ACxxxxxxxx
TWILIO_AUTH_TOKEN=your-auth-token
TWILIO_WHATSAPP_FROM=whatsapp:+14155238886
TWILIO_SMS_FROM=+14155238886
TWILIO_WEBHOOK_SECRET=your-webhook-secret

# Payment Gateway (Paystack)
PAYSTACK_SECRET_KEY=sk_live_xxxxxxxx
PAYSTACK_PUBLIC_KEY=pk_live_xxxxxxxx
PAYSTACK_WEBHOOK_SECRET=your-webhook-secret
PAYMENT_PROVIDER=paystack

# Maps (Google Maps)
GOOGLE_MAPS_API_KEY=your-api-key
MAPS_PROVIDER=google

# Email (SendGrid)
SENDGRID_API_KEY=SG.xxxxxxxx
SENDGRID_FROM_EMAIL=noreply@heavymachinery.ng
SENDGRID_FROM_NAME="Abuja Heavy Machinery"

# Monitoring
SENTRY_DSN=https://xxxx@sentry.io/xxxx
DATADOG_API_KEY=your-datadog-key
DATADOG_SITE=datadoghq.com

# Corridors & Distance
DEFAULT_CITY_ID=clxxxxxxxx
DEFAULT_CORRIDOR_ID=clxxxxxxxx
```

### 6.2 ConfigMap & Secrets (Kubernetes)

```yaml
# k8s/configmap.yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: abuja-api-config
  namespace: abuja-production
data:
  NODE_ENV: "production"
  APP_ENV: "production"
  LOG_LEVEL: "info"
  API_PORT: "3001"
  DATABASE_POOL_SIZE: "20"
  JWT_EXPIRY: "15m"
  REFRESH_TOKEN_EXPIRY: "7d"
  OTP_TTL_MINUTES: "10"
  OTP_MAX_ATTEMPTS: "3"
  FEATURE_FLAG_CACHE_TTL: "30000"
  S3_ENDPOINT: "https://your-account.r2.cloudflarestorage.com"
  S3_BUCKET: "abuja-machinery-prod"
  S3_REGION: "auto"
  S3_PUBLIC_URL: "https://assets.heavymachinery.ng"
  TWILIO_WHATSAPP_FROM: "whatsapp:+14155238886"
  TWILIO_SMS_FROM: "+14155238886"
  PAYMENT_PROVIDER: "paystack"
  MAPS_PROVIDER: "google"
  SENDGRID_FROM_EMAIL: "noreply@heavymachinery.ng"
  SENDGRID_FROM_NAME: "Abuja Heavy Machinery"
  DEFAULT_CITY_ID: "clxxxxxxxx"
  DEFAULT_CORRIDOR_ID: "clxxxxxxxx"
---
apiVersion: v1
kind: Secret
metadata:
  name: abuja-api-secrets
  namespace: abuja-production
type: Opaque
stringData:
  DATABASE_URL: "postgresql://user:pass@host:5432/db?schema=public&connection_limit=20"
  DATABASE_URL_REPLICA: "postgresql://user:pass@replica:5432/db?schema=public"
  JWT_SECRET: "your-super-secret-jwt-key-min-32-chars"
  S3_ACCESS_KEY_ID: "your-access-key"
  S3_SECRET_ACCESS_KEY: "your-secret-key"
  TWILIO_ACCOUNT_SID: "ACxxxxxxxx"
  TWILIO_AUTH_TOKEN: "your-auth-token"
  TWILIO_WEBHOOK_SECRET: "your-webhook-secret"
  PAYSTACK_SECRET_KEY: "sk_live_xxxxxxxx"
  PAYSTACK_PUBLIC_KEY: "pk_live_xxxxxxxx"
  PAYSTACK_WEBHOOK_SECRET: "your-webhook-secret"
  GOOGLE_MAPS_API_KEY: "your-api-key"
  SENDGRID_API_KEY: "SG.xxxxxxxx"
  SENTRY_DSN: "https://xxxx@sentry.io/xxxx"
  DATADOG_API_KEY: "your-datadog-key"
```

---

## 7. CI/CD Pipeline

```mermaid
flowchart TD
    subgraph "GitHub Actions - CI"
        A[Push to main/develop] --> B[Setup pnpm + Node 22]
        B --> C[Install Dependencies]
        C --> D[Generate Prisma Client]
        D --> E[TypeScript Compile]
        E --> F[Run Unit Tests]
        F --> G[Run Integration Tests]
        G --> H[Lint + Format Check]
        H --> I[Build Docker Images]
        I --> J[Push to GHCR]
    end
    
    subgraph "GitHub Actions - CD Staging"
        J --> K[Deploy to Staging]
        K --> L[Run Migrations]
        L --> M[Smoke Tests]
        M --> N[E2E Tests]
        N --> O{All Pass?}
        O -->|Yes| P[Tag Release Candidate]
        O -->|No| Q[Rollback & Alert]
    end
    
    subgraph "GitHub Actions - CD Production"
        P --> R[Manual Approval Gate]
        R --> S[Deploy to Production]
        S --> T[Run Migrations]
        T --> U[Health Checks]
        U --> V[Canary: 10% Traffic]
        V --> W{Metrics OK?}
        W -->|Yes| X[Full Rollout]
        W -->|No| Y[Rollback & Alert]
    end
```

### 7.1 GitHub Actions Workflow (Simplified)

```yaml
# .github/workflows/ci.yml
name: CI

on:
  push:
    branches: [main, develop]
  pull_request:
    branches: [main]

jobs:
  test:
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgres:16-alpine
        env:
          POSTGRES_DB: abuja_test
          POSTGRES_USER: postgres
          POSTGRES_PASSWORD: postgres
        ports: ["5432:5432"]
        options: >-
          --health-cmd "pg_isready -U postgres"
          --health-interval 10s
          --health-timeout 5s
          --health-retries 5
    
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v3
        with:
          version: 12
      - uses: actions/setup-node@v4
        with:
          node-version: '22'
          cache: 'pnpm'
      
      - name: Install dependencies
        run: pnpm install --frozen-lockfile
      
      - name: Generate Prisma Client
        run: pnpm db:generate
        env:
          DATABASE_URL: postgresql://postgres:postgres@localhost:5432/abuja_test
      
      - name: Run migrations
        run: pnpm db:migrate deploy
        env:
          DATABASE_URL: postgresql://postgres:postgres@localhost:5432/abuja_test
      
      - name: TypeScript compile
        run: pnpm build
      
      - name: Lint
        run: pnpm lint
      
      - name: Unit tests
        run: pnpm test:unit
      
      - name: Integration tests
        run: pnpm test:integration
        env:
          DATABASE_URL: postgresql://postgres:postgres@localhost:5432/abuja_test
      
      - name: Build Docker images
        run: |
          docker build -t ghcr.io/abuja-machinery/api:${{ github.sha }} -f apps/api/Dockerfile .
          docker build -t ghcr.io/abuja-machinery/web:${{ github.sha }} -f apps/web/Dockerfile .
      
      - name: Push to GHCR
        if: github.ref == 'refs/heads/main'
        run: |
          echo ${{ secrets.GHCR_TOKEN }} | docker login ghcr.io -u ${{ github.actor }} --password-stdin
          docker push ghcr.io/abuja-machinery/api:${{ github.sha }}
          docker push ghcr.io/abuja-machinery/web:${{ github.sha }}
```

---

## 8. Health Checks & Monitoring

```mermaid
graph TB
    subgraph "API Health Endpoints"
        LIVE[GET /health/live\nLiveness - Process alive]
        READY[GET /health/ready\nReadiness - DB, Queue, External deps]
        METRICS[GET /metrics\nPrometheus metrics]
    end
    
    subgraph "Dependency Checks"
        DB[PostgreSQL\nConnection pool\nQuery latency]
        QUEUE[pg-boss\nJob processing\nQueue depth]
        STORAGE[S3/R2\nPresigned URL generation\nBucket accessibility]
        TWILIO[Twilio\nWebhook verification\nMessage delivery]
        PAYMENT[Payment Gateway\nAPI connectivity\nWebhook processing]
        MAPS[Maps Provider\nGeocoding latency\nQuota remaining]
    end
    
    subgraph "Key Metrics (RED + USE)"
        RATE[Request Rate\nreq/s]
        ERRORS[Error Rate\n5xx / total]
        DURATION[Request Duration\np50, p95, p99]
        SATURATION[CPU, Memory, DB Connections\nQueue Depth]
        UTILIZATION[Resource Utilization\n%]
        THROUGHPUT[Jobs Processed/s\nEvents Ingested/s]
    end
    
    LIVE --> DB & QUEUE
    READY --> DB & QUEUE & STORAGE & TWILIO & PAYMENT & MAPS
    METRICS --> RATE & ERRORS & DURATION & SATURATION & UTILIZATION & THROUGHPUT
```

### 8.1 Health Check Implementation

```typescript
// apps/api/src/modules/health/routes.ts
import { FastifyInstance } from 'fastify'
import { prisma } from '@/lib/prisma'
import { queue } from '@/lib/queue'

export async function healthRoutes(app: FastifyInstance) {
  // Liveness - minimal check
  app.get('/health/live', async () => ({ status: 'ok' }))

  // Readiness - full dependency check
  app.get('/health/ready', async () => {
    const checks = await Promise.allSettled([
      checkDatabase(),
      checkQueue(),
      checkStorage(),
      checkExternalServices(),
    ])

    const results = checks.map((c, i) => ({
      name: ['database', 'queue', 'storage', 'external'][i],
      status: c.status === 'fulfilled' ? 'healthy' : 'unhealthy',
      details: c.status === 'fulfilled' ? c.value : c.reason?.message,
    }))

    const allHealthy = results.every(r => r.status === 'healthy')
    
    return app.httpErrors.serviceUnavailable() // if not allHealthy
      ? { status: 'degraded', checks: results }
      : { status: 'ready', checks: results }
  })

  // Prometheus metrics
  app.get('/metrics', async (request, reply) => {
    reply.header('Content-Type', 'text/plain; version=0.0.4')
    return promClient.register.metrics()
  })
}

async function checkDatabase() {
  await prisma.$queryRaw`SELECT 1`
  const pool = await prisma.$metrics.json()
  if (pool.activeConnections / pool.maxConnections > 0.9) {
    throw new Error('Connection pool near exhaustion')
  }
}

async function checkQueue() {
  const stats = await queue.getStats()
  if (stats.waiting > 1000) {
    throw new Error('Queue backlog too high')
  }
}

async function checkStorage() {
  // Verify presigned URL generation works
  await storage.getPresignedUrl('health-check.txt', 'put')
}

async function checkExternalServices() {
  // Quick ping to critical external services
  await Promise.all([
    twilio.ping(),
    payment.ping(),
    maps.ping(),
  ])
}
```

---

## 9. Backup & Disaster Recovery

```mermaid
flowchart TD
    subgraph "Automated Backups"
        A[Daily: 02:00 UTC\npg_dump --format=custom] --> B[Stored in S3/R2\nEncrypted, Versioned]
        B --> C[Retention: 30 days\ndaily, 12 months monthly]
    end
    
    subgraph "Point-in-Time Recovery"
        D[WAL Archiving\nContinuous] --> E[S3/R2 WAL Bucket]
        E --> F[Recovery Target:\nAny second within 7 days]
    end
    
    subgraph "Restore Testing"
        G[Monthly: Automated\nRestore to Staging] --> H[Verify Schema + Data]
        H --> I[Run Smoke Tests]
        I --> J[Report Results]
    end
    
    subgraph "RTO/RPO Targets"
        K[RPO: < 5 minutes\nWAL shipping]
        L[RTO: < 30 minutes\nAutomated restore]
    end
    
    style K fill:#ffebee,stroke:#c62828
    style L fill:#ffebee,stroke:#c62828
```

### 9.1 Backup Scripts

```bash
#!/bin/bash
# scripts/backup-restore-drill.sh

set -euo pipefail

BACKUP_BUCKET="s3://abuja-backups/production"
DB_HOST="${DATABASE_HOST}"
DB_NAME="${DATABASE_NAME}"
DB_USER="${DATABASE_USER}"

# Daily backup
backup() {
  local timestamp=$(date -u +"%Y%m%d_%H%M%S")
  local file="abuja_${DB_NAME}_${timestamp}.dump"
  
  pg_dump -h "$DB_HOST" -U "$DB_USER" -d "$DB_NAME" \
    --format=custom --no-owner --no-privileges \
    --file="/tmp/$file"
  
  # Encrypt
  gpg --symmetric --cipher-algo AES256 \
    --passphrase "$BACKUP_ENCRYPTION_KEY" \
    --output "/tmp/$file.gpg" "/tmp/$file"
  
  # Upload
  aws s3 cp "/tmp/$file.gpg" "$BACKUP_BUCKET/daily/$file.gpg" \
    --storage-class STANDARD_IA
  
  # Cleanup
  rm "/tmp/$file" "/tmp/$file.gpg"
  
  echo "Backup completed: $file.gpg"
}

# Restore drill (monthly)
restore_drill() {
  local latest=$(aws s3 ls "$BACKUP_BUCKET/daily/" | sort | tail -1 | awk '{print $4}')
  local file="${latest%.gpg}"
  
  # Download & decrypt
  aws s3 cp "$BACKUP_BUCKET/daily/$latest" "/tmp/$latest"
  gpg --decrypt --passphrase "$BACKUP_ENCRYPTION_KEY" \
    --output "/tmp/$file" "/tmp/$latest"
  
  # Restore to staging DB
  pg_restore -h "$STAGING_DB_HOST" -U "$STAGING_DB_USER" -d "$STAGING_DB_NAME" \
    --clean --if-exists --no-owner --no-privileges \
    "/tmp/$file"
  
  # Run verification
  pnpm test:smoke --baseUrl=https://staging-api.heavymachinery.ng
  
  echo "Restore drill completed successfully"
}

case "${1:-}" in
  backup) backup ;;
  restore-drill) restore_drill ;;
  *) echo "Usage: $0 {backup|restore-drill}" ;;
esac
```

---

## 10. Security Hardening

```mermaid
graph TB
    subgraph "Network Security"
        WAF[WAF / Cloudflare\nRate limiting, Bot protection, DDoS]
        LB[Load Balancer\nTLS 1.3, HSTS, Certificate pinning]
        VPC[VPC / Private Subnets\nNo direct internet access for API/DB]
        SG[Security Groups\nLeast privilege: API->DB only on 5432]
    end
    
    subgraph "Application Security"
        TLS[TLS Everywhere\nInternal mTLS for service-to-service]
        AUTH[JWT + Refresh Tokens\nShort-lived access, rotation]
        RBAC[RBAC Enforcement\n12 roles, 69 permissions]
        RATE[Rate Limiting\nPer-user, per-IP, per-endpoint]
        VALIDATION[Input Validation\nZod schemas on all inputs]
    end
    
    subgraph "Data Security"
        ENCRYPT_AT_REST[Encryption at Rest\nDB: TDE, S3: SSE-KMS]
        ENCRYPT_TRANSIT[Encryption in Transit\nTLS 1.3 everywhere]
        PII[PII Minimization\nPhone only, no card data]
        SIGNED_URLS[Signed URLs\nShort TTL, single-use for uploads]
        AUDIT[Audit Logging\nAll sensitive actions]
    end
    
    subgraph "Secrets Management"
        VAULT[External Secrets Operator\nHashiCorp Vault / AWS Secrets Manager]
        ROTATION[Automatic Rotation\nDB passwords, API keys quarterly]
        NO_PLAINTEXT[No Secrets in Code/Config\nOnly references]
    end
    
    WAF --> LB --> VPC
    VPC --> SG
    SG --> AUTH & RBAC & RATE & VALIDATION
    AUTH --> ENCRYPT_TRANSIT
    ENCRYPT_AT_REST --> PII & SIGNED_URLS & AUDIT
    VAULT --> ROTATION & NO_PLAINTEXT
```

---

## 11. Scaling Strategy

| Component | Current (Pilot) | Scale Target | Strategy |
|-----------|-----------------|--------------|----------|
| API Pods | 3 | 20 | HPA: CPU 70%, Memory 80% |
| Job Workers | 2 | 10 | Queue depth based scaling |
| DB Connections | 20 (PgBouncer) | 100 | Connection pooling, read replica |
| Read Replica | 1 | 3 | Analytics, reporting isolation |
| Object Storage | Single bucket | Multi-region | CDN + Regional buckets |
| Queue Processing | Single queue | Partitioned | By job type: expiry, notifications, reconciliation |
| Rate Limits | 100 req/min/user | 1000 req/min/user | Redis-backed distributed rate limiting |

---

## 12. Deployment Checklist

### Pre-Deployment
- [ ] All tests pass (unit, integration, e2e)
- [ ] Database migrations reviewed and approved
- [ ] Feature flags configured for target environment
- [ ] Secrets updated in secret manager
- [ ] Capacity planning for expected load
- [ ] Rollback plan documented and tested

### Deployment
- [ ] Deploy database migrations first
- [ ] Deploy API with new version
- [ ] Run health checks on all endpoints
- [ ] Deploy web frontend
- [ ] Warm up caches (feature flags, rate cards)
- [ ] Verify critical user flows (smoke tests)

### Post-Deployment
- [ ] Monitor error rates and latency for 30 min
- [ ] Verify background jobs processing
- [ ] Check webhook delivery rates
- [ ] Confirm analytics events flowing
- [ ] Update deployment status in tracking system

---

*Generated from codebase audit - Abuja Heavy Machinery & Mobilisation Platform*
*Last updated: 2026-12-03*