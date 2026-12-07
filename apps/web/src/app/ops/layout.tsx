"use client";

import type { ReactNode } from "react";
import { RoleCommandShell } from "@/components/RoleCommandShell";

/**
 * Operations command shell — wraps every /ops/* route in the shared
 * authenticated layout. The shell self-fetches the account context so each
 * page keeps its own data loading and its own auth guard; this layout adds
 * presentation only (sidebar navigation, mobile drawer, sign-out).
 */
export default function OpsLayout({ children }: { children: ReactNode }) {
  return <RoleCommandShell>{children}</RoleCommandShell>;
}
