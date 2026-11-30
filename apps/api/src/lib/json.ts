/**
 * Recursively converts values JSON.stringify cannot handle — chiefly BigInt
 * money amounts — into safe representations. Prisma returns money as BigInt,
 * so any payload carrying money must pass through here before serialization.
 */
export function jsonSafe<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value, (_key, v) => (typeof v === "bigint" ? v.toString() : v)),
  ) as T;
}
