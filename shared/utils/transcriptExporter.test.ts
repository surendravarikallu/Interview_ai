import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { exportTranscript } from "./transcriptExporter";

describe("exportTranscript", () => {
  const segments = [
    { speaker: "Interviewer", timestamp: "00:01", text: "Welcome to the interview." },
    { speaker: "Candidate", timestamp: "00:05", text: "Thank you." },
  ];

  it("exports markdown", () => {
    assert.match(exportTranscript(segments, { format: "markdown" }), /\*\*\[00:01\] Interviewer:\*\* Welcome to the interview\./);
  });

  it("exports HTML", () => {
    assert.ok(exportTranscript(segments, { format: "html" }).includes('<div class="transcript">'));
  });
});
