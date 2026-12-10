"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { api, clearTokens, getAccessToken, type CurrentUser } from "@/lib/api";
import { isPresentationMode } from "@/lib/mode";
import { OrganisationSwitcher } from "@/components/OrganisationSwitcher";

/**
 * RoleCommandShell — shared authenticated layout for all role-based screens.
 *
 * Desktop: a dark (#20211F) sidebar with a yellow active-route indicator and
 * warm off-white content area.
 * Mobile: a compact top bar with a hamburger-triggered drawer.
 *
 * Navigation items are filtered by the current user's roles so that no
 * inaccessible route is shown. Existing client-side auth guards (access token
 * in localStorage, redirect on 401) are preserved — this shell adds
 * presentation only, it does not change RBAC.
 */

interface NavItem {
  href: string;
  label: string;
  icon: string;
  /** Roles that can see this item. If omitted, visible to all authenticated users. */
  roles?: string[];
  /**
   * Permission required to see this item (server-side permission gate is the
   * real boundary; this only keeps the menu honest). If omitted, no extra gate.
   */
  permission?: string;
}

const CUSTOMER_NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: "🏠" },
  { href: "/book", label: "New booking", icon: "🚧" },
  { href: "/mining", label: "Mining", icon: "⛏️" },
  { href: "/directory", label: "Directory", icon: "📋" },
  { href: "/checkin", label: "Daily check-in", icon: "✓" },
];

/** Shown to anyone with at least one organisation membership. */
const ORG_NAV: NavItem[] = [
  { href: "/organisations", label: "Organisation", icon: "🏢" },
];

const PARTNER_NAV: NavItem[] = [
  { href: "/partners", label: "Partner dashboard", icon: "🤝" },
  { href: "/mining", label: "Mining", icon: "⛏️" },
  { href: "/directory", label: "Directory", icon: "📋" },
];

const TECHNICIAN_NAV: NavItem[] = [
  { href: "/technician", label: "Technician profile", icon: "🔧" },
  { href: "/pdi", label: "PDI assignments", icon: "✓" },
  { href: "/mining", label: "Mining", icon: "⛏️" },
];

const OPS_NAV: NavItem[] = [
  { href: "/ops", label: "Command centre", icon: "🎛" },
  { href: "/ops/compliance", label: "Compliance", icon: "📋" },
  { href: "/ops/finance", label: "Finance", icon: "💰" },
  { href: "/ops/finance/control-centre", label: "Control centre", icon: "🧮", permission: "financial:read" },
  { href: "/ops/finance/profitability", label: "Profitability", icon: "📈", permission: "profitability:read" },
  { href: "/ops/finance/pricing-rules", label: "Pricing rules", icon: "🏷", permission: "pricing:read" },
  { href: "/ops/finance/payables", label: "Payables", icon: "📤", permission: "payables:read" },
  { href: "/ops/finance/reports", label: "Finance reports", icon: "📊", permission: "profitability:read" },
  { href: "/ops/approvals", label: "Approvals", icon: "✍", permission: "approval:read" },
  { href: "/ops/audit", label: "Audit trail", icon: "🧾", permission: "audit:read" },
  { href: "/ops/finance/ledger", label: "Ledger", icon: "📗", permission: "ledger:read" },
  { href: "/ops/finance/reconciliation", label: "Reconciliation", icon: "🔁", permission: "reconciliation:view" },
  { href: "/ops/finance/exceptions", label: "Finance exceptions", icon: "⚠", permission: "reconciliation:view" },
  { href: "/ops/flags", label: "Feature flags", icon: "🚩" },
  { href: "/ops/jobs", label: "Background jobs", icon: "⚙" },
  { href: "/ops/observability", label: "Observability", icon: "📊" },
  { href: "/ops/pilot", label: "Pilot console", icon: "🚀" },
  { href: "/ops/technicians", label: "Technicians", icon: "🔧" },
  { href: "/ops/config", label: "Configuration", icon: "⚙" },
  { href: "/mining/dashboard", label: "Mining dashboards", icon: "⛏️", permission: "mining:manage" },
];

/** Determine which nav groups to show based on the user's roles and permissions. */
function navForUser(roles: string[], permissions: string[] = [], organisationCount = 0): NavItem[] {
  const items: NavItem[] = [];
  const hasOps = roles.some((r) =>
    ["SUPER_ADMIN", "OPERATIONS_AGENT", "FINANCE_ADMIN", "COMPLIANCE_ADMIN"].includes(r),
  );
  const isCustomer = roles.includes("CUSTOMER") || roles.includes("COMPANY_ADMIN");
  const isPartner = roles.some((r) =>
    ["MACHINE_OWNER", "OPERATOR", "LOWBED_PROVIDER"].includes(r),
  );
  const isTechnician = roles.includes("PDI_TECHNICIAN");

  const permitted = (item: NavItem) => !item.permission || permissions.includes(item.permission);

  if (organisationCount > 0) items.push(...ORG_NAV);
  if (isCustomer) items.push(...CUSTOMER_NAV);
  if (isPartner) items.push(...PARTNER_NAV);
  if (isTechnician) items.push(...TECHNICIAN_NAV);
  if (hasOps) items.push(...OPS_NAV.filter(permitted));

  // If nothing matched (e.g. a new account with no role yet), show a dashboard link.
  if (items.length === 0) items.push(...CUSTOMER_NAV);

  return items;
}

interface RoleCommandShellProps {
  children: ReactNode;
  /** Page title shown in the content header. */
  title?: string;
  /** Optional actions for the content header (e.g. a refresh button). */
  headerActions?: ReactNode;
  /**
   * The current user. When omitted (undefined), the shell fetches `api.me()`
   * itself — useful for layouts that wrap many routes. When explicitly `null`
   * (e.g. a page still loading), no fetch is triggered.
   */
  user?: CurrentUser | null;
}

export function RoleCommandShell({ children, title, headerActions, user }: RoleCommandShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [fetchedUser, setFetchedUser] = useState<CurrentUser | null>(null);
  const drawerRef = useRef<HTMLDivElement | null>(null);

  // Preserve existing auth guard: redirect to /login if no token.
  useEffect(() => {
    if (!getAccessToken()) {
      router.replace("/login");
    }
  }, [router]);

  // Self-fetch the account context when no user prop was supplied.
  useEffect(() => {
    if (user !== undefined) return;
    let cancelled = false;
    void (async () => {
      try {
        const me = await api.me();
        if (!cancelled) setFetchedUser(me);
      } catch {
        if (!cancelled) setFetchedUser(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  // Close drawer on route change.
  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  // Mobile drawer: Escape closes it and focus moves into the panel while open.
  useEffect(() => {
    if (!drawerOpen) return;
    drawerRef.current?.focus();
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setDrawerOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  const effectiveUser = user ?? fetchedUser;
  const roles = effectiveUser?.roles ?? [];
  const permissions = effectiveUser?.permissions ?? [];
  const navItems = navForUser(roles, permissions, effectiveUser?.organisations?.length ?? 0);
  const userName = effectiveUser?.fullName ?? "Account";

  function handleLogout() {
    clearTokens();
    router.replace("/login");
  }

  const sidebarNav = (
    <nav className="rcs-nav" aria-label="Main navigation">
      {navItems.map((item) => {
        const active = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`rcs-nav-item${active ? " active" : ""}`}
            aria-current={active ? "page" : undefined}
          >
            <span className="rcs-nav-icon" aria-hidden>{item.icon}</span>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );

  const sidebarFooter = (
    <div className="rcs-sidebar-footer">
      <div className="rcs-user-name">{userName}</div>
      <div>{roles.join(", ") || "No role assigned"}</div>
      {effectiveUser ? <OrganisationSwitcher /> : null}
      {isPresentationMode ? (
        <Link
          href="/dashboard"
          style={{ display: "inline-block", marginTop: 8, fontSize: "0.8rem", color: "var(--color-brand-yellow)" }}
        >
          ← Demo dashboard
        </Link>
      ) : null}
      <button
        onClick={handleLogout}
        className="ghost"
        style={{ width: "auto", marginTop: 8, padding: "6px 12px", fontSize: "0.82rem", color: "var(--color-text-muted)", borderColor: "var(--color-surface-dark-raised)" }}
      >
        Sign out
      </button>
    </div>
  );

  return (
    <div className="rcs-layout">
      {/* Desktop sidebar */}
      <div className="rcs-sidebar">
        <div className="rcs-sidebar-brand">
          <h2>Groundline</h2>
          <span>mobilisation, connected</span>
        </div>
        {sidebarNav}
        {sidebarFooter}
      </div>

      {/* Mobile top bar */}
      <div className="rcs-mobile-bar">
        <span className="rcs-mobile-brand">Groundline</span>
        <button
          type="button"
          className="rcs-menu-btn"
          onClick={() => setDrawerOpen(true)}
          aria-label="Open navigation menu"
        >
          ☰
        </button>
      </div>

      {/* Mobile drawer */}
      {drawerOpen ? (
        <div className="rcs-mobile-drawer open" onClick={() => setDrawerOpen(false)}>
          <div
            className="rcs-mobile-drawer-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            tabIndex={-1}
            ref={drawerRef}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="rcs-mobile-drawer-close"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close navigation menu"
            >
              ✕
            </button>
            <div className="rcs-sidebar-brand">
              <h2>Groundline</h2>
            </div>
            {sidebarNav}
            {sidebarFooter}
          </div>
        </div>
      ) : null}

      {/* Content area */}
      <div className="rcs-content">
        {title || headerActions ? (
          <div className="rcs-content-header">
            {title ? <h1>{title}</h1> : <span />}
            {headerActions ?? <span />}
          </div>
        ) : null}
        {children}
      </div>
    </div>
  );
}
