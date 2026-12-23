import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanupTranscript, maxSpeechMs, splitForSpeech } from "../../client/src/lib/speech-text";

test("cleans misheard terms, including ones with regex characters", () => {
  assert.equal(cleanupTranscript("I use c++ and C Sharp with my sequel"), "I use C++ and C# with MySQL");
  assert.equal(cleanupTranscript("react js, node jess and post grass"), "React.js, Node.js and PostgreSQL");
  assert.equal(cleanupTranscript("rest api returns json"), "REST API returns JSON");
});

test("leaves ordinary words alone and joins roll numbers", () => {
  assert.equal(cleanupTranscript("a consequel dockerized apiary"), "a consequel dockerized apiary");
  assert.equal(cleanupTranscript("my roll number is 23 JK 1A 05 H4"), "my roll number is 23JK1A05H4");
});

test("splits speech without losing words", () => {
  const text = "Thank you for that. " + "Could you explain how you measured the slow database and what you changed? ".repeat(6);
  const parts = splitForSpeech(text);
  assert.ok(parts.length > 1 && parts.every((p) => p.length <= 160));
  assert.equal(parts.join(" "), text.replace(/\s+/g, " ").trim());
  assert.deepEqual(splitForSpeech("   "), []);
});

test("allows enough time for a normal question", () => {
  // Measured: 218 characters take 14.6s with the server voice
  assert.ok(maxSpeechMs("x".repeat(218)) > 25_000);
});
