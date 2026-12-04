// Testa o envio de e-mails: confere a conexão com o servidor SMTP e manda os 3 modelos pro endereço informado.
//   npm run test-email -- seu@email.com
require('dotenv').config();
const nodemailer = require('nodemailer');
const { sendTemplate, isSmtpConfigured } = require('../src/mailer');

(async () => {
  const to = process.argv[2];
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    console.log('Uso: npm run test-email -- seu@email.com');
    process.exit(1);
  }
  if (!isSmtpConfigured()) {
    console.log('✗ SMTP não configurado. Preencha SMTP_HOST, SMTP_USER e SMTP_PASS no .env (veja EMAIL.md).');
    process.exit(1);
  }
  const from = process.env.MAIL_FROM || '';
  console.log(`Servidor: ${process.env.SMTP_HOST}:${process.env.SMTP_PORT || 587}`);
  console.log(`Remetente: ${from}`);
  try {
    const port = Number(process.env.SMTP_PORT || 587);
    await nodemailer.createTransport({ host: process.env.SMTP_HOST, port, secure: port === 465, auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } }).verify();
    console.log('✓ Conectou e o login no SMTP funcionou');
  } catch (e) {
    console.log(`✗ Não conectou no SMTP: ${e.message}`);
    console.log('  Confira SMTP_HOST, SMTP_PORT, SMTP_USER e SMTP_PASS.');
    process.exit(1);
  }
  const domain = (from.match(/@([^>\s]+)/) || [])[1];
  if (/gmail\.com|hotmail\.|outlook\.|yahoo\./i.test(domain || '')) {
    console.log('! O remetente é um e-mail pessoal. Serve pra testar; pra lançar use um domínio seu (veja EMAIL.md).');
  }
  for (const [kind, data] of [
    ['verify', { username: 'Teste', code: '123456', minutes: 30 }],
    ['reset', { username: 'Teste', code: '654321', minutes: 15 }],
    ['passwordChanged', { username: 'Teste', when: Date.now(), how: 'settings' }],
  ]) {
    try { await sendTemplate(kind, to, data); console.log(`✓ Enviado: ${kind}`); } catch (e) { console.log(`✗ Falhou (${kind}): ${e.message}`); process.exitCode = 1; }
  }
  console.log(`\nAbra a caixa de ${to}. Se caiu no spam, faltam os registros SPF/DKIM/DMARC do domínio (EMAIL.md, passo 3).`);
  console.log('No Gmail: abra o e-mail → ⋮ → "Mostrar original" → SPF, DKIM e DMARC devem dizer PASS.');
})();
