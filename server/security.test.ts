import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  assertPublicIpAddress,
  clampInt,
  createLocalRateLimiter,
  isPlaceholderSecret,
  isTrustedOriginUrl,
  publicErrorMessage,
} from "./security";
import { buildQuestionSet, getCompanyQuestions } from "./company-questions";
import { getInterviewPattern } from "./interview-patterns";

describe("isPlaceholderSecret", () => {
  it("flags every placeholder that has shipped in this repo", () => {
    assert.ok(isPlaceholderSecret("your-super-secret-jwt-key-change-this-in-production-2024"));
    assert.ok(isPlaceholderSecret("your-secret-key-change-in-production"));
    assert.ok(isPlaceholderSecret(""));
  });
  it("accepts random secrets", () => {
    assert.equal(isPlaceholderSecret("q3Vt0bJ9mZ2xLrW8sKfYd1NcHgPuEa7Ti5oRkBvXlMw="), false);
  });
});

describe("isTrustedOriginUrl", () => {
  it("accepts first-party hosts and rejects lookalikes", () => {
    assert.ok(isTrustedOriginUrl("https://skillnoxai.kitaghire.in"));
    for (const bad of ["https://evil.example", "https://kitaghire.in.evil.example", "https://other.kitaghire.in", "null", undefined]) {
      assert.equal(isTrustedOriginUrl(bad), false, String(bad));
    }
  });
});

describe("assertPublicIpAddress", () => {
  it("blocks internal, reserved and translated ranges", () => {
    for (const ip of [
      "127.0.0.1", "10.1.2.3", "172.31.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "198.18.0.1",
      "224.0.0.1", "255.255.255.255", "0.0.0.0", "::1", "[::1]", "::ffff:127.0.0.1", "::ffff:7f00:1",
      "64:ff9b::7f00:1", "2002:7f00:1::", "fe80::1", "febf::1", "fd00::1",
    ]) {
      assert.throws(() => assertPublicIpAddress(ip), /Private/, ip);
    }
  });
  it("allows public addresses and hostnames", () => {
    for (const ok of ["8.8.8.8", "172.32.0.1", "2606:4700:4700::1111", "boards.greenhouse.io"]) {
      assert.doesNotThrow(() => assertPublicIpAddress(ok), ok);
    }
  });
});

describe("clampInt", () => {
  it("never yields NaN or out-of-range values", () => {
    assert.equal(clampInt("abc", 50, 1, 500), 50);
    assert.equal(clampInt(undefined, 50, 1, 500), 50);
    assert.equal(clampInt("-5", 50, 1, 500), 1);
    assert.equal(clampInt("99999", 50, 1, 500), 500);
  });
});

describe("createLocalRateLimiter", () => {
  it("blocks past the limit, isolates keys and resets after the window", () => {
    const check = createLocalRateLimiter();
    for (let i = 0; i < 3; i++) assert.ok(check("a", 3, 60, 1000).allowed);
    const blocked = check("a", 3, 60, 1000);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.retryAfterSeconds, 60);
    assert.ok(check("b", 3, 60, 1000).allowed);
    assert.ok(check("a", 3, 60, 61_000).allowed);
  });
});

describe("publicErrorMessage", () => {
  it("keeps deliberate messages and hides internals", () => {
    assert.equal(publicErrorMessage(new Error("Resume is missing."), "x"), "Resume is missing.");
    assert.equal(publicErrorMessage(new Error('Failed query: select "password_hash"'), "x"), "x");
    assert.equal(publicErrorMessage(Object.assign(new Error("dup key"), { code: "23505" }), "x"), "x");
    assert.equal(publicErrorMessage(new TypeError("a.b is not a function"), "x"), "x");
  });
});

describe("company lookups with hostile names", () => {
  it("does not resolve inherited object properties", () => {
    for (const name of ["constructor", "__proto__", "toString"]) {
      assert.equal(getInterviewPattern(name), undefined);
      assert.deepEqual(getCompanyQuestions(name), []);
      assert.ok(Array.isArray(buildQuestionSet(name, "technical", 3, "medium", 0)));
    }
  });
});
