// Verificação de e-mail e senha no padrão profissional.
// Rode com: EMAIL_CODE_COOLDOWN_MS=300 LOGIN_MAX_FAILS=5 RECOVERY_MAX_PER_IP=14
const { io } = require('socket.io-client');
const path = require('path');
const B = 'http://localhost:4000/api';
let n = 0, fails = 0;
const ok = (c, l) => { n++; console.log(`${n}) ${l}: ${c ? 'OK' : 'FALHOU'}`); if (!c) fails++; };
const req = async (m, p, body, t) => { const r = await fetch(B + p, { method: m, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: body ? JSON.stringify(body) : undefined }); let d = {}; try { d = await r.json(); } catch {} return { s: r.status, d }; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = () => Math.random().toString(36).slice(2, 7);
const connect = (token) => new Promise((resolve) => {
  const s = io('http://localhost:4000', { auth: { token }, transports: ['websocket'], reconnection: false });
  s.on('connect', () => resolve({ s, ok: true }));
  s.on('connect_error', (e) => resolve({ s, ok: false, err: e.message }));
});

(async () => {
  // ── cadastro: senha fraca
  const name = 'ana' + rnd(), email = `${name}@t.com`;
  ok((await req('POST', '/auth/register', { username: name, password: 'curta1', email })).s === 400, 'senha com menos de 8 caracteres é recusada');
  ok(/igual ao seu nome/.test((await req('POST', '/auth/register', { username: name, password: name, email })).d.error), 'senha igual ao nome é recusada');
  ok(/fácil demais/.test((await req('POST', '/auth/register', { username: name, password: '12345678', email })).d.error), 'senha óbvia (12345678) é recusada');
  const reg = await req('POST', '/auth/register', { username: name, password: 'senha123', email });
  const T = reg.d.token, first = reg.d.verification.devCode;
  ok(reg.s === 201 && /^\d{6}$/.test(first), 'cadastro manda código de 6 números');

  // código não fica em texto no banco
  const Database = require(path.join(__dirname, '..', 'node_modules', 'better-sqlite3'));
  const dbf = new Database(path.join(__dirname, '..', 'battlecord.db'), { readonly: true });
  const stored = dbf.prepare("SELECT code_hash FROM email_codes WHERE email = ? AND purpose = 'verify'").get(email);
  const legacy = dbf.prepare('SELECT verification_code FROM users WHERE email = ?').get(email);
  ok(stored && stored.code_hash.length === 64 && !stored.code_hash.includes(first) && !legacy.verification_code, 'no banco fica só o hash do código (nada em texto)');

  // ── tentativas
  const wrong = first === '000000' ? '111111' : '000000';
  const w1 = await req('POST', '/auth/verify-email', { code: wrong }, T);
  ok(w1.s === 400 && w1.d.attemptsLeft === 4 && /mais 4 tentativas/.test(w1.d.error), 'código errado diz quantas tentativas sobram');
  for (let i = 0; i < 4; i++) await req('POST', '/auth/verify-email', { code: wrong }, T);
  const locked = await req('POST', '/auth/verify-email', { code: first }, T);
  ok(locked.s === 400 && locked.d.code_state === 'locked', 'depois de 5 erros nem o código certo vale (precisa pedir outro)');

  // ── reenviar: espera mínima e código antigo deixa de valer
  await wait(350);
  const r1 = await req('POST', '/auth/resend-verification', null, T);
  const tooSoon = await req('POST', '/auth/resend-verification', null, T);
  ok(r1.s === 200 && tooSoon.s === 429 && tooSoon.d.retryAfter > 0, 'reenviar tem espera mínima entre um e outro');
  await wait(350);
  const r2 = await req('POST', '/auth/resend-verification', null, T);
  ok(r1.d.devCode === r2.d.devCode || (await req('POST', '/auth/verify-email', { code: r1.d.devCode }, T)).s === 400, 'pedir código novo invalida o anterior');
  const v = await req('POST', '/auth/verify-email', { code: r2.d.devCode }, T);
  ok(v.s === 200 && v.d.user.email_verified, 'código certo confirma o e-mail');

  // limite por hora (cadastro + 2 reenvios = 3; mais 2 = 5; o 6º é recusado)
  const name2 = 'bia' + rnd();
  const reg2 = await req('POST', '/auth/register', { username: name2, password: 'senha123', email: `${name2}@t.com` });
  let last;
  for (let i = 0; i < 5; i++) { await wait(330); last = await req('POST', '/auth/resend-verification', null, reg2.d.token); }
  ok(last.s === 429 && /muitos códigos/.test(last.d.error), 'no máximo 5 códigos por hora (ninguém usa pra mandar spam)');

  // ── trocar e-mail de conta confirmada pede a senha
  ok((await req('PUT', '/auth/me/email', { email: `novo${rnd()}@t.com` }, T)).d.code === 'PASSWORD_REQUIRED', 'trocar e-mail de conta confirmada pede a senha');

  // ── esqueci minha senha
  const fakeR = await req('POST', '/auth/forgot-password', { email: 'ninguem-aqui@t.com' });
  const realR = await req('POST', '/auth/forgot-password', { email });
  ok(fakeR.s === 200 && realR.s === 200 && fakeR.d.message === realR.d.message, 'resposta igual exista ou não a conta (não revela quem tem conta)');
  const resetCode = realR.d.devCode;
  const old = await connect(T);
  ok(old.ok, 'sessão antiga conectada antes de trocar a senha');
  ok(/fácil demais/.test((await req('POST', '/auth/reset-password', { email, code: resetCode, password: '11111111' })).d.error), 'senha nova fraca é recusada');
  ok((await req('POST', '/auth/reset-password', { email, code: '999999' === resetCode ? '888888' : '999999', password: 'NovaSenha#2026' })).d.attemptsLeft === 4, 'código de recuperação errado conta tentativa');
  const rp = await req('POST', '/auth/reset-password', { email, code: resetCode, password: 'NovaSenha#2026' });
  await wait(400);
  ok(rp.s === 200 && rp.d.token, 'código certo: senha trocada e já entra');
  ok(!old.s.connected, 'aparelho que estava conectado cai na hora');
  const oldTok = await req('GET', '/auth/me', null, T);
  ok(oldTok.s === 401 && oldTok.d.code === 'SESSION_REVOKED', 'login antigo deixa de valer (todos os aparelhos saem)');
  const oldSock = await connect(T);
  ok(!oldSock.ok && oldSock.err === 'session_revoked', 'login antigo nem conecta ao vivo');
  ok((await req('GET', '/auth/me', null, rp.d.token)).s === 200, 'o login novo funciona');
  ok((await req('POST', '/auth/reset-password', { email, code: resetCode, password: 'OutraSenha#2026' })).s === 400, 'o mesmo código não serve duas vezes');
  ok((await req('POST', '/auth/login', { username: email, password: 'senha123' })).s === 401 && (await req('POST', '/auth/login', { username: email, password: 'NovaSenha#2026' })).s === 200, 'senha antiga não entra mais; a nova entra');

  // conta não confirmada que recupera a senha fica confirmada (o código chegou no e-mail)
  await wait(350);
  const r3 = await req('POST', '/auth/forgot-password', { email: `${name2}@t.com` });
  const rp2 = await req('POST', '/auth/reset-password', { email: `${name2}@t.com`, code: r3.d.devCode, password: 'Bia#senha2026' });
  ok(rp2.s === 200 && rp2.d.user.email_verified, 'recuperar a senha também confirma o e-mail');

  // ── trocar senha nas configurações
  const T2 = rp.d.token;
  await wait(1100); // tokens são por segundo
  ok((await req('PUT', '/auth/me/password', { current: 'errada123', password: 'Mais#Nova2026' }, T2)).d.field === 'current', 'trocar senha pede a atual correta');
  ok((await req('PUT', '/auth/me/password', { current: 'NovaSenha#2026', password: 'NovaSenha#2026' }, T2)).s === 400, 'senha nova igual à atual é recusada');
  const ch = await req('PUT', '/auth/me/password', { current: 'NovaSenha#2026', password: 'Mais#Nova2026' }, T2);
  ok(ch.s === 200 && (await req('GET', '/auth/me', null, ch.d.token)).s === 200 && (await req('GET', '/auth/me', null, T2)).s === 401, 'troca nas configurações: este aparelho continua, os outros saem');

  // ── login: chute de senha
  for (let i = 0; i < 5; i++) await req('POST', '/auth/login', { username: email, password: 'chute' + i });
  const thr = await req('POST', '/auth/login', { username: email, password: 'Mais#Nova2026' });
  ok(thr.s === 429 && /Muitas tentativas/.test(thr.d.error), 'depois de várias senhas erradas, o login trava por um tempo (mesmo com a senha certa)');
  ok((await req('POST', '/auth/login', { username: `${name2}@t.com`, password: 'Bia#senha2026' })).s === 200, 'trava só a conta atacada, as outras entram normal');

  // ── esqueci a senha: limite por IP
  let lastF;
  for (let i = 0; i < 12; i++) lastF = await req('POST', '/auth/forgot-password', { email: `x${i}@t.com` });
  ok(lastF.s === 429, '"Esqueci minha senha" tem limite de pedidos por IP');

  [old, oldSock].forEach((x) => x.s.close());
  dbf.close();
  console.log(fails ? `\n${fails} FALHA(S)` : '\nTUDO OK');
  process.exit(fails ? 1 : 0);
})();
