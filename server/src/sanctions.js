// Punições de conta (nível BattleCord): aviso, silenciar, suspender e banir.
const { v4: uuidv4 } = require('uuid');
const db = require('./db');

const TYPES = {
  warn: { label: 'Aviso' },
  mute: { label: 'Silenciado' },
  suspend: { label: 'Suspensão' },
  ban: { label: 'Banimento' },
};

const activeOf = (userId, types) => db.prepare(
  `SELECT * FROM platform_sanctions WHERE user_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)
     AND type IN (${types.map(() => '?').join(',')}) ORDER BY (type = 'ban') DESC, COALESCE(expires_at, 9e15) DESC LIMIT 1`,
).get(userId, Date.now(), ...types);

const publicView = (s) => (s ? { id: s.id, type: s.type, label: TYPES[s.type].label, reason: s.reason, created_at: s.created_at, expires_at: s.expires_at } : null);

/** Conta bloqueada (banida ou suspensa agora)? Devolve o que a pessoa pode ver, ou null. */
function blockOf(userId) { return publicView(activeOf(userId, ['ban', 'suspend'])); }
/** Silenciada agora? */
function muteOf(userId) { return publicView(activeOf(userId, ['mute'])); }
/** Avisos que a pessoa ainda não confirmou que leu. */
function pendingWarnings(userId) {
  return db.prepare("SELECT * FROM platform_sanctions WHERE user_id = ? AND type = 'warn' AND revoked_at IS NULL AND acknowledged_at IS NULL ORDER BY created_at").all(userId).map(publicView);
}

function create({ userId, type, reason, note, byUserId, hours }) {
  const id = uuidv4();
  const now = Date.now();
  const expires = type === 'ban' || type === 'warn' || !hours ? null : now + hours * 3600000;
  db.prepare('INSERT INTO platform_sanctions (id, user_id, type, reason, note, by_user_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, userId, type, reason, note || null, byUserId || null, now, expires);
  return db.prepare('SELECT * FROM platform_sanctions WHERE id = ?').get(id);
}

/** Mensagem curta pra quem está silenciado tentar falar. */
function muteMessage(userId) {
  const m = muteOf(userId);
  if (!m) return null;
  const until = new Date(m.expires_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
  return `Sua conta está silenciada até ${until}. Motivo: ${m.reason}`;
}

module.exports = { TYPES, blockOf, muteOf, pendingWarnings, create, publicView, muteMessage };
