# Sequence Diagrams

## Abuja Heavy Machinery & Mobilisation Platform

---

## 1. Five-Step Quote Configuration & Hold Creation

```mermaid
sequenceDiagram
    autonumber
    actor Customer
    participant Web as Next.js Web
    participant API as Fastify API
    participant Quotes as Quotes Module
    participant Availability as Availability Module
    participant Pricing as Pricing Module
    participant DB as PostgreSQL
    participant Notifications as Notification Gateway

    Customer->>Web: Opens configurator
    Web->>API: GET /v1/machines/search?category=excavator&capacity=320
    API->>DB: Query machines with rate cards
    DB-->>API: Machine[] with rate cards
    API-->>Web: Available machines
    Web-->>Customer: Step 1: Base - shows machines
    
    Customer->>Web: Selects machine, site, corridor
    Web->>API: POST /v1/quotes {machineId, siteId, corridor, attachmentId}
    API->>Quotes: Create QuoteSession (DRAFT)
    Quotes->>DB: INSERT QuoteSession
    DB-->>Quotes: QuoteSession
    Quotes-->>API: QuoteSession
    API-->>Web: Quote ID
    
    Customer->>Web: Step 2: Operator selection
    Web->>API: PATCH /v1/quotes/{id} {operatorType: "platform", operatorId}
    API->>Quotes: Update quote, validate owner-lock
    Quotes->>DB: Check Machine.ownerLockRules
    DB-->>Quotes: Rules
    Quotes-->>API: Updated quote
    
    Customer->>Web: Step 3: Schedule & lease type
    Web->>API: PATCH /v1/quotes/{id} {startDate, endDate, leaseType: "dry"}
    API->>Quotes: Update quote, calculate rental days
    Quotes->>Pricing: Calculate machine rental
    Pricing->>DB: Get MachineRateCard (versioned)
    DB-->>Pricing: RateCard
    Pricing-->>Quotes: Line items
    
    Customer->>Web: Step 4: Add-ons (lowbed, PDI)
    Web->>API: PATCH /v1/quotes/{id} {lowbed: true, pdi: true}
    API->>Quotes: Update quote
    Quotes->>Availability: Check lowbed availability
    Availability->>DB: Query LowbedVehicle + LowbedRateCard + holds/bookings
    DB-->>Availability: Available lowbeds
    Availability-->>Quotes: Lowbed options + pricing
    Quotes->>Availability: Check technician availability (if PDI)
    Availability->>DB: Query TechnicianProfile + schedule
    DB-->>Availability: Available technicians
    Availability-->>Quotes: Technician options + PDI fee
    
    Customer->>Web: Step 5: Checkout - Review breakdown
    Web->>API: GET /v1/quotes/{id}
    API->>Quotes: Load quote with all line items
    Quotes->>Pricing: Recompute from bound policy version
    Pricing->>DB: Get PricingPolicy (effective-dated)
    DB-->>Pricing: Policy
    Pricing-->>Quotes: Final itemised breakdown
    Quotes-->>API: Quote with totals
    API-->>Web: Full quote
    Web-->>Customer: Itemised invoice preview
    
    Customer->>Web: Confirms & submits
    Web->>API: POST /v1/quotes/{id}/hold
    API->>Quotes: Create hold
    Quotes->>Availability: Create AvailabilityHold (30-60 min)
    Availability->>DB: INSERT holds for machine, operator, lowbed, technician
    DB-->>Availability: Hold IDs
    Availability-->>Quotes: Hold created
    Quotes->>DB: UPDATE QuoteSession status=QUOTED, holdIds
    DB-->>Quotes: Updated
    Quotes-->>API: Hold details + expiry
    API-->>Web: Hold confirmation
    Web-->>Customer: Hold created, expires in 45 min
    
    par Ping-to-Confirm Notifications
        Quotes->>Notifications: Send confirmation links
        Notifications->>Twilio: WhatsApp/SMS to owner, operator, lowbed, technician
        Twilio-->>Notifications: Delivery receipts
    end
```

---

## 2. Ping-to-Confirm Flow (Multi-Party Confirmation)

```mermaid
sequenceDiagram
    autonumber
    actor Owner as Machine Owner
    actor Operator as Operator
    actor Lowbed as Lowbed Provider
    actor Tech as PDI Technician
    participant Web as Next.js Web (Public Link)
    participant API as Fastify API
    participant Bookings as Bookings Module
    participant Auth as Auth Module
    participant DB as PostgreSQL
    participant Notifications as Notification Gateway

    Note over Owner, Tech: All parties receive secure tokenised link via WhatsApp/SMS\nGET /v1/bookings/confirm/{token} (no auth required)

    par Owner confirms
        Owner->>Web: Opens /confirm/{token}
        Web->>API: GET /v1/bookings/confirm/{token}
        API->>Bookings: Validate token, load booking
        Bookings->>DB: SELECT BookingParticipant WHERE token
        DB-->>Bookings: Participant (role=MACHINE_OWNER)
        Bookings-->>API: Booking + participant
        API-->>Web: Booking details (no financial data)
        Web-->>Owner: Shows machine, dates, site
        Owner->>Web: Clicks "Confirm"
        Web->>API: POST /v1/bookings/confirm/{token} {action: "confirm"}
        API->>Bookings: Update participant status=CONFIRMED
        Bookings->>DB: UPDATE BookingParticipant, audit event
        DB-->>Bookings: Updated
        Bookings->>Bookings: Check all mandatory confirmed?
        Bookings-->>API: Result
    end
    
    par Operator confirms
        Operator->>Web: Opens /confirm/{token}
        Web->>API: GET /v1/bookings/confirm/{token}
        API->>Bookings: Validate token
        Bookings->>DB: SELECT participant (role=OPERATOR)
        DB-->>Bookings: Participant
        Bookings-->>API: Booking details
        API-->>Web: Shows assignment
        Web-->>Operator: Accept/Decline
        Operator->>Web: Clicks "Accept"
        Web->>API: POST /v1/bookings/confirm/{token} {action: "confirm"}
        API->>Bookings: Update participant
        Bookings->>DB: UPDATE + audit
        Bookings->>Bookings: Check all confirmed?
    end
    
    par Lowbed confirms
        Lowbed->>Web: Opens /confirm/{token}
        Web->>API: GET /v1/bookings/confirm/{token}
        API->>Bookings: Validate
        Bookings->>DB: SELECT participant (role=LOWBED_PROVIDER)
        DB-->>Bookings: Participant
        Bookings-->>API: Details
        API-->>Web: Shows mobilisation
        Web-->>Lowbed: Accept/Decline
        Lowbed->>Web: Clicks "Accept"
        Web->>API: POST /v1/bookings/confirm/{token} {action: "confirm"}
        API->>Bookings: Update participant
        Bookings->>DB: UPDATE + audit
        Bookings->>Bookings: Check all confirmed?
    end
    
    par Technician confirms (if PDI)
        Tech->>Web: Opens /confirm/{token}
        Web->>API: GET /v1/bookings/confirm/{token}
        API->>Bookings: Validate
        Bookings->>DB: SELECT participant (role=PDI_TECHNICIAN)
        DB-->>Bookings: Participant
        Bookings-->>API: Details
        API-->>Web: Shows inspection
        Web-->>Tech: Accept/Decline
        Tech->>Web: Clicks "Accept"
        Web->>API: POST /v1/bookings/confirm/{token} {action: "confirm"}
        API->>Bookings: Update participant
        Bookings->>DB: UPDATE + audit
        Bookings->>Bookings: Check all confirmed?
    end

    Note over Bookings: All mandatory participants confirmed
    Bookings->>DB: UPDATE Booking status=AWAITING_PAYMENT
    Bookings->>DB: INSERT AuditEvent (booking_confirmed)
    Bookings->>Notifications: Notify customer: "All confirmed, proceed to payment"
    Notifications->>Twilio: WhatsApp/SMS to customer
    Bookings-->>API: Booking updated
    API-->>Web: Success
    Web-->>All: Real-time update via polling/WebSocket
```

---

## 3. Payment Initiation & Escrow Flow

```mermaid
sequenceDiagram
    autonumber
    actor Customer
    participant Web as Next.js Web
    participant API as Fastify API
    participant Payments as Payments Module
    participant PaymentGW as Payment Gateway (Paystack/Flutterwave)
    participant Bookings as Bookings Module
    participant Escrow as Escrow Ledger
    participant DB as PostgreSQL
    participant Notifications as Notification Gateway

    Customer->>Web: Clicks "Pay Now" on booking
    Web->>API: POST /v1/bookings/{id}/payment-intent
    API->>Payments: Create payment intent
    Payments->>Bookings: Load booking, validate status=AWAITING_PAYMENT
    Bookings->>DB: SELECT Booking
    DB-->>Bookings: Booking
    Bookings-->>Payments: Booking + amount
    Payments->>Escrow: Create EscrowLedgerEntry (CREATED)
    Escrow->>DB: INSERT EscrowLedgerEntry
    DB-->>Escrow: Entry
    Payments->>PaymentGW: POST /charges {amount, currency, metadata, callback_url}
    PaymentGW-->>Payments: PaymentIntent {id, client_token, status=INITIATED}
    Payments->>DB: INSERT PaymentIntent (provider=paystack, providerIntentId)
    DB-->>Payments: PaymentIntent
    Payments-->>API: PaymentIntent + client_token
    API-->>Web: Client token
    Web-->>Customer: Redirects to payment provider checkout
    
    Customer->>PaymentGW: Completes payment (card/transfer/USSD)
    PaymentGW->>PaymentGW: Processes authorisation
    PaymentGW->>API: POST /webhooks/payment-provider {event: "charge.success", data}
    API->>Payments: Verify webhook signature (HMAC)
    Payments->>Payments: Idempotency check (providerIntentId)
    Payments->>DB: SELECT PaymentIntent WHERE providerIntentId
    DB-->>Payments: PaymentIntent
    Payments->>Payments: Update PaymentIntent status=AUTHORISED
    Payments->>DB: UPDATE PaymentIntent
    Payments->>Escrow: Update EscrowLedgerEntry status=HELD, capturedAt
    Escrow->>DB: UPDATE EscrowLedgerEntry
    Payments->>Bookings: Transition booking PAID
    Bookings->>DB: UPDATE Booking status=PAID, audit event
    Payments->>Notifications: Notify all parties "Payment secured"
    Notifications->>Twilio: WhatsApp/SMS
    
    alt PDI Required
        Payments->>Bookings: Transition booking PDI_PENDING
        Bookings->>DB: UPDATE status=PDI_PENDING
        Bookings->>Notifications: Notify ops team "PDI required"
    else No PDI
        Payments->>Bookings: Transition booking DISPATCH_READY
        Bookings->>DB: UPDATE status=DISPATCH_READY
        Bookings->>Notifications: Notify ops "Ready for dispatch"
    end
```

---

## 4. Payment Webhook Handling (Idempotent, Dual-Control)

```mermaid
sequenceDiagram
    autonumber
    participant PaymentGW as Payment Gateway
    participant API as Fastify API
    participant Payments as Payments Module
    participant DB as PostgreSQL
    participant Escrow as Escrow Ledger
    participant Notifications as Notification Gateway
    participant Finance as Finance Agent (for dual control)

    PaymentGW->>API: POST /webhooks/payment-provider\n{event: "charge.success", data: {id, amount, reference}}
    API->>Payments: Handle webhook
    Payments->>Payments: Verify HMAC signature
    Payments->>DB: BEGIN TRANSACTION
    Payments->>DB: SELECT PaymentIntent WHERE providerIntentId = data.id FOR UPDATE
    DB-->>Payments: PaymentIntent (or null)
    
    alt Already processed (idempotent)
        Payments->>DB: ROLLBACK
        Payments-->>API: 200 OK (already handled)
        API-->>PaymentGW: 200 OK
    else New webhook
        Payments->>DB: UPDATE PaymentIntent status=AUTHORISED, rawResponse=data
        Payments->>Escrow: Update ledger entry HELD, capturedAt=now()
        Escrow->>DB: UPDATE EscrowLedgerEntry
        Payments->>DB: INSERT AuditEvent (payment_captured, actor=system)
        Payments->>DB: COMMIT
        Payments-->>API: Processed
        API-->>PaymentGW: 200 OK
        
        par Notifications
            Payments->>Notifications: Send confirmation
            Notifications->>Twilio: WhatsApp/SMS
        end
        
        alt Refund requested (dual control)
            Finance->>API: POST /v1/refunds {paymentIntentId, amount, reason}
            API->>Payments: Create refund request
            Payments->>DB: INSERT Refund (status=PENDING_APPROVAL)
            Payments->>Notifications: Notify second finance approver
            Finance->>API: POST /v1/refunds/{id}/approve {approvedBy: "different_user"}
            API->>Payments: Verify different user
            Payments->>PaymentGW: POST /refunds {charge_id, amount}
            PaymentGW-->>Payments: Refund object
            Payments->>DB: UPDATE Refund status=PROCESSING
            Payments->>Escrow: Create REFUND ledger entry
            Escrow->>DB: INSERT EscrowLedgerEntry (type=REFUND)
        end
    end
```

---

## 5. PDI (Pre-Delivery Inspection) Workflow

```mermaid
sequenceDiagram
    autonumber
    actor OpsAgent as Operations Agent
    actor Tech as PDI Technician
    participant Web as Next.js Web
    participant API as Fastify API
    participant PDI as PDI Module
    participant Bookings as Bookings Module
    participant Dispatch as Dispatch Module
    participant DB as PostgreSQL
    participant Notifications as Notification Gateway
    participant Storage as Object Storage (S3/R2)

    Note over OpsAgent: Booking in PDI_PENDING
    OpsAgent->>Web: Opens admin booking board
    Web->>API: GET /v1/admin/bookings?status=PDI_PENDING
    API->>DB: Query bookings
    DB-->>API: Bookings
    API-->>Web: List
    Web-->>OpsAgent: Shows pending PDI bookings
    
    OpsAgent->>Web: Clicks "Assign PDI"
    Web->>API: POST /v1/bookings/{id}/pdi {technicianId, checklistTemplateId}
    API->>PDI: Create PDIOrder
    PDI->>DB: INSERT PDIOrder (status=ASSIGNED)
    PDI->>Notifications: Notify technician
    Notifications->>Twilio: WhatsApp/SMS with link
    PDI-->>API: PDIOrder created
    API-->>Web: Success
    Web-->>OpsAgent: Assigned
    
    Tech->>Web: Opens PDI link (tokenised)
    Web->>API: GET /v1/pdi/orders/{token}
    API->>PDI: Load order + machine details + checklist
    PDI->>DB: SELECT PDIOrder, Machine, ChecklistTemplate
    DB-->>PDI: Order + template
    PDI-->>API: Order with checklist items
    API-->>Web: PDI form
    Web-->>Tech: Checklist + evidence upload
    
    Tech->>Web: Completes checklist items
    Tech->>Web: Uploads photos/videos
    Web->>Storage: PUT /evidence/{pdiOrderId}/{file} (presigned URL)
    Storage-->>Web: Upload complete
    Web->>API: POST /v1/pdi/orders/{id}/evidence {files, itemResults}
    API->>PDI: Store evidence refs
    PDI->>DB: INSERT EvidenceAsset + PDIResult items
    
    Tech->>Web: Submits "Pass" or "Fail"
    Web->>API: POST /v1/pdi/orders/{id}/submit {result: "PASS", notes}
    API->>PDI: Finalise PDIOrder
    PDI->>DB: UPDATE PDIOrder status=SUBMITTED, result=PASS
    PDI->>DB: INSERT AuditEvent (pdi_completed)
    
    alt PDI Passed
        PDI->>Bookings: Transition booking DISPATCH_READY
        Bookings->>DB: UPDATE Booking status=DISPATCH_READY
        PDI->>Dispatch: Create initial milestone (BOOKING_CONFIRMED)
        Dispatch->>DB: INSERT BookingMilestone
        PDI->>Notifications: Notify ops "PDI passed, ready for dispatch"
    else PDI Failed
        PDI->>Bookings: Transition booking PDI_FAILED
        Bookings->>DB: UPDATE status=PDI_FAILED
        PDI->>Notifications: Notify ops & customer "PDI failed - swap/refund/revise"
        OpsAgent->>Web: Views failure, decides action
        alt Swap Machine
            OpsAgent->>API: POST /v1/bookings/{id}/swap {newMachineId}
            API->>Bookings: Initiate swap (new hold, new PDI)
        else Refund
            OpsAgent->>API: POST /v1/bookings/{id}/refund {reason: "PDI_FAILED"}
        else Revise & Re-inspect
            OpsAgent->>API: POST /v1/pdi/orders/{id}/reinspect
        end
    end
    
    alt PDI Waiver (high-value/risk machines require PDI)
        OpsAgent->>API: POST /v1/bookings/{id}/pdi/waive {reason, approvedBy}
        API->>PDI: Create waiver record
        PDI->>DB: INSERT PDIOrder (status=WAIVED, waiverReason, waivedBy)
        PDI->>Bookings: Transition DISPATCH_READY (with waiver flag)
    end
```

---

## 6. 12-Step Dispatch Milestone Chain

```mermaid
sequenceDiagram
    autonumber
    actor OpsAgent as Operations Agent
    actor Lowbed as Lowbed Provider
    actor Operator as Operator
    actor Customer as Customer
    participant API as Fastify API
    participant Dispatch as Dispatch Module
    participant Bookings as Bookings Module
    participant DB as PostgreSQL
    participant Notifications as Notification Gateway
    participant Storage as Object Storage

    Note over Dispatch: Booking in DISPATCH_READY
    
    rect rgb(240, 248, 255)
        note right of Dispatch: Milestone 1: Booking Confirmed (auto)
        Dispatch->>DB: INSERT BookingMilestone {step: 1, status: COMPLETED}
    end
    
    rect rgb(240, 248, 255)
        note right of Dispatch: Milestone 2: PDI Scheduled (auto from PDI)
        Dispatch->>DB: INSERT BookingMilestone {step: 2, status: COMPLETED}
    end
    
    rect rgb(240, 248, 255)
        note right of Dispatch: Milestone 3: PDI Passed/Waived (auto from PDI)
        Dispatch->>DB: INSERT BookingMilestone {step: 3, status: COMPLETED}
    end
    
    rect rgb(232, 245, 233)
        note right of Dispatch: Milestone 4: Yard Release Approved
        OpsAgent->>Web: Clicks "Approve Yard Release"
        Web->>API: POST /v1/bookings/{id}/milestones/4/complete {evidence: "release_note.pdf"}
        Web->>Storage: Upload release note (presigned)
        API->>Dispatch: Complete milestone 4
        Dispatch->>DB: UPDATE BookingMilestone status=COMPLETED, evidence=...
        Dispatch->>DB: INSERT AuditEvent (yard_release_approved)
        Dispatch->>Notifications: Notify lowbed provider "Yard release approved"
    end
    
    rect rgb(232, 245, 233)
        note right of Dispatch: Milestone 5: Lowbed Assigned
        OpsAgent->>Web: Assigns lowbed vehicle
        Web->>API: POST /v1/bookings/{id}/dispatch/lowbed {lowbedVehicleId}
        API->>Dispatch: Assign lowbed
        Dispatch->>DB: UPDATE Booking lowbedVehicleId
        Dispatch->>DB: INSERT BookingMilestone {step: 5, status: COMPLETED}
        Dispatch->>Notifications: Notify lowbed "Assigned to booking"
    end
    
    rect rgb(255, 243, 224)
        note right of Dispatch: Milestone 6: Loading Started
        Lowbed->>Web: Opens dispatch view
        Web->>API: GET /v1/bookings/{id}/dispatch
        API-->>Web: Milestones
        Lowbed->>Web: Clicks "Loading Started" + uploads photos
        Web->>Storage: Upload loading photos
        Web->>API: POST /v1/bookings/{id}/milestones/6/complete {photos, location}
        API->>Dispatch: Complete milestone 6
        Dispatch->>DB: UPDATE milestone 6 COMPLETED
        Dispatch->>Notifications: Notify ops "Loading started"
    end
    
    rect rgb(255, 243, 224)
        note right of Dispatch: Milestone 7: Machine Departed
        Lowbed->>Web: Clicks "Departed" + GPS/location
        Web->>API: POST /v1/bookings/{id}/milestones/7/complete {location, gps}
        API->>Dispatch: Complete milestone 7
        Dispatch->>DB: UPDATE milestone 7
        Dispatch->>Notifications: Notify all "Machine departed"
    end
    
    rect rgb(255, 243, 224)
        note right of Dispatch: Milestone 8: Machine Arrived at Site
        Lowbed->>Web: Clicks "Arrived at Site" + GPS/geofence
        Web->>API: POST /v1/bookings/{id}/milestones/8/complete {location, geofenceVerified}
        API->>Dispatch: Complete milestone 8
        Dispatch->>DB: UPDATE milestone 8
        Dispatch->>Notifications: Notify customer "Machine arrived"
    end
    
    rect rgb(255, 243, 224)
        note right of Dispatch: Milestone 9: Machine Unloaded
        Lowbed->>Web: Clicks "Unloaded" + photos
        Web->>API: POST /v1/bookings/{id}/milestones/9/complete {photos}
        API->>Dispatch: Complete milestone 9
        Dispatch->>DB: UPDATE milestone 9
        Dispatch->>Notifications: Notify operator "Machine unloaded, proceed to site"
    end
    
    rect rgb(232, 245, 233)
        note right of Dispatch: Milestone 10: Operator Arrived
        Operator->>Web: Daily check-in "Arrived at site"
        Web->>API: POST /v1/bookings/{id}/daily-check-ins {status: ACTIVE_WORK, location}
        API->>Dispatch: Complete milestone 10
        Dispatch->>DB: UPDATE milestone 10
        Dispatch->>Notifications: Notify customer "Operator on site"
    end
    
    rect rgb(232, 245, 233)
        note right of Dispatch: Milestone 11: Customer Accepted Handover
        Customer->>Web: Clicks "Accept Handover" + signature/photo
        Web->>Storage: Upload signature
        Web->>API: POST /v1/bookings/{id}/milestones/11/complete {signature, notes}
        API->>Dispatch: Complete milestone 11
        Dispatch->>DB: UPDATE milestone 11
        Dispatch->>Bookings: Transition booking ACTIVE (rental starts)
        Bookings->>DB: UPDATE Booking status=ACTIVE, rentalStartAt=now()
        Dispatch->>Notifications: Notify all "Rental active"
        Dispatch->>Notifications: Notify finance "Payout schedule starts"
    end
    
    rect rgb(232, 245, 233)
        note right of Dispatch: Milestone 12: Rental Active (auto)
        Dispatch->>DB: INSERT BookingMilestone {step: 12, status: COMPLETED, auto: true}
    end
```

---

## 7. Daily Check-in Flow (Offline-First)

```mermaid
sequenceDiagram
    autonumber
    actor Operator as Operator (at site)
    participant Web as Next.js PWA (Offline-Capable)
    participant SW as Service Worker
    participant IndexedDB as Local IndexedDB
    participant API as Fastify API
    participant Checkins as Check-ins Module
    participant Bookings as Bookings Module
    participant DB as PostgreSQL
    participant Notifications as Notification Gateway

    Note over Operator: Operator at site with weak/no connectivity
    
    Operator->>Web: Opens check-in page (cached by SW)
    Web->>IndexedDB: Load cached booking data
    IndexedDB-->>Web: Booking + last check-in
    Web-->>Operator: Shows check-in form
    
    Operator->>Web: Fills form: status, hour-meter reading, notes
    Operator->>Web: Takes hour-meter photo
    Web->>IndexedDB: STORE check-in (pendingSync=true, lateSync=false)
    IndexedDB-->>Web: Stored locally
    Web-->>Operator: "Saved offline - will sync when online"
    
    Note over Operator: Later - connectivity restored
    
    Operator->>Web: Opens app (online)
    SW->>API: Background sync trigger
    Web->>IndexedDB: GET all pendingSync check-ins
    IndexedDB-->>Web: CheckIn[]
    
    loop For each pending check-in
        Web->>API: POST /v1/bookings/{id}/daily-check-ins/sync {checkIns[]}
        API->>Checkins: Batch sync
        Checkins->>DB: BEGIN TRANSACTION
        Checkins->>DB: SELECT Booking FOR UPDATE
        DB-->>Checkins: Booking
        
        alt Booking not ACTIVE
            Checkins->>DB: ROLLBACK
            Checkins-->>API: Error - booking not active
        else Booking ACTIVE
            Checkins->>DB: INSERT DailyCheckIn (lateSync=true if > 4h old)
            Checkins->>DB: UPDATE Booking lastCheckInAt
            Checkins->>DB: INSERT AuditEvent (daily_checkin_synced)
            Checkins->>DB: COMMIT
            Checkins-->>API: Synced check-ins
        end
        API-->>Web: Sync result
        Web->>IndexedDB: UPDATE pendingSync=false
    end
    
    Web-->>Operator: "X check-ins synced"
    
    alt Late sync detected (> 4 hours)
        Checkins->>Notifications: Flag for ops review
        Notifications->>Twilio: Notify ops "Late check-in sync: booking #{id}"
    end
    
    par Hour-meter validation
        Checkins->>Bookings: Validate hour-meter progression
        Bookings->>DB: SELECT last check-in hourMeter
        DB-->>Bookings: Previous reading
        Bookings->>Bookings: Check new >= previous (allow small tolerance)
        alt Invalid progression
            Bookings->>Notifications: Alert ops "Hour-meter regression"
        end
    end
```

---

## 8. Background Job Processing (pg-boss)

```mermaid
sequenceDiagram
    autonumber
    participant Scheduler as pg-boss Scheduler
    participant Queue as Job Queue (pg-boss tables)
    participant Worker as Job Worker Process
    participant API as Fastify API Modules
    participant DB as PostgreSQL
    participant Notifications as Notification Gateway
    participant External as External Services

    Note over Scheduler: Runs every minute (cron-like)
    
    Scheduler->>Queue: INSERT jobs (name, data, runAfter, singletonKey)
    Note over Queue: Jobs: hold_expiry, payment_reconciliation,\nreminder_24h, reminder_1h, kpi_aggregation,\ncleanup_expired_tokens, payout_schedule
    
    Worker->>Queue: SELECT * FROM jobs WHERE state='created' AND runAfter <= now()\nORDER BY priority, runAfter LIMIT 100 FOR UPDATE SKIP LOCKED
    Queue-->>Worker: Job[]
    
    loop For each job
        Worker->>Queue: UPDATE job SET state='active', startedAt=now(), workerId
        Worker->>API: Dispatch to handler based on job.name
        
        alt hold_expiry
            API->>Bookings: Expire holds
            Bookings->>DB: SELECT AvailabilityHold WHERE expiresAt < now() AND status=ACTIVE
            DB-->>Bookings: Expired holds
            Bookings->>DB: UPDATE holds status=EXPIRED
            Bookings->>DB: UPDATE Booking status=EXPIRED (if all holds expired)
            Bookings->>DB: RELEASE machine/operator/lowbed/tech availability
            Bookings->>Notifications: Notify customer "Hold expired, alternatives available"
            
        else payment_reconciliation
            API->>Payments: Reconcile
            Payments->>External: GET transactions from payment provider (last 24h)
            External-->>Payments: Transactions[]
            Payments->>DB: Match with PaymentIntent + EscrowLedgerEntry
            Payments->>DB: Flag discrepancies (RECONCILIATION_REQUIRED)
            Payments->>Notifications: Alert finance "Reconciliation discrepancies found"
            
        else reminder_24h / reminder_1h
            API->>Notifications: Send reminders
            Notifications->>External: WhatsApp/SMS templates
            
        else kpi_aggregation
            API->>Reporting: Aggregate
            Reporting->>DB: Materialized view refresh / INSERT INTO kpi_daily
            Reporting->>DB: GMV, bookings, take-rate, utilisation, PDI pass rate
            
        else payout_schedule
            API->>Finance: Process scheduled payouts
            Finance->>DB: SELECT Payout WHERE scheduledAt <= now() AND status=SCHEDULED
            DB-->>Finance: Due payouts
            Finance->>Finance: Verify milestone evidence + dispute window passed
            Finance->>External: Initiate bank transfer
            Finance->>DB: UPDATE Payout status=PROCESSING
            
        else cleanup_expired_tokens
            API->>Auth: Cleanup
            Auth->>DB: DELETE expired confirmation tokens, password reset tokens
        end
        
        Worker->>Queue: UPDATE job SET state='completed', completedAt=now()
        
        alt Handler throws error
            Worker->>Queue: UPDATE job SET state='failed', attempts=attempts+1, lastError
            alt attempts < maxAttempts
                Worker->>Queue: UPDATE job SET runAfter=now() + backoff(attempts)
            else
                Worker->>Notifications: Alert "Job permanently failed: {name}"
            end
        end
    end
```

---

## 9. Breakdown Incident & Resolution Flow

```mermaid
sequenceDiagram
    autonumber
    actor Operator as Operator
    actor Customer as Customer
    actor OpsAgent as Operations Agent
    actor Finance as Finance Agent
    participant Web as Next.js Web
    participant API as Fastify API
    participant Dispatch as Dispatch Module
    participant Bookings as Bookings Module
    participant Payments as Payments Module
    participant DB as PostgreSQL
    participant Notifications as Notification Gateway

    Operator->>Web: Daily check-in: selects "MACHINE_BREAKDOWN"
    Web->>API: POST /v1/bookings/{id}/daily-check-ins {status: MACHINE_BREAKDOWN, breakdownDetails}
    API->>Dispatch: Create BreakdownIncident
    Dispatch->>DB: INSERT BreakdownIncident (reportedBy=operator, status=REPORTED)
    Dispatch->>DB: UPDATE Booking status=BREAKDOWN
    Dispatch->>Notifications: Notify ops, customer, supplier "Breakdown reported"
    
    OpsAgent->>Web: Views breakdown alert
    Web->>API: GET /v1/bookings/{id}/breakdowns
    API-->>Web: BreakdownIncident
    Web-->>OpsAgent: Shows details
    
    OpsAgent->>Web: Coordinates replacement / repair
    Web->>API: PATCH /v1/breakdowns/{id} {status: UNDER_REVIEW, replacementMachineId?}
    API->>Dispatch: Update incident
    Dispatch->>DB: UPDATE BreakdownIncident
    
    alt Replacement machine available
        OpsAgent->>API: POST /v1/bookings/{id}/swap {newMachineId, reason: "BREAKDOWN"}
        API->>Bookings: Initiate swap
        Bookings->>Availability: Check new machine + operator + lowbed
        Bookings->>DB: Create new holds, update booking
        Bookings->>Notifications: Notify all "Machine swapped due to breakdown"
    else Repair on site
        OpsAgent->>API: PATCH /v1/breakdowns/{id} {status: REPAIR_IN_PROGRESS, estimatedResolution}
        Dispatch->>Notifications: Notify customer "Repair in progress, ETA: {time}"
    end
    
    Note over Dispatch: During breakdown - billable time paused
    Dispatch->>Bookings: Pause rental billing
    Bookings->>DB: UPDATE Booking billingPausedAt=now()
    
    OpsAgent->>Web: Marks breakdown resolved
    Web->>API: PATCH /v1/breakdowns/{id} {status: RESOLVED, resolutionNotes, evidence}
    API->>Dispatch: Resolve incident
    Dispatch->>DB: UPDATE BreakdownIncident status=RESOLVED, resolvedAt=now()
    Dispatch->>Bookings: Resume billing
    Bookings->>DB: UPDATE Booking billingResumedAt=now(), billingPausedDuration+=...
    Dispatch->>Notifications: Notify all "Breakdown resolved, rental resumed"
    
    Finance->>Web: Reviews breakdown for billing adjustment
    Web->>API: GET /v1/bookings/{id}/billing-summary
    API->>Payments: Calculate adjusted amount
    Payments->>DB: SELECT check-ins, breakdown duration, policy
    DB-->>Payments: Data
    Payments-->>API: Adjusted totals
    
    alt Customer disputes breakdown billing
        Customer->>Web: Raises dispute
        Web->>API: POST /v1/bookings/{id}/disputes {type: BREAKDOWN_BILLING, description}
        API->>Disputes: Create DisputeCase
        Disputes->>DB: INSERT DisputeCase
        Disputes->>Notifications: Notify finance & ops
        Finance->>Web: Adjudicates
        Web->>API: PATCH /v1/disputes/{id} {resolution: ADJUST_BILLING, adjustedAmount}
        API->>Payments: Apply adjustment
        Payments->>Escrow: Adjust ledger
    end
```

---

## 10. Dispute Resolution Flow

```mermaid
sequenceDiagram
    autonumber
    actor Customer as Customer
    actor Supplier as Machine Owner
    actor OpsAgent as Operations Agent
    actor Finance as Finance Agent
    participant API as Fastify API
    participant Disputes as Disputes Module
    participant Bookings as Bookings Module
    participant Payments as Payments Module
    participant Escrow as Escrow Ledger
    participant DB as PostgreSQL
    participant Notifications as Notification Gateway

    Customer->>API: POST /v1/bookings/{id}/disputes {type, description, evidence}
    API->>Disputes: Create DisputeCase
    Disputes->>DB: INSERT DisputeCase (status=OPEN, raisedBy=customer)
    Disputes->>DB: UPDATE Booking status=DISPUTED
    Disputes->>Notifications: Notify supplier, ops, finance
    
    Supplier->>API: GET /v1/disputes/{id}
    API-->>Supplier: Dispute details
    Supplier->>API: POST /v1/disputes/{id}/respond {response, evidence}
    API->>Disputes: Add supplier response
    Disputes->>DB: UPDATE DisputeCase supplierResponse=...
    
    OpsAgent->>API: GET /v1/disputes?status=OPEN
    API-->>OpsAgent: Open disputes
    OpsAgent->>Web: Reviews evidence, may request more info
    OpsAgent->>API: PATCH /v1/disputes/{id} {status: UNDER_REVIEW, assignedTo: opsAgent}
    
    alt Operational resolution (ops level)
        OpsAgent->>API: POST /v1/disputes/{id}/resolve {resolution, adjustedAmount?}
        API->>Disputes: Resolve
        Disputes->>DB: UPDATE DisputeCase status=RESOLVED, resolution=...
        Disputes->>Bookings: UPDATE Booking status=ACTIVE (or COMPLETED)
        
        alt Financial adjustment needed
            Disputes->>Payments: Apply adjustment
            Payments->>Escrow: Adjust ledger entry
            Escrow->>DB: INSERT EscrowLedgerEntry (type=ADJUSTMENT)
        end
        
    else Financial dispute (finance level)
        OpsAgent->>API: PATCH /v1/disputes/{id} {status: ESCALATED_TO_FINANCE}
        Disputes->>Notifications: Notify finance "Dispute escalated"
        
        Finance->>Web: Reviews all evidence
        Finance->>API: POST /v1/disputes/{id}/adjudicate {decision, payoutAdjustment, refundAmount?}
        API->>Disputes: Adjudicate
        Disputes->>DB: UPDATE DisputeCase status=ADJUDICATED
        
        alt Payout adjustment
            Disputes->>Payments: Adjust supplier payout
            Payments->>Escrow: UPDATE ledger
            
        else Refund to customer
            Disputes->>Payments: Process refund (dual control)
            Payments->>External: Payment gateway refund
            Payments->>Escrow: REFUND ledger entry
        end
        
        Disputes->>Bookings: UPDATE status per resolution
    end
    
    Disputes->>Notifications: Notify all parties of resolution
    Disputes->>DB: INSERT AuditEvent (dispute_resolved)
```

---

## 11. Feature Flag Evaluation Flow

```mermaid
sequenceDiagram
    autonumber
    actor User as Any User
    participant Web as Next.js Web
    participant API as Fastify API
    participant Flags as Feature Flags Module
    participant DB as PostgreSQL
    participant Cache as In-Memory Cache (TTL 30s)

    User->>Web: Any action requiring flag check
    Web->>API: Request with headers (userId, orgId, role)
    API->>Flags: evaluateFlag("new_quote_ui", context)
    
    alt Flag in cache
        Cache-->>Flags: FlagDefinition
    else Cache miss
        Flags->>DB: SELECT * FROM FeatureFlag WHERE key="new_quote_ui" AND enabled=true
        DB-->>Flags: FlagDefinition {rolloutPercentage, targetingRules, killSwitch}
        Flags->>Cache: SET with TTL
    end
    
    Flags->>Flags: Evaluate targeting rules
    Note over Flags: Rules: userId allowlist, orgId allowlist, role allowlist,\npercentage rollout (consistent hashing on userId)
    
    alt Kill switch ON
        Flags-->>API: {enabled: false, reason: "kill_switch"}
    else User in allowlist
        Flags-->>API: {enabled: true, reason: "allowlist"}
    else User in blocklist
        Flags-->>API: {enabled: false, reason: "blocklist"}
    else Percentage rollout
        Flags->>Flags: hash(userId + flagKey) % 100 < rolloutPercentage
        alt In rollout
            Flags-->>API: {enabled: true, reason: "rollout", variant: "treatment"}
        else Not in rollout
            Flags-->>API: {enabled: false, reason: "rollout", variant: "control"}
        end
    else Default
        Flags-->>API: {enabled: false, reason: "default_off"}
    end
    
    API-->>Web: Flag result in response header / body
    Web-->>User: Conditional UI / behavior
```

---

*Generated from codebase audit - Abuja Heavy Machinery & Mobilisation Platform*
*Last updated: 2026-12-03*