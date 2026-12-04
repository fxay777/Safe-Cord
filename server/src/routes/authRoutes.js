const express = require('express');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const db = require('../db');
const { signToken, requireAuth } = require('../auth');
const { effectiveStatus } = require('../statusUtils');
const { sendTemplate, isSmtpConfigured } = require('../mailer');
const Codes = require('../emailCodes');
const { loginByAccount, loginByIp, recoveryByIp, clientIp, waitText } = require('../throttle');
const { PUBLIC_USER_COLUMNS, parseUserRow, getPublicUser, grantBadge, generateUniqueTag, getProfileForOthers, relatedUserIds } = require('../userUtils');

const router = express.Router();

const PALETTE = ['#2DD4BF', '#F0B429', '#818CF8', '#F87171', '#34D399', '#38BDF8'];
const MAX_CONNECTIONS = 6;
const ALLOWED_PLATFORMS = new Set(['discord', 'x', 'instagram', 'youtube', 'twitch', 'github', 'steam', 'tiktok', 'site']);
const STATUS_MODES = new Set(['online', 'idle', 'dnd', 'invisible']);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MIN_PASSWORD = 8;

function passwordProblem(password, user) {
  const p = String(password || '');
  if (p.length < MIN_PASSWORD) return `A senha precisa ter pelo menos ${MIN_PASSWORD} caracteres`;
  if (p.length > 200) return 'Senha longa demais';
  if (user && [user.username, user.email, (user.email || '').split('@')[0]].filter(Boolean).some((x) => p.toLowerCase() === String(x).toLowerCase())) {
    return 'A senha não pode ser igual ao seu nome ou e-mail';
  }
  if (/^(\d)\1+$|^(12345678|123456789|1234567890|password|qwerty123|abcdefgh)$/i.test(p)) return 'Essa senha é fácil demais de adivinhar';
  return '';
}

/** Gera, guarda (só o hash) e dispara um novo código de confirmação de e-mail. */
async function issueVerificationCode(user) {
  const { code, minutes } = Codes.issue(user.id, 'verify', user.email);
  return sendTemplate('verify', user.email, { username: user.display_name || user.username, code, minutes }); // { delivered, devCode }
}

/** Troca a senha, derruba todas as sessões antigas e avisa por e-mail. Devolve um token novo. */
async function setPassword(req, row, password, how) {
  const now = Date.now();
  db.prepare('UPDATE users SET password_hash = ?, sessions_valid_after = ? WHERE id = ?').run(bcrypt.hashSync(password, 12), Math.floor(now / 1000), row.id);
  req.app.get('io')?.in(`user:${row.id}`).disconnectSockets(true);
  if (row.email) sendTemplate('passwordChanged', row.email, { username: row.display_name || row.username, when: now, how }).catch((e) => console.error('Falha no aviso de senha alterada:', e.message));
  const user = getPublicUser(row.id);
  return { token: signToken(user), user };
}

const sendCodeError = (res, e) => res.status(e.status || 400).json({ error: e.message, code_state: e.code_state, attemptsLeft: e.attemptsLeft, retryAfter: e.retryAfter });

function sanitizeConnections(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((c) => c && typeof c === 'object')
    .filter((c) => ALLOWED_PLATFORMS.has(c.platform))
    .slice(0, MAX_CONNECTIONS)
    .map((c) => ({
      platform: c.platform,
      label: typeof c.label === 'string' ? c.label.trim().slice(0, 60) : '',
      url: typeof c.url === 'string' ? c.url.trim().slice(0, 300) : '',
    }))
    .filter((c) => c.label);
}

// A faixa vem inteira do resultado da busca (id, nome, artista, capa...) — aqui só
// garantimos que tem o mínimo necessário e limitamos o tamanho dos textos.
function sanitizeSpotifyTrack(raw) {
  if (raw === null) return null; // explicitamente removendo a música fixada
  if (!raw || typeof raw !== 'object' || !raw.id || !raw.name) return undefined; // formato inválido — ignora, mantém o que já tinha
  return {
    id: String(raw.id).slice(0, 64),
    name: String(raw.name).slice(0, 200),
    artists: typeof raw.artists === 'string' ? raw.artists.slice(0, 200) : '',
    album: typeof raw.album === 'string' ? raw.album.slice(0, 200) : '',
    image: typeof raw.image === 'string' ? raw.image.slice(0, 500) : null,
    preview_url: typeof raw.preview_url === 'string' ? raw.preview_url.slice(0, 500) : null,
    external_url: typeof raw.external_url === 'string' ? raw.external_url.slice(0, 500) : null,
  };
}

router.post('/register', async (req, res) => {
  const { username, password, email } = req.body || {};

  if (!username || username.length < 3 || username.length > 32) {
    return res.status(400).json({ error: 'O nome de usuário precisa ter de 3 a 32 caracteres' });
  }
  const weak = passwordProblem(password, { username, email });
  if (weak) return res.status(400).json({ error: weak });
  if (!/^[a-zA-Z0-9._-]+$/.test(username)) {
    return res.status(400).json({ error: 'O nome de usuário só pode ter letras, números, ponto, hífen e underline' });
  }
  if (!email || !EMAIL_RE.test(String(email).trim())) {
    return res.status(400).json({ error: 'Informe um email válido' });
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  const emailTaken = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(normalizedEmail);
  if (emailTaken) return res.status(409).json({ error: 'Esse email já está em uso' });

  // Diferente do antigo: o mesmo nome pode se repetir, o que identifica cada um é a tag (#0000).
  const tag = generateUniqueTag(username);
  if (!tag) return res.status(409).json({ error: 'Esse nome de usuário está cheio — escolha outro' });

  const id = uuidv4();
  const password_hash = bcrypt.hashSync(password, 12);
  const avatar_color = PALETTE[Math.floor(Math.random() * PALETTE.length)];

  try {
    db.prepare(
      `INSERT INTO users (id, username, tag, password_hash, avatar_color, display_name, avatar_url, banner_url,
                          bio, status, status_mode, email, email_verified, created_at)
       VALUES (?, ?, ?, ?, ?, '', NULL, NULL, '', 'offline', 'online', ?, 0, ?)`
    ).run(id, username, tag, password_hash, avatar_color, normalizedEmail, Date.now());
  } catch (e) {
    // Corrida rara: alguém pegou a mesma tag entre o sorteio e o insert
    return res.status(409).json({ error: 'Não foi possível criar a conta agora — tente de novo' });
  }

  // Os 100 primeiros ganham a insígnia de pioneiro — detalhe bobo mas dá vida ao perfil.
  const totalUsers = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  if (totalUsers <= 100) grantBadge(id, 'early');
  if (totalUsers === 1) grantBadge(id, 'founder');

  let verification = { delivered: false, devCode: null };
  try {
    verification = await issueVerificationCode({ id, username, email: normalizedEmail });
  } catch (e) {
    console.error('Falha ao enviar email de verificação:', e.message);
  }

  const user = getPublicUser(id);
  const token = signToken(user);
  res.status(201).json({
    token,
    user,
    verification: {
      required: true,
      emailDelivered: verification.delivered,
      devCode: verification.devCode, // só vem preenchido quando não há SMTP configurado
    },
  });
});

router.post('/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: 'Informe usuário e senha' });

  // Aceita login por "nome#1234", por email, ou só pelo nome quando ele for único.
  const identifier = String(username).trim();
  // Proteção contra quem fica chutando senha: por conta e por IP
  const accKey = identifier.toLowerCase(), ip = clientIp(req);
  const wait = Math.max(loginByAccount.blockedFor(accKey), loginByIp.blockedFor(ip));
  if (wait) return res.status(429).json({ error: `Muitas tentativas erradas. Tente de novo em ${waitText(wait)} ou use "Esqueci minha senha".`, retryAfter: wait });
  let row = null;

  if (identifier.includes('@')) {
    row = db.prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(identifier.toLowerCase());
  } else if (identifier.includes('#')) {
    const [name, tag] = identifier.split('#');
    row = db.prepare('SELECT * FROM users WHERE username = ? AND tag = ?').get(name.trim(), tag.trim());
  } else {
    const matches = db.prepare('SELECT * FROM users WHERE username = ?').all(identifier);
    if (matches.length > 1) {
      return res.status(409).json({ error: 'Existe mais de uma conta com esse nome — entre usando nome#0000 ou seu email' });
    }
    row = matches[0] || null;
  }

  if (!row || !bcrypt.compareSync(String(password), row.password_hash)) {
    loginByAccount.hit(accKey); loginByIp.hit(ip);
    return res.status(401).json({ error: 'Usuário ou senha inválidos' });
  }
  loginByAccount.reset(accKey);
  // Senha certa, mas a conta está suspensa/banida: mostra o motivo e até quando (sem entrar)
  const block = require('../sanctions').blockOf(row.id);
  if (block) return res.status(403).json({ error: require('../auth').blockText(block), code: 'ACCOUNT_BLOCKED', sanction: block });

  db.prepare('UPDATE users SET status = ? WHERE id = ?').run('online', row.id);
  const user = getPublicUser(row.id);
  const token = signToken(user);
  res.json({ token, user });
});

router.get('/me', requireAuth, (req, res) => {
  const user = getPublicUser(req.user.id);
  if (!user) return res.status(404).json({ error: 'Usuário não encontrado' });
  res.json({ user });
});

// --- Verificação de email ---

router.post('/verify-email', requireAuth, (req, res) => {
  const { code } = req.body || {};
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!row) return res.status(404).json({ error: 'Usuário não encontrado' });
  if (row.email_verified) return res.json({ user: getPublicUser(row.id), alreadyVerified: true });

  if (!code) return res.status(400).json({ error: 'Informe o código que enviamos por email' });
  try {
    Codes.consume(row.id, 'verify', code, row.email);
  } catch (e) {
    if (e instanceof Codes.CodeError) return sendCodeError(res, e);
    throw e;
  }

  db.prepare(
    'UPDATE users SET email_verified = 1 WHERE id = ?'
  ).run(row.id);
  grantBadge(row.id, 'verified');

  res.json({ user: getPublicUser(row.id) });
});

router.post('/resend-verification', requireAuth, async (req, res) => {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!row) return res.status(404).json({ error: 'Usuário não encontrado' });
  if (row.email_verified) return res.status(400).json({ error: 'Esse email já está verificado' });
  if (!row.email) return res.status(400).json({ error: 'Sua conta não tem email cadastrado' });

  try {
    const result = await issueVerificationCode(row);
    res.json({ emailDelivered: result.delivered, devCode: result.devCode, smtpConfigured: isSmtpConfigured() });
  } catch (e) {
    if (e instanceof Codes.CodeError) return sendCodeError(res, e);
    console.error('Falha ao reenviar verificação:', e.message);
    res.status(500).json({ error: 'Não foi possível enviar o email agora' });
  }
});

router.put('/me/email', requireAuth, async (req, res) => {
  const { email } = req.body || {};
  if (!email || !EMAIL_RE.test(String(email).trim())) {
    return res.status(400).json({ error: 'Informe um email válido' });
  }
  const normalized = String(email).trim().toLowerCase();
  const current = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  // Conta já confirmada: trocar o e-mail pede a senha (senão quem pegasse o aparelho trocava o e-mail e depois a senha)
  if (current.email_verified && !bcrypt.compareSync(String(req.body?.password || ''), current.password_hash)) {
    return res.status(403).json({ error: 'Digite sua senha atual para trocar o e-mail', code: 'PASSWORD_REQUIRED' });
  }
  if (normalized === String(current.email || '').toLowerCase()) return res.status(400).json({ error: 'Esse já é o seu e-mail' });

  const taken = db.prepare('SELECT id FROM users WHERE LOWER(email) = ? AND id != ?').get(normalized, req.user.id);
  if (taken) return res.status(409).json({ error: 'Esse email já está em uso' });

  db.prepare('UPDATE users SET email = ?, email_verified = 0 WHERE id = ?').run(normalized, req.user.id);
  db.prepare('DELETE FROM user_badges WHERE user_id = ? AND badge_id = ?').run(req.user.id, 'verified');

  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  let result = { delivered: false, devCode: null };
  try { result = await issueVerificationCode(row); } catch (e) { /* limite de envios ou SMTP fora: dá pra reenviar depois */ }

  res.json({ user: getPublicUser(req.user.id), emailDelivered: result.delivered, devCode: result.devCode });
});

// Atualiza os campos de texto do perfil. Foto e banner têm rotas próprias
// (POST /api/uploads/avatar e /api/uploads/banner) porque envolvem processamento
// de imagem (multer + sharp) — não fazem sentido como string JSON.
// --- Senha ---

// Esqueci minha senha (passo 1): manda um código pro e-mail da conta.
// A resposta é sempre a mesma, exista a conta ou não — assim ninguém descobre quais e-mails têm conta.
router.post('/forgot-password', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Digite o e-mail da sua conta' });
  const ip = clientIp(req);
  const wait = recoveryByIp.blockedFor(ip);
  if (wait) return res.status(429).json({ error: `Muitos pedidos seguidos. Tente de novo em ${waitText(wait)}.`, retryAfter: wait });
  recoveryByIp.hit(ip);

  const generic = { ok: true, message: 'Se existir uma conta com esse e-mail, enviamos um código para ele.' };
  const row = db.prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(email);
  if (!row) return res.json(generic);
  try {
    const { code, minutes } = Codes.issue(row.id, 'reset', email);
    const r = await sendTemplate('reset', email, { username: row.display_name || row.username, code, minutes });
    return res.json({ ...generic, devCode: r.devCode || undefined });
  } catch (e) {
    if (e instanceof Codes.CodeError && e.status === 429) return res.json(generic); // não revela que a conta existe
    console.error('Falha ao enviar código de senha:', e.message);
    return res.status(500).json({ error: 'Não foi possível enviar o e-mail agora. Tente de novo em instantes.' });
  }
});

// Esqueci minha senha (passo 2): código + senha nova → entra já logado, todos os outros aparelhos saem
router.post('/reset-password', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const { code, password } = req.body || {};
  const row = EMAIL_RE.test(email) ? db.prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(email) : null;
  if (!row) return res.status(400).json({ error: 'Código incorreto ou expirado. Peça um novo.', code_state: 'none' });
  const weak = passwordProblem(password, row);
  if (weak) return res.status(400).json({ error: weak, field: 'password' });
  try {
    Codes.consume(row.id, 'reset', code, email);
  } catch (e) {
    if (e instanceof Codes.CodeError) return sendCodeError(res, e);
    throw e;
  }
  // Recebeu o código no e-mail = o e-mail é dela
  if (!row.email_verified) { db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(row.id); grantBadge(row.id, 'verified'); }
  loginByAccount.reset(email);
  const block = require('../sanctions').blockOf(row.id);
  const out = await setPassword(req, row, password, 'reset');
  if (block) return res.status(403).json({ error: require('../auth').blockText(block), code: 'ACCOUNT_BLOCKED', sanction: block, passwordChanged: true });
  res.json(out);
});

// Trocar a senha nas configurações (pede a atual)
router.put('/me/password', requireAuth, async (req, res) => {
  const { current, password } = req.body || {};
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!bcrypt.compareSync(String(current || ''), row.password_hash)) return res.status(400).json({ error: 'A senha atual está errada', field: 'current' });
  if (String(current) === String(password)) return res.status(400).json({ error: 'A senha nova precisa ser diferente da atual', field: 'password' });
  const weak = passwordProblem(password, row);
  if (weak) return res.status(400).json({ error: weak, field: 'password' });
  res.json(await setPassword(req, row, password, 'settings'));
});

router.put('/me/profile', requireAuth, (req, res) => {
  const { display_name, bio, avatar_color, spotify_track, connections, pronouns, status_text, theme_primary, theme_secondary } = req.body || {};
  const isHex = (v) => typeof v === 'string' && /^#[0-9A-Fa-f]{6}$/.test(v);

  const safeDisplayName = typeof display_name === 'string' ? display_name.trim().slice(0, 40) : '';
  const safeBio = typeof bio === 'string' ? bio.trim().slice(0, 220) : '';
  const safeAvatarColor = typeof avatar_color === 'string' && /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/.test(avatar_color)
    ? avatar_color
    : null;
  const safeSpotifyTrack = spotify_track !== undefined ? sanitizeSpotifyTrack(spotify_track) : undefined;
  const safeConnections = connections !== undefined ? JSON.stringify(sanitizeConnections(connections)) : undefined;

  const current = db.prepare('SELECT spotify_track, connections, pronouns, status_text, theme_primary, theme_secondary FROM users WHERE id = ?').get(req.user.id);
  const safePronouns = typeof pronouns === 'string' ? pronouns.trim().slice(0, 24) : current.pronouns;
  const safeStatusText = typeof status_text === 'string' ? status_text.trim().slice(0, 80) : current.status_text;
  // null limpa o tema; cor inválida mantém a anterior
  const pickTheme = (value, prev) => (value === null ? null : isHex(value) ? value : prev);
  const safeThemePrimary = theme_primary !== undefined ? pickTheme(theme_primary, current.theme_primary) : current.theme_primary;
  const safeThemeSecondary = theme_secondary !== undefined ? pickTheme(theme_secondary, current.theme_secondary) : current.theme_secondary;

  db.prepare(
    `UPDATE users
     SET display_name = ?, bio = ?, avatar_color = COALESCE(?, avatar_color),
         spotify_track = ?, connections = ?, pronouns = ?, status_text = ?, theme_primary = ?, theme_secondary = ?
     WHERE id = ?`
  ).run(
    safeDisplayName,
    safeBio,
    safeAvatarColor,
    safeSpotifyTrack !== undefined ? (safeSpotifyTrack ? JSON.stringify(safeSpotifyTrack) : null) : current.spotify_track,
    safeConnections !== undefined ? safeConnections : current.connections,
    safePronouns,
    safeStatusText,
    safeThemePrimary,
    safeThemeSecondary,
    req.user.id
  );

  const updated = getPublicUser(req.user.id);
  // Avisa SÓ quem tem relação com você (amigos, quem divide servidor/conversa) e SEM o email.
  const io = req.app.get('io');
  if (io) {
    const others = getProfileForOthers(req.user.id);
    const rooms = [...relatedUserIds(req.user.id)].map((id) => `user:${id}`);
    if (rooms.length) io.to(rooms).emit('user:updated', { user: others });
  }
  res.json({ user: updated });
});

// Muda o status de presença escolhido (online/ausente/não incomodar/invisível) e avisa
// todo mundo em tempo real — invisível é reportado como offline pros outros, como no Discord.
router.put('/me/status', requireAuth, (req, res) => {
  const { status_mode } = req.body || {};
  if (!STATUS_MODES.has(status_mode)) {
    return res.status(400).json({ error: 'Status inválido' });
  }

  db.prepare('UPDATE users SET status_mode = ? WHERE id = ?').run(status_mode, req.user.id);

  const io = req.app.get('io');
  if (io) {
    io.emit('presence:update', { userId: req.user.id, status: effectiveStatus(status_mode, true) });
  }

  res.json({ user: getPublicUser(req.user.id) });
});

module.exports = router;
