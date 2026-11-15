import { NextRequest, NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import nodePath from "node:path";
import { adminStorage } from "@/lib/firebase-admin";
import {
  verifyScormSession,
  SCORM_SESSION_COOKIE,
} from "@/lib/scorm-session";

/** Filesystem fallback used when Firebase Storage is not configured. */
const LOCAL_SCORM_DIR = nodePath.join(process.cwd(), "scorm-content");

/**
 * GET /api/scorm/content/[...path]
 * Streams an extracted SCORM file at the same origin so SCORM content in an
 * iframe can locate the runtime API on its parent. Files are read from
 * Firebase Storage when configured, otherwise from scorm-content/ on disk.
 * Requires a valid scorm_session cookie (minted by /api/scorm/token) whose
 * package id matches the requested path.
 * Path format: scorm/{packageId}/{file...}
 */
export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ path: string[] }> }
) {
  try {
    const { path } = await ctx.params;
    const filePath = path.join("/");

    // Restrict to the scorm/ prefix
    if (!filePath.startsWith("scorm/") || filePath.includes("..")) {
      return NextResponse.json({ error: "Invalid path" }, { status: 400 });
    }

    // Session cookie must authorize this package id
    const session = verifyScormSession(
      req.cookies.get(SCORM_SESSION_COOKIE)?.value
    );
    if (!session || path[1] !== session.pkgId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    let buffer: Buffer | null = null;
    let contentType: string | null = null;
    if (adminStorage) {
      try {
        const file = adminStorage.bucket().file(filePath);
        const [exists] = await file.exists();
        if (exists) {
          [buffer] = await file.download();
          const [metadata] = await file.getMetadata();
          contentType = (metadata.contentType as string) || null;
        }
      } catch {
        // Bucket missing/unreachable — fall through to the filesystem store.
      }
    }
    if (!buffer) {
      // Without Firebase Storage the package lives under scorm-content/, where
      // storagePath (scorm/{pkgId}/...) maps directly onto the directory tree.
      const localPath = nodePath.join(LOCAL_SCORM_DIR, filePath);
      try {
        buffer = await readFile(localPath);
      } catch {
        return NextResponse.json({ error: "Not found" }, { status: 404 });
      }
    }

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": contentType || guessContentType(filePath),
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch (error) {
    console.error("[scorm/content] error:", error);
    return NextResponse.json({ error: "Failed to load file" }, { status: 500 });
  }
}

function guessContentType(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase() || "";
  const types: Record<string, string> = {
    html: "text/html",
    htm: "text/html",
    js: "text/javascript",
    css: "text/css",
    xml: "application/xml",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    svg: "image/svg+xml",
    mp4: "video/mp4",
    mp3: "audio/mpeg",
    pdf: "application/pdf",
    woff: "font/woff",
    woff2: "font/woff2",
    ttf: "font/ttf",
  };
  return types[ext] || "application/octet-stream";
}
