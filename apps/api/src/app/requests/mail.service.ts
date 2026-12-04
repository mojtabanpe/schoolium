import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';

export interface RequestNotice {
  fullName: string;
  contact: string;
  schoolName?: string;
  plan?: string;
  message?: string;
}

/**
 * Sends a notification to the site owner when a school submits a request.
 * Fully optional: if SMTP_* env is not set, it logs and does nothing (the request
 * is still stored in the DB). Supports any SMTP (Gmail app-password, Mailgun, etc.).
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter | null;

  constructor(private readonly config: ConfigService) {
    const host = this.config.get<string>('SMTP_HOST');
    const user = this.config.get<string>('SMTP_USER');
    const pass = this.config.get<string>('SMTP_PASS');
    this.transporter =
      host && user && pass
        ? nodemailer.createTransport({
            host,
            port: Number(this.config.get('SMTP_PORT') ?? 587),
            secure: this.config.get('SMTP_SECURE') === 'true',
            auth: { user, pass },
          })
        : null;
  }

  get enabled(): boolean {
    return this.transporter !== null;
  }

  async sendRequestNotice(r: RequestNotice): Promise<void> {
    if (!this.transporter) {
      this.logger.log('SMTP not configured — request saved, email skipped.');
      return;
    }
    const to = this.config.get<string>('MAIL_TO') ?? 'info@roomkit.ir';
    const from = this.config.get<string>('MAIL_FROM') ?? to;
    const lines = [
      `نام: ${r.fullName}`,
      `راه تماس: ${r.contact}`,
      r.schoolName ? `مدرسه: ${r.schoolName}` : '',
      r.plan ? `پلن: ${r.plan}` : '',
      '',
      'پیام:',
      r.message || '—',
    ].filter(Boolean);
    await this.transporter.sendMail({
      from,
      to,
      replyTo: r.contact,
      subject: `درخواست جدید سایت مدرسه — ${r.fullName}`,
      text: lines.join('\n'),
    });
    this.logger.log(`Request notice emailed to ${to}`);
  }
}
