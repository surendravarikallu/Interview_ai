import { describe, it } from "node:test";
import assert from "node:assert/strict";
import multer from "multer";
import { httpStatusForError, resolveResumeFileName, UploadRejectedError } from "./upload-validation";

describe("resolveResumeFileName", () => {
  it("accepts resumes whatever MIME type the device reports", () => {
    for (const mime of ["application/pdf", "application/octet-stream", "application/x-download", ""]) {
      assert.equal(resolveResumeFileName("My CV.PDF", mime), "My CV.PDF");
    }
    assert.equal(resolveResumeFileName("cv.docx", "application/zip"), "cv.docx");
  });
  it("uses the MIME type when the name has no usable extension", () => {
    assert.equal(resolveResumeFileName("document", "application/pdf"), "document.pdf");
    assert.equal(resolveResumeFileName("A.Resume", "application/msword"), "A.Resume.doc");
  });
  it("rejects other files", () => {
    assert.equal(resolveResumeFileName("photo.jpg", "image/jpeg"), null);
    assert.equal(resolveResumeFileName("resume", "application/octet-stream"), null);
  });
});

describe("httpStatusForError", () => {
  it("reports upload rejections as client errors and unknown failures as 500", () => {
    assert.equal(httpStatusForError(new UploadRejectedError("bad type")), 400);
    assert.equal(httpStatusForError(new multer.MulterError("LIMIT_FILE_SIZE")), 413);
    assert.equal(httpStatusForError(new multer.MulterError("LIMIT_UNEXPECTED_FILE")), 400);
    assert.equal(httpStatusForError(new Error("db down")), 500);
  });
});
