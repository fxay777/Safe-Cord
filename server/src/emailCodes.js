// Códigos enviados por e-mail (confirmar e-mail, redefinir senha) do jeito que as empresas fazem:
// - gerados com o sorteio criptográfico do sistema (crypto.randomInt), não Math.random
// - no banco fica só um HMAC do código: quem copiar o banco não consegue usar
// - no máximo 5 tentativas por código; errou tudo, precisa pedir outro
// - 1 minuto entre envios e no máximo 5 por hora para cada conta (ninguém usa o BattleCord pra mandar spam)
// - pedir um código novo invalida o anterior; usar invalida na hora
const crypto = require('crypto');
const db = require('./db');
const { JWT_SECRET } = require('./auth');

const PURPOSES = {
  verify: { ttlMin: 30 },
  reset: { ttlMin: 15 },
};
const MAX_ATTEMPTS = 5;
const COOLDOWN_MS = Number(process.env.EMAIL_CODE_COOLDOWN_MS || 60 * 1000);
const MAX_PER_HOUR = Number(process.env.EMAIL_CODE_MAX_PER_HOUR || 5);

db.exec(`
CREATE TABLE IF NOT EXISTS email_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_email_codes_user ON email_codes(user_id, purpose, created_at);
`);
// O sistema antigo guardava o código em texto na tabela users: apaga
db.prepare('UPDATE users SET verification_code = NULL WHERE verification_code IS NOT NULL').run();

const hash = (userId, purpose, code) => crypto.createHmac('sha256', JWT_SECRET).update(`${purpose}:${userId}:${code}`).digest('hex');

class CodeError extends Error {
  constructor(message, status = 400, extra = {}) { super(message); this.status = status; Object.assign(this, extra); }
}

/** Pode mandar mais um código agora? Lança CodeError(429) se não. */
function checkSendLimits(userId, purpose) {
  const now = Date.now();
  const last = db.prepare('SELECT created_at FROM email_codes WHERE user_id = ? AND purpose = ? ORDER BY created_at DESC LIMIT 1').get(userId, purpose);
  if (last && now - last.created_at < COOLDOWN_MS) {
    const s = Math.ceil((COOLDOWN_MS - (now - last.created_at)) / 1000);
    throw new CodeError(`Espere ${s}s antes de pedir outro código`, 429, { retryAfter: s });
  }
  const lastHour = db.prepare('SELECT COUNT(*) n FROM email_codes WHERE user_id = ? AND purpose = ? AND created_at > ?').get(userId, purpose, now - 3600000).n;
  if (lastHour >= MAX_PER_HOUR) {
    throw new CodeError('Você pediu muitos códigos na última hora. Tente de novo mais tarde.', 429, { retryAfter: 3600 });
  }
}

/** Cria um código novo (invalida os anteriores do mesmo tipo) e devolve o código em texto pra enviar. */
function issue(userId, purpose, email) {
  const cfg = PURPOSES[purpose];
  checkSendLimits(userId, purpose);
  const now = Date.now();
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  db.prepare('UPDATE email_codes SET used_at = ? WHERE user_id = ? AND purpose = ? AND used_at IS NULL').run(now, userId, purpose);
  db.prepare('INSERT INTO email_codes (user_id, purpose, email, code_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(userId, purpose, String(email).toLowerCase(), hash(userId, purpose, code), now, now + cfg.ttlMin * 60000);
  return { code, minutes: cfg.ttlMin };
}

/**
 * Confere o código. Se estiver certo, marca como usado e devolve true.
 * Se errado, conta a tentativa e lança CodeError com quantas sobram.
 * O e-mail precisa ser o mesmo pro qual o código foi enviado (trocou o e-mail = código antigo não vale).
 */
function consume(userId, purpose, code, email) {
  const now = Date.now();
  const row = db.prepare('SELECT * FROM email_codes WHERE user_id = ? AND purpose = ? AND used_at IS NULL ORDER BY created_at DESC LIMIT 1').get(userId, purpose);
  if (!row || (email && row.email !== String(email).toLowerCase())) throw new CodeError('Peça um código novo', 400, { code_state: 'none' });
  if (row.expires_at < now) throw new CodeError('Esse código expirou — peça um novo', 400, { code_state: 'expired' });
  if (row.attempts >= MAX_ATTEMPTS) throw new CodeError('Muitas tentativas erradas. Peça um código novo.', 400, { code_state: 'locked' });

  const given = Buffer.from(hash(userId, purpose, String(code || '').replace(/\D/g, '')), 'hex');
  const stored = Buffer.from(row.code_hash, 'hex');
  if (!crypto.timingSafeEqual(given, stored)) {
    const attempts = row.attempts + 1;
    db.prepare('UPDATE email_codes SET attempts = ? WHERE id = ?').run(attempts, row.id);
    const left = MAX_ATTEMPTS - attempts;
    if (left <= 0) throw new CodeError('Código incorreto. Você usou todas as tentativas — peça um código novo.', 400, { code_state: 'locked' });
    throw new CodeError(`Código incorreto. Você tem mais ${left} tentativa${left === 1 ? '' : 's'}.`, 400, { code_state: 'wrong', attemptsLeft: left });
  }
  db.prepare('UPDATE email_codes SET used_at = ? WHERE id = ?').run(now, row.id);
  return true;
}

/** Envio mais recente (pra tela mostrar "reenviar em Xs"). */
function lastSentAt(userId, purpose) {
  return db.prepare('SELECT created_at FROM email_codes WHERE user_id = ? AND purpose = ? ORDER BY created_at DESC LIMIT 1').get(userId, purpose)?.created_at || null;
}

module.exports = { issue, consume, lastSentAt, CodeError, MAX_ATTEMPTS, COOLDOWN_MS };
