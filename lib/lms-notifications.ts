/**
 * LMS transactional emails — enrollment confirmations and completion
 * certificates. Sends via Microsoft Graph (lib/email.ts); silently
 * skips when email isn't configured. Server-side only.
 */

import { sendEmail } from "@/lib/email";

const ACADEMY_NAME = "EFVS UAS Training Academy";

function brandShell(title: string, bodyHtml: string): string {
  return `
  <div style="font-family: Georgia, 'Times New Roman', serif; background:#efede4; padding:32px 16px;">
    <div style="max-width:560px;margin:0 auto;background:#fdfdfb;border:1px solid #d9d8ce;border-top:6px solid #d3ac63;padding:32px;">
      <p style="margin:0 0 4px;font-size:12px;letter-spacing:3px;color:#1478ac;text-transform:uppercase;">${ACADEMY_NAME}</p>
      <h1 style="margin:0 0 16px;font-size:24px;color:#071628;">${title}</h1>
      ${bodyHtml}
      <hr style="border:none;border-top:1px solid #e4e2d8;margin:24px 0;" />
      <p style="margin:0;font-size:12px;color:#8a8474;">
        Eagle Flight Vertical Solutions · This message was sent by ${ACADEMY_NAME}.
        Certificates document completion of EFVS training and are not an FAA Remote Pilot Certificate.
      </p>
    </div>
  </div>`;
}

/** Fire-and-forget wrapper — notification failures must never break the flow. */
async function notify(params: Parameters<typeof sendEmail>[0]): Promise<void> {
  try {
    await sendEmail(params);
  } catch (error) {
    console.error("[lms-notifications] send failed:", error);
  }
}

export async function sendEnrollmentConfirmation(input: {
  to: string;
  learnerName: string;
  courseTitle: string;
  courseUrl: string;
}): Promise<void> {
  await notify({
    to: [input.to],
    subject: `You're enrolled — ${input.courseTitle}`,
    html: brandShell(
      `Welcome, ${input.learnerName}!`,
      `<p style="font-size:15px;color:#071628;line-height:1.6;">
        Your enrollment in <strong>${input.courseTitle}</strong> is confirmed.
        You can start learning right away — your progress is saved as you go.
      </p>
      <p style="margin:24px 0;">
        <a href="${input.courseUrl}" style="background:#1478ac;color:#fff;text-decoration:none;padding:12px 24px;border-radius:4px;display:inline-block;">
          Open your course
        </a>
      </p>`
    ),
  });
}

export async function sendCertificateIssuedEmail(input: {
  to: string;
  learnerName: string;
  courseTitle: string;
  certificateNumber: string;
  certificateUrl: string;
}): Promise<void> {
  await notify({
    to: [input.to],
    subject: `Certificate of Completion — ${input.courseTitle}`,
    html: brandShell(
      `Congratulations, ${input.learnerName}!`,
      `<p style="font-size:15px;color:#071628;line-height:1.6;">
        You've completed <strong>${input.courseTitle}</strong>. Your certificate of
        completion has been issued:
      </p>
      <p style="font-size:14px;color:#071628;margin:16px 0;">
        Certificate No. <strong>${input.certificateNumber}</strong>
      </p>
      <p style="margin:24px 0;">
        <a href="${input.certificateUrl}" style="background:#1478ac;color:#fff;text-decoration:none;padding:12px 24px;border-radius:4px;display:inline-block;">
          View &amp; print your certificate
        </a>
      </p>`
    ),
  });
}
