import path from "path";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";

export const supportedMimeTypes = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/csv",
  "text/plain"
] as const;

const supportedExtensions = [".pdf", ".docx", ".xlsx", ".csv", ".txt"];
const mimeTypeToExtension: Record<(typeof supportedMimeTypes)[number], string> = {
  "application/pdf": ".pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
  "text/csv": ".csv",
  "text/plain": ".txt"
};

export function validateUploadPolicy(filename: string, mimeType: string, sizeBytes: number) {
  if (sizeBytes > env.MAX_UPLOAD_SIZE_BYTES) {
    throw new AppError(`Upload exceeds maximum allowed size of ${env.MAX_UPLOAD_SIZE_BYTES} bytes.`, 400);
  }

  const extension = path.extname(filename).toLowerCase();
  const mimeAllowed = supportedMimeTypes.includes(mimeType as (typeof supportedMimeTypes)[number]);
  const extensionAllowed = supportedExtensions.includes(extension);

  if (!mimeAllowed && !extensionAllowed) {
    throw new AppError("Unsupported file type.", 400, {
      filename,
      mimeType
    });
  }
}

export function resolveSafeUploadExtension(filename: string, mimeType: string) {
  const normalizedFilename = filename.normalize("NFKC").replaceAll("\\", "/");
  const basename = normalizedFilename.split("/").pop() ?? normalizedFilename;
  const extension = path.extname(basename).toLowerCase();

  if (supportedExtensions.includes(extension)) {
    return extension;
  }

  const fallbackExtension = mimeTypeToExtension[mimeType as (typeof supportedMimeTypes)[number]];
  if (fallbackExtension) {
    return fallbackExtension;
  }

  throw new AppError("Unsupported file type.", 400, {
    filename,
    mimeType
  });
}
