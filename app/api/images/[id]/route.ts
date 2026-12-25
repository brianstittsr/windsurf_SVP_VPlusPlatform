import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { COLLECTIONS } from "@/lib/schema";

// Public, cacheable image bytes — catalog thumbnails and lesson imagery are
// non-sensitive marketing assets, so no session check is applied here.
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!adminDb) {
    return NextResponse.json({ error: "Firestore is unavailable" }, { status: 503 });
  }
  const { id } = await params;
  const snap = await adminDb.collection(COLLECTIONS.IMAGES).doc(id).get();
  if (!snap.exists) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const data = snap.data() as { mimeType?: string; base64Data?: string; isActive?: boolean };
  if (data.isActive === false || !data.base64Data || !data.mimeType ||
      !["image/jpeg", "image/png", "image/webp", "image/gif"].includes(data.mimeType)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return new NextResponse(Buffer.from(data.base64Data, "base64"), {
    headers: {
      "Content-Type": data.mimeType,
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
