import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { sanitizeInput } from "./inputSanitizer";

describe("sanitizeInput", () => {
  it("strips basic HTML tags", () => {
    assert.equal(sanitizeInput('<script>alert("xss")</script>Hello!'), 'alert("xss")Hello!');
  });

  it("enforces the maximum length", () => {
    assert.equal(sanitizeInput("abcdef", { maxLength: 3 }), "abc");
  });
});
