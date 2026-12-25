export function hasTrainingAccess(enrollment: { status?: unknown }): boolean {
  return enrollment.status === "active" || enrollment.status === "completed";
}

export function completionPercentage(lessonIds: string[], completedIds: string[]): number {
  const live = new Set(lessonIds);
  if (live.size === 0) return 0;
  const completed = new Set(completedIds.filter((id) => live.has(id))).size;
  return completed === live.size ? 100 : Math.min(99, Math.round(completed / live.size * 100));
}
