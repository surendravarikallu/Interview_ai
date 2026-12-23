// Professional Email Templates for Skillnox AI (Kitaghire Subsystem)
// All emails sent from: no-reply@kitaghire.in

const PLATFORM_URL = process.env.PLATFORM_URL || process.env.APP_URL || 'https://skillnoxai.kitaghire.in';
function escapeHtml(str: any): string {
  if (typeof str !== 'string') return String(str ?? '');
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}


function baseLayout(title: string, body: string): string {
  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0c0e14; font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, Arial, sans-serif; color: #e2e8f0;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #0c0e14;">
    <tr>
      <td align="center" style="padding: 32px 16px;">
        <table role="presentation" width="620" cellpadding="0" cellspacing="0" style="background: linear-gradient(145deg, #111827, #0f172a); border: 1px solid #1e293b; border-radius: 16px; overflow: hidden;">
          <!-- Header -->
          <tr>
            <td style="padding: 32px 40px 20px 40px; text-align: center; border-bottom: 1px solid #1e293b;">
              <h1 style="margin: 0; font-size: 26px; font-weight: 800; letter-spacing: -0.5px;">
                <span style="color: #3b82f6;">Skillnox</span><span style="color: #f8fafc;"> AI</span>
              </h1>
              <p style="margin: 6px 0 0 0; font-size: 12px; color: #64748b; letter-spacing: 1px; text-transform: uppercase;">
                Campus Placement &amp; Career Operations Platform | Kitaghire
              </p>
            </td>
          </tr>
          <!-- Body -->
          <tr>
            <td style="padding: 32px 40px;">
              ${body}
            </td>
          </tr>
          <!-- Footer -->
          <tr>
            <td style="padding: 20px 40px 28px 40px; border-top: 1px solid #1e293b; text-align: center;">
              <p style="margin: 0 0 4px 0; font-size: 11px; color: #475569;">
                This is an automated notification from Skillnox AI &mdash; a subsystem of Kitaghire.
              </p>
              <p style="margin: 0; font-size: 11px; color: #475569;">
                <a href="${PLATFORM_URL}" style="color: #60a5fa; text-decoration: none;">${PLATFORM_URL}</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function scoreBox(label: string, value: number, color: string): string {
  return `
    <td style="padding: 12px 8px; text-align: center; background: #1e293b; border-radius: 10px;">
      <span style="display: block; font-size: 11px; color: #94a3b8; text-transform: uppercase; letter-spacing: 0.5px;">${label}</span>
      <span style="display: block; font-size: 26px; font-weight: 800; color: ${color}; margin-top: 4px;">${Math.round(value)}%</span>
    </td>`;
}

// ─── Interview Scheduled / Practice Ready Notification ───
export interface ScheduledEmailData {
  studentName: string;
  rollNumber: string;
  interviewType: string;
  difficulty: string;
  scheduledDate?: string;
  scheduledTime?: string;
  company?: string;
  targetRole?: string;
  isPractice?: boolean;
  isJdTailored?: boolean;
  questionCount: number;
}

export function buildScheduledEmail(data: ScheduledEmailData): { subject: string; html: string } {
  const safeName = escapeHtml(data.studentName);
  const safeRoll = escapeHtml(data.rollNumber);
  const safeType = escapeHtml(data.interviewType.toUpperCase());
  const safeDiff = escapeHtml(data.difficulty.toUpperCase());
  const safeCompany = data.company ? escapeHtml(data.company) : '';
  const safeRole = data.targetRole ? escapeHtml(data.targetRole) : '';
  const isPractice = Boolean(data.isPractice);
  const rawDate = data.scheduledDate || new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' });
  const dateStr = escapeHtml(rawDate);
  const timeStr = escapeHtml(data.scheduledTime || (isPractice ? 'Available Immediately (Self-Paced)' : 'As per your slot allotment'));

  const introLine = isPractice
    ? `Your AI ${data.isJdTailored ? 'JD-tailored ' : ''}practice interview session is ready on Skillnox AI. You can start anytime &mdash; no fixed slot restriction applies.`
    : `Your interview session has been scheduled on the Skillnox AI platform. Please review the details below and ensure you are prepared before the scheduled time.`;

  const body = `
    <p style="font-size: 16px; color: #f1f5f9; margin: 0 0 6px 0;">Dear <strong>${safeName}</strong>,</p>
    <p style="font-size: 14px; color: #94a3b8; line-height: 1.6; margin: 0 0 24px 0;">
      ${introLine}
    </p>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background: #1e293b; border-radius: 12px; margin-bottom: 24px; border: 1px solid #334155;">
      <tr>
        <td style="padding: 20px 24px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8; width: 150px;">Candidate</td>
              <td style="padding: 6px 0; font-size: 14px; color: #f1f5f9; font-weight: 600;">${safeName} (${safeRoll})</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Session Mode</td>
              <td style="padding: 6px 0; font-size: 14px; color: ${isPractice ? '#34d399' : '#60a5fa'}; font-weight: 700;">${isPractice ? (data.isJdTailored ? 'Career-Ops JD Practice' : 'Self-Practice Mock') : 'Scheduled Campus Drive'}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Interview Type</td>
              <td style="padding: 6px 0; font-size: 14px; color: #f1f5f9; font-weight: 600;">${safeType}</td>
            </tr>
            ${safeCompany ? `<tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Company</td>
              <td style="padding: 6px 0; font-size: 14px; color: #f1f5f9; font-weight: 600;">${safeCompany}</td>
            </tr>` : ''}
            ${safeRole ? `<tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Target Role</td>
              <td style="padding: 6px 0; font-size: 14px; color: #60a5fa; font-weight: 700;">${safeRole}</td>
            </tr>` : ''}
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Difficulty Level</td>
              <td style="padding: 6px 0; font-size: 14px; color: #f1f5f9; font-weight: 600;">${safeDiff}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">${isPractice ? 'Created On' : 'Scheduled Date'}</td>
              <td style="padding: 6px 0; font-size: 14px; color: #60a5fa; font-weight: 700;">${dateStr}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">${isPractice ? 'Availability' : 'Scheduled Time'}</td>
              <td style="padding: 6px 0; font-size: 14px; color: ${isPractice ? '#34d399' : '#60a5fa'}; font-weight: 700;">${timeStr}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Total Questions</td>
              <td style="padding: 6px 0; font-size: 14px; color: #f1f5f9; font-weight: 600;">${data.questionCount}${data.isJdTailored ? ' (Role &amp; JD Tailored)' : ''}</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr>
        <td style="padding: 16px 20px; background: rgba(37, 99, 235, 0.12); border-radius: 12px; border: 1px solid rgba(59, 130, 246, 0.35);">
          <p style="margin: 0 0 8px 0; font-size: 13px; font-weight: 700; color: #93c5fd;">Preparation Checklist</p>
          <ul style="margin: 0; padding: 0 0 0 16px; font-size: 13px; color: #cbd5e1; line-height: 1.8;">
            <li>Ensure a stable internet connection and a quiet environment</li>
            <li>Test your microphone and camera before starting</li>
            <li>Use Google Chrome for the best audio &amp; video experience</li>
            <li>${data.isJdTailored ? 'Review the applied job description and your tailored 1-page CV' : 'Keep your resume and technical notes handy'}</li>
          </ul>
        </td>
      </tr>
    </table>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top: 24px;">
      <tr>
        <td align="center">
          <a href="${PLATFORM_URL}/interviews" style="display: inline-block; padding: 13px 28px; background: #2563eb; color: #ffffff; font-size: 13px; font-weight: 700; text-decoration: none; border-radius: 10px;">
            ${isPractice ? 'Open Practice Interview &rarr;' : 'Open Skillnox AI Portal &rarr;'}
          </a>
        </td>
      </tr>
    </table>

    <p style="font-size: 13px; color: #94a3b8; line-height: 1.6; margin: 20px 0 0 0;">
      Or sign in directly at <a href="${PLATFORM_URL}" style="color: #60a5fa; text-decoration: none; font-weight: 600;">${PLATFORM_URL}</a>.
    </p>
    <p style="font-size: 13px; color: #64748b; margin: 16px 0 0 0;">
      Best regards,<br />
      <strong style="color: #94a3b8;">Skillnox AI Placement Cell</strong>
    </p>`;

  const subjectCore = isPractice
    ? `Practice Interview Ready - ${data.company || data.interviewType.toUpperCase()}${data.targetRole ? ` (${data.targetRole})` : ''}`
    : `Interview Scheduled - ${data.interviewType.toUpperCase()} | ${rawDate}`;

  return {
    subject: `[Skillnox AI] ${subjectCore}`.replace(/[\r\n]/g, ' '),
    html: baseLayout(isPractice ? 'Practice Interview Ready - Skillnox AI' : 'Interview Scheduled - Skillnox AI', body),
  };
}

// ─── Maintenance & Credential Update Notification ───
export interface MaintenanceEmailData {
  studentName: string;
  rollNumber: string;
  scheduledDate: string;
  scheduledTime: string;
}

export function buildMaintenanceUpdateEmail(data: MaintenanceEmailData): { subject: string; html: string } {
  const safeStudentName = escapeHtml(data.studentName);
  const capsRoll = escapeHtml(data.rollNumber.toUpperCase());
  const safeDate = escapeHtml(data.scheduledDate);
  const safeTime = escapeHtml(data.scheduledTime);

  const body = `
    <div style="background: rgba(239, 68, 68, 0.1); border: 1px solid rgba(239, 68, 68, 0.3); border-radius: 12px; padding: 16px 20px; margin-bottom: 24px;">
      <p style="margin: 0 0 4px 0; font-size: 14px; font-weight: 700; color: #fca5a5; text-transform: uppercase; letter-spacing: 0.5px;">
        ⚠️ System Update Notice
      </p>
      <p style="margin: 0; font-size: 13px; color: #fecaca; line-height: 1.5;">
        Due to recent server maintenance and platform upgrades, your account login credentials and interview questions have been updated for an improved experience. We apologize for any inconvenience caused and truly appreciate your patience.
      </p>
    </div>

    <p style="font-size: 16px; color: #f1f5f9; margin: 0 0 8px 0;">Dear <strong>${safeStudentName}</strong>,</p>
    <p style="font-size: 14px; color: #94a3b8; line-height: 1.6; margin: 0 0 24px 0;">
      Please find your updated portal login credentials and scheduled interview slot details below:
    </p>

    <!-- Credentials Box -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background: linear-gradient(135deg, #1e1b4b, #312e81); border: 1px solid #4338ca; border-radius: 14px; margin-bottom: 24px;">
      <tr>
        <td style="padding: 20px 24px;">
          <p style="margin: 0 0 14px 0; font-size: 12px; font-weight: 800; color: #a5b4fc; text-transform: uppercase; letter-spacing: 1px;">
            🔑 Your Updated Account Credentials
          </p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #c7d2fe; width: 140px;">Portal Web URL</td>
              <td style="padding: 6px 0; font-size: 14px; color: #ffffff; font-weight: 700;">
                <a href="${PLATFORM_URL}" style="color: #818cf8; text-decoration: none;">${PLATFORM_URL}</a>
              </td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #c7d2fe;">Username (Roll No)</td>
              <td style="padding: 6px 0; font-size: 15px; color: #38bdf8; font-weight: 800; font-family: monospace;">${capsRoll}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #c7d2fe;">Password</td>
              <td style="padding: 6px 0; font-size: 14px; color: #e2e8f0; font-weight: 600;">Use your assigned password (or click Forgot Password to reset)</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>

    <!-- Slot Details Box -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background: #1e293b; border: 1px solid #334155; border-radius: 14px; margin-bottom: 24px;">
      <tr>
        <td style="padding: 20px 24px;">
          <p style="margin: 0 0 14px 0; font-size: 12px; font-weight: 800; color: #94a3b8; text-transform: uppercase; letter-spacing: 1px;">
            📅 Interview Slot Details
          </p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8; width: 140px;">Candidate Name</td>
              <td style="padding: 6px 0; font-size: 14px; color: #f1f5f9; font-weight: 600;">${safeStudentName} (${capsRoll})</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Scheduled Date</td>
              <td style="padding: 6px 0; font-size: 15px; color: #818cf8; font-weight: 800;">${safeDate}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Scheduled Time</td>
              <td style="padding: 6px 0; font-size: 15px; color: #818cf8; font-weight: 800;">${safeTime}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Interview Format</td>
              <td style="padding: 6px 0; font-size: 14px; color: #f1f5f9; font-weight: 600;">Communication, Basic Technical & Behavioral</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Total Questions</td>
              <td style="padding: 6px 0; font-size: 14px; color: #f1f5f9; font-weight: 600;">15 Questions (General)</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>

    <!-- Guidelines -->
    <div style="background: #0f172a; border-radius: 12px; padding: 16px 20px; border: 1px solid #1e293b;">
      <p style="margin: 0 0 8px 0; font-size: 13px; font-weight: 700; color: #38bdf8;">📌 Instructions for Candidates:</p>
      <ul style="margin: 0; padding: 0 0 0 16px; font-size: 13px; color: #94a3b8; line-height: 1.8;">
        <li>Log in to <a href="${PLATFORM_URL}" style="color: #818cf8; text-decoration: none; font-weight: 600;">${PLATFORM_URL}</a> using your UPPERCASE Roll Number for both Username & Password.</li>
        <li>Join the session 5 minutes prior to your scheduled time slot.</li>
        <li>Ensure you test your microphone and camera before starting the interview.</li>
        <li>Use Google Chrome browser for optimal voice recognition performance.</li>
      </ul>
    </div>

    <p style="font-size: 13px; color: #64748b; margin: 24px 0 0 0;">
      Warm regards,<br />
      <strong style="color: #94a3b8;">Skillnox AI Training & Placement Cell</strong>
    </p>`;

  return {
    subject: `[Skillnox AI] Credentials & Interview Slot Update - ${capsRoll}`,
    html: baseLayout('Credentials & Slot Update - Skillnox AI', body),
  };
}

// ─── Official Student Schedule & Credentials Email (No Maintenance Mention) ───
export interface StudentScheduleCredentialsEmailData {
  studentName: string;
  rollNumber: string;
  scheduledDate: string;
  scheduledTime: string;
  department: string;
  interviewFormat?: string; // e.g. 'CSE Technical, HR & Communication' — defaults to 'Technical, HR & Communication'
}

export function buildStudentScheduleCredentialsEmail(data: StudentScheduleCredentialsEmailData): { subject: string; html: string } {
  const { studentName, rollNumber, department, scheduledDate, scheduledTime, interviewFormat } = data;
  const capsRoll = escapeHtml(rollNumber.toUpperCase());
  const safeStudentName = escapeHtml(studentName);
  const safeDept = escapeHtml(department);
  const safeDate = escapeHtml(scheduledDate);
  const safeTime = escapeHtml(scheduledTime);
  const safeFormat = escapeHtml(interviewFormat || 'Technical, HR & Communication');

  const body = `
    <div style="background: linear-gradient(135deg, #312e81, #1e1b4b); border: 1px solid #4338ca; border-radius: 14px; padding: 22px 24px; margin-bottom: 24px; text-align: center;">
      <p style="margin: 0 0 4px 0; font-size: 11px; font-weight: 800; color: #a5b4fc; text-transform: uppercase; letter-spacing: 1.5px;">
        COLLEGE T&amp;P CELL PRESENTS
      </p>
      <p style="margin: 0 0 6px 0; font-size: 22px; font-weight: 900; color: #ffffff; letter-spacing: -0.5px;">
        CONLOQUIUM '26 &mdash; Campus Mock Interview Drive
      </p>
      <p style="margin: 0; font-size: 13px; color: #c7d2fe; line-height: 1.5;">
        Your official AI-powered campus mock interview session has been scheduled. Please review your login credentials and assigned time slot details below.
      </p>
    </div>

    <p style="font-size: 16px; color: #f1f5f9; margin: 0 0 8px 0;">Dear <strong>${safeStudentName}</strong>,</p>
    <p style="font-size: 14px; color: #94a3b8; line-height: 1.6; margin: 0 0 24px 0;">
      As part of <strong>CONLOQUIUM '26</strong> (One-Week Campus Placement Preparation Drive), your AI mock interview session is scheduled for <strong>${safeDate}</strong>. Below are your portal access details and specific time slot details:
    </p>

    <!-- Credentials Box -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background: linear-gradient(135deg, #1e1b4b, #312e81); border: 1px solid #4338ca; border-radius: 14px; margin-bottom: 24px;">
      <tr>
        <td style="padding: 20px 24px;">
          <p style="margin: 0 0 14px 0; font-size: 12px; font-weight: 800; color: #a5b4fc; text-transform: uppercase; letter-spacing: 1px;">
            🔑 Your Portal Access
          </p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #c7d2fe; width: 140px;">Portal Web URL</td>
              <td style="padding: 6px 0; font-size: 14px; color: #ffffff; font-weight: 700;">
                <a href="${PLATFORM_URL}" style="color: #818cf8; text-decoration: none;">${PLATFORM_URL}</a>
              </td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #c7d2fe;">Username (Roll No)</td>
              <td style="padding: 6px 0; font-size: 15px; color: #38bdf8; font-weight: 800; font-family: monospace;">${capsRoll}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #c7d2fe;">Password</td>
              <td style="padding: 6px 0; font-size: 14px; color: #e2e8f0; font-weight: 600;">Use your account password (or Forgot Password to reset)</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>

    <!-- Slot Details Box -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background: #1e293b; border: 1px solid #334155; border-radius: 14px; margin-bottom: 24px;">
      <tr>
        <td style="padding: 20px 24px;">
          <p style="margin: 0 0 14px 0; font-size: 12px; font-weight: 800; color: #94a3b8; text-transform: uppercase; letter-spacing: 1px;">
            📅 Interview Slot Details
          </p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8; width: 140px;">Drive Event</td>
              <td style="padding: 6px 0; font-size: 14px; color: #38bdf8; font-weight: 700;">CONLOQUIUM '26</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Candidate Name</td>
              <td style="padding: 6px 0; font-size: 14px; color: #f1f5f9; font-weight: 600;">${safeStudentName} (${capsRoll})</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Department</td>
              <td style="padding: 6px 0; font-size: 14px; color: #f1f5f9; font-weight: 600;">${safeDept}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Scheduled Date</td>
              <td style="padding: 6px 0; font-size: 15px; color: #818cf8; font-weight: 800;">${safeDate}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Scheduled Time</td>
              <td style="padding: 6px 0; font-size: 15px; color: #818cf8; font-weight: 800;">${safeTime}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Interview Format</td>
              <td style="padding: 6px 0; font-size: 14px; color: #f1f5f9; font-weight: 600;">${safeFormat}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Total Questions</td>
              <td style="padding: 6px 0; font-size: 14px; color: #f1f5f9; font-weight: 600;">15 Questions (20 Min Slot)</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>

    <!-- Guidelines -->
    <div style="background: #0f172a; border-radius: 12px; padding: 16px 20px; border: 1px solid #1e293b;">
      <p style="margin: 0 0 8px 0; font-size: 13px; font-weight: 700; color: #38bdf8;">📌 Instructions for Candidates:</p>
      <ul style="margin: 0; padding: 0 0 0 16px; font-size: 13px; color: #94a3b8; line-height: 1.8;">
        <li>Log in to <a href="${PLATFORM_URL}" style="color: #818cf8; text-decoration: none; font-weight: 600;">${PLATFORM_URL}</a> using your Roll Number / Email and your account password.</li>
        <li>Join the session 5 minutes prior to your scheduled time slot (${safeTime}).</li>
        <li>Ensure you test your microphone and camera before starting the interview.</li>
        <li>Use Google Chrome browser for optimal voice recognition performance.</li>
      </ul>
    </div>

    <p style="font-size: 13px; color: #64748b; margin: 24px 0 0 0;">
      Warm regards,<br />
      <strong style="color: #94a3b8;">Skillnox AI Training & Placement Cell</strong>
    </p>`;

  return {
    subject: `[Skillnox AI | CONLOQUIUM '26] Campus Interview Slot Details - ${rollNumber.toUpperCase()}`.replace(/[\r\n]/g, ''),
    html: baseLayout(`CONLOQUIUM '26 Credentials & Slot Details - Skillnox AI`, body),
  };
}

// ─── FINAL CALL / Last Opportunity Schedule Email ───
export function buildFinalCallScheduleEmail(data: StudentScheduleCredentialsEmailData): { subject: string; html: string } {
  const { studentName, rollNumber, department, scheduledDate, scheduledTime, interviewFormat } = data;
  const capsRoll = escapeHtml(rollNumber.toUpperCase());
  const safeStudentName = escapeHtml(studentName);
  const safeDept = escapeHtml(department);
  const safeDate = escapeHtml(scheduledDate);
  const safeTime = escapeHtml(scheduledTime);
  const safeFormat = escapeHtml(interviewFormat || 'Technical, HR & Communication');

  const body = `
    <!-- Final Opportunity Banner -->
    <div style="background: linear-gradient(135deg, #7f1d1d, #991b1b, #450a0a); border: 1px solid #ef4444; border-radius: 14px; padding: 22px 24px; margin-bottom: 24px; text-align: center;">
      <p style="margin: 0 0 4px 0; font-size: 11px; font-weight: 800; color: #fca5a5; text-transform: uppercase; letter-spacing: 1.5px;">
        ⚠️ FINAL OPPORTUNITY &bull; MANDATORY PLACEMENT RECORD
      </p>
      <p style="margin: 0 0 6px 0; font-size: 22px; font-weight: 900; color: #ffffff; letter-spacing: -0.5px;">
        CONLOQUIUM '26 &mdash; Final Mock Interview Session
      </p>
      <p style="margin: 0; font-size: 13px; color: #fecaca; line-height: 1.5;">
        This is your <strong>last chance</strong> to complete your AI campus mock interview. All remaining candidates must attend their re-allotted slot.
      </p>
    </div>

    <p style="font-size: 16px; color: #f1f5f9; margin: 0 0 8px 0;">Dear <strong>${safeStudentName}</strong>,</p>
    <p style="font-size: 14px; color: #94a3b8; line-height: 1.6; margin: 0 0 24px 0;">
      As part of <strong>CONLOQUIUM '26</strong> (Campus Placement Preparation Drive), you have been re-allotted a <strong>Final Call</strong> mock interview slot for <strong>${safeDate}</strong>. If you missed or could not complete your previous session, please ensure you log in on time:
    </p>

    <!-- Credentials Box -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background: linear-gradient(135deg, #1e1b4b, #312e81); border: 1px solid #4338ca; border-radius: 14px; margin-bottom: 24px;">
      <tr>
        <td style="padding: 20px 24px;">
          <p style="margin: 0 0 14px 0; font-size: 12px; font-weight: 800; color: #a5b4fc; text-transform: uppercase; letter-spacing: 1px;">
            🔑 Your Portal Access
          </p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #c7d2fe; width: 140px;">Portal Web URL</td>
              <td style="padding: 6px 0; font-size: 14px; color: #ffffff; font-weight: 700;">
                <a href="${PLATFORM_URL}" style="color: #818cf8; text-decoration: none;">${PLATFORM_URL}</a>
              </td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #c7d2fe;">Username (Roll No)</td>
              <td style="padding: 6px 0; font-size: 15px; color: #38bdf8; font-weight: 800; font-family: monospace;">${capsRoll}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #c7d2fe;">Password</td>
              <td style="padding: 6px 0; font-size: 14px; color: #e2e8f0; font-weight: 600;">Use your account password (or Forgot Password to reset)</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>

    <!-- Slot Details Box -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background: #1e293b; border: 1px solid #334155; border-radius: 14px; margin-bottom: 24px;">
      <tr>
        <td style="padding: 20px 24px;">
          <p style="margin: 0 0 14px 0; font-size: 12px; font-weight: 800; color: #94a3b8; text-transform: uppercase; letter-spacing: 1px;">
            📅 Final Interview Slot Details
          </p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8; width: 140px;">Candidate Name</td>
              <td style="padding: 6px 0; font-size: 14px; color: #f1f5f9; font-weight: 600;">${safeStudentName} (${capsRoll})</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Department</td>
              <td style="padding: 6px 0; font-size: 14px; color: #f1f5f9; font-weight: 600;">${safeDept}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Scheduled Date</td>
              <td style="padding: 6px 0; font-size: 15px; color: #f87171; font-weight: 800;">${safeDate}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Scheduled Time</td>
              <td style="padding: 6px 0; font-size: 15px; color: #f87171; font-weight: 800;">${safeTime}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Interview Format</td>
              <td style="padding: 6px 0; font-size: 14px; color: #f1f5f9; font-weight: 600;">${safeFormat}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Total Questions</td>
              <td style="padding: 6px 0; font-size: 14px; color: #f1f5f9; font-weight: 600;">15 Questions (20-min slot + 5-min buffer)</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>

    <!-- Guidelines -->
    <div style="background: #0f172a; border-radius: 12px; padding: 16px 20px; border: 1px solid #1e293b;">
      <p style="margin: 0 0 8px 0; font-size: 13px; font-weight: 700; color: #38bdf8;">📌 Mandatory Instructions for Candidates:</p>
      <ul style="margin: 0; padding: 0 0 0 16px; font-size: 13px; color: #94a3b8; line-height: 1.8;">
        <li>Log in to <a href="${PLATFORM_URL}" style="color: #818cf8; text-decoration: none; font-weight: 600;">${PLATFORM_URL}</a> using your Roll Number / Email and account password.</li>
        <li>Join the session 5 minutes prior to your scheduled time slot (${safeTime}).</li>
        <li>Ensure you test your microphone and camera before starting the interview.</li>
        <li>Earphones or headsets are recommended for optimal voice recognition.</li>
        <li>Use Google Chrome browser on a laptop or desktop computer.</li>
      </ul>
    </div>

    <p style="font-size: 13px; color: #64748b; margin: 24px 0 0 0;">
      Warm regards,<br />
      <strong style="color: #94a3b8;">Skillnox AI Training & Placement Cell</strong>
    </p>`;

  return {
    subject: `[Skillnox AI | FINAL CALL] Mandatory Mock Interview Slot - ${rollNumber.toUpperCase()}`.replace(/[\r\n]/g, ''),
    html: baseLayout(`FINAL CALL: CONLOQUIUM '26 Interview Slot - Skillnox AI`, body),
  };
}

// ─── Alumni / Senior Candidate Interview Invitation ───
export interface AlumniInviteEmailData {
  candidateName: string;
  username: string;
  password: string;
  scheduledDate: string;
  scheduledTime: string;
  interviewFormat: string;
  questionCount: number;
  difficulty: string;
}

export function buildAlumniInviteEmail(data: AlumniInviteEmailData): { subject: string; html: string } {
  const { candidateName, username, password, scheduledDate, scheduledTime, interviewFormat, difficulty } = data;
  const safeName = escapeHtml(candidateName);
  const safeUsername = escapeHtml(username);
  const safePassword = escapeHtml(password);
  const safeDate = escapeHtml(scheduledDate);
  const safeTime = escapeHtml(scheduledTime);
  const safeFormat = escapeHtml(interviewFormat);
  const safeDiff = escapeHtml(difficulty);
  const body = `
    <!-- Welcome Banner -->
    <div style="background: linear-gradient(135deg, #065f46, #064e3b); border: 1px solid #10b981; border-radius: 14px; padding: 20px 24px; margin-bottom: 24px; text-align: center;">
      <p style="margin: 0 0 6px 0; font-size: 22px; font-weight: 800; color: #6ee7b7;">
        🎓 Alumni Interview Invitation
      </p>
      <p style="margin: 0; font-size: 13px; color: #a7f3d0; line-height: 1.5;">
        You have been personally invited to participate in an AI-powered mock interview session on the Skillnox AI platform.
      </p>
    </div>

    <p style="font-size: 16px; color: #f1f5f9; margin: 0 0 8px 0;">Dear <strong>${safeName}</strong>,</p>
    <p style="font-size: 14px; color: #94a3b8; line-height: 1.7; margin: 0 0 24px 0;">
      Greetings from the <strong style="color: #a5b4fc;">Skillnox AI Training & Placement Cell</strong>! As a valued alumni and experienced professional, we are excited to invite you to our AI-powered interview assessment platform. This session is designed to evaluate and benchmark your professional skills through an immersive, voice-based AI interview experience.
    </p>

    <!-- Credentials Box -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background: linear-gradient(135deg, #1e1b4b, #312e81); border: 1px solid #4338ca; border-radius: 14px; margin-bottom: 24px;">
      <tr>
        <td style="padding: 22px 24px;">
          <p style="margin: 0 0 14px 0; font-size: 12px; font-weight: 800; color: #a5b4fc; text-transform: uppercase; letter-spacing: 1px;">
            🔑 Your Login Credentials
          </p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td style="padding: 8px 0; font-size: 13px; color: #c7d2fe; width: 140px;">Portal URL</td>
              <td style="padding: 8px 0; font-size: 14px; font-weight: 700;">
                <a href="${PLATFORM_URL}" style="color: #818cf8; text-decoration: none;">${PLATFORM_URL}</a>
              </td>
            </tr>
            <tr>
              <td style="padding: 8px 0; font-size: 13px; color: #c7d2fe;">Username</td>
              <td style="padding: 8px 0; font-size: 16px; color: #38bdf8; font-weight: 800; font-family: monospace;">${safeUsername}</td>
            </tr>
            <tr>
              <td style="padding: 8px 0; font-size: 13px; color: #c7d2fe;">Password</td>
              <td style="padding: 8px 0; font-size: 16px; color: #38bdf8; font-weight: 800; font-family: monospace;">${safePassword}</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>

    <!-- Slot Details -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background: #1e293b; border: 1px solid #334155; border-radius: 14px; margin-bottom: 24px;">
      <tr>
        <td style="padding: 22px 24px;">
          <p style="margin: 0 0 14px 0; font-size: 12px; font-weight: 800; color: #94a3b8; text-transform: uppercase; letter-spacing: 1px;">
            📅 Interview Schedule
          </p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8; width: 150px;">Candidate</td>
              <td style="padding: 6px 0; font-size: 14px; color: #f1f5f9; font-weight: 600;">${safeName}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Date</td>
              <td style="padding: 6px 0; font-size: 15px; color: #818cf8; font-weight: 800;">${safeDate}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Time</td>
              <td style="padding: 6px 0; font-size: 15px; color: #818cf8; font-weight: 800;">${safeTime}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Interview Format</td>
              <td style="padding: 6px 0; font-size: 14px; color: #f1f5f9; font-weight: 600;">${safeFormat}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Total Questions</td>
              <td style="padding: 6px 0; font-size: 14px; color: #f1f5f9; font-weight: 600;">${data.questionCount} Questions</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Difficulty Level</td>
              <td style="padding: 6px 0; font-size: 14px; color: #fbbf24; font-weight: 700;">${safeDiff}</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>

    <!-- How It Works -->
    <div style="background: linear-gradient(135deg, #0c4a6e, #0e7490); border: 1px solid #22d3ee; border-radius: 14px; padding: 18px 22px; margin-bottom: 24px;">
      <p style="margin: 0 0 10px 0; font-size: 13px; font-weight: 700; color: #67e8f9;">🎙️ How the AI Interview Works:</p>
      <ul style="margin: 0; padding: 0 0 0 16px; font-size: 13px; color: #cffafe; line-height: 2.0;">
        <li>The AI interviewer will ask questions <strong>via voice</strong> — you respond by <strong>speaking into your microphone</strong>.</li>
        <li>Your answers are transcribed in real-time using speech recognition.</li>
        <li>Each answer is evaluated by AI for <strong>Technical Accuracy, Communication Clarity, and Behavioral Competency</strong>.</li>
        <li>You will receive a <strong>detailed scorecard and feedback</strong> after the session.</li>
      </ul>
    </div>

    <!-- Instructions -->
    <div style="background: #0f172a; border-radius: 12px; padding: 16px 20px; border: 1px solid #1e293b;">
      <p style="margin: 0 0 8px 0; font-size: 13px; font-weight: 700; color: #38bdf8;">📌 Before You Begin:</p>
      <ul style="margin: 0; padding: 0 0 0 16px; font-size: 13px; color: #94a3b8; line-height: 1.9;">
        <li>Use <strong style="color: #f1f5f9;">Google Chrome</strong> browser for optimal speech recognition.</li>
        <li>Grant <strong>microphone permission</strong> when prompted by the browser.</li>
        <li>Sit in a quiet environment with a stable internet connection.</li>
        <li>Log in at the scheduled time and complete the mic test before starting.</li>
      </ul>
    </div>

    <p style="font-size: 13px; color: #94a3b8; line-height: 1.6; margin: 24px 0 0 0;">
      We look forward to your participation! Your feedback on the platform experience will be invaluable.
    </p>
    <p style="font-size: 13px; color: #64748b; margin: 16px 0 0 0;">
      Warm regards,<br />
      <strong style="color: #94a3b8;">Skillnox AI Training & Placement Cell</strong><br />
      <span style="font-size: 11px; color: #475569;">KITS Akshar | Kitaghire</span>
    </p>`;

  return {
    subject: `[Skillnox AI] Alumni Interview Invitation — ${candidateName} | ${scheduledDate}`.replace(/[\r\n]/g, ''),
    html: baseLayout('Alumni Interview Invitation - Skillnox AI', body),
  };
}

// ─── Interview Completed & Results Report ───
export interface ResultsEmailData {
  studentName: string;
  rollNumber: string;
  interviewType: string;
  difficulty: string;
  company?: string;
  overallScore: number;
  technicalScore: number;
  communicationScore: number;
  /** null when no camera/voice signal was captured */
  emotionScore: number | null;
  voiceScore: number | null;
  feedback: string;
  improvements: string[];
  interviewId: string;
  completedAt: string;
  duration?: number;
}

export function buildResultsEmail(data: ResultsEmailData): { subject: string; html: string } {
  const {
    studentName,
    rollNumber,
    interviewType,
    difficulty,
    company,
    overallScore,
    technicalScore,
    communicationScore,
    emotionScore,
    voiceScore,
    feedback,
    improvements = [],
    interviewId,
    completedAt,
    duration
  } = data;
  const safeImprovements = (improvements || []).map(i => escapeHtml(i));
  const safeInterviewId = encodeURIComponent(String(interviewId || ''));
  const safeName = escapeHtml(studentName);
  const safeRoll = escapeHtml(rollNumber);
  const safeType = escapeHtml(interviewType.toUpperCase());
  const safeCompany = company ? escapeHtml(company) : '';
  const safeDiff = escapeHtml(difficulty.toUpperCase());
  const safeFeedback = escapeHtml(feedback);
  const safeCompletedAt = escapeHtml(completedAt);
  const grade = overallScore >= 85 ? 'Outstanding' : overallScore >= 70 ? 'Good' : overallScore >= 55 ? 'Average' : 'Needs Improvement';
  const gradeColor = overallScore >= 85 ? '#10b981' : overallScore >= 70 ? '#6366f1' : overallScore >= 55 ? '#f59e0b' : '#ef4444';
  const durationStr = duration ? `${Math.floor(duration / 60)}m ${duration % 60}s` : 'N/A';

  const body = `
    <p style="font-size: 16px; color: #f1f5f9; margin: 0 0 6px 0;">Dear <strong>${safeName}</strong>,</p>
    <p style="font-size: 14px; color: #94a3b8; line-height: 1.6; margin: 0 0 24px 0;">
      Your interview session has been evaluated by our AI assessment engine. Below is your comprehensive performance report with detailed scores and personalized feedback.
    </p>

    <!-- Performance Summary -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom: 24px;">
      <tr>
        <td style="padding: 20px 24px; background: linear-gradient(135deg, #312e81, #1e1b4b); border-radius: 12px; border: 1px solid #3730a3; text-align: center;">
          <span style="display: block; font-size: 12px; color: #a5b4fc; text-transform: uppercase; letter-spacing: 1px;">Overall Performance</span>
          <span style="display: block; font-size: 48px; font-weight: 900; color: ${gradeColor}; margin: 8px 0 4px 0;">${Math.round(data.overallScore)}%</span>
          <span style="display: inline-block; padding: 4px 16px; font-size: 12px; font-weight: 700; color: ${gradeColor}; background: ${gradeColor}20; border-radius: 20px; letter-spacing: 0.5px;">${grade}</span>
        </td>
      </tr>
    </table>

    <!-- Dimension Scores Grid -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="8" style="margin-bottom: 24px;">
      <tr>
        ${scoreBox('Technical', data.technicalScore, '#10b981')}
        ${scoreBox('Communication', data.communicationScore, '#f59e0b')}
        ${data.emotionScore != null ? scoreBox('Confidence', data.emotionScore, '#06b6d4') : ''}
        ${data.voiceScore != null ? scoreBox('Voice & Clarity', data.voiceScore, '#ec4899') : ''}
      </tr>
    </table>

    <!-- Session Details -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background: #1e293b; border-radius: 12px; margin-bottom: 24px;">
      <tr>
        <td style="padding: 16px 24px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td style="padding: 4px 0; font-size: 12px; color: #94a3b8;">Candidate</td>
              <td style="padding: 4px 0; font-size: 13px; color: #f1f5f9; font-weight: 600; text-align: right;">${safeName} (${safeRoll})</td>
            </tr>
            <tr>
              <td style="padding: 4px 0; font-size: 12px; color: #94a3b8;">Interview Type</td>
              <td style="padding: 4px 0; font-size: 13px; color: #f1f5f9; font-weight: 600; text-align: right;">${safeType}${safeCompany ? ' | ' + safeCompany : ''}</td>
            </tr>
            <tr>
              <td style="padding: 4px 0; font-size: 12px; color: #94a3b8;">Difficulty</td>
              <td style="padding: 4px 0; font-size: 13px; color: #f1f5f9; font-weight: 600; text-align: right;">${safeDiff}</td>
            </tr>
            <tr>
              <td style="padding: 4px 0; font-size: 12px; color: #94a3b8;">Duration</td>
              <td style="padding: 4px 0; font-size: 13px; color: #f1f5f9; font-weight: 600; text-align: right;">${durationStr}</td>
            </tr>
            <tr>
              <td style="padding: 4px 0; font-size: 12px; color: #94a3b8;">Completed</td>
              <td style="padding: 4px 0; font-size: 13px; color: #f1f5f9; font-weight: 600; text-align: right;">${safeCompletedAt}</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>

    <!-- AI Feedback -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background: #1e293b; border-radius: 12px; margin-bottom: 24px;">
      <tr>
        <td style="padding: 20px 24px;">
          <p style="margin: 0 0 10px 0; font-size: 13px; font-weight: 700; color: #818cf8; text-transform: uppercase; letter-spacing: 0.5px;">AI Feedback Summary</p>
          <p style="margin: 0; font-size: 14px; color: #cbd5e1; line-height: 1.7;">${safeFeedback}</p>
        </td>
      </tr>
    </table>

    ${safeImprovements.length > 0 ? `
    <!-- Improvement Areas -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background: linear-gradient(135deg, #422006, #1c1917); border-radius: 12px; border: 1px solid #92400e40; margin-bottom: 24px;">
      <tr>
        <td style="padding: 16px 24px;">
          <p style="margin: 0 0 8px 0; font-size: 13px; font-weight: 700; color: #fbbf24;">Areas for Improvement</p>
          <ul style="margin: 0; padding: 0 0 0 16px; font-size: 13px; color: #fde68a; line-height: 1.8;">
            ${safeImprovements.map(i => '<li>' + i + '</li>').join('\n            ')}
          </ul>
        </td>
      </tr>
    </table>` : ''}

    <!-- CTA -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom: 24px;">
      <tr>
        <td align="center" style="padding: 16px 0;">
          <a href="${PLATFORM_URL}/interview/${safeInterviewId}/results" style="display: inline-block; padding: 14px 36px; background: linear-gradient(135deg, #6366f1, #4f46e5); color: #ffffff; font-size: 14px; font-weight: 700; text-decoration: none; border-radius: 10px; letter-spacing: 0.3px;">
            View Full Detailed Report
          </a>
        </td>
      </tr>
    </table>

    <p style="font-size: 13px; color: #64748b; margin: 0;">
      Best regards,<br />
      <strong style="color: #94a3b8;">Skillnox AI Assessment Engine</strong>
    </p>`;

  return {
    subject: `[Skillnox AI] Interview Results - ${grade} (${Math.round(data.overallScore)}%) | ${studentName}`.replace(/[\r\n]/g, ' '),
    html: baseLayout('Interview Results - Skillnox AI', body),
  };
}

// ─── Account Created Welcome & Login Credentials Email ───
export interface AccountCreatedEmailData {
  studentName: string;
  rollNumber: string;
  email: string;
  department: string;
  password: string;
}

export function buildAccountCreatedEmail(data: AccountCreatedEmailData): { subject: string; html: string } {
  const safeName = escapeHtml(data.studentName);
  const safeRoll = escapeHtml(data.rollNumber);
  const safeEmail = escapeHtml(data.email);
  const safeDept = escapeHtml(data.department);
  const safePass = escapeHtml(data.password);
  const body = `
    <p style="font-size: 16px; color: #f1f5f9; margin: 0 0 6px 0;">Dear <strong>${safeName}</strong>,</p>
    <p style="font-size: 14px; color: #94a3b8; line-height: 1.6; margin: 0 0 24px 0;">
      Welcome to <strong>Skillnox AI</strong> — the AI-powered placement simulation and skill assessment platform. Your candidate account has been successfully created by the placement cell.
    </p>

    <div style="background: linear-gradient(135deg, #1e293b, #0f172a); border: 1px solid #334155; border-radius: 12px; padding: 24px; margin-bottom: 24px;">
      <h3 style="margin: 0 0 16px 0; font-size: 14px; color: #818cf8; text-transform: uppercase; letter-spacing: 1px;">Your Login Credentials</h3>
      
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        <tr>
          <td style="padding: 8px 0; font-size: 13px; color: #94a3b8; width: 140px;">Candidate Name</td>
          <td style="padding: 8px 0; font-size: 14px; color: #f8fafc; font-weight: 600;">${safeName}</td>
        </tr>
        <tr>
          <td style="padding: 8px 0; font-size: 13px; color: #94a3b8;">Roll Number</td>
          <td style="padding: 8px 0; font-size: 14px; color: #818cf8; font-weight: 700;">${safeRoll}</td>
        </tr>
        <tr>
          <td style="padding: 8px 0; font-size: 13px; color: #94a3b8;">Department / Branch</td>
          <td style="padding: 8px 0; font-size: 14px; color: #f8fafc; font-weight: 600;">${safeDept}</td>
        </tr>
        <tr>
          <td style="padding: 8px 0; font-size: 13px; color: #94a3b8;">Registered Email</td>
          <td style="padding: 8px 0; font-size: 14px; color: #f8fafc; font-weight: 600;">${safeEmail}</td>
        </tr>
        <tr>
          <td style="padding: 8px 0; font-size: 13px; color: #94a3b8;">Login Password</td>
          <td style="padding: 8px 0; font-size: 14px; color: #10b981; font-weight: 700; font-family: monospace;">${safePass}</td>
        </tr>
      </table>
    </div>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom: 24px;">
      <tr>
        <td style="padding: 16px 20px; background: rgba(99, 102, 241, 0.1); border-radius: 12px; border: 1px solid rgba(99, 102, 241, 0.2);">
          <p style="margin: 0 0 8px 0; font-size: 13px; font-weight: 700; color: #a5b4fc;">Next Steps to Access Your Placement Slot</p>
          <ol style="margin: 0; padding: 0 0 0 18px; font-size: 13px; color: #c7d2fe; line-height: 1.8;">
            <li>Visit the portal at <a href="${PLATFORM_URL}" style="color: #818cf8; font-weight: 600;">${PLATFORM_URL}</a></li>
            <li>Log in using your <strong>Roll Number</strong> or <strong>Email</strong> and the password listed above</li>
            <li>Complete your profile setup and upload your resume</li>
            <li>Join your assigned placement slot waiting room prior to your interview time</li>
          </ol>
        </td>
      </tr>
    </table>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom: 24px;">
      <tr>
        <td align="center" style="padding: 12px 0;">
          <a href="${PLATFORM_URL}/login" style="display: inline-block; padding: 14px 36px; background: linear-gradient(135deg, #6366f1, #4f46e5); color: #ffffff; font-size: 14px; font-weight: 700; text-decoration: none; border-radius: 10px; letter-spacing: 0.3px;">
            Log In to Skillnox AI Portal
          </a>
        </td>
      </tr>
    </table>

    <p style="font-size: 13px; color: #64748b; margin: 0;">
      Best regards,<br />
      <strong style="color: #94a3b8;">Skillnox AI Placement Administration | Kitaghire</strong>
    </p>`;

  return {
    subject: `[Skillnox AI] Your Account Created - Login Credentials for ${data.studentName} (${data.rollNumber})`.replace(/[\r\n]/g, ' '),
    html: baseLayout('Account Created - Skillnox AI', body),
  };
}

// ─── Complete Account Created & Scheduled Interview Confirmation Email ───
export interface AccountAndScheduleEmailData {
  studentName: string;
  rollNumber: string;
  email: string;
  department: string;
  password: string;
  slotDateDisplay: string;
  slotTimeDisplay: string;
  portalUrl: string;
}

export function buildAccountAndInterviewScheduleEmail(data: AccountAndScheduleEmailData): { subject: string; html: string } {
  const safeName = escapeHtml(data.studentName);
  const safeRoll = escapeHtml(data.rollNumber);
  const safeEmail = escapeHtml(data.email);
  const safeDept = escapeHtml(data.department);
  const safePass = escapeHtml(data.password);
  const safeDate = escapeHtml(data.slotDateDisplay);
  const safeTime = escapeHtml(data.slotTimeDisplay);
  const safePortalUrl = escapeHtml(data.portalUrl);
  const body = `
    <p style="font-size: 16px; color: #f1f5f9; margin: 0 0 6px 0;">Dear <strong>${safeName}</strong>,</p>
    <p style="font-size: 14px; color: #94a3b8; line-height: 1.6; margin: 0 0 24px 0;">
      Welcome to <strong>Skillnox AI</strong> — an AI-driven Placement Assessment Subsystem powered by <strong>Kitaghire</strong>. Your student candidate portal account has been provisioned, and your upcoming placement mock interview session has been officially scheduled.
    </p>

    <!-- Account Credentials Card -->
    <div style="background: linear-gradient(135deg, #1e293b, #0f172a); border: 1px solid #334155; border-radius: 12px; padding: 24px; margin-bottom: 20px;">
      <h3 style="margin: 0 0 16px 0; font-size: 13px; color: #818cf8; text-transform: uppercase; letter-spacing: 1px;">🔐 Candidate Login Credentials</h3>
      
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        <tr>
          <td style="padding: 6px 0; font-size: 13px; color: #94a3b8; width: 140px;">Candidate Name</td>
          <td style="padding: 6px 0; font-size: 14px; color: #f8fafc; font-weight: 600;">${safeName}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Roll Number (User ID)</td>
          <td style="padding: 6px 0; font-size: 14px; color: #818cf8; font-weight: 700;">${safeRoll}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Department / Branch</td>
          <td style="padding: 6px 0; font-size: 14px; color: #f8fafc; font-weight: 600;">${safeDept}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Registered Email</td>
          <td style="padding: 6px 0; font-size: 14px; color: #f8fafc; font-weight: 600;">${safeEmail}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Default Password</td>
          <td style="padding: 6px 0; font-size: 14px; color: #10b981; font-weight: 700; font-family: monospace;">${safePass}</td>
        </tr>
      </table>
    </div>

    <!-- Interview Schedule Card -->
    <div style="background: linear-gradient(135deg, #1e1b4b, #0f172a); border: 1px solid #4338ca; border-radius: 12px; padding: 24px; margin-bottom: 24px;">
      <h3 style="margin: 0 0 16px 0; font-size: 13px; color: #a5b4fc; text-transform: uppercase; letter-spacing: 1px;">📅 Confirmed Interview Schedule</h3>
      
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        <tr>
          <td style="padding: 6px 0; font-size: 13px; color: #94a3b8; width: 140px;">Scheduled Date</td>
          <td style="padding: 6px 0; font-size: 14px; color: #fbbf24; font-weight: 700;">${safeDate}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">20-Min Slot Window</td>
          <td style="padding: 6px 0; font-size: 14px; color: #34d399; font-weight: 700;">${safeTime}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Assessment Topics</td>
          <td style="padding: 6px 0; font-size: 13px; color: #e2e8f0;">Foundational CS (OOPs, OS, Process vs Thread, C Data Types, SQL &amp; Arrays), Behavioral &amp; Communication Skills</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; font-size: 13px; color: #94a3b8;">Session Format</td>
          <td style="padding: 6px 0; font-size: 13px; color: #e2e8f0;">15 Questions / 20-Min Cap (AI Simulated Audio &amp; Video Interview)</td>
        </tr>
      </table>
    </div>

    <!-- Instructions -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom: 24px;">
      <tr>
        <td style="padding: 20px; background: rgba(99, 102, 241, 0.08); border-radius: 12px; border: 1px solid rgba(99, 102, 241, 0.2);">
          <p style="margin: 0 0 10px 0; font-size: 13px; font-weight: 700; color: #a5b4fc;">📌 Instructions for Joining Your Session:</p>
          <ol style="margin: 0; padding: 0 0 0 18px; font-size: 13px; color: #cbd5e1; line-height: 1.8;">
            <li>Access the portal domain: <a href="${safePortalUrl}" style="color: #818cf8; font-weight: 700;">${safePortalUrl}</a></li>
            <li>Log in using your <strong>Roll Number (${safeRoll})</strong> or <strong>Email</strong> and password (<code>${safePass}</code>).</li>
            <li>Join the online <strong>Waiting Room</strong> 5 minutes prior to your assigned slot time (<strong>${safeTime}</strong>).</li>
            <li>Ensure your camera and microphone permissions are enabled on your web browser.</li>
            <li>Upon finishing your session, your detailed evaluation report copy will be automatically emailed to you.</li>
          </ol>
        </td>
      </tr>
    </table>

    <!-- CTA Button -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom: 24px;">
      <tr>
        <td align="center" style="padding: 12px 0;">
          <a href="${safePortalUrl}/login" style="display: inline-block; padding: 15px 38px; background: linear-gradient(135deg, #6366f1, #4f46e5); color: #ffffff; font-size: 14px; font-weight: 800; text-decoration: none; border-radius: 10px; letter-spacing: 0.5px; box-shadow: 0 4px 14px rgba(99, 102, 241, 0.4);">
            Access Skillnox AI Portal &rarr;
          </a>
        </td>
      </tr>
    </table>

    <p style="font-size: 13px; color: #64748b; margin: 0; line-height: 1.5;">
      Best regards,<br />
      <strong style="color: #94a3b8;">Skillnox AI Placement Cell &amp; Technical Administration</strong><br />
      <span style="font-size: 12px; color: #475569;">A Subsystem of Kitaghire | <a href="https://kitaghire.in" style="color: #6366f1; text-decoration: none;">kitaghire.in</a></span>
    </p>`;

  return {
    subject: `[Skillnox AI] Account Created & Interview Scheduled - ${data.studentName} (${data.rollNumber})`.replace(/[\r\n]/g, ' '),
    html: baseLayout('Account Created & Interview Scheduled - Skillnox AI', body),
  };
}

