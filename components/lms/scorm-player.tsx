"use client";

import { useEffect, useRef, useState } from "react";
import { auth } from "@/lib/firebase";
import type {
  EnrollmentDoc,
  ScormPackageDoc,
} from "@/lib/schema";
import { getScormRuntime } from "@/lib/lms";
import { Loader2 } from "lucide-react";

interface ScormPlayerProps {
  enrollment: EnrollmentDoc;
  pkg: ScormPackageDoc;
  onStatusChange?: (status: {
    lessonStatus?: string;
    scoreRaw?: string;
  }) => void;
}

/**
 * Hosts a SCORM package in an iframe with a same-origin scorm-again runtime.
 * - SCORM 1.2 and SCORM 2004 supported
 * - Commit data is POSTed to /api/scorm/commit and persisted to Firestore
 * - Prior CMI data is loaded back for resume support
 */
export function ScormPlayer({ enrollment, pkg }: ScormPlayerProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const docObserverRef = useRef<ResizeObserver | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [launchUrl, setLaunchUrl] = useState("");
  // Natural size of the SCORM document and the scale applied to fit the
  // available width (content wider than the frame is shrunk, never upscaled).
  const [docSize, setDocSize] = useState<{ w: number; h: number } | null>(null);
  const [wrapWidth, setWrapWidth] = useState(0);

  const scale = docSize && wrapWidth > 0 ? Math.min(1, wrapWidth / docSize.w) : 1;
  // At scale 1 the frame still fills the wrapper; when shrinking it keeps the
  // document's natural width so the layout isn't re-compressed.
  const frameW = docSize ? Math.max(docSize.w, wrapWidth) : 0;
  const frameH = docSize ? docSize.h : 0;
  const scaledH = docSize ? Math.ceil(docSize.h * scale) : 0;

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWrapWidth(el.clientWidth));
    observer.observe(el);
    setWrapWidth(el.clientWidth);
    return () => observer.disconnect();
  }, []);

  // Same-origin iframe: measure the SCORM document's real size after load and
  // keep watching it (the package re-lays out when the learner navigates).
  const handleLoad = () => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    try {
      const doc = iframe.contentDocument;
      if (!doc?.documentElement) return;
      const measure = () => {
        const w = Math.max(doc.documentElement.scrollWidth, 960);
        const h = Math.max(doc.documentElement.scrollHeight, 400);
        setDocSize((prev) => (prev?.w === w && prev.h === h ? prev : { w, h }));
      };
      measure();
      docObserverRef.current?.disconnect();
      const observer = new ResizeObserver(measure);
      docObserverRef.current = observer;
      observer.observe(doc.documentElement);
      if (doc.body) observer.observe(doc.body);
    } catch {
      // Cross-origin or unreadable — keep the unscaled fallback sizing.
    }
  };

  useEffect(() => () => docObserverRef.current?.disconnect(), []);

  useEffect(() => {
    let api: {
      terminate?: (callbackName: string, checkTerminated: boolean) => string;
      isInitialized?: () => boolean;
    } | null = null;
    let mounted = true;

    const init = async () => {
      try {
        // Mint a signed scorm_session cookie authorizing content + commit
        if (!auth?.currentUser) throw new Error("Not signed in");
        const idToken = await auth.currentUser.getIdToken();
        const tokenRes = await fetch("/api/scorm/token", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ packageId: pkg.id }),
        });
        const tokenData = await tokenRes.json();
        if (!tokenRes.ok) {
          throw new Error(tokenData.error || "Could not start course session");
        }
        if (mounted) setLaunchUrl(tokenData.launchUrl);

        const prior = await getScormRuntime(enrollment.id, enrollment.firebaseUid);

        const commitUrl =
          `/api/scorm/commit?enrollmentId=${enrollment.id}` +
          `&studentId=${enrollment.studentId}` +
          `&courseId=${enrollment.courseId}` +
          `&version=${pkg.version}`;

        const settings = {
          autocommit: true,
          autocommitSeconds: 60,
          lmsCommitUrl: commitUrl,
          dataReportFormat: "JSON",
          mastery_override: false,
          selfReportSessionTime: true,
          alwaysSendTotalTime: true,
          strict_errors: false,
        };

        const scormAgain = await import("scorm-again");

        if (pkg.version === "2004") {
          const api2004 = new scormAgain.Scorm2004API(settings);
          if (prior?.cmiData) {
            api2004.loadFromFlattenedJSON(
              prior.cmiData as Record<string, string>
            );
          }
          (window as unknown as Record<string, unknown>).API_1484_11 = api2004;
          api = api2004;
        } else {
          const api12 = new scormAgain.Scorm12API(settings);
          if (prior?.cmiData) {
            api12.loadFromFlattenedJSON(
              prior.cmiData as Record<string, string>
            );
          }
          (window as unknown as Record<string, unknown>).API = api12;
          api = api12;
        }

        if (!mounted) return;
        setLoading(false);
      } catch (e) {
        console.error("[ScormPlayer] init error:", e);
        if (mounted) {
          setError(
            e instanceof Error
              ? e.message
              : "Failed to initialize the SCORM runtime."
          );
          setLoading(false);
        }
      }
    };

    init();

    return () => {
      mounted = false;
      try {
        // terminate throws SCORM error 301 when the SCO never called
        // lmsInitialize (e.g. unmount before the iframe finished loading, or
        // a strict-mode remount) — only terminate a live session.
        if (api?.isInitialized?.()) api.terminate?.("LMSFinish", true);
      } catch {
        // best-effort terminate
      }
      delete (window as unknown as Record<string, unknown>).API;
      delete (window as unknown as Record<string, unknown>).API_1484_11;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enrollment.id, pkg.id]);

  return (
    <div className="relative w-full">
      {loading && (
        <div className="absolute inset-0 flex items-center justify-center bg-muted/50 rounded-lg min-h-[400px]">
          <Loader2 className="h-8 w-8 animate-spin text-[#1478ac]" />
        </div>
      )}
      {error ? (
        <div className="flex items-center justify-center min-h-[400px] border rounded-lg">
          <p className="text-destructive">{error}</p>
        </div>
      ) : (
        <div
          ref={wrapRef}
          className="w-full rounded-lg border bg-white overflow-hidden"
          style={{ height: docSize ? scaledH : undefined }}
        >
          <iframe
            ref={iframeRef}
            src={launchUrl || undefined}
            onLoad={handleLoad}
            title={pkg.title || "SCORM Course"}
            className="block"
            style={
              docSize
                ? {
                    width: frameW,
                    height: frameH,
                    transform: `scale(${scale})`,
                    transformOrigin: "0 0",
                  }
                : { width: "100%", minHeight: 600 }
            }
            allow="autoplay; fullscreen"
          />
        </div>
      )}
    </div>
  );
}
