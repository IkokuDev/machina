import { z } from "zod";

/**
 * Cursor pagination primitive (Workstream L). Every list endpoint shares this
 * contract so a client can page any collection the same way, and no endpoint can
 * be asked to return an unbounded result set.
 *
 * Why cursor rather than offset: the hot lists are ordered newest-first and grow
 * continuously, so an `OFFSET` would both scan discarded rows and skip/repeat
 * items as new rows arrive between pages. A cursor on the last seen id is stable.
 */

/** Hard ceiling on any single page, so a client cannot request the whole table. */
export const PAGINATION_MAX_LIMIT = 100;
export const PAGINATION_DEFAULT_LIMIT = 20;

/**
 * Shared query contract. `limit` is bounded; `cursor` is the id of the last row
 * of the previous page. The endpoint's `orderBy` must be deterministic (it must
 * include the unique `id`) so a cursor resolves to exactly one row.
 */
export const cursorPaginationSchema = z.object({
  limit: z.coerce.number().int().min(1).max(PAGINATION_MAX_LIMIT).default(PAGINATION_DEFAULT_LIMIT),
  cursor: z.string().min(1).optional(),
});

export type CursorPagination = z.infer<typeof cursorPaginationSchema>;

/** Response envelope for a cursor-paginated list. */
export interface CursorPage<T> {
  items: T[];
  /** Pass back as `?cursor=` to fetch the next page; `null` when exhausted. */
  nextCursor: string | null;
}

/**
 * Prisma `findMany` arguments that apply the cursor. Spread into the query and
 * pair with `orderBy: [{ createdAt: "desc" }, { id: "desc" }]` (or another
 * deterministic ordering that includes `id`).
 */
export function cursorArgs(query: CursorPagination) {
  return {
    take: query.limit + 1,
    ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
  };
}

/**
 * Collapse a "look-ahead" result set — fetched with `take: limit + 1` — into a
 * page plus its next cursor. The extra row signals more data exists; the last
 * kept row's id becomes the cursor.
 */
export function toCursorPage<T extends { id: string }>(rows: T[], limit: number): CursorPage<T> {
  if (rows.length <= limit) return { items: rows, nextCursor: null };
  const items = rows.slice(0, limit);
  return { items, nextCursor: items[items.length - 1]!.id };
}
