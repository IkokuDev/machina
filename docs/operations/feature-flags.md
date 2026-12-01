# Feature flags & staged rollouts

Workstream I. A feature flag lets a material change be rolled out progressively
and stopped instantly **without a deploy**. The flag's row in the database — not
a compiled constant — is the source of truth; code asks a question
(`app.flags.isEnabled("some.key", context)`) and the platform answers it.

## Design principles

- **Off by default, fails closed.** An unknown flag key evaluates to `false` and
  logs a warning. A flag with no database row falls back to its *code-declared
  default* from the registry — so an un-seeded or freshly-migrated database
  behaves exactly as the code expects (default-on behaviour is never silently
  flipped off).
- **Deterministic.** The same flag + caller always yields the same answer, on
  every replica, without sticky sessions or shared state. Percentage rollout
  buckets on a SHA-256 of `key + subject`.
- **Explainable and auditable.** Every mutation writes an append-only
  `AuditEvent` (`flag.created` / `flag.updated` / `flag.override_set` /
  `flag.override_removed`) and emits a `feature_flag_changed` analytics event.
- **Emergency stop first.** The kill switch is evaluated before anything else: it
  forces a flag off for everyone, ignoring every override and the rollout.

## Scopes

A flag decision is layered, most specific last:

| Layer | Where it lives | Meaning |
| --- | --- | --- |
| Environment | `feature_flag.environments` (array of `APP_ENV`) | Empty = applies to all profiles; otherwise only listed profiles. |
| Override | `feature_flag_override` rows | An explicit per-scope on/off. Most specific wins: `USER` > `ORGANISATION` > `CITY` > `CORRIDOR`. |
| Master switch | `feature_flag.enabled` | The flag's own on/off when no override matches. |
| Percentage | `feature_flag.rolloutPct` (0–100) | Deterministic cohort split applied after the master switch. |
| Kill switch | `feature_flag.killSwitch` | Forces off for everyone. |

So "percentage" and "environment" scoping are properties of the flag row, while
"org / city / corridor / user" scoping is expressed as override rows.

### Evaluation order

1. `killSwitch` → **off**.
2. `environments` non-empty and not containing the current `APP_ENV` → **off**.
3. A matching override (most specific scope first) → its value.
4. `enabled === false` → **off**.
5. `rolloutPct <= 0` → **off**; `>= 100` → **on**; otherwise
   `bucket(key, subject) < rolloutPct`.

## Declaring a flag in code

Add it to the registry so the default is explicit and documented:

```ts
// apps/api/src/lib/flags/registry.ts
{
  key: "payments.new_flow",
  description: "Route new payment intents through the v2 flow.",
  defaultEnabled: false,
}
```

Then read it at the point of change:

```ts
if (await app.flags.isEnabled("payments.new_flow", { userId: auth.userId, organisationIds: auth.organisationIds })) {
  // new behaviour
}
```

Pass as much context as you have (`userId`, `organisationId(s)`, `cityId`,
`corridorId`) so overrides and percentage bucketing can target the caller.

## Admin API

All routes are platform-staff only and gated by `flag:read` / `flag:manage`.

| Method & path | Purpose |
| --- | --- |
| `GET /v1/admin/flags?key=` | List every flag with its overrides, plus `declared` / `defaultEnabled`. |
| `POST /v1/admin/flags` | Create a flag. Key must be `^[a-z0-9]+([._][a-z0-9]+)*$`; duplicate keys conflict. |
| `PATCH /v1/admin/flags/:key` | Set `enabled`, `killSwitch`, `rolloutPct`, `environments`, `description` (+ optional `reason`). |
| `PUT /v1/admin/flags/:key/overrides` | Upsert a per-scope override. |
| `DELETE /v1/admin/flags/:key/overrides/:id` | Remove an override. |

Operations console: **`/ops/flags`** (linked from `/ops`) — toggle, kill switch,
rollout percentage and override management.

## Shipping a change behind a flag

1. Declare the flag in the registry with `defaultEnabled` set to the safe value.
2. Merge and deploy the code that reads it (with the flag off).
3. Turn the flag **on** for a pilot org/city via an override, or set a small
   `rolloutPct`, and watch the observability board.
4. Widen the percentage / add overrides as confidence grows.
5. Once the change is permanent, remove the flag read from the code and delete
   the row.

If something breaks, flip the **kill switch** — the change stops for everyone on
the next request (the flag cache TTL is 10 seconds) with no deploy.

## Data model

- `feature_flag` — `key` (unique), `description`, `enabled`, `killSwitch`,
  `rolloutPct`, `environments`, `createdById` / `updatedById`, timestamps.
- `feature_flag_override` — `flagKey` → `feature_flag.key`, `scopeType`
  (`FlagScopeType`), `scopeId`, `enabled`, `note`; unique on
  `(flagKey, scopeType, scopeId)`.

## Configuration

No environment variables. Flags are database rows; the in-process cache TTL
(`apps/api/src/plugins/flags.ts`) is the only tunable and is intentionally short
so a toggle takes effect quickly. The seed creates the registry flags
(`update: {}`), so re-seeding never resets an operator's toggle.

## Verify

```bash
pnpm generate
pnpm db:migrate        # applies 20261201170000_add_feature_flags
pnpm db:seed           # creates geo.live_provider
pnpm --filter @abuja/api test:unit   # flags.test.ts
pnpm --filter @abuja/api test:e2e    # feature-flags.test.ts
pnpm build
```

## Rollback

Additive. Drop `feature_flag_override`, then `feature_flag`, then the
`FlagScopeType` enum. Reads degrade to the registry defaults, so the code keeps
working with no rows.

## Known gaps

- No end-user flag banner; the surface is operator-only.
- Percentage bucket subject is the caller's most specific id, so an entirely
  anonymous path is bucketed as a single `anonymous` cohort (effectively all-on
  or all-off).

## Requires operator validation

- Which behaviours to gate, and the rollout percentages, are operational
  decisions — not code decisions.
- `geo.live_provider` should only be enabled once a paid maps provider is
  contracted and field-validated (see [geospatial.md](geospatial.md)).
