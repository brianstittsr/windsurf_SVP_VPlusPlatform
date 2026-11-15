"use client";

import { useState } from "react";
import { saveCourseModule } from "@/lib/lms";
import type {
  CourseDoc,
  CourseModuleDoc,
  LessonContentType,
} from "@/lib/schema";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { ImagePicker, type PickedImage } from "@/components/lms/image-picker";
import { toast } from "sonner";
import {
  ClipboardList,
  Download,
  FileQuestion,
  FileText,
  Radio,
  Video,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

export const CONTENT_TYPE_OPTIONS: {
  value: LessonContentType;
  label: string;
  description: string;
  icon: typeof FileText;
}[] = [
  { value: "document", label: "Text / Document", description: "Rich lesson body with an optional material link", icon: FileText },
  { value: "video", label: "Video", description: "Embedded or linked video lesson", icon: Video },
  { value: "quiz", label: "Quiz", description: "Placeholder — attach questions below via assessments", icon: FileQuestion },
  { value: "assignment", label: "Assignment", description: "Instructions plus an optional brief attachment", icon: ClipboardList },
  { value: "download", label: "Downloadable", description: "PDF, worksheet, or other downloadable resource", icon: Download },
  { value: "live", label: "Live Session", description: "Scheduled live session with a meeting link", icon: Radio },
];

export function getContentTypeIcon(type: LessonContentType) {
  return CONTENT_TYPE_OPTIONS.find((o) => o.value === type)?.icon ?? FileText;
}

export function emptyLesson(courseId: string, order: number): Partial<CourseModuleDoc> {
  return {
    courseId,
    title: "",
    description: "",
    type: "document",
    order,
    contentUrl: "",
    contentHtml: "",
    isPreview: false,
  };
}

interface LessonEditorDialogProps {
  course: CourseDoc;
  /** null = closed; module.id set = edit mode */
  module: Partial<CourseModuleDoc> | null;
  onModuleChange: (module: Partial<CourseModuleDoc>) => void;
  onClose: () => void;
  onSaved: () => void;
}

/** Per-type lesson editor. Fields not relevant to the chosen type are nulled on save. */
export function LessonEditorDialog({
  course,
  module,
  onModuleChange,
  onClose,
  onSaved,
}: LessonEditorDialogProps) {
  const [saving, setSaving] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const isNew = module != null && !module.id;
  const type = module?.type || "document";

  const usesUrl = type === "video" || type === "download" || type === "live" || type === "assignment" || type === "document";
  const usesDuration = type === "video" || type === "live";
  const usesBody = type === "document" || type === "assignment" || type === "live" || type === "video";
  const urlLabel =
    type === "video" ? "Video URL"
    : type === "live" ? "Meeting link"
    : type === "download" ? "File URL"
    : type === "assignment" ? "Attachment URL (optional)"
    : "Material URL (optional)";

  const save = async () => {
    if (!module?.title?.trim()) {
      toast.error("Lesson title is required");
      return;
    }
    if ((type === "download" || type === "live") && !module.contentUrl?.trim()) {
      toast.error(`A ${urlLabel.toLowerCase()} is required for this lesson type`);
      return;
    }
    setSaving(true);
    try {
      // null (not undefined) clears fields irrelevant to the chosen type.
      const payload: Record<string, unknown> = {
        courseId: course.id,
        title: module.title.trim(),
        description: module.description || "",
        order: module.order ?? 1,
        type,
        isPreview: !!module.isPreview,
        contentUrl: usesUrl ? module.contentUrl || "" : null,
        contentHtml: usesBody ? module.contentHtml || "" : null,
        videoDurationSeconds: usesDuration
          ? module.videoDurationSeconds ?? null
          : null,
        imageId: module.imageId ?? null,
        imageUrl: module.imageUrl ?? null,
      };
      await saveCourseModule(
        payload as Partial<CourseModuleDoc> & { courseId: string; title: string },
        module.id
      );
      toast.success("Lesson saved");
      onSaved();
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to save lesson");
    } finally {
      setSaving(false);
    }
  };

  const onPickImage = (picked: PickedImage) => {
    if (module) onModuleChange({ ...module, imageId: picked.imageId, imageUrl: picked.imageUrl });
  };

  return (
    <Dialog open={!!module} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isNew ? "New lesson" : "Edit lesson"}</DialogTitle>
          <DialogDescription>
            Content for {course.code} — {course.title}
          </DialogDescription>
        </DialogHeader>
        {module && (
          <div className="space-y-4">
            {module.type === "scorm" ? (
              <p className="rounded border p-3 text-sm text-muted-foreground">
                SCORM modules come from an uploaded package — only the title and
                description are editable here.
              </p>
            ) : (
              <div className="space-y-2">
                <Label>Lesson type</Label>
                <div className="grid gap-2 sm:grid-cols-3">
                  {CONTENT_TYPE_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className={cn(
                        "flex flex-col items-start gap-1 rounded-md border p-3 text-left transition-colors",
                        type === option.value
                          ? "border-[#1478ac] ring-1 ring-[#1478ac] bg-[#1478ac]/5"
                          : "hover:border-muted-foreground/40"
                      )}
                      onClick={() => onModuleChange({ ...module, type: option.value })}
                    >
                      <span className="flex items-center gap-2 text-sm font-medium">
                        <option.icon className="h-4 w-4" /> {option.label}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {option.description}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1 sm:col-span-2">
                <Label>Title</Label>
                <Input
                  value={module.title || ""}
                  onChange={(e) => onModuleChange({ ...module, title: e.target.value })}
                />
              </div>
              <div className="flex items-end justify-between rounded border p-2 bg-white">
                <Label className="font-normal">Free preview</Label>
                <Switch
                  checked={!!module.isPreview}
                  onCheckedChange={(value) => onModuleChange({ ...module, isPreview: value })}
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label>Description</Label>
              <Input
                value={module.description || ""}
                onChange={(e) => onModuleChange({ ...module, description: e.target.value })}
              />
            </div>

            {type === "quiz" && (
              <p className="rounded border border-dashed p-3 text-sm text-muted-foreground">
                This is a quiz placeholder — create a section quiz in the
                Assessments section below and attach it to this lesson.
              </p>
            )}

            {usesUrl && (
              <div className="space-y-1">
                <Label>{urlLabel}</Label>
                <Input
                  value={module.contentUrl || ""}
                  onChange={(e) => onModuleChange({ ...module, contentUrl: e.target.value })}
                  placeholder={
                    type === "video" ? "https://…/lesson.mp4"
                    : type === "live" ? "https://zoom.us/j/…"
                    : "https://…/material.pdf"
                  }
                />
              </div>
            )}

            {usesDuration && (
              <div className="space-y-1 sm:max-w-40">
                <Label>Duration (minutes)</Label>
                <Input
                  type="number"
                  min={0}
                  value={
                    module.videoDurationSeconds != null
                      ? Math.round(module.videoDurationSeconds / 60)
                      : ""
                  }
                  onChange={(e) =>
                    onModuleChange({
                      ...module,
                      videoDurationSeconds: e.target.value
                        ? Math.round(Number(e.target.value) * 60)
                        : undefined,
                    })
                  }
                />
              </div>
            )}

            {usesBody && (
              <div className="space-y-1">
                <Label>
                  {type === "assignment" ? "Instructions (HTML)" : "Lesson body (HTML, optional)"}
                </Label>
                <Textarea
                  rows={5}
                  value={module.contentHtml || ""}
                  onChange={(e) => onModuleChange({ ...module, contentHtml: e.target.value })}
                  placeholder="<h4>Overview</h4><p>…</p>"
                />
              </div>
            )}

            <div className="space-y-1">
              <Label>Lesson image</Label>
              <div className="flex items-center gap-3">
                {module.imageUrl ? (
                  <div className="relative">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={module.imageUrl}
                      alt="Lesson"
                      className="h-16 w-28 rounded-md border object-cover"
                    />
                    <button
                      type="button"
                      title="Remove image"
                      className="absolute -right-2 -top-2 rounded-full border bg-white p-0.5 shadow"
                      onClick={() =>
                        onModuleChange({ ...module, imageId: undefined, imageUrl: undefined })
                      }
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ) : (
                  <span className="text-xs text-muted-foreground">None selected</span>
                )}
                <Button variant="outline" size="sm" onClick={() => setPickerOpen(true)}>
                  Choose image
                </Button>
              </div>
            </div>

            <div className="flex gap-2">
              <Button
                onClick={save}
                disabled={saving}
                className="bg-[#1478ac] hover:bg-[#318dc1]"
              >
                Save lesson
              </Button>
              <Button variant="outline" onClick={onClose}>
                Cancel
              </Button>
            </div>
          </div>
        )}
        <ImagePicker
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          onSelect={onPickImage}
          category="lesson"
        />
      </DialogContent>
    </Dialog>
  );
}
