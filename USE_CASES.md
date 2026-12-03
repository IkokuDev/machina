# Use Case Documentation

## Abuja Heavy Machinery & Mobilisation Platform

---

## 1. Actor Definitions

```mermaid
graph TB
    subgraph "External Actors"
        Customer[Customer/Contractor\n👷‍♂️ Construction firms,\nproject owners]
        MachineOwner[Machine Owner/Supplier\n🏭 Equipment owners,\nrental companies]
        Operator[Operator\n👨‍🔧 Certified equipment\noperators]
        LowbedProvider[Lowbed Provider\n🚛 Heavy haulage\noperators]
        PDITechnician[PDI Technician\n🔍 Certified inspectors]
    end
    
    subgraph "Internal Actors (Platform Staff)"
        OpsAgent[Operations Agent\n🎯 Coordination,\nexceptions, dispatch]
        FinanceAgent[Finance Agent\n💰 Escrow, payouts,\nreconciliation]
        ComplianceAdmin[Compliance/Admin\n✅ Verification,\nsanctions, documents]
        SuperAdmin[Super Admin\n⚙️ Platform config,\npricing, policies]
    end
    
    subgraph "System Actors"
        PaymentGateway[Payment Gateway\n💳 Paystack/Flutterwave]
        NotificationGateway[Notification Gateway\n📱 Twilio WhatsApp/SMS]
        MapsProvider[Maps Provider\n🗺️ Google Maps/Mapbox]
        JobScheduler[Job Scheduler\n⏰ pg-boss]
    end
```

---

## 2. Customer/Contractor Use Cases

```mermaid
usecase
title Customer/Contractor Use Cases

actor "Customer/Contractor" as Customer

package "Identity & Access" {
    usecase "UC-C01: Register & Verify Phone" as UC_C01
    usecase "UC-C02: Login / Session Management" as UC_C02
    usecase "UC-C03: Manage Contractor Profile" as UC_C03
    usecase "UC-C04: Manage Company Users (if Company Admin)" as UC_C04
}

package "Discovery & Configuration" {
    usecase "UC-C05: Search Machines" as UC_C05
    usecase "UC-C06: Filter by Category, Capacity, Location" as UC_C06
    usecase "UC-C07: 5-Step Quote Configurator" as UC_C07
    usecase "UC-C08: Select Base Machine Package" as UC_C08
    usecase "UC-C09: Choose Operator (Platform/BYO)" as UC_C09
    usecase "UC-C10: Set Schedule & Lease Type" as UC_C10
    usecase "UC-C11: Add Lowbed & PDI Options" as UC_C11
    usecase "UC-C12: Review Itemised Breakdown" as UC_C12
}

package "Booking & Payment" {
    usecase "UC-C13: Submit Quote Request" as UC_C13
    usecase "UC-C14: Track Confirmation Status" as UC_C14
    usecase "UC-C15: Initiate Payment" as UC_C15
    usecase "UC-C16: View Payment/Escrow Status" as UC_C16
    usecase "UC-C17: Download Invoice" as UC_C17
}

package "Operations & Tracking" {
    usecase "UC-C18: View Booking Timeline" as UC_C18
    usecase "UC-C19: Track Dispatch Milestones" as UC_C19
    usecase "UC-C20: Daily Check-in (Site)" as UC_C20
    usecase "UC-C21: Accept Handover" as UC_C21
    usecase "UC-C22: Report Breakdown/Issue" as UC_C22
    usecase "UC-C23: Raise Dispute" as UC_C23
    usecase "UC-C24: View Documents & Evidence" as UC_C24
}

package "History & Reporting" {
    usecase "UC-C25: Booking History" as UC_C25
    usecase "UC-C26: Payment History" as UC_C26
    usecase "UC-C27: Download Reports" as UC_C27
}

Customer --> UC_C01
Customer --> UC_C02
Customer --> UC_C03
Customer --> UC_C04
Customer --> UC_C05
Customer --> UC_C06
Customer --> UC_C07
Customer --> UC_C08
Customer --> UC_C09
Customer --> UC_C10
Customer --> UC_C11
Customer --> UC_C12
Customer --> UC_C13
Customer --> UC_C14
Customer --> UC_C15
Customer --> UC_C16
Customer --> UC_C17
Customer --> UC_C18
Customer --> UC_C19
Customer --> UC_C20
Customer --> UC_C21
Customer --> UC_C22
Customer --> UC_C23
Customer --> UC_C24
Customer --> UC_C25
Customer --> UC_C26
Customer --> UC_C27

UC_C07 ..> UC_C08 : includes
UC_C07 ..> UC_C09 : includes
UC_C07 ..> UC_C10 : includes
UC_C07 ..> UC_C11 : includes
UC_C07 ..> UC_C12 : includes
UC_C13 ..> UC_C14 : extends
UC_C15 ..> UC_C16 : extends
```

---

## 3. Machine Owner/Supplier Use Cases

```mermaid
usecase
title Machine Owner/Supplier Use Cases

actor "Machine Owner/Supplier" as Supplier

package "Onboarding & Compliance" {
    usecase "UC-S01: Register Supplier Profile" as UC_S01
    usecase "UC-S02: Submit KYC Documents" as UC_S02
    usecase "UC-S03: Track Verification Status" as UC_S03
    usecase "UC-S04: Manage Compliance Documents" as UC_S04
}

package "Machine Catalogue Management" {
    usecase "UC-S05: List Machine" as UC_S05
    usecase "UC-S06: Define Specs & Attachments" as UC_S06
    usecase "UC-S07: Upload Photos & Documents" as UC_S07
    usecase "UC-S08: Set Rate Cards (Daily, Min Days)" as UC_S08
    usecase "UC-S09: Configure Owner-Lock Rules" as UC_S09
    usecase "UC-S10: Manage Availability Calendar" as UC_S10
    usecase "UC-S11: Block Dates Manually" as UC_S11
}

package "Operator & Lowbed Management" {
    usecase "UC-S12: Create Operator Profiles" as UC_S12
    usecase "UC-S13: Upload Credentials & Certificates" as UC_S13
    usecase "UC-S14: Set Operator Daily Rates" as UC_S14
    usecase "UC-S15: Define Service Areas" as UC_S15
    usecase "UC-S16: Register Lowbed Vehicles" as UC_S16
    usecase "UC-S17: Set Lowbed Capacity & Routes" as UC_S17
    usecase "UC-S18: Set Lowbed Rate Cards" as UC_S18
}

package "Booking Operations" {
    usecase "UC-S19: Receive Booking Confirmation Request" as UC_S19
    usecase "UC-S20: Confirm / Decline / Request Callback" as UC_S20
    usecase "UC-S21: View Booking Details" as UC_S21
    usecase "UC-S22: Track Dispatch Milestones" as UC_S22
    usecase "UC-S23: View Payout Schedule" as UC_S23
    usecase "UC-S24: Confirm Payout Receipt" as UC_S24
}

package "Performance & Analytics" {
    usecase "UC-S25: View Utilisation Dashboard" as UC_S25
    usecase "UC-S26: View Reliability Scorecard" as UC_S26
    usecase "UC-S27: Export Booking History" as UC_S27
}

Supplier --> UC_S01
Supplier --> UC_S02
Supplier --> UC_S03
Supplier --> UC_S04
Supplier --> UC_S05
Supplier --> UC_S06
Supplier --> UC_S07
Supplier --> UC_S08
Supplier --> UC_S09
Supplier --> UC_S10
Supplier --> UC_S11
Supplier --> UC_S12
Supplier --> UC_S13
Supplier --> UC_S14
Supplier --> UC_S15
Supplier --> UC_S16
Supplier --> UC_S17
Supplier --> UC_S18
Supplier --> UC_S19
Supplier --> UC_S20
Supplier --> UC_S21
Supplier --> UC_S22
Supplier --> UC_S23
Supplier --> UC_S24
Supplier --> UC_S25
Supplier --> UC_S26
Supplier --> UC_S27
```

---

## 4. Operator Use Cases

```mermaid
usecase
title Operator Use Cases

actor "Operator" as Operator

package "Profile & Credentials" {
    usecase "UC-O01: View Assigned Operator Profile" as UC_O01
    usecase "UC-O02: Update Certificates & Competencies" as UC_O02
    usecase "UC-O03: Set Availability & Service Areas" as UC_O03
}

package "Assignment & Confirmation" {
    usecase "UC-O04: Receive Assignment Notification" as UC_O04
    usecase "UC-O05: Accept / Decline Assignment" as UC_O05
    usecase "UC-O06: View Job Details" as UC_O06
}

package "Field Operations" {
    usecase "UC-O07: Daily Check-in (Offline-Capable)" as UC_O07
    usecase "UC-O08: Capture Hour-Meter Photo" as UC_O08
    usecase "UC-O09: Optional GPS/Geofence" as UC_O09
    usecase "UC-O10: Select Status: Active/Standby/Breakdown" as UC_O10
    usecase "UC-O11: Submit Breakdown Report" as UC_O11
    usecase "UC-O12: Upload Evidence (Photos/Videos)" as UC_O12
    usecase "UC-O13: Sync Offline Data on Reconnect" as UC_O13
}

package "Completion" {
    usecase "UC-O14: Customer Handover Acceptance" as UC_O14
    usecase "UC-O15: View Payout Status" as UC_O15
}

Operator --> UC_O01
Operator --> UC_O02
Operator --> UC_O03
Operator --> UC_O04
Operator --> UC_O05
Operator --> UC_O06
Operator --> UC_O07
Operator --> UC_O08
Operator --> UC_O09
Operator --> UC_O10
Operator --> UC_O11
Operator --> UC_O12
Operator --> UC_O13
Operator --> UC_O14
Operator --> UC_O15

UC_O07 ..> UC_O08 : includes
UC_O07 ..> UC_O09 : includes
UC_O07 ..> UC_O10 : includes
UC_O07 ..> UC_O13 : extends
```

---

## 5. Lowbed Provider Use Cases

```mermaid
usecase
title Lowbed Provider Use Cases

actor "Lowbed Provider" as Lowbed

package "Profile & Fleet" {
    usecase "UC-L01: Register Lowbed Vehicle" as UC_L01
    usecase "UC-L02: Set Capacity & Payload" as UC_L02
    usecase "UC-L03: Define Routes & Corridors" as UC_L03
    usecase "UC-L04: Set Rate Cards (Base, Distance, Tonnage)" as UC_L04
    usecase "UC-L05: Manage Availability" as UC_L05
}

package "Dispatch Operations" {
    usecase "UC-L06: Receive Mobilisation Request" as UC_L06
    usecase "UC-L07: Confirm / Decline Assignment" as UC_L07
    usecase "UC-L08: Update Dispatch Milestones" as UC_L08
    usecase "UC-L09: Loading Started" as UC_L09
    usecase "UC-L10: Machine Departed" as UC_L10
    usecase "UC-L11: Machine Arrived at Site" as UC_L11
    usecase "UC-L12: Machine Unloaded" as UC_L12
    usecase "UC-L13: Upload Evidence (Photos)" as UC_L13
}

package "Tracking & Payout" {
    usecase "UC-L14: View Dispatch Timeline" as UC_L14
    usecase "UC-L15: Track Payout Milestones" as UC_L15
    usecase "UC-L16: Confirm Payout Receipt" as UC_L16
}

Lowbed --> UC_L01
Lowbed --> UC_L02
Lowbed --> UC_L03
Lowbed --> UC_L04
Lowbed --> UC_L05
Lowbed --> UC_L06
Lowbed --> UC_L07
Lowbed --> UC_L08
Lowbed --> UC_L09
Lowbed --> UC_L10
Lowbed --> UC_L11
Lowbed --> UC_L12
Lowbed --> UC_L13
Lowbed --> UC_L14
Lowbed --> UC_L15
Lowbed --> UC_L16
```

---

## 6. PDI Technician Use Cases

```mermaid
usecase
title PDI Technician Use Cases

actor "PDI Technician" as Technician

package "Profile" {
    usecase "UC-T01: View Technician Profile" as UC_T01
    usecase "UC-T02: Update Certifications" as UC_T02
    usecase "UC-T03: Set Availability & Service Areas" as UC_T03
}

package "Inspection Workflow" {
    usecase "UC-T04: Receive PDI Assignment" as UC_T04
    usecase "UC-T05: Accept / Decline Inspection" as UC_T05
    usecase "UC-T06: View Machine Details & Checklist" as UC_T06
    usecase "UC-T07: Complete PDI Checklist" as UC_T07
    usecase "UC-T08: Upload Photo/Video Evidence" as UC_T08
    usecase "UC-T09: Record Pass / Fail / Conditional" as UC_T09
    usecase "UC-T10: Submit Findings" as UC_T10
    usecase "UC-T11: Request Waiver (if applicable)" as UC_T11
}

package "Tracking" {
    usecase "UC-T12: View Inspection History" as UC_T12
    usecase "UC-T13: Track Payout for Inspections" as UC_T13
}

Technician --> UC_T01
Technician --> UC_T02
Technician --> UC_T03
Technician --> UC_T04
Technician --> UC_T05
Technician --> UC_T06
Technician --> UC_T07
Technician --> UC_T08
Technician --> UC_T09
Technician --> UC_T10
Technician --> UC_T11
Technician --> UC_T12
Technician --> UC_T13
```

---

## 7. Operations Agent Use Cases

```mermaid
usecase
title Operations Agent Use Cases

actor "Operations Agent" as OpsAgent

package "Booking Orchestration" {
    usecase "UC-A01: View Booking Board (All Bookings)" as UC_A01
    usecase "UC-A02: Filter by Status, Corridor, Date" as UC_A02
    usecase "UC-A03: Manage Pending Confirmations Queue" as UC_A03
    usecase "UC-A04: Override Confirmation (with Reason)" as UC_A04
    usecase "UC-A05: Initiate Supplier Swap" as UC_A05
    usecase "UC-A06: Manage Hold Expiries" as UC_A06
}

package "PDI Management" {
    usecase "UC-A07: Assign PDI Technician" as UC_A07
    usecase "UC-A08: Review PDI Results" as UC_A08
    usecase "UC-A09: Approve PDI Waiver" as UC_A09
    usecase "UC-A10: Trigger Re-inspection" as UC_A10
}

package "Dispatch Coordination" {
    usecase "UC-A11: Monitor 12-Step Milestone Chain" as UC_A11
    usecase "UC-A12: Manage SLA Timers & Escalations" as UC_A12
    usecase "UC-A13: Handle Exceptions (Breakdown, Delay)" as UC_A13
    usecase "UC-A14: Coordinate Replacement Resources" as UC_A14
    usecase "UC-A15: Approve Yard Release" as UC_A15
}

package "Daily Operations" {
    usecase "UC-A16: Review Daily Check-ins" as UC_A16
    usecase "UC-A17: Manage Breakdown Incidents" as UC_A17
    usecase "UC-A18: Resolve Disputes (First Level)" as UC_A18
    usecase "UC-A19: Customer Communication" as UC_A19
}

package "Reporting & Analytics" {
    usecase "UC-A20: View Fulfilment Dashboard" as UC_A20
    usecase "UC-A21: View Trust Metrics" as UC_A21
    usecase "UC-A22: View Operations KPIs" as UC_A22
    usecase "UC-A23: Export Operational Reports" as UC_A23
}

OpsAgent --> UC_A01
OpsAgent --> UC_A02
OpsAgent --> UC_A03
OpsAgent --> UC_A04
OpsAgent --> UC_A05
OpsAgent --> UC_A06
OpsAgent --> UC_A07
OpsAgent --> UC_A08
OpsAgent --> UC_A09
OpsAgent --> UC_A10
OpsAgent --> UC_A11
OpsAgent --> UC_A12
OpsAgent --> UC_A13
OpsAgent --> UC_A14
OpsAgent --> UC_A15
OpsAgent --> UC_A16
OpsAgent --> UC_A17
OpsAgent --> UC_A18
OpsAgent --> UC_A19
OpsAgent --> UC_A20
OpsAgent --> UC_A21
OpsAgent --> UC_A22
OpsAgent --> UC_A23
```

---

## 8. Finance Agent Use Cases

```mermaid
usecase
title Finance Agent Use Cases

actor "Finance Agent" as FinanceAgent

package "Payment & Escrow" {
    usecase "UC-F01: View Payment Intent Queue" as UC_F01
    usecase "UC-F02: Reconcile Payment Webhooks" as UC_F02
    usecase "UC-F03: Monitor Escrow Ledger" as UC_F03
    usecase "UC-F04: Handle Failed/Cancelled Payments" as UC_F04
    usecase "UC-F05: Manual Payment Capture (Dual Control)" as UC_F05
}

package "Payouts & Refunds" {
    usecase "UC-F06: Review Payout Requests" as UC_F06
    usecase "UC-F07: Approve Payout (Dual Control > Threshold)" as UC_F07
    usecase "UC-F08: Process Refund Requests" as UC_F08
    usecase "UC-F09: Approve Refund (Dual Control > Threshold)" as UC_F09
    usecase "UC-F10: Manage Payout Schedules" as UC_F10
    usecase "UC-F11: Milestone-Based Tranche Release" as UC_F11
}

package "Invoicing & Reconciliation" {
    usecase "UC-F12: Generate/Regenerate Invoices" as UC_F12
    usecase "UC-F13: Daily Reconciliation Report" as UC_F13
    usecase "UC-F14: Monthly Financial Close" as UC_F14
    usecase "UC-F15: Supplier Payout Reconciliation" as UC_F15
    usecase "UC-F16: Tax & Compliance Reporting" as UC_F16
}

package "Disputes & Exceptions" {
    usecase "UC-F17: Review Financial Disputes" as UC_F17
    usecase "UC-F18: Adjudicate Breakdown Claims" as UC_F18
    usecase "UC-F19: Approve Standby Adjustments" as UC_F19
    usecase "UC-F20: Manual Ledger Corrections (Audit Trail)" as UC_F20
}

FinanceAgent --> UC_F01
FinanceAgent --> UC_F02
FinanceAgent --> UC_F03
FinanceAgent --> UC_F04
FinanceAgent --> UC_F05
FinanceAgent --> UC_F06
FinanceAgent --> UC_F07
FinanceAgent --> UC_F08
FinanceAgent --> UC_F09
FinanceAgent --> UC_F10
FinanceAgent --> UC_F11
FinanceAgent --> UC_F12
FinanceAgent --> UC_F13
FinanceAgent --> UC_F14
FinanceAgent --> UC_F15
FinanceAgent --> UC_F16
FinanceAgent --> UC_F17
FinanceAgent --> UC_F18
FinanceAgent --> UC_F19
FinanceAgent --> UC_F20
```

---

## 9. Compliance/Admin Use Cases

```mermaid
usecase
title Compliance/Admin Use Cases

actor "Compliance/Admin" as Compliance

package "Supplier Verification" {
    usecase "UC-CM01: Review Verification Queue" as UC_CM01
    usecase "UC-CM02: Verify KYC Documents" as UC_CM02
    usecase "UC-CM03: Sanctions & PEP Screening" as UC_CM03
    usecase "UC-CM04: Approve / Reject / Request More Info" as UC_CM04
    usecase "UC-CM05: Suspend / Reactivate Supplier" as UC_CM05
}

package "Document Management" {
    usecase "UC-CM06: Audit Document Expiry" as UC_CM06
    usecase "UC-CM07: Request Document Renewal" as UC_CM07
    usecase "UC-CM08: Manage Document Templates" as UC_CM08
}

package "Platform Configuration" {
    usecase "UC-CM09: Manage Service Corridors" as UC_CM09
    usecase "UC-CM10: Configure Machine Categories" as UC_CM10
    usecase "UC-CM11: Set Platform Fee Ranges" as UC_CM11
    usecase "UC-CM12: Manage Cancellation Policies" as UC_CM12
    usecase "UC-CM13: Configure PDI Requirements" as UC_CM13
}

package "Audit & Monitoring" {
    usecase "UC-CM14: Search Audit Log" as UC_CM14
    usecase "UC-CM15: Review Suspicious Activity" as UC_CM15
    usecase "UC-CM16: Generate Compliance Reports" as UC_CM16
    usecase "UC-CM17: Data Retention & Archival" as UC_CM17
}

Compliance --> UC_CM01
Compliance --> UC_CM02
Compliance --> UC_CM03
Compliance --> UC_CM04
Compliance --> UC_CM05
Compliance --> UC_CM06
Compliance --> UC_CM07
Compliance --> UC_CM08
Compliance --> UC_CM09
Compliance --> UC_CM10
Compliance --> UC_CM11
Compliance --> UC_CM12
Compliance --> UC_CM13
Compliance --> UC_CM14
Compliance --> UC_CM15
Compliance --> UC_CM16
Compliance --> UC_CM17
```

---

## 10. Super Admin Use Cases

```mermaid
usecase
title Super Admin Use Cases

actor "Super Admin" as SuperAdmin

package "Platform Configuration" {
    usecase "UC-SA01: Manage Feature Flags" as UC_SA01
    usecase "UC-SA02: Configure Pricing Policies" as UC_SA02
    usecase "UC-SA03: Set Approval Limits & Thresholds" as UC_SA03
    usecase "UC-SA04: Manage Rate Card Floors" as UC_SA04
    usecase "UC-SA05: Configure Pilot Parameters" as UC_SA05
    usecase "UC-SA06: Manage Integration Credentials" as UC_SA06
}

package "User & Access Management" {
    usecase "UC-SA07: Manage Platform Roles" as UC_SA07
    usecase "UC-SA08: Assign/Revoke Role Assignments" as UC_SA08
    usecase "UC-SA09: Impersonate User (Audit Logged)" as UC_SA09
    usecase "UC-SA10: Manage Organisation Settings" as UC_SA10
}

package "System Operations" {
    usecase "UC-SA11: Monitor System Health" as UC_SA11
    usecase "UC-SA12: Manage Background Jobs" as UC_SA12
    usecase "UC-SA13: Trigger Manual Reconciliation" as UC_SA13
    usecase "UC-SA14: Database Maintenance Windows" as UC_SA14
    usecase "UC-SA15: View System Metrics & Logs" as UC_SA15
}

package "Audit & Compliance" {
    usecase "UC-SA16: Full Audit Log Access" as UC_SA16
    usecase "UC-SA17: Configure Retention Policies" as UC_SA17
    usecase "UC-SA18: Export Data for Regulators" as UC_SA18
}

SuperAdmin --> UC_SA01
SuperAdmin --> UC_SA02
SuperAdmin --> UC_SA03
SuperAdmin --> UC_SA04
SuperAdmin --> UC_SA05
SuperAdmin --> UC_SA06
SuperAdmin --> UC_SA07
SuperAdmin --> UC_SA08
SuperAdmin --> UC_SA09
SuperAdmin --> UC_SA10
SuperAdmin --> UC_SA11
SuperAdmin --> UC_SA12
SuperAdmin --> UC_SA13
SuperAdmin --> UC_SA14
SuperAdmin --> UC_SA15
SuperAdmin --> UC_SA16
SuperAdmin --> UC_SA17
SuperAdmin --> UC_SA18
```

---

## 11. System Actor Use Cases

```mermaid
usecase
title System Actor Use Cases

actor "Payment Gateway" as PaymentGateway
actor "Notification Gateway" as NotificationGateway
actor "Maps Provider" as MapsProvider
actor "Job Scheduler" as JobScheduler

package "Payment Gateway" {
    usecase "UC-PG01: Receive Payment Request" as UC_PG01
    usecase "UC-PG02: Process Authorisation/Capture" as UC_PG02
    usecase "UC-PG03: Send Webhook (Success/Failure)" as UC_PG03
    usecase "UC-PG04: Process Refund Request" as UC_PG04
    usecase "UC-PG05: Send Refund Webhook" as UC_PG05
}

package "Notification Gateway" {
    usecase "UC-NG01: Send WhatsApp Template" as UC_NG01
    usecase "UC-NG02: Send SMS" as UC_NG02
    usecase "UC-NG03: Receive Delivery Receipts" as UC_NG03
    usecase "UC-NG04: Receive Inbound Messages" as UC_NG04
    usecase "UC-NG05: Verify Webhook Signatures" as UC_NG05
}

package "Maps Provider" {
    usecase "UC-MP01: Geocode Address" as UC_MP01
    usecase "UC-MP02: Calculate Distance Matrix" as UC_MP02
    usecase "UC-MP03: Validate Corridor" as UC_MP03
    usecase "UC-MP04: Geofence Check" as UC_MP04
}

package "Job Scheduler" {
    usecase "UC-JS01: Execute Scheduled Jobs" as UC_JS01
    usecase "UC-JS02: Handle Hold Expiry" as UC_JS02
    usecase "UC-JS03: Send Reminders" as UC_JS03
    usecase "UC-JS04: Run Reconciliation" as UC_JS04
    usecase "UC-JS05: Aggregate KPIs" as UC_JS05
    usecase "UC-JS06: Cleanup Expired Data" as UC_JS06
}

PaymentGateway --> UC_PG01
PaymentGateway --> UC_PG02
PaymentGateway --> UC_PG03
PaymentGateway --> UC_PG04
PaymentGateway --> UC_PG05

NotificationGateway --> UC_NG01
NotificationGateway --> UC_NG02
NotificationGateway --> UC_NG03
NotificationGateway --> UC_NG04
NotificationGateway --> UC_NG05

MapsProvider --> UC_MP01
MapsProvider --> UC_MP02
MapsProvider --> UC_MP03
MapsProvider --> UC_MP04

JobScheduler --> UC_JS01
JobScheduler --> UC_JS02
JobScheduler --> UC_JS03
JobScheduler --> UC_JS04
JobScheduler --> UC_JS05
JobScheduler --> UC_JS06
```

---

## 12. Cross-Actor Use Case Relationships

```mermaid
graph TB
    subgraph "Core Booking Flow"
        C1[Customer: UC-C07 Configure Quote]
        C2[Customer: UC-C13 Submit Quote]
        S1[Supplier: UC-S19 Receive Request]
        S2[Supplier: UC-S20 Confirm]
        O1[Operator: UC-O04 Receive Assignment]
        O2[Operator: UC-O05 Accept]
        L1[Lowbed: UC-L06 Receive Request]
        L2[Lowbed: UC-L07 Confirm]
        T1[Technician: UC-T04 Receive PDI]
        T2[Technician: UC-T05 Accept]
        C3[Customer: UC-C15 Pay]
        P1[Payment: UC-PG02 Process]
        A1[OpsAgent: UC-A07 Assign PDI]
        A2[OpsAgent: UC-A11 Monitor Dispatch]
        O3[Operator: UC-O07 Daily Check-in]
        F1[Finance: UC-F07 Approve Payout]
    end
    
    C1 --> C2
    C2 --> S1 & O1 & L1 & T1
    S1 --> S2
    O1 --> O2
    L1 --> L2
    T1 --> T2
    S2 & O2 & L2 & T2 --> C3
    C3 --> P1
    P1 --> A1
    A1 --> A2
    A2 --> O3
    O3 --> F1
```

---

## 13. Use Case Summary Matrix

| Use Case Area | Customer | Supplier | Operator | Lowbed | Technician | Ops Agent | Finance | Compliance | Super Admin |
|---------------|:--------:|:--------:|:--------:|:------:|:----------:|:---------:|:-------:|:----------:|:-----------:|
| **Identity & Access** | 4 | 1 | 1 | 1 | 1 | - | - | - | 4 |
| **Onboarding/Compliance** | - | 4 | - | - | - | - | - | 4 | - |
| **Catalogue/Fleet Mgmt** | - | 13 | 3 | 5 | - | - | - | - | - |
| **Discovery/Config** | 8 | - | - | - | - | - | - | - | - |
| **Booking/Confirmation** | 5 | 4 | 2 | 2 | 2 | 6 | - | - | - |
| **Payment/Escrow** | 3 | - | - | - | - | - | 5 | - | - |
| **PDI/Inspection** | - | - | - | - | 8 | 4 | - | - | - |
| **Dispatch/Milestones** | 2 | 2 | - | 8 | - | 5 | - | - | - |
| **Daily Operations** | 3 | - | 7 | - | - | 3 | - | - | - |
| **Disputes/Issues** | 2 | - | 1 | - | - | 1 | 4 | - | - |
| **Payouts/Refunds** | - | 2 | 1 | 2 | 1 | - | 6 | - | - |
| **Reporting/Analytics** | 3 | 3 | - | 2 | 2 | 4 | 5 | 4 | 3 |
| **Platform Config** | - | - | - | - | - | - | - | 5 | 6 |
| **System Operations** | - | - | - | - | - | - | - | - | 5 |
| **TOTAL** | **33** | **29** | **15** | **18** | **13** | **23** | **20** | **17** | **18** |

---

*Generated from codebase audit - Abuja Heavy Machinery & Mobilisation Platform*
*Last updated: 2026-12-03*