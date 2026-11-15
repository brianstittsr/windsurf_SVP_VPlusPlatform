"use client";

import { useCallback, useEffect, useState } from "react";
import {
  listCourseCategories,
  saveCourseCategory,
  deleteCourseCategory,
} from "@/lib/lms";
import type { CourseCategoryDoc } from "@/lib/schema";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { Pencil, Plus, Trash2 } from "lucide-react";

interface CategoryManagerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Admin CRUD dialog for course categories. */
export function CategoryManager({ open, onOpenChange }: CategoryManagerProps) {
  const [categories, setCategories] = useState<CourseCategoryDoc[]>([]);
  const [editing, setEditing] = useState<Partial<CourseCategoryDoc> | null>(null);
  const [deleting, setDeleting] = useState<CourseCategoryDoc | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setCategories(await listCourseCategories());
  }, []);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const save = async () => {
    if (!editing?.name?.trim()) {
      toast.error("Category name is required");
      return;
    }
    setSaving(true);
    try {
      await saveCourseCategory(
        {
          name: editing.name.trim(),
          description: editing.description || undefined,
          color: editing.color || undefined,
          sortOrder: editing.sortOrder ?? categories.length + 1,
        },
        editing.id
      );
      toast.success("Category saved");
      setEditing(null);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to save category");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Course categories</DialogTitle>
            <DialogDescription>
              Categories group courses in the catalog.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            {categories.map((cat) => (
              <div
                key={cat.id}
                className="flex items-center justify-between gap-2 rounded-md border px-3 py-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  {cat.color && (
                    <span
                      className="h-3 w-3 shrink-0 rounded-full border"
                      style={{ backgroundColor: cat.color }}
                    />
                  )}
                  <span className="text-sm truncate">{cat.name}</span>
                  <span className="text-xs text-muted-foreground">/{cat.slug}</span>
                </div>
                <div className="flex items-center">
                  <Button
                    variant="ghost"
                    size="icon"
                    title="Edit"
                    onClick={() => setEditing(cat)}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    title="Delete"
                    onClick={() => setDeleting(cat)}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </div>
              </div>
            ))}
            {categories.length === 0 && (
              <p className="rounded border p-3 text-sm text-muted-foreground">
                No categories yet.
              </p>
            )}
          </div>

          {editing ? (
            <div className="space-y-3 rounded-md border border-[#1478ac]/40 bg-[#f8f7f1] p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>Name</Label>
                  <Input
                    value={editing.name || ""}
                    onChange={(e) =>
                      setEditing((s) => ({ ...s, name: e.target.value }))
                    }
                    placeholder="Part 107"
                  />
                </div>
                <div className="space-y-1">
                  <Label>Color (hex)</Label>
                  <Input
                    value={editing.color || ""}
                    onChange={(e) =>
                      setEditing((s) => ({ ...s, color: e.target.value }))
                    }
                    placeholder="#1478ac"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label>Description</Label>
                <Input
                  value={editing.description || ""}
                  onChange={(e) =>
                    setEditing((s) => ({ ...s, description: e.target.value }))
                  }
                />
              </div>
              <div className="flex gap-2">
                <Button
                  onClick={save}
                  disabled={saving}
                  className="bg-[#1478ac] hover:bg-[#318dc1]"
                >
                  Save category
                </Button>
                <Button variant="outline" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <Button
              variant="outline"
              onClick={() =>
                setEditing({ name: "", sortOrder: categories.length + 1 })
              }
            >
              <Plus className="mr-2 h-4 w-4" /> New category
            </Button>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete "${deleting?.name}"?`}
        description="Courses keep their category label, but the category is removed from the picker."
        confirmText="Delete"
        variant="destructive"
        onConfirm={async () => {
          if (deleting) await deleteCourseCategory(deleting.id);
          setDeleting(null);
          await load();
        }}
      />
    </>
  );
}
