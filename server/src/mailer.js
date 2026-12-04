const nodemailer = require('nodemailer');

// Envio de e-mails do BattleCord por SMTP — funciona com qualquer serviço de e-mail transacional
// (Amazon SES, Resend, Postmark, SendGrid, Brevo…) sem mudar código: só o .env.
// Sem SMTP configurado, o código aparece no console do servidor (modo desenvolvimento).
const SMTP_HOST = process.env.SMTP_HOST;
const SMTP_PORT = Number(process.env.SMTP_PORT || 587);
const SMTP_USER = process.env.SMTP_USER;
const SMTP_PASS = process.env.SMTP_PASS;
const MAIL_FROM = process.env.MAIL_FROM || 'BattleCord <nao-responda@battlecord.app>';
const MAIL_REPLY_TO = process.env.MAIL_REPLY_TO || process.env.CONTACT_EMAIL || undefined;
const IS_PROD = process.env.NODE_ENV === 'production';

const smtpConfigured = Boolean(SMTP_HOST && SMTP_USER && SMTP_PASS);

let transporter = null;
if (smtpConfigured) {
  transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_PORT === 465, // 465 usa TLS direto; 587 usa STARTTLS
    auth: { user: SMTP_USER, pass: SMTP_PASS },
  });
}

function isSmtpConfigured() {
  return smtpConfigured;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

const fmtWhen = (ms) => new Date(ms).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Modelo único: cabeçalho com a marca, texto, código opcional e rodapé de segurança. */
function layout({ preheader, title, paragraphs, code, codeNote, footer }) {
  const p = (t) => `<p style="margin:0 0 14px;color:#C5CFDD;font-size:15px;line-height:1.6;">${t}</p>`;
  return `<!doctype html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#070B14;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#070B14;padding:36px 16px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;">
        <tr><td style="padding:0 4px 18px;">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>
            <td style="width:30px;height:30px;background:#1E7BFF;border-radius:9px;color:#fff;font-weight:800;font-size:15px;text-align:center;vertical-align:middle;">B</td>
            <td style="padding-left:10px;font-size:18px;font-weight:750;color:#EEF3FB;letter-spacing:-0.3px;">BattleCord</td>
          </tr></table>
        </td></tr>
        <tr><td style="background:#111827;border:1px solid #1F2A3D;border-radius:20px;padding:30px 28px;">
          <h1 style="margin:0 0 16px;font-size:21px;line-height:1.3;color:#EEF3FB;font-weight:750;letter-spacing:-0.3px;">${escapeHtml(title)}</h1>
          ${paragraphs.map(p).join('')}
          ${code ? `
          <div style="margin:22px 0 10px;background:#070B14;border:1px solid #1F2A3D;border-radius:14px;padding:20px;text-align:center;">
            <div style="font-size:34px;letter-spacing:10px;font-weight:800;color:#5AA2FF;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;padding-left:10px;">${escapeHtml(code)}</div>
          </div>
          <p style="margin:0;color:#7F90AE;font-size:13px;line-height:1.55;text-align:center;">${codeNote}</p>` : ''}
        </td></tr>
        <tr><td style="padding:18px 6px 0;color:#5F6F8A;font-size:12px;line-height:1.6;">
          ${footer}<br><br>
          A equipe do BattleCord nunca pede sua senha ou seus códigos por mensagem, ligação ou e-mail.
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

const TEMPLATES = {
  verify: ({ username, code, minutes }) => ({
    subject: `${code} é o seu código do BattleCord`,
    preheader: `Seu código para confirmar o e-mail é ${code}`,
    title: 'Confirme seu e-mail',
    paragraphs: [`Oi, <strong style="color:#EEF3FB;">${escapeHtml(username)}</strong>! Digite o código abaixo no BattleCord para confirmar que este e-mail é seu.`],
    code,
    codeNote: `O código vale por ${minutes} minutos.`,
    footer: 'Não criou uma conta no BattleCord? Pode ignorar este e-mail — sem o código, ninguém confirma a conta.',
    text: `Oi, ${username}!\n\nSeu código para confirmar o e-mail no BattleCord é: ${code}\nEle vale por ${minutes} minutos.\n\nNão criou uma conta? Pode ignorar este e-mail.`,
  }),
  reset: ({ username, code, minutes }) => ({
    subject: `${code} é o seu código para redefinir a senha`,
    preheader: `Use ${code} para criar uma senha nova no BattleCord`,
    title: 'Redefinir sua senha',
    paragraphs: [`Oi, <strong style="color:#EEF3FB;">${escapeHtml(username)}</strong>! Alguém pediu para redefinir a senha da sua conta. Se foi você, use o código abaixo.`],
    code,
    codeNote: `O código vale por ${minutes} minutos e só pode ser usado uma vez.`,
    footer: 'Não pediu isso? Ignore este e-mail: sua senha continua a mesma. Se receber vários desses sem ter pedido, troque sua senha por segurança.',
    text: `Oi, ${username}!\n\nSeu código para redefinir a senha do BattleCord é: ${code}\nEle vale por ${minutes} minutos e só pode ser usado uma vez.\n\nNão pediu isso? Ignore este e-mail: sua senha continua a mesma.`,
  }),
  passwordChanged: ({ username, when, how }) => ({
    subject: 'Sua senha do BattleCord foi alterada',
    preheader: `A senha da sua conta foi alterada em ${fmtWhen(when)}`,
    title: 'Sua senha foi alterada',
    paragraphs: [
      `Oi, <strong style="color:#EEF3FB;">${escapeHtml(username)}</strong>! A senha da sua conta foi alterada em <strong style="color:#EEF3FB;">${fmtWhen(when)}</strong> (horário de Brasília) ${how === 'reset' ? 'usando um código enviado para este e-mail' : 'nas configurações do app'}.`,
      'Por segurança, todos os aparelhos conectados na sua conta foram desconectados.',
    ],
    footer: 'Não foi você? Use "Esqueci minha senha" no BattleCord agora para criar uma senha nova e fale com a equipe.',
    text: `Oi, ${username}!\n\nA senha da sua conta do BattleCord foi alterada em ${fmtWhen(when)} (horário de Brasília).\nTodos os aparelhos conectados foram desconectados.\n\nNão foi você? Use "Esqueci minha senha" no BattleCord agora.`,
  }),
};

/**
 * Envia um e-mail de um dos modelos. Retorna { delivered, devCode }.
 * devCode (o código na tela) só existe sem SMTP e fora de produção — em produção sem SMTP o envio falha,
 * porque mostrar o código na tela deixaria qualquer um confirmar ou recuperar contas alheias.
 */
async function sendTemplate(kind, to, data) {
  const t = TEMPLATES[kind](data);
  if (!smtpConfigured) {
    console.log('\n──────────────────────────────────────────');
    console.log(`[email] SMTP não configurado — ${IS_PROD ? 'NÃO ENVIADO' : 'modo desenvolvimento'}`);
    console.log(`    Para: ${to}`);
    console.log(`    Assunto: ${t.subject}`);
    console.log('    (configure SMTP_HOST/SMTP_USER/SMTP_PASS no .env pra enviar de verdade — veja EMAIL.md)');
    console.log('──────────────────────────────────────────\n');
    if (IS_PROD) throw new Error('SMTP não configurado');
    return { delivered: false, devCode: data.code || null };
  }
  await transporter.sendMail({
    from: MAIL_FROM,
    to,
    replyTo: MAIL_REPLY_TO,
    subject: t.subject,
    text: t.text,
    html: layout(t),
    headers: { 'X-Entity-Ref-ID': `${kind}-${Date.now()}` }, // evita o Gmail agrupar códigos diferentes na mesma conversa
  });
  return { delivered: true, devCode: null };
}

// Compatibilidade com quem ainda chama o nome antigo
const sendVerificationEmail = ({ to, username, code }) => sendTemplate('verify', to, { username, code, minutes: 30 });

module.exports = { sendTemplate, sendVerificationEmail, isSmtpConfigured, layout, TEMPLATES };
