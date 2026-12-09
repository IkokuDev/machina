"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  api,
  ApiError,
  clearTokens,
  getAccessToken,
  type CurrentUser,
  type MiningCustomerDashboardView,
  type MiningFinanceDashboardView,
  type MiningMachineOwnerDashboardView,
  type MiningOperationsDashboardView,
  type MiningOperatorDashboardView,
  type MiningTechnicianDashboardView,
} from "@/lib/api";
import PlatformDisclaimer from "@/components/PlatformDisclaimer";
import { RoleCommandShell } from "@/components/RoleCommandShell";
import { StatusBadge } from "@/components/StatusBadge";

/**
 * Mining dashboards (mining expansion §16).
 *
 * Six role-scoped boards — customer, machine-owner, operator, PDI technician,
 * operations and finance — rendered side by side. Each board is fetched
 * independently and only the boards the caller's role permits will load; a
 * board the caller cannot see simply does not appear. Construction dashboards
 * are unaffected and continue to live at their existing routes.
 */

function naira(minor: string | number | null | undefined): string {
  if (minor === null || minor === undefined) return "—";
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(
    Number(minor) / 100,
  );
}

interface Boards {
  customer: MiningCustomerDashboardView | null;
  operations: MiningOperationsDashboardView | null;
  finance: MiningFinanceDashboardView | null;
  machineOwner: MiningMachineOwnerDashboardView | null;
  operator: MiningOperatorDashboardView | null;
  technician: MiningTechnicianDashboardView | null;
}

export default function MiningDashboardPage() {
  const router = useRouter();
  const [me, setMe] = useState<CurrentUser | null>(null);
  const [boards, setBoards] = useState<Boards>({
    customer: null, operations: null, finance: null, machineOwner: null, operator: null, technician: null,
  });
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!getAccessToken()) {
      router.replace("/login");
      return;
    }
    void (async () => {
      try {
        const meRes = await api.me();
        setMe(meRes);
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
          clearTokens();
          router.replace("/login");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load your account");
        setLoading(false);
        return;
      }

      // Each board is self-gated server-side; a caller without permission
      // simply gets a rejected promise that we drop.
      const [customer, operations, finance, machineOwner, operator, technician] = await Promise.allSettled([
        api.miningDashboardCustomer(),
        api.miningDashboardOperations(),
        api.miningDashboardFinance(),
        api.miningDashboardMachineOwner(),
        api.miningDashboardOperator(),
        api.miningDashboardTechnician(),
      ]);
      setBoards({
        customer: customer.status === "fulfilled" ? customer.value : null,
        operations: operations.status === "fulfilled" ? operations.value : null,
        finance: finance.status === "fulfilled" ? finance.value : null,
        machineOwner: machineOwner.status === "fulfilled" ? machineOwner.value : null,
        operator: operator.status === "fulfilled" ? operator.value : null,
        technician: technician.status === "fulfilled" ? technician.value : null,
      });
      setLoading(false);
    })();
  }, [router]);

  if (loading) {
    return <RoleCommandShell user={null}><p className="muted">Loading mining dashboards…</p></RoleCommandShell>;
  }

  const { customer, operations, finance, machineOwner, operator, technician } = boards;
  const none = !customer && !operations && !finance && !machineOwner && !operator && !technician;

  return (
    <RoleCommandShell user={me} title="Mining dashboards" headerActions={<Link href="/mining/request" className="btn sm">New request</Link>}>
      <PlatformDisclaimer variant="platform" />
      {error ? <div className="card"><div className="error">{error}</div></div> : null}
      <p className="muted"><Link href="/mining">← Mining console</Link></p>

      {none ? (
        <div className="card">
          <div className="state-box" style={{ padding: "24px 16px" }}>
            <p className="state-desc">No mining dashboards are available for your role yet.</p>
          </div>
        </div>
      ) : null}

      {customer ? (
        <div className="card">
          <h2>Customer — active mining</h2>
          <div className="grid cols-3">
            <div><span className="k">Projects</span><div><strong>{customer.projects.total}</strong> ({customer.projects.active} active)</div></div>
            <div><span className="k">Active bookings</span><div><strong>{customer.activeBookings}</strong></div></div>
            <div><span className="k">Outstanding approvals</span><div><strong>{customer.outstandingApprovals}</strong></div></div>
          </div>
          <p className="muted" style={{ marginTop: 8 }}>Period: last {customer.periodDays} days.</p>
          <div className="row"><span className="k">Upcoming shifts</span><span>{customer.upcomingShifts.length}</span></div>
          <div className="row"><span className="k">Open change orders</span><span>{customer.openChangeOrders.length}</span></div>
          <div className="row"><span className="k">Open breakdowns</span><span>{customer.openBreakdowns.length}</span></div>
          <div className="row"><span className="k">Quote &amp; payment pipeline</span><span>{naira(customer.quoteAndPayment.pipelineMinor)}</span></div>
          <div className="row"><span className="k">Production ({customer.productionSummary.basis})</span><span>{Object.entries(customer.productionSummary.byUnit).map(([u, v]) => `${v} ${u.toLowerCase()}`).join(", ") || "—"}</span></div>
          <div className="row"><span className="k">Downtime ({customer.downtimeSummary.basis})</span><span>{customer.downtimeSummary.totalMinutes} min</span></div>
        </div>
      ) : null}

      {machineOwner ? (
        <div className="card">
          <h2>Machine owner — mining</h2>
          <div className="grid cols-3">
            <div><span className="k">Mining-eligible machines</span><div><strong>{machineOwner.miningEligibleMachines.length}</strong></div></div>
            <div><span className="k">Utilisation</span><div><strong>{machineOwner.utilisationPct}%</strong></div></div>
            <div><span className="k">Operating hours</span><div><strong>{machineOwner.operatingHours}</strong></div></div>
          </div>
          <div className="row"><span className="k">Published / eligible</span><span>{machineOwner.availability.published} / {machineOwner.availability.eligible}</span></div>
          <div className="row"><span className="k">Current site assignments</span><span>{machineOwner.currentSiteAssignments.length}</span></div>
          <div className="row"><span className="k">Maintenance due</span><span>{machineOwner.maintenanceDue.length}</span></div>
          <div className="row"><span className="k">Downtime</span><span>{machineOwner.downtimeMinutes} min</span></div>
          <div className="row"><span className="k">Pending approvals / documents</span><span>{machineOwner.pendingApprovalsOrDocuments}</span></div>
        </div>
      ) : null}

      {operator ? (
        <div className="card">
          <h2>Operator — mining</h2>
          <div className="grid cols-3">
            <div><span className="k">Eligible assignments</span><div><strong>{operator.eligibleAssignments.length}</strong></div></div>
            <div><span className="k">Shift logs</span><div><strong>{operator.shiftLogs}</strong></div></div>
            <div><span className="k">Completed assignments</span><div><strong>{operator.performanceHistory.completedAssignments}</strong></div></div>
          </div>
          <div className="row"><span className="k">Upcoming shifts</span><span>{operator.upcomingShifts.length}</span></div>
          <div className="row"><span className="k">Check-ins</span><span>{operator.checkIns.length}</span></div>
        </div>
      ) : null}

      {technician ? (
        <div className="card">
          <h2>PDI technician — mining</h2>
          <div className="grid cols-3">
            <div><span className="k">Assigned inspections</span><div><strong>{technician.assignedInspections.length}</strong></div></div>
            <div><span className="k">Checklist completion</span><div><strong>{technician.checklistCompletion}%</strong></div></div>
          </div>
          <div className="row">
            <span className="k">Approval status</span>
            <span>{Object.entries(technician.approvalStatus).map(([k, v]) => `${k}: ${v}`).join(", ") || "—"}</span>
          </div>
          {technician.assignedInspections.slice(0, 5).map((i) => (
            <div className="row" key={i.id}>
              <span className="k">{i.reference}{i.site ? ` · ${i.site}` : ""}</span>
              <StatusBadge status={i.status} category="pdi" />
            </div>
          ))}
        </div>
      ) : null}

      {operations ? (
        <div className="card">
          <h2>Operations — mining</h2>
          <div className="grid cols-3">
            <div><span className="k">Active sites</span><div><strong>{operations.activeSites}</strong></div></div>
            <div><span className="k">Machines on site</span><div><strong>{operations.machinesOnSite}</strong></div></div>
            <div><span className="k">Shifts today</span><div><strong>{operations.shiftStatus.shiftsToday}</strong> <span className="muted">({operations.shiftStatus.period})</span></div></div>
          </div>
          <div className="row"><span className="k">Mobilisations in progress</span><span>{operations.mobilisationsInProgress.length}</span></div>
          <div className="row"><span className="k">Missing check-ins</span><span>{operations.missingCheckIns.length}</span></div>
          <div className="row"><span className="k">Breakdowns</span><span>{operations.breakdowns.length}</span></div>
          <div className="row"><span className="k">Open maintenance events</span><span>{operations.openMaintenanceEvents}</span></div>
          <div className="row"><span className="k">Compliance blockers</span><span>{operations.complianceBlockers.length}</span></div>
          <div className="row"><span className="k">Delayed jobs</span><span>{operations.delayedJobs.length}</span></div>
          <div className="row"><span className="k">Extension requests</span><span>{operations.extensionRequests.length}</span></div>
          <div className="row"><span className="k">Completion exceptions</span><span>{operations.completionExceptions.length}</span></div>
        </div>
      ) : null}

      {finance ? (
        <div className="card">
          <h2>Finance — mining</h2>
          <p className="muted">
            {Object.entries(finance.definitions).map(([k, v]) => `${k}: ${v}`).join(" · ")}
          </p>
          <div className="grid cols-3">
            <div><span className="k">Mining bookings</span><div><strong>{finance.miningBookings}</strong></div></div>
            <div><span className="k">Customer funds held</span><div><strong>{naira(finance.customerFundsHeldMinor)}</strong></div></div>
            <div><span className="k">Equipment-hire revenue</span><div><strong>{naira(finance.equipmentHireRevenueMinor)}</strong></div></div>
          </div>
          <div className="row"><span className="k">Mobilisation revenue</span><span>{naira(finance.mobilisationRevenueMinor)}</span></div>
          <div className="row"><span className="k">Standby revenue</span><span>{naira(finance.standbyRevenueMinor)}</span></div>
          <div className="row"><span className="k">Utilisation</span><span>{finance.utilisationPct}%</span></div>
          <div className="row"><span className="k">Operating hours</span><span>{finance.operatingHours}h</span></div>
          <div className="row"><span className="k">Downtime</span><span>{finance.downtimeMinutes} min</span></div>
          <div className="row"><span className="k">Cost / operating hour</span><span>{naira(finance.costPerOperatingHourMinor)}</span></div>
          <div className="row"><span className="k">Cost / shift</span><span>{naira(finance.costPerShiftMinor)}</span></div>
          <div className="row">
            <span className="k">Revenue by pricing basis</span>
            <span>{Object.entries(finance.revenueByPricingBasis).map(([k, v]) => `${k}: ${naira(v.grossMinor)} (${v.count})`).join(", ") || "—"}</span>
          </div>
        </div>
      ) : null}
    </RoleCommandShell>
  );
}
