"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useRequireAuth } from "@/lib/hooks/use-auth";
import {
  getCourseWithContent,
  deleteCourseModule,
  deleteQuestionBank,
  reorderCourseModules,
  publishCourse,
} from "@/lib/lms";
import type {
  CourseDoc,
  CourseModuleDoc,
  QuestionBankDoc,
} from "@/lib/schema";
import {
  LessonEditorDialog,
  emptyLesson,
  getContentTypeIcon,
} from "@/components/lms/lesson-editor-dialog";
import {
  QuestionBankDialog,
  emptyBank,
} from "@/components/lms/question-bank-dialog";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { toast } from "sonner";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Eye,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";

export default function CourseContentPage() {
  const params = useParams<{ id: string }>();
  const courseId = params.id;
  const { isLoading, isAuthenticated } = useRequireAuth(["admin"]);

  const [course, setCourse] = useState<CourseDoc | null>(null);
  const [modules, setModules] = useState<CourseModuleDoc[]>([]);
  const [banks, setBanks] = useState<QuestionBankDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [lessonEditing, setLessonEditing] = useState<Partial<CourseModuleDoc> | null>(null);
  const [bankEditing, setBankEditing] = useState<QuestionBankDoc | null>(null);
  const [deletingLesson, setDeletingLesson] = useState<CourseModuleDoc | null>(null);
  const [deletingBank, setDeletingBank] = useState<QuestionBankDoc | null>(null);

  const load = useCallback(async () => {
    const data = await getCourseWithContent(courseId);
    setCourse(data.course);
    setModules(data.modules);
    setBanks(data.banks);
    setLoading(false);
  }, [courseId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async data fetch on mount; setState runs after await
    if (isAuthenticated) void load();
  }, [isAuthenticated, load]);

  const moveModule = async (moduleId: string, direction: -1 | 1) => {
    const index = modules.findIndex((m) => m.id === moduleId);
    const swapIndex = index + direction;
    if (index < 0 || swapIndex < 0 || swapIndex >= modules.length) return;
    // Optimistic local swap, then persist order = index for the whole list.
    const next = [...modules];
    [next[index], next[swapIndex]] = [next[swapIndex], next[index]];
    setModules(next.map((m, i) => ({ ...m, order: i + 1 })));
    try {
      await reorderCourseModules(next.map((m) => m.id));
    } catch (error) {
      toast.error("Reorder failed — reloading");
      console.error(error);
      await load();
    }
  };

  const togglePublish = async () => {
    if (!course) return;
    try {
      await publishCourse(course.id, !course.published);
      setCourse({ ...course, published: !course.published });
      toast.success(course.published ? "Course unpublished" : "Course published");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to update course");
    }
  };

  if (isLoading || !isAuthenticated || loading) {
    return <Skeleton className="h-96 w-full" />;
  }

  if (!course) {
    return (
      <div className="space-y-4">
        <p className="text-muted-foreground">Course not found.</p>
        <Button variant="outline" asChild>
          <Link href="/portal/admin/courses">Back to courses</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" asChild title="Back to courses">
            <Link href="/portal/admin/courses">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div>
            <h1 className="text-2xl font-bold font-display">
              {course.code} — {course.title}
            </h1>
            <p className="text-sm text-muted-foreground">
              Course content builder
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={course.published ? "default" : "outline"}>
            {course.published ? "Published" : "Draft"}
          </Badge>
          <Button variant="outline" onClick={togglePublish}>
            {course.published ? "Unpublish" : "Publish"}
          </Button>
          <Button
            onClick={() => setLessonEditing(emptyLesson(course.id, modules.length + 1))}
            className="bg-[#1478ac] hover:bg-[#318dc1]"
          >
            <Plus className="mr-2 h-4 w-4" /> Add lesson
          </Button>
        </div>
      </div>

      {/* ---------- Lessons ---------- */}
      <Card>
        <CardContent className="p-4 space-y-2">
          <p className="font-semibold text-sm">Lessons</p>
          {modules.length === 0 && (
            <p className="rounded border p-3 text-sm text-muted-foreground">
              No lessons yet. Add the first lesson or import a SCORM package.
            </p>
          )}
          {modules.map((module, index) => {
            const TypeIcon = getContentTypeIcon(module.type);
            return (
              <div
                key={module.id}
                className="flex items-center justify-between gap-2 rounded-md border px-3 py-2"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="w-6 text-xs text-muted-foreground">
                    {index + 1}.
                  </span>
                  <Badge variant="secondary" className="gap-1">
                    <TypeIcon className="h-3 w-3" />
                    {module.type}
                  </Badge>
                  <span className="truncate text-sm">{module.title}</span>
                  {module.isPreview && (
                    <Badge variant="outline" className="gap-1 text-xs">
                      <Eye className="h-3 w-3" /> preview
                    </Badge>
                  )}
                  {banks.some((b) => b.moduleId === module.id) && (
                    <Badge variant="outline" className="text-xs">
                      quiz attached
                    </Badge>
                  )}
                </div>
                <div className="flex items-center">
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={index === 0}
                    onClick={() => void moveModule(module.id, -1)}
                    title="Move up"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={index === modules.length - 1}
                    onClick={() => void moveModule(module.id, 1)}
                    title="Move down"
                  >
                    <ArrowDown className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setLessonEditing(module)}
                    title="Edit"
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    title="Delete"
                    onClick={() => setDeletingLesson(module)}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      {/* ---------- Assessments ---------- */}
      <Card>
        <CardContent className="p-4 space-y-2">
          <div className="flex items-center justify-between">
            <p className="font-semibold text-sm">Quizzes &amp; exams</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setBankEditing(emptyBank(course.id))}
            >
              <Plus className="mr-1 h-4 w-4" /> New assessment
            </Button>
          </div>
          {banks.length === 0 && (
            <p className="rounded border p-3 text-sm text-muted-foreground">
              No assessments yet. Section quizzes attach to a lesson; exams
              unlock after all lessons are complete.
            </p>
          )}
          {banks.map((bank) => (
            <div
              key={bank.id}
              className="flex items-center justify-between gap-2 rounded-md border px-3 py-2"
            >
              <div className="flex min-w-0 items-center gap-2">
                <Badge
                  variant={bank.type === "exam" ? "default" : "outline"}
                  className={bank.type === "exam" ? "bg-[#1478ac]" : ""}
                >
                  {bank.type}
                </Badge>
                <span className="truncate text-sm">{bank.title}</span>
                <span className="text-xs text-muted-foreground">
                  {bank.questions.length} question
                  {bank.questions.length === 1 ? "" : "s"}
                  {bank.moduleId
                    ? ` · lesson ${modules.find((m) => m.id === bank.moduleId)?.order || "?"}`
                    : " · course-level"}
                </span>
              </div>
              <div className="flex items-center">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setBankEditing(bank)}
                  title="Edit"
                >
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  title="Delete"
                  onClick={() => setDeletingBank(bank)}
                >
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <LessonEditorDialog
        course={course}
        module={lessonEditing}
        onModuleChange={setLessonEditing}
        onClose={() => setLessonEditing(null)}
        onSaved={load}
      />

      <QuestionBankDialog
        course={course}
        modules={modules}
        bank={bankEditing}
        onBankChange={setBankEditing}
        onClose={() => setBankEditing(null)}
        onSaved={load}
      />

      <ConfirmDialog
        open={!!deletingLesson}
        onOpenChange={(open) => !open && setDeletingLesson(null)}
        title={`Delete "${deletingLesson?.title}"?`}
        description="Assessments attached to this lesson keep their questions but lose the lesson link."
        confirmText="Delete"
        variant="destructive"
        onConfirm={async () => {
          if (deletingLesson) await deleteCourseModule(deletingLesson.id);
          setDeletingLesson(null);
          await load();
        }}
      />

      <ConfirmDialog
        open={!!deletingBank}
        onOpenChange={(open) => !open && setDeletingBank(null)}
        title={`Delete "${deletingBank?.title}"?`}
        description="All questions in this assessment are permanently removed."
        confirmText="Delete"
        variant="destructive"
        onConfirm={async () => {
          if (deletingBank) await deleteQuestionBank(deletingBank.id);
          setDeletingBank(null);
          await load();
        }}
      />
    </div>
  );
}
