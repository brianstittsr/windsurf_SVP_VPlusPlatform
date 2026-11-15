import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { adminDb } from "@/lib/firebase-admin";
import { lmsApiError, requireLmsAdmin } from "@/lib/lms-api-auth";
import { COLLECTIONS } from "@/lib/schema";

// Base64 inflates ~4/3; cap the stored payload under Firestore's 1 MB doc limit.
const MAX_BASE64_CHARS = 900 * 1024;
// SVG excluded — serving uploaded SVGs at our origin is a stored-XSS vector.
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

const imageSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().max(500).optional(),
  category: z
    .enum([
      "hero", "about", "team", "services", "testimonials",
      "logos", "icons", "backgrounds", "marketing", "portal",
      "course", "lesson", "other",
    ])
    .default("course"),
  mimeType: z.string().min(1),
  base64Data: z.string().min(1),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  tags: z.array(z.string()).optional(),
});

export async function GET(req: NextRequest) {
  try {
    await requireLmsAdmin(req);
    if (!adminDb) {
      return NextResponse.json({ error: "Firestore is unavailable" }, { status: 503 });
    }
    const snap = await adminDb
      .collection(COLLECTIONS.IMAGES)
      .orderBy("createdAt", "desc")
      .limit(200)
      .get();
    // Omit the base64 payload from listings — clients fetch /api/images/{id} for display.
    const data = snap.docs.map((d) => {
      const { base64Data: _base64Data, ...rest } = d.data();
      return { id: d.id, ...rest, imageUrl: `/api/images/${d.id}` };
    });
    return NextResponse.json({ data });
  } catch (error) {
    return lmsApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireLmsAdmin(req);
    if (!adminDb) {
      return NextResponse.json({ error: "Firestore is unavailable" }, { status: 503 });
    }
    const parsed = imageSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid image payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }
    const input = parsed.data;
    if (!ALLOWED_TYPES.has(input.mimeType)) {
      return NextResponse.json(
        { error: "Use a JPEG, PNG, WebP, GIF, or SVG image" },
        { status: 400 }
      );
    }
    if (input.base64Data.length > MAX_BASE64_CHARS) {
      return NextResponse.json(
        { error: "Image is too large — keep it under ~650 KB after compression" },
        { status: 400 }
      );
    }
    const decodedSize = Math.floor((input.base64Data.length * 3) / 4);
    const ref = await adminDb.collection(COLLECTIONS.IMAGES).add({
      name: input.name,
      ...(input.description ? { description: input.description } : {}),
      category: input.category,
      mimeType: input.mimeType,
      base64Data: input.base64Data,
      ...(input.width ? { width: input.width } : {}),
      ...(input.height ? { height: input.height } : {}),
      size: decodedSize,
      ...(input.tags?.length ? { tags: input.tags } : {}),
      isActive: true,
      createdAt: FieldValue.serverTimestamp(),
      createdBy: actor.uid,
    });
    return NextResponse.json(
      { data: { imageId: ref.id, imageUrl: `/api/images/${ref.id}` } },
      { status: 201 }
    );
  } catch (error) {
    return lmsApiError(error);
  }
}
