/**
 * Code-declared defaults for every flag the application reads (Workstream I).
 *
 * A flag's row in the database overrides these; the registry is the fallback so
 * an un-seeded or freshly-migrated database behaves exactly as the code expects
 * — a missing row never silently flips a default-on behaviour off. Declaring a
 * flag here (and seeding it) is how a material change is gated and rolled out.
 */
export interface FlagDeclaration {
  /** Stable, greppable key. Never reused. */
  key: string;
  description: string;
  /** Value used when no FeatureFlag row exists yet. */
  defaultEnabled: boolean;
}

export const FLAG_REGISTRY: FlagDeclaration[] = [
  {
    key: "geo.live_provider",
    description:
      "Use the live geocoding/routing provider (Google/Mapbox) instead of the offline gazetteer + haversine estimate. Off by default so the pilot runs entirely on the offline estimate until a paid provider is field-validated.",
    defaultEnabled: false,
  },
  {
    key: "org.workspaces",
    description:
      "Customer-organisation workspaces and multi-user accounts (create an organisation, invite members). Enforced server-side. Disable to freeze new organisation creation and invitations while retaining read access to historical organisation-owned records.",
    defaultEnabled: true,
  },
];

export function flagDeclaration(key: string): FlagDeclaration | undefined {
  return FLAG_REGISTRY.find((f) => f.key === key);
}
