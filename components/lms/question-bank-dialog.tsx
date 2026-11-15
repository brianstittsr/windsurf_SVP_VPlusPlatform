"use client";

import { useState } from "react";
import { saveQuestionBank } from "@/lib/lms";
import type {
  CourseDoc,
  CourseModuleDoc,
  QuestionBankDoc,
  QuizQuestion,
} from "@/lib/schema";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";

function newQuestion(): QuizQuestion {
  return {
    id: `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    question: "",
    options: ["", "", "", ""],
    correctIndex: 0,
    explanation: "",
  };
}

export function emptyBank(courseId: string): QuestionBankDoc {
  return {
    id: "",
    courseId,
    title: "",
    type: "quiz",
    moduleId: "",
    randomize: true,
    questions: [newQuestion()],
    createdAt: null as unknown as QuestionBankDoc["createdAt"],
  };
}

interface QuestionBankDialogProps {
  course: CourseDoc;
  modules: CourseModuleDoc[];
  /** null = closed; bank.id === "" means create mode */
  bank: QuestionBankDoc | null;
  onBankChange: (bank: QuestionBankDoc) => void;
  onClose: () => void;
  onSaved: () => void;
}

/** Question-bank (quiz / final exam) authoring dialog. Admin-only. */
export function QuestionBankDialog({
  course,
  modules,
  bank,
  onBankChange,
  onClose,
  onSaved,
}: QuestionBankDialogProps) {
  const [saving, setSaving] = useState(false);
  const isNew = bank?.id === "";

  const updateQuestion = (index: number, patch: Partial<QuizQuestion>) => {
    if (!bank) return;
    const questions = [...bank.questions];
    questions[index] = { ...questions[index], ...patch };
    onBankChange({ ...bank, questions });
  };

  const save = async () => {
    if (!bank) return;
    if (!bank.title.trim()) {
      toast.error("Assessment title is required");
      return;
    }
    if (!bank.questions.length) {
      toast.error("Add at least one question");
      return;
    }
    const invalid = bank.questions.findIndex(
      (q) => !q.question.trim() || q.options.some((o) => !o.trim()) || q.options.length < 2
    );
    if (invalid >= 0) {
      toast.error(`Question ${invalid + 1} needs text and at least 2 filled options`);
      return;
    }
    setSaving(true);
    try {
      await saveQuestionBank(
        {
          courseId: course.id,
          moduleId: bank.moduleId || undefined,
          title: bank.title.trim(),
          type: bank.type,
          randomize: bank.randomize,
          questionsPerAttempt: bank.questionsPerAttempt || undefined,
          questions: bank.questions,
        },
        isNew ? undefined : bank.id
      );
      toast.success("Assessment saved");
      onSaved();
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to save assessment");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={!!bank} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isNew ? "New assessment" : "Edit assessment"}</DialogTitle>
          <DialogDescription>
            Section quizzes attach to a lesson; exams unlock after all lessons are complete.
          </DialogDescription>
        </DialogHeader>
        {bank && (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1 sm:col-span-2">
                <Label>Title</Label>
                <Input
                  value={bank.title}
                  onChange={(e) => onBankChange({ ...bank, title: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Type</Label>
                <Select
                  value={bank.type}
                  onValueChange={(value) =>
                    onBankChange({ ...bank, type: value as "quiz" | "exam" })
                  }
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="quiz">Section quiz</SelectItem>
                    <SelectItem value="exam">Final exam</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label>Attach to lesson</Label>
                <Select
                  value={bank.moduleId || "none"}
                  onValueChange={(value) =>
                    onBankChange({ ...bank, moduleId: value === "none" ? undefined : value })
                  }
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Course-level (final exam)</SelectItem>
                    {modules.map((module) => (
                      <SelectItem key={module.id} value={module.id}>
                        {module.order}. {module.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Questions per attempt</Label>
                <Input
                  type="number"
                  min={0}
                  max={bank.questions.length}
                  value={bank.questionsPerAttempt || ""}
                  onChange={(e) =>
                    onBankChange({
                      ...bank,
                      questionsPerAttempt: e.target.value
                        ? parseInt(e.target.value, 10)
                        : undefined,
                    })
                  }
                  placeholder={`All ${bank.questions.length}`}
                />
              </div>
              <div className="flex items-end justify-between rounded border p-2 bg-white">
                <Label className="font-normal">Randomize questions</Label>
                <Switch
                  checked={bank.randomize}
                  onCheckedChange={(value) => onBankChange({ ...bank, randomize: value })}
                />
              </div>
            </div>

            <div className="space-y-3">
              {bank.questions.map((question, qIndex) => (
                <div key={question.id} className="space-y-2 rounded-md border bg-white p-3">
                  <div className="flex items-center justify-between">
                    <Label>Question {qIndex + 1}</Label>
                    <Button
                      variant="ghost"
                      size="icon"
                      title="Remove question"
                      onClick={() =>
                        onBankChange({
                          ...bank,
                          questions: bank.questions.filter((_, i) => i !== qIndex),
                        })
                      }
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                  <Textarea
                    rows={2}
                    value={question.question}
                    onChange={(e) => updateQuestion(qIndex, { question: e.target.value })}
                    placeholder="Question text"
                  />
                  <div className="grid gap-2 sm:grid-cols-2">
                    {question.options.map((option, oIndex) => (
                      <div key={oIndex} className="flex items-center gap-2">
                        <input
                          type="radio"
                          name={`correct-${question.id}`}
                          checked={question.correctIndex === oIndex}
                          onChange={() => updateQuestion(qIndex, { correctIndex: oIndex })}
                          title="Correct answer"
                          aria-label={`Mark option ${oIndex + 1} correct`}
                        />
                        <Input
                          value={option}
                          onChange={(e) =>
                            updateQuestion(qIndex, {
                              options: question.options.map((o, i) =>
                                i === oIndex ? e.target.value : o
                              ),
                            })
                          }
                          placeholder={`Option ${oIndex + 1}`}
                        />
                        {question.options.length > 2 && (
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Remove option"
                            onClick={() => {
                              const options = question.options.filter((_, i) => i !== oIndex);
                              updateQuestion(qIndex, {
                                options,
                                correctIndex:
                                  question.correctIndex === oIndex
                                    ? 0
                                    : question.correctIndex > oIndex
                                      ? question.correctIndex - 1
                                      : question.correctIndex,
                              });
                            }}
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={question.options.length >= 6}
                    onClick={() =>
                      updateQuestion(qIndex, { options: [...question.options, ""] })
                    }
                  >
                    <Plus className="mr-1 h-3 w-3" /> Add option
                  </Button>
                  <Input
                    value={question.explanation || ""}
                    onChange={(e) => updateQuestion(qIndex, { explanation: e.target.value })}
                    placeholder="Explanation shown after grading (optional)"
                  />
                </div>
              ))}
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  onBankChange({ ...bank, questions: [...bank.questions, newQuestion()] })
                }
              >
                <Plus className="mr-1 h-3 w-3" /> Add question
              </Button>
            </div>

            <div className="flex gap-2">
              <Button
                onClick={save}
                disabled={saving}
                className="bg-[#1478ac] hover:bg-[#318dc1]"
              >
                Save assessment
              </Button>
              <Button variant="outline" onClick={onClose}>
                Cancel
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
