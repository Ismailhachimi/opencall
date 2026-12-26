import { Inject, Injectable, Logger } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import { CONFIG, type Config } from './config.js';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  button: { label: string; url: string };
  /** Small print under the button. */
  footer: string;
}
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export { speaksFrench } from '@opencall/contracts';

/** Sends emails when the server has an SMTP address. Without one, invitations are links to copy. */
@Injectable()
export class Mailer {
  private readonly log = new Logger(Mailer.name);
  private readonly transport?: Transporter;

  constructor(@Inject(CONFIG) private readonly config: Config) {
    if (config.SMTP_URL) {
      this.transport = createTransport(config.SMTP_URL, {
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
      } as object);
    }
  }

  get enabled() {
    return !!this.transport;
  }

  /** Whether the mail server answers and lets us in, without sending anything. Never throws. */
  async ready(): Promise<boolean> {
    if (!this.transport) return false;
    try {
      await this.transport.verify();
      return true;
    } catch (error) {
      this.log.warn(`The mail server does not answer: ${(error as Error).message}`);
      return false;
    }
  }

  /** Tells whether the email left. Never throws: no feature should fail because of an email. */
  async send(mail: Mail): Promise<boolean> {
    if (!this.transport) return false;
    // One line, whatever people typed in their names.
    const subject = mail.subject.replace(/\s+/g, ' ').slice(0, 150);
    try {
      await this.transport.sendMail({
        from: this.config.EMAIL_FROM,
        to: mail.to,
        subject,
        text: `${mail.text}\n\n${mail.button.label}: ${mail.button.url}\n\n${mail.footer}\n`,
        html: page({ ...mail, subject }),
      });
      return true;
    } catch (error) {
      this.log.warn(`An email did not leave: ${(error as Error).message}`);
      return false;
    }
  }
}

/** Email programs know neither our stylesheet nor flexbox: tables and inline styles only. */
function page({ subject, text, button, footer }: Mail): string {
  const font = "font-family:Archivo,'Helvetica Neue',Arial,sans-serif;color:#14130f";
  return `<!doctype html><html><body style="margin:0;background:#f6f6f3">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff">
<tr><td style="background:#ffd500;padding:18px 28px;font-size:20px;font-weight:800;${font}">OpenCall</td></tr>
<tr><td style="padding:28px;font-size:16px;line-height:1.5;${font}">
<h1 style="margin:0 0 12px;font-size:22px;line-height:1.25">${escapeHtml(subject)}</h1>
<p style="margin:0 0 24px">${escapeHtml(text)}</p>
<a href="${escapeHtml(button.url)}" style="display:inline-block;background:#14130f;color:#ffffff;padding:12px 20px;border-radius:5px;font-weight:600;text-decoration:none">${escapeHtml(button.label)}</a>
<p style="margin:24px 0 0;font-size:14px;color:#65645c">${escapeHtml(footer)}</p>
</td></tr></table></td></tr></table></body></html>`;
}
