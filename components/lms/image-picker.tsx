"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { listImages, uploadImageDoc } from "@/lib/lms";
import { compressImage } from "@/lib/image-utils";
import type { ImageDoc } from "@/lib/schema";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { ImagePlus, Upload } from "lucide-react";
import { cn } from "@/lib/utils";

export interface PickedImage {
  imageId: string;
  imageUrl: string;
}

interface ImagePickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (image: PickedImage) => void;
  category?: ImageDoc["category"];
}

/** Library browser + uploader for Firestore-hosted images. */
export function ImagePicker({
  open,
  onOpenChange,
  onSelect,
  category = "course",
}: ImagePickerProps) {
  const [images, setImages] = useState<ImageDoc[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const data = await listImages();
    // Strip the heavy base64 payload — only metadata is listed anyway.
    setImages(data.filter((img) => img.isActive !== false));
    setLoading(false);
  }, []);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const handleUpload = async (file: File) => {
    setUploading(true);
    try {
      const compressed = await compressImage(file);
      if (compressed.size > 650 * 1024) {
        toast.error("That image is still too large after compression — try a smaller one");
        return;
      }
      const result = await uploadImageDoc({
        name: file.name,
        mimeType: compressed.mimeType,
        base64Data: compressed.base64Data,
        category,
        width: compressed.width || undefined,
        height: compressed.height || undefined,
      });
      if (!result) throw new Error("Upload failed");
      toast.success("Image uploaded");
      onSelect(result);
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Image upload failed");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Select image</DialogTitle>
          <DialogDescription>
            Pick from the image library or upload a new one (stored in Firestore).
          </DialogDescription>
        </DialogHeader>
        <div className="flex justify-end">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleUpload(file);
            }}
          />
          <Button
            variant="outline"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="mr-2 h-4 w-4" />
            {uploading ? "Uploading…" : "Upload new"}
          </Button>
        </div>
        {loading ? (
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton key={i} className="aspect-video w-full rounded-md" />
            ))}
          </div>
        ) : images.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-md border border-dashed py-10 text-sm text-muted-foreground">
            <ImagePlus className="h-8 w-8" />
            No images yet — upload the first one.
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
            {images.map((img) => (
              <button
                key={img.id}
                type="button"
                title={img.name}
                className={cn(
                  "group relative aspect-video overflow-hidden rounded-md border",
                  "hover:ring-2 hover:ring-[#1478ac] focus-visible:ring-2"
                )}
                onClick={() => {
                  onSelect({ imageId: img.id, imageUrl: `/api/images/${img.id}` });
                  onOpenChange(false);
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/images/${img.id}`}
                  alt={img.name}
                  className="h-full w-full object-cover"
                />
                <span className="absolute inset-x-0 bottom-0 truncate bg-black/60 px-1.5 py-0.5 text-[10px] text-white">
                  {img.name}
                </span>
              </button>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
