# State Machine Documentation

This document provides comprehensive state machine diagrams for the two core state machines in the Abuja Heavy Machinery & Mobilisation Platform: **Booking** and **Payment**.

---

## 1. Booking State Machine (27 States)

The booking lifecycle is governed by a canonical state machine with 27 explicit states and controlled transitions. Every status change routes through `assertTransition()` which enforces the transition table and throws `TransitionError` for illegal jumps.

### 1.1 State Enumeration

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> QUOTED : create quote
    DRAFT --> CANCELLED : customer cancels
    DRAFT --> EXPIRED : TTL expires
    
    QUOTED --> PENDING_CONFIRMATION : all parties pinged
    QUOTED --> CANCELLED : customer cancels
    QUOTED --> EXPIRED : quote TTL expires
    
    PENDING_CONFIRMATION --> AWAITING_PAYMENT : all confirm
    PENDING_CONFIRMATION --> DECLINED : any party declines
    PENDING_CONFIRMATION --> CANCELLED : customer cancels
    PENDING_CONFIRMATION --> EXPIRED : confirmation TTL expires
    
    AWAITING_PAYMENT --> PAID : payment succeeds
    AWAITING_PAYMENT --> CANCELLED : customer cancels
    AWAITING_PAYMENT --> EXPIRED : payment TTL expires
    
    PAID --> PDI_PENDING : PDI required
    PAID --> DISPATCH_READY : no PDI required
    PAID --> CANCELLED : customer cancels (refund)
    PAID --> REFUNDED : refund processed
    
    PDI_PENDING --> DISPATCH_READY : PDI passed
    PDI_PENDING --> PDI_FAILED : PDI failed
    PDI_PENDING --> CANCELLED : customer cancels
    PDI_PENDING --> REFUNDED : refund processed
    
    PDI_FAILED --> SWAP_REQUIRED : swap machine
    PDI_FAILED --> CANCELLED : customer cancels
    PDI_FAILED --> REFUNDED : refund processed
    
    SWAP_REQUIRED --> PENDING_CONFIRMATION : new machine confirmed
    SWAP_REQUIRED --> CANCELLED : customer cancels
    SWAP_REQUIRED --> REFUNDED : refund processed
    
    DISPATCH_READY --> IN_TRANSIT : dispatch started
    DISPATCH_READY --> CANCELLED : customer cancels
    DISPATCH_READY --> REFUNDED : refund processed
    
    IN_TRANSIT --> DELIVERED : arrival confirmed
    IN_TRANSIT --> BREAKDOWN : breakdown reported
    IN_TRANSIT --> DISPUTED : dispute raised
    
    DELIVERED --> ACTIVE : handover accepted
    DELIVERED --> BREAKDOWN : breakdown reported
    DELIVERED --> DISPUTED : dispute raised
    
    ACTIVE --> COMPLETION_PENDING : rental ends
    ACTIVE --> BREAKDOWN : breakdown reported
    ACTIVE --> DISPUTED : dispute raised
    
    BREAKDOWN --> ACTIVE : breakdown resolved
    BREAKDOWN --> COMPLETION_PENDING : rental ends
    BREAKDOWN --> DISPUTED : dispute raised
    BREAKDOWN --> CANCELLED : customer cancels
    
    COMPLETION_PENDING --> COMPLETED : completion confirmed
    COMPLETION_PENDING --> DISPUTED : dispute raised
    
    DISPUTED --> COMPLETED : resolved
    DISPUTED --> REFUNDED : refund issued
    DISPUTED --> CANCELLED : cancelled
    
    COMPLETED --> [*] : terminal
    EXPIRED --> [*] : terminal
    DECLINED --> [*] : terminal
    CANCELLED --> [*] : terminal
    REFUNDED --> [*] : terminal
```

### 1.2 Transition Table (Canonical)

| From State | Allowed To States |
|------------|-------------------|
| **DRAFT** | QUOTED, CANCELLED, EXPIRED |
| **QUOTED** | PENDING_CONFIRMATION, CANCELLED, EXPIRED |
| **PENDING_CONFIRMATION** | AWAITING_PAYMENT, DECLINED, CANCELLED, EXPIRED |
| **AWAITING_PAYMENT** | PAID, CANCELLED, EXPIRED |
| **PAID** | PDI_PENDING, DISPATCH_READY, CANCELLED, REFUNDED |
| **PDI_PENDING** | DISPATCH_READY, PDI_FAILED, CANCELLED, REFUNDED |
| **PDI_FAILED** | SWAP_REQUIRED, CANCELLED, REFUNDED |
| **SWAP_REQUIRED** | PENDING_CONFIRMATION, CANCELLED, REFUNDED |
| **DISPATCH_READY** | IN_TRANSIT, CANCELLED, REFUNDED |
| **IN_TRANSIT** | DELIVERED, BREAKDOWN, DISPUTED |
| **DELIVERED** | ACTIVE, BREAKDOWN, DISPUTED |
| **ACTIVE** | COMPLETION_PENDING, BREAKDOWN, DISPUTED |
| **BREAKDOWN** | ACTIVE, COMPLETION_PENDING, DISPUTED, CANCELLED |
| **COMPLETION_PENDING** | COMPLETED, DISPUTED |
| **DISPUTED** | COMPLETED, REFUNDED, CANCELLED |
| **COMPLETED** | *(none - terminal)* |
| **EXPIRED** | *(none - terminal)* |
| **DECLINED** | *(none - terminal)* |
| **CANCELLED** | *(none - terminal)* |
| **REFUNDED** | *(none - terminal)* |

### 1.3 State Groupings

```mermaid
graph TD
    subgraph "Pre-Booking"
        DRAFT[DRAFT]
        QUOTED[QUOTED]
    end
    
    subgraph "Confirmation Phase"
        PENDING_CONFIRMATION[PENDING_CONFIRMATION]
        AWAITING_PAYMENT[AWAITING_PAYMENT]
    end
    
    subgraph "Payment & PDI"
        PAID[PAID]
        PDI_PENDING[PDI_PENDING]
        PDI_FAILED[PDI_FAILED]
        SWAP_REQUIRED[SWAP_REQUIRED]
    end
    
    subgraph "Dispatch & Execution"
        DISPATCH_READY[DISPATCH_READY]
        IN_TRANSIT[IN_TRANSIT]
        DELIVERED[DELIVERED]
        ACTIVE[ACTIVE]
    end
    
    subgraph "Exception Handling"
        BREAKDOWN[BREAKDOWN]
        COMPLETION_PENDING[COMPLETION_PENDING]
        DISPUTED[DISPUTED]
    end
    
    subgraph "Terminal States"
        COMPLETED[COMPLETED]
        EXPIRED[EXPIRED]
        DECLINED[DECLINED]
        CANCELLED[CANCELLED]
        REFUNDED[REFUNDED]
    end
    
    DRAFT --> QUOTED
    QUOTED --> PENDING_CONFIRMATION
    PENDING_CONFIRMATION --> AWAITING_PAYMENT
    AWAITING_PAYMENT --> PAID
    PAID --> PDI_PENDING
    PAID --> DISPATCH_READY
    PDI_PENDING --> DISPATCH_READY
    PDI_PENDING --> PDI_FAILED
    PDI_FAILED --> SWAP_REQUIRED
    SWAP_REQUIRED --> PENDING_CONFIRMATION
    DISPATCH_READY --> IN_TRANSIT
    IN_TRANSIT --> DELIVERED
    DELIVERED --> ACTIVE
    ACTIVE --> COMPLETION_PENDING
    COMPLETION_PENDING --> COMPLETED
    
    %% Exception paths
    ACTIVE --> BREAKDOWN
    DELIVERED --> BREAKDOWN
    IN_TRANSIT --> BREAKDOWN
    BREAKDOWN --> ACTIVE
    BREAKDOWN --> COMPLETION_PENDING
    BREAKDOWN --> DISPUTED
    ACTIVE --> DISPUTED
    DELIVERED --> DISPUTED
    IN_TRANSIT --> DISPUTED
    COMPLETION_PENDING --> DISPUTED
    DISPUTED --> COMPLETED
    DISPUTED --> REFUNDED
    DISPUTED --> CANCELLED
    
    %% Cancellation paths
    DRAFT --> CANCELLED
    QUOTED --> CANCELLED
    PENDING_CONFIRMATION --> CANCELLED
    AWAITING_PAYMENT --> CANCELLED
    PAID --> CANCELLED
    PDI_PENDING --> CANCELLED
    PDI_FAILED --> CANCELLED
    SWAP_REQUIRED --> CANCELLED
    DISPATCH_READY --> CANCELLED
    BREAKDOWN --> CANCELLED
    
    %% Expiry paths
    DRAFT --> EXPIRED
    QUOTED --> EXPIRED
    PENDING_CONFIRMATION --> EXPIRED
    AWAITING_PAYMENT --> EXPIRED
    
    %% Decline path
    PENDING_CONFIRMATION --> DECLINED
    
    %% Refund paths
    PAID --> REFUNDED
    PDI_PENDING --> REFUNDED
    PDI_FAILED --> REFUNDED
    SWAP_REQUIRED --> REFUNDED
    DISPATCH_READY --> REFUNDED
```

### 1.4 Key Business Rules

1. **Immutability of Terminal States**: Once a booking reaches `COMPLETED`, `EXPIRED`, `DECLINED`, `CANCELLED`, or `REFUNDED`, no further transitions are possible.

2. **PDI Gate**: A booking with `pdiRequired=true` cannot transition from `PAID` to `DISPATCH_READY` directly — it must pass through `PDI_PENDING` and achieve `PASSED` or `WAIVED` status on the PDI order.

3. **Inventory Hold**: An active `AvailabilityHold` is required for booking creation and is released on terminal outcomes (`COMPLETED`, `CANCELLED`, `REFUNDED`, `DECLINED`, `EXPIRED`).

4. **Participant Confirmation**: All mandatory parties (supplier, operator, lowbed, technician) must confirm before `PENDING_CONFIRMATION` → `AWAITING_PAYMENT`.

5. **Override Permission**: Platform staff with `booking:override` permission can force transitions via `transitionBooking(..., { override: true })`.

---

## 2. Payment State Machine (13 States)

The payment lifecycle manages the escrow flow from intent creation through capture, hold, release, and reconciliation.

### 2.1 State Enumeration

```mermaid
stateDiagram-v2
    [*] --> INITIATED
    INITIATED --> REQUIRES_ACTION : 3DS/OTP required
    INITIATED --> AUTHORISED : auth success
    INITIATED --> FAILED : auth failed
    INITIATED --> CANCEL_PENDING : customer cancels
    
    REQUIRES_ACTION --> AUTHORISED : action completed
    REQUIRES_ACTION --> FAILED : action failed
    REQUIRES_ACTION --> CANCEL_PENDING : customer cancels
    
    AUTHORISED --> CAPTURED : capture succeeds
    AUTHORISED --> FAILED : capture failed
    AUTHORISED --> CANCEL_PENDING : void auth
    
    CAPTURED --> HELD : escrow hold
    CAPTURED --> PARTIALLY_RELEASED : partial payout
    CAPTURED --> RELEASED : full payout
    CAPTURED --> REFUND_PENDING : refund requested
    
    HELD --> PARTIALLY_RELEASED : partial payout
    HELD --> RELEASED : full payout
    HELD --> REFUND_PENDING : refund requested
    HELD --> RECONCILIATION_REQUIRED : mismatch detected
    
    PARTIALLY_RELEASED --> RELEASED : final payout
    PARTIALLY_RELEASED --> REFUND_PENDING : refund requested
    PARTIALLY_RELEASED --> RECONCILIATION_REQUIRED : mismatch detected
    
    RELEASED --> RECONCILIATION_REQUIRED : mismatch detected
    
    FAILED --> INITIATED : retry
    FAILED --> RECONCILIATION_REQUIRED : investigate
    
    CANCEL_PENDING --> FAILED : cancel failed
    CANCEL_PENDING --> RECONCILIATION_REQUIRED : investigate
    
    REFUND_PENDING --> REFUNDED : refund completed
    REFUND_PENDING --> RECONCILIATION_REQUIRED : mismatch detected
    
    REFUNDED --> [*] : terminal
    
    RECONCILIATION_REQUIRED --> HELD : corrected
    RECONCILIATION_REQUIRED --> PARTIALLY_RELEASED : corrected
    RECONCILIATION_REQUIRED --> RELEASED : corrected
    RECONCILIATION_REQUIRED --> REFUNDED : refund completed
```

### 2.2 Transition Table (Canonical)

| From State | Allowed To States |
|------------|-------------------|
| **INITIATED** | REQUIRES_ACTION, AUTHORISED, FAILED, CANCEL_PENDING |
| **REQUIRES_ACTION** | AUTHORISED, FAILED, CANCEL_PENDING |
| **AUTHORISED** | CAPTURED, FAILED, CANCEL_PENDING |
| **CAPTURED** | HELD, PARTIALLY_RELEASED, RELEASED, REFUND_PENDING |
| **HELD** | PARTIALLY_RELEASED, RELEASED, REFUND_PENDING, RECONCILIATION_REQUIRED |
| **PARTIALLY_RELEASED** | RELEASED, REFUND_PENDING, RECONCILIATION_REQUIRED |
| **RELEASED** | RECONCILIATION_REQUIRED |
| **FAILED** | INITIATED, RECONCILIATION_REQUIRED |
| **CANCEL_PENDING** | FAILED, RECONCILIATION_REQUIRED |
| **REFUND_PENDING** | REFUNDED, RECONCILIATION_REQUIRED |
| **REFUNDED** | *(none - terminal)* |
| **RECONCILIATION_REQUIRED** | HELD, PARTIALLY_RELEASED, RELEASED, REFUNDED |

### 2.3 Payment Flow Diagram

```mermaid
flowchart TD
    subgraph "Customer Checkout"
        A[PaymentIntent Created\nINITIATED] --> B{3DS Required?}
        B -->|Yes| C[REQUIRES_ACTION]
        B -->|No| D[AUTHORISED]
        C --> D
        C --> E[FAILED]
        D --> E
    end
    
    subgraph "Escrow & Capture"
        D --> F[CAPTURED]
        F --> G[HELD\nEscrow]
        G --> H[PARTIALLY_RELEASED]
        G --> I[RELEASED]
        G --> J[REFUND_PENDING]
        H --> I
        H --> J
    end
    
    subgraph "Exceptions"
        E -->|Retry| A
        E --> K[RECONCILIATION_REQUIRED]
        J --> K
        I --> K
        H --> K
        K --> G
        K --> H
        K --> I
        K --> L[REFUNDED]
        L --> M([Terminal])
    end
    
    subgraph "Cancellation"
        A --> N[CANCEL_PENDING]
        C --> N
        D --> N
        N --> E
        N --> K
    end
    
    F --> M
    G --> M
    H --> M
    I --> M
```

### 2.4 Dual-Control Finance Gates

| Transition | Required Permission | Notes |
|------------|---------------------|-------|
| `HELD` → `PARTIALLY_RELEASED` / `RELEASED` | `payout:release` | Standard payout |
| `PARTIALLY_RELEASED` / `RELEASED` (above threshold) | `payout:approve` | **Second approver required** |
| `REFUND_PENDING` → `REFUNDED` | `refund:manage` | Standard refund |
| `REFUND_PENDING` (above threshold) | `refund:approve` | **Second approver required** |
| `RECONCILIATION_REQUIRED` → any | `finance:reconcile` | Platform finance only |

---

## 3. Cross-State Machine Interactions

```mermaid
sequenceDiagram
    participant Customer
    participant Booking as Booking SM
    participant Payment as Payment SM
    participant Escrow
    participant Supplier

    Customer->>Booking: Create Booking (DRAFT → QUOTED)
    Booking->>Customer: Quote Session
    Customer->>Booking: Confirm Quote (QUOTED → PENDING_CONFIRMATION)
    Booking->>Supplier: Ping for Confirmation
    Supplier->>Booking: Confirm (PENDING_CONFIRMATION → AWAITING_PAYMENT)
    Customer->>Payment: Create PaymentIntent (INITIATED)
    Payment->>Customer: Redirect to Provider
    Customer->>Payment: Complete 3DS (REQUIRES_ACTION → AUTHORISED)
    Payment->>Payment: Capture (AUTHORISED → CAPTURED)
    Payment->>Escrow: Hold Funds (CAPTURED → HELD)
    Payment->>Booking: Webhook: Payment Success (AWAITING_PAYMENT → PAID)
    Booking->>Booking: Check PDI Required?
    alt PDI Required
        Booking->>Booking: PAID → PDI_PENDING
        Supplier->>Booking: PDI Passed (PDI_PENDING → DISPATCH_READY)
    else No PDI
        Booking->>Booking: PAID → DISPATCH_READY
    end
    Booking->>Booking: Dispatch Chain (12 milestones)
    Booking->>Booking: DISPATCH_READY → IN_TRANSIT → DELIVERED → ACTIVE
    Booking->>Booking: ACTIVE → COMPLETION_PENDING → COMPLETED
    Booking->>Payment: Release Payouts (HELD → RELEASED)
    Payment->>Supplier: Payout
```

---

## 4. Implementation Reference

### 4.1 TypeScript Source

The canonical transition tables are defined in `/packages/shared/src/states.ts`:

```typescript
// Booking: 27 states, explicit transitions
export const BOOKING_TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  DRAFT: ["QUOTED", "CANCELLED", "EXPIRED"],
  QUOTED: ["PENDING_CONFIRMATION", "CANCELLED", "EXPIRED"],
  // ... all 27 states
};

// Payment: 13 states, explicit transitions
export const PAYMENT_TRANSITIONS: Record<PaymentStatus, PaymentStatus[]> = {
  INITIATED: ["REQUIRES_ACTION", "AUTHORISED", "FAILED", "CANCEL_PENDING"],
  // ... all 13 states
};

// Enforcement
export function assertTransition<T extends string>(
  table: Record<T, T[]>,
  from: T,
  to: T,
): void {
  if (!canTransition(table, from, to)) throw new TransitionError(from, to);
}
```

### 4.2 Usage in Booking Service

```typescript
// Every status change routes through transitionBooking()
export async function transitionBooking(
  app: FastifyInstance,
  auth: AuthContext | null,
  bookingId: string,
  toStatus: BookingStatus,
  options: { reason?: string; override?: boolean } = {}
) {
  const booking = await app.prisma.booking.findUnique({ where: { id: bookingId } });
  assertTransition(BOOKING_TRANSITIONS, booking.status as BookingStatus, toStatus);
  // ... apply transition with audit trail
}
```

### 4.3 Usage in Payment Service

```typescript
// Payment state changes via webhook handlers and service functions
async function applyPaymentSuccess(...) {
  // INITIATED → AUTHORISED → CAPTURED → HELD
  await app.prisma.paymentIntent.update({ where: { id }, data: { status: "CAPTURED" }});
  await app.prisma.escrowLedgerEntry.create({ ... }); // Creates HELD entry
}
```

---

## 5. Audit Trail

Every state transition records an `AuditEvent` with:
- `actorUserId`: Who/what triggered the change
- `before`: Previous state
- `after`: New state
- `reason`: Business reason (if provided)
- `sourceChannel`: `API`, `SYSTEM`, `WEBHOOK`, `SMS`, `SCHEDULER`
- `requestId`: Correlation ID for tracing

This ensures full traceability for compliance and debugging.