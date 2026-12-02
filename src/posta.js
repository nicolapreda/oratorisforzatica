// Invio delle email (recupero password, in futuro gli avvisi).
// Si configura nel file .env con SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS e MAIL_DA.

const nodemailer = require('nodemailer');

// POSTA_SU_FILE serve solo per le prove in locale: le email finiscono in un file invece di partire.
const suFile = process.env.POSTA_SU_FILE || null;
const attiva = Boolean(suFile || (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS));
const porta = Number(process.env.SMTP_PORT) || 465;
const trasporto = attiva && !suFile
  ? nodemailer.createTransport({
    host: process.env.SMTP_HOST, port: porta, secure: porta === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  })
  : null;

async function invia({ a, oggetto, testo }) {
  if (!attiva) throw new Error('Posta non configurata');
  if (suFile) return require('node:fs').appendFileSync(suFile, `${JSON.stringify({ a, oggetto, testo })}\n`);
  await trasporto.sendMail({
    from: process.env.MAIL_DA || `U.S.O. Sforzatica <${process.env.SMTP_USER}>`,
    to: a, subject: oggetto, text: testo,
  });
}

module.exports = { invia, attiva };
