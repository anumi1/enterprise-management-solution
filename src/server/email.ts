import nodemailer, { type Transporter } from "nodemailer"

let transporter: Transporter | null = null

/** Email is sent only when an SMTP host is configured. Otherwise notifications stay in-app. */
export function smtpConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST)
}

function getTransporter(): Transporter {
  if (!transporter) {
    const port = Number(process.env.SMTP_PORT ?? 587)
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? "" }
        : undefined,
    })
  }
  return transporter
}

export async function sendEmail(to: string, subject: string, text: string): Promise<void> {
  await getTransporter().sendMail({
    from: process.env.SMTP_FROM ?? process.env.SMTP_USER ?? "notifications@localhost",
    to,
    subject,
    text,
  })
}
