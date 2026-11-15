"use client";

import { useCallback, useEffect, useState } from "react";
import { auth } from "@/lib/firebase";
import { useRequireAuth } from "@/lib/hooks/use-auth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { toast } from "sonner";
import { Download, Printer, RefreshCw } from "lucide-react";

interface CourseStats {
  courseId: string;
  code: string;
  title: string;
  enrollments: number;
  completions: number;
  avgProgress: number;
  avgQuizScore: number | null;
  quizAttempts: number;
  certificatesIssued: number;
}

interface Summary {
  generatedAt: string;
  totals: {
    courses: number;
    enrollments: number;
    completions: number;
    quizAttempts: number;
    certificates: number;
    learners: number;
  };
  courses: CourseStats[];
  recentActivity: { kind: string; at: string; studentName: string; detail: string }[];
  recentAudit: { id: string; at: string; actor: string; action: string; entity: string }[];
}

const EXPORT_TYPES = [
  { type: "enrollments", label: "Enrollments" },
  { type: "training-history", label: "Training history" },
  { type: "progress", label: "Lesson progress" },
  { type: "assessments", label: "Assessment results" },
  { type: "certificates", label: "Certificates" },
  { type: "students", label: "Students" },
  { type: "audit", label: "Audit log" },
] as const;

async function idToken(): Promise<string> {
  const token = await auth?.currentUser?.getIdToken();
  if (!token) throw new Error("Not signed in");
  return token;
}

export default function AdminReportsPage() {
  const { isLoading, isAuthenticated } = useRequireAuth(["admin", "instructor"]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const token = await idToken();
      const res = await fetch("/api/admin/reports/summary", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load report");
      setSummary(json.data);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load report");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAuthenticated) void load();
  }, [isAuthenticated, load]);

  const download = async (type: string, extra = "") => {
    setDownloading(type);
    try {
      const token = await idToken();
      const res = await fetch(`/api/admin/reports/export?type=${type}${extra}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error || `Export failed (${res.status})`);
      }
      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") || "";
      const filename = disposition.match(/filename="([^"]+)"/)?.[1] || `efvs-${type}.csv`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export failed");
    } finally {
      setDownloading(null);
    }
  };

  if (isLoading || loading) {
    return (
      <div className="space-y-4 p-6">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (!summary) {
    return <p className="p-6 text-muted-foreground">Report data unavailable.</p>;
  }

  const { totals } = summary;

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-center justify-between print:hidden">
        <div>
          <h1 className="text-2xl font-bold">Reports &amp; Analytics</h1>
          <p className="text-sm text-muted-foreground">
            Generated {new Date(summary.generatedAt).toLocaleString()} — data is computed live from Firestore on each refresh.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => void load()}>
            <RefreshCw className="mr-2 h-4 w-4" /> Refresh
          </Button>
          <Button variant="outline" onClick={() => window.print()}>
            <Printer className="mr-2 h-4 w-4" /> Print / Save PDF
          </Button>
        </div>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
        {[
          ["Courses", totals.courses],
          ["Learners", totals.learners],
          ["Enrollments", totals.enrollments],
          ["Completions", totals.completions],
          ["Quiz attempts", totals.quizAttempts],
          ["Certificates", totals.certificates],
        ].map(([label, value]) => (
          <Card key={label}>
            <CardContent className="p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
              <p className="text-2xl font-bold">{value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Per-course analytics */}
      <Card>
        <CardHeader><CardTitle>Course performance</CardTitle></CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Course</TableHead>
                <TableHead className="text-right">Enrolled</TableHead>
                <TableHead className="text-right">Completed</TableHead>
                <TableHead className="text-right">Avg progress</TableHead>
                <TableHead className="text-right">Quiz attempts</TableHead>
                <TableHead className="text-right">Avg quiz score</TableHead>
                <TableHead className="text-right">Certificates</TableHead>
                <TableHead className="print:hidden" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {summary.courses.map((c) => (
                <TableRow key={c.courseId}>
                  <TableCell>
                    <div className="font-medium">{c.title}</div>
                    <div className="text-xs text-muted-foreground">{c.code}</div>
                  </TableCell>
                  <TableCell className="text-right">{c.enrollments}</TableCell>
                  <TableCell className="text-right">{c.completions}</TableCell>
                  <TableCell className="text-right">{c.avgProgress}%</TableCell>
                  <TableCell className="text-right">{c.quizAttempts}</TableCell>
                  <TableCell className="text-right">{c.avgQuizScore === null ? "—" : `${c.avgQuizScore}%`}</TableCell>
                  <TableCell className="text-right">{c.certificatesIssued}</TableCell>
                  <TableCell className="print:hidden">
                    <Button
                      size="sm" variant="ghost" disabled={downloading === `course-${c.courseId}`}
                      onClick={() => void download("course", `&courseId=${c.courseId}`)}
                    >
                      <Download className="mr-1 h-3 w-3" /> Export content
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {summary.courses.length === 0 && (
                <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground">No courses found.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* CSV exports */}
      <Card className="print:hidden">
        <CardHeader><CardTitle>Data exports (CSV)</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {EXPORT_TYPES.map(({ type, label }) => (
            <Button
              key={type} variant="outline" size="sm"
              disabled={downloading === type}
              onClick={() => void download(type)}
            >
              <Download className="mr-2 h-4 w-4" />
              {downloading === type ? "Preparing…" : label}
            </Button>
          ))}
        </CardContent>
      </Card>

      {/* Activity + audit */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Current learner activity</CardTitle></CardHeader>
          <CardContent className="max-h-96 overflow-y-auto">
            <Table>
              <TableBody>
                {summary.recentActivity.map((a, i) => (
                  <TableRow key={i}>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                      {new Date(a.at).toLocaleString()}
                    </TableCell>
                    <TableCell className="text-sm">
                      <span className="font-medium">{a.studentName}</span>{" "}
                      <span className="text-muted-foreground">{a.detail}</span>
                    </TableCell>
                  </TableRow>
                ))}
                {summary.recentActivity.length === 0 && (
                  <TableRow><TableCell className="text-center text-muted-foreground">No activity yet.</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Recent audit events</CardTitle></CardHeader>
          <CardContent className="max-h-96 overflow-y-auto">
            <Table>
              <TableBody>
                {summary.recentAudit.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                      {e.at ? new Date(e.at).toLocaleString() : "—"}
                    </TableCell>
                    <TableCell className="text-sm">
                      <span className="font-medium">{e.action}</span>
                      <div className="text-xs text-muted-foreground">{e.actor} · {e.entity}</div>
                    </TableCell>
                  </TableRow>
                ))}
                {summary.recentAudit.length === 0 && (
                  <TableRow><TableCell className="text-center text-muted-foreground">No audit events.</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
