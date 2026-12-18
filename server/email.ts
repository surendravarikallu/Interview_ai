import nodemailer, { type Transporter } from 'nodemailer';
import dns from 'dns';
import { cacheGetRaw, cacheIncr, cacheSetJson, isAiKeyInCooldown, markAiKeyCooldown } from './redis';

dns.setDefaultResultOrder('ipv4first');

export interface SendEmailOptions {
  to: string;
  subject: string;
  html: string;
  text?: string;
  idempotencyKey?: string;
}

let currentBrevoKeyIndex = 0;
let pooledSmtpTransporter: Transporter | null = null;

function getPooledSmtpTransporter(smtpHost: string, smtpPort: number, smtpUser: string, smtpPass: string): Transporter {
  if (!pooledSmtpTransporter) {
    pooledSmtpTransporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465,
      pool: true,
      maxConnections: 5,
      maxMessages: 100,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
    });
  }
  return pooledSmtpTransporter;
}

function getBrevoApiKeys(): string[] {
  const rawKeys = process.env.BREVO_API_KEYS || process.env.BREVO_API_KEY || '';
  return rawKeys
    .split(',')
    .map(k => k.trim())
    .filter(k => k.length > 0);
}

export async function sendEmail(options: SendEmailOptions): Promise<boolean> {
  const recipient = (options.to || '').trim();
  if (!recipient || recipient.toLowerCase().endsWith('@students.local')) {
    return true; // Skip local synthetic placeholder emails silently
  }

  if (options.idempotencyKey) {
    const alreadySent = await cacheGetRaw(`email:sent:${options.idempotencyKey}`);
    if (alreadySent) {
      return true;
    }
  }

  const apiKeys = getBrevoApiKeys();
  const smtpHost = process.env.SMTP_HOST || '';
  const smtpPort = parseInt(process.env.SMTP_PORT || '587', 10);
  const smtpUser = process.env.SMTP_USER || '';
  const senderEmail = (process.env.SENDER_EMAIL || 'no-reply@kitaghire.in').replace(/[\r\n]+/g, ' ').trim();
  const senderName = (process.env.SENDER_NAME || 'Skillnox AI').replace(/[\r\n]+/g, ' ').trim();
  const safeSubject = (options.subject || '').replace(/[\r\n]+/g, ' ').trim();

  const markIdempotent = () => {
    if (options.idempotencyKey) {
      void cacheSetJson(`email:sent:${options.idempotencyKey}`, { sentAt: Date.now() }, 86400);
    }
  };

  // Method 1: Brevo HTTP REST API with Multi-Key Cluster Round-Robin & Redis Cooldown Failover
  if (apiKeys.length > 0) {
    const totalKeys = apiKeys.length;
    const redisCounter = await cacheIncr('email:brevo:rot', 86400);
    const startIndex = redisCounter !== null ? (redisCounter - 1) % totalKeys : currentBrevoKeyIndex % totalKeys;

    for (let attempt = 0; attempt < totalKeys; attempt++) {
      const selectedKeyIndex = (startIndex + attempt) % totalKeys;
      const apiKey = apiKeys[selectedKeyIndex];
      if (await isAiKeyInCooldown('brevo', apiKey)) {
        continue;
      }
      const keySnippet = apiKey.substring(0, 12) + '...' + apiKey.slice(-6);

      try {
        const response = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json',
            'api-key': apiKey,
          },
          body: JSON.stringify({
            sender: { name: senderName, email: senderEmail },
            to: [{ email: recipient }],
            subject: safeSubject,
            htmlContent: options.html,
            textContent: options.text || safeSubject,
          }),
          signal: AbortSignal.timeout(10000),
        });

        if (response.ok) {
          const data: any = await response.json().catch(() => ({}));
          console.log(`[EMAIL SUCCESS via Brevo API Key #${selectedKeyIndex + 1} (${keySnippet})] Sent to ${recipient} | MessageID: ${data.messageId || 'OK'}`);
          currentBrevoKeyIndex = (selectedKeyIndex + 1) % totalKeys;
          markIdempotent();
          return true;
        }

        const errorText = await response.text();
        console.warn(`[WARN] Brevo API Key #${selectedKeyIndex + 1} (${keySnippet}) returned HTTP ${response.status}: ${errorText}`);

        // Do not retry non-retryable payload errors across keys or SMTP
        if (response.status === 400 || response.status === 422) {
          return false;
        }

        if (response.status === 401 || response.status === 402 || response.status === 403 || response.status === 429) {
          await markAiKeyCooldown('brevo', apiKey, response.status === 429 ? 60 : 300);
        }

        // If quota exceeded (402) or rate limit (429) or auth/server error, try the next key
        if (attempt < totalKeys - 1) {
          console.log(`[Brevo Failover] Switching to next available Brevo API key...`);
        }
      } catch (apiError: any) {
        console.warn(`[WARN] Brevo API Key #${selectedKeyIndex + 1} (${keySnippet}) network error:`, apiError?.message || apiError);
        if (attempt < totalKeys - 1) {
          console.log(`[Brevo Failover] Switching to next available Brevo API key...`);
        }
      }
    }
    console.warn('[WARN] All Brevo API keys exhausted or failed. Attempting Nodemailer SMTP fallback...');
  }

  // Method 2: Pooled Nodemailer SMTP Fallback
  const smtpPass = process.env.SMTP_PASS || process.env.SMTP_PASSWORD || '';
  if (smtpHost && smtpUser && smtpPass) {
    try {
      const transporter = getPooledSmtpTransporter(smtpHost, smtpPort, smtpUser, smtpPass);

      const info = await transporter.sendMail({
        from: `"${senderName}" <${senderEmail}>`,
        to: recipient,
        subject: safeSubject,
        html: options.html,
        text: options.text || safeSubject,
      });
      console.log(`[EMAIL SUCCESS via Nodemailer SMTP] Sent to ${recipient}, Message ID: ${info.messageId}`);
      markIdempotent();
      return true;
    } catch (smtpError) {
      console.error('[EMAIL ERROR] Failed to send email via SMTP:', smtpError);
      return false;
    }
  }

  console.error('[EMAIL ERROR] No email service credentials configured in environment variables.');
  return false;
}
