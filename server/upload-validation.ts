import path from "path";

const RESUME_EXTENSIONS = new Set([".pdf", ".docx", ".doc"]);
const RESUME_MIME_TO_EXT: Record<string, string> = {
  "application/pdf": ".pdf",
  "application/x-pdf": ".pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
  "application/msword": ".doc",
};

/** Upload rejected because of what the user sent, so it must surface as a 4xx rather than a 500. */
export class UploadRejectedError extends Error {
  readonly status = 400;
  constructor(message: string) {
    super(message);
    this.name = "UploadRejectedError";
  }
}

/**
 * Returns the filename to use for a resume upload, or null if it is not a PDF/Word document.
 * The multipart MIME type comes from the client's OS file associations (often application/octet-stream
 * for valid files), so it is only used when the name has no usable extension. The route still
 * verifies the magic bytes before parsing.
 */
export function resolveResumeFileName(originalname: string, mimetype: string): string | null {
  if (RESUME_EXTENSIONS.has(path.extname(originalname).toLowerCase())) return originalname;
  const extFromMime = RESUME_MIME_TO_EXT[(mimetype || "").toLowerCase()];
  return extFromMime ? `${originalname}${extFromMime}` : null;
}

/** HTTP status for an error reaching the global handler; multer's own errors carry none. */
export function httpStatusForError(err: any): number {
  const explicit = err?.status || err?.statusCode;
  if (explicit) return explicit;
  if (err?.name === "MulterError") return err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
  return 500;
}
