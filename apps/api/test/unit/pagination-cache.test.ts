import test from "node:test";
import assert from "node:assert/strict";
import { createTtlCache } from "../../src/lib/cache.js";
import {
  PAGINATION_DEFAULT_LIMIT,
  PAGINATION_MAX_LIMIT,
  cursorArgs,
  cursorPaginationSchema,
  toCursorPage,
} from "../../src/lib/pagination.js";

test("cursorPaginationSchema defaults and clamps the limit", () => {
  assert.equal(cursorPaginationSchema.parse({}).limit, PAGINATION_DEFAULT_LIMIT);
  assert.equal(cursorPaginationSchema.parse({ limit: "5" }).limit, 5);
  assert.throws(() => cursorPaginationSchema.parse({ limit: PAGINATION_MAX_LIMIT + 1 }));
  assert.throws(() => cursorPaginationSchema.parse({ limit: 0 }));
});

test("cursorArgs takes one extra row and only sets a cursor when provided", () => {
  assert.deepEqual(cursorArgs({ limit: 20 }), { take: 21 });
  assert.deepEqual(cursorArgs({ limit: 20, cursor: "abc" }), {
    take: 21,
    cursor: { id: "abc" },
    skip: 1,
  });
});

test("toCursorPage returns no nextCursor when the page is not full", () => {
  const rows = [{ id: "a" }, { id: "b" }];
  assert.deepEqual(toCursorPage(rows, 20), { items: rows, nextCursor: null });
});

test("toCursorPage trims the probe row and points nextCursor at the last kept row", () => {
  const rows = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const page = toCursorPage(rows, 2);
  assert.deepEqual(page.items, [{ id: "a" }, { id: "b" }]);
  assert.equal(page.nextCursor, "b");
});

test("ttl cache loads once and serves the memoised value", async () => {
  let calls = 0;
  const cache = createTtlCache(async (key: string) => {
    calls++;
    return `value:${key}`;
  }, 60_000);

  assert.equal(await cache.get("x"), "value:x");
  assert.equal(await cache.get("x"), "value:x");
  assert.equal(calls, 1);
  assert.equal(await cache.get("y"), "value:y");
  assert.equal(calls, 2);
});

test("ttl cache invalidate drops one key or the whole cache", async () => {
  let calls = 0;
  const cache = createTtlCache(async (key: string) => {
    calls++;
    return key;
  }, 60_000);

  await cache.get("x");
  await cache.get("y");
  cache.invalidate("x");
  await cache.get("x"); // reloads
  await cache.get("y"); // still cached
  assert.equal(calls, 3);

  cache.invalidate();
  await cache.get("x");
  await cache.get("y");
  assert.equal(calls, 5);
});

test("ttl cache evicts the oldest entry past its ceiling", async () => {
  const cache = createTtlCache(async (key: string) => key, 60_000, 2);
  await cache.get("a");
  await cache.get("b");
  await cache.get("c"); // evicts "a"
  assert.equal(cache.size, 2);
});
