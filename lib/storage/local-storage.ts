import { mkdir, readFile, writeFile } from "fs/promises";
import { randomUUID } from "crypto";
import path from "path";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";

function resolvePath(...segments: string[]) {
  return path.resolve(process.cwd(), env.LOCAL_STORAGE_ROOT, ...segments);
}

function resolveStorageRoot() {
  return resolvePath();
}

function sanitizePathSegment(segment: string) {
  const sanitized = segment.normalize("NFKC").replace(/[^a-zA-Z0-9_-]/g, "_").replace(/^_+|_+$/g, "");
  if (!sanitized) {
    throw new AppError("Invalid storage path segment.", 400, {
      segment
    });
  }

  return sanitized;
}

function assertPathWithinDirectory(parentDirectory: string, childPath: string) {
  const relative = path.relative(parentDirectory, childPath);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new AppError("Resolved storage path escapes the workspace directory.", 400);
  }
}

export function createWorkspaceStorageTarget(workspaceId: string, extension: string) {
  const safeWorkspaceId = sanitizePathSegment(workspaceId);
  const safeExtension = extension.startsWith(".") ? extension.toLowerCase() : `.${extension.toLowerCase()}`;
  const storageFilename = `${randomUUID()}${safeExtension}`;
  const relativeDir = path.join("workspaces", safeWorkspaceId);
  const absoluteDir = resolvePath(relativeDir);
  const absolutePath = path.resolve(absoluteDir, storageFilename);
  assertPathWithinDirectory(absoluteDir, absolutePath);

  return {
    absolutePath,
    relativePath: path.join(relativeDir, storageFilename).replaceAll("\\", "/")
  };
}

export async function writeWorkspaceFile(
  workspaceId: string,
  extension: string,
  buffer: Buffer
) {
  const target = createWorkspaceStorageTarget(workspaceId, extension);
  await mkdir(path.dirname(target.absolutePath), { recursive: true });
  await writeFile(target.absolutePath, buffer);
  return target;
}

export async function readWorkspaceFile(relativePath: string) {
  const absoluteRoot = resolveStorageRoot();
  const absolutePath = path.resolve(absoluteRoot, relativePath);
  assertPathWithinDirectory(absoluteRoot, absolutePath);
  return readFile(absolutePath);
}
