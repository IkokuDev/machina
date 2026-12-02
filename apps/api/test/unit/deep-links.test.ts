import test from "node:test";
import assert from "node:assert/strict";
import { pdiDeepLink } from "../../src/lib/deep-links.js";

/**
 * The pdi.scheduled notification used to point at a dead `/pdi/<id>` link
 * (pilot hardening, Part 2 #3). These tests pin the contract of the generated
 * link: it is built from the configured public web origin, carries only the
 * route identifier, and never leaks a development-only hostname.
 */

test("builds the technician link from the configured public web origin", () => {
  const link = pdiDeepLink("https://app.abuja.example", "pdi_123");
  assert.equal(link, "https://app.abuja.example/pdi/pdi_123");
});

test("uses the production origin, never a development hostname", () => {
  const link = pdiDeepLink("https://app.abuja.example", "pdi_123");
  assert.ok(!link.includes("localhost"), "link must not contain localhost");
  assert.ok(link.startsWith("https://"), "link must be https in a deployed config");
});

test("trims trailing slashes from the origin", () => {
  assert.equal(pdiDeepLink("https://app.abuja.example/", "abc"), "https://app.abuja.example/pdi/abc");
  assert.equal(pdiDeepLink("https://app.abuja.example///", "abc"), "https://app.abuja.example/pdi/abc");
});

test("URL-encodes the identifier so it cannot break out of the path", () => {
  const link = pdiDeepLink("https://app.abuja.example", "id/../admin");
  assert.equal(link, "https://app.abuja.example/pdi/id%2F..%2Fadmin");
  assert.ok(!link.includes("/admin"), "an encoded id must not create a new path segment");
});

test("carries only the route identifier — no tokens or booking data", () => {
  const link = pdiDeepLink("https://app.abuja.example", "pdi_123");
  assert.ok(!link.includes("?"), "link must not carry a query string");
  assert.ok(link.endsWith("/pdi/pdi_123"));
});
