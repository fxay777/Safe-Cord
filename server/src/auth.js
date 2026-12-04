const jwt = require('jsonwebtoken');

// (o valor padrão abaixo ainda tem o nome antigo de propósito: mudar deslogaria todo mundo e
// deixaria ilegíveis os documentos de vendedor já criptografados com ele)
const JWT_SECRET = process.env.JWT_SECRET || 'safecord-dev-secret-troque-isso-em-producao';

function signToken(user) {
  return jwt.sign(
    {
      id: user.id,
      username: user.username,
      tag: user.tag,
      avatar_color: user.avatar_color || '#2DD4BF',
      avatar_url: user.avatar_url || null,
      banner_url: user.banner_url || null,
      bio: user.bio || '',
      display_name: user.display_name || '',
      status_mode: user.status_mode || 'online',
    },
    JWT_SECRET,
    {
      expiresIn: '30d',
    }
  );
}

function verifyToken(token) {
  return jwt.verify(token, JWT_SECRET);
}

// Middleware Express: exige header Authorization: Bearer <token>
function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Token ausente' });
  try {
    req.user = verifyToken(token);
  } catch (e) {
    return res.status(401).json({ error: 'Token inválido ou expirado' });
  }
  if (sessionRevoked(req.user)) return res.status(401).json({ error: 'Sua sessão terminou porque a senha da conta foi alterada. Entre de novo.', code: 'SESSION_REVOKED' });
  // Conta suspensa ou banida pela equipe do BattleCord: nada funciona (o app mostra o motivo)
  const block = require('./sanctions').blockOf(req.user.id);
  if (block) return res.status(403).json({ error: blockText(block), code: 'ACCOUNT_BLOCKED', sanction: block });
  next();
}

/** Token emitido antes da última troca de senha? Então não vale mais. */
function sessionRevoked(payload) {
  const row = require('./db').prepare('SELECT sessions_valid_after FROM users WHERE id = ?').get(payload.id);
  if (!row) return true; // conta apagada
  return Boolean(row.sessions_valid_after && (payload.iat || 0) < row.sessions_valid_after);
}

function blockText(b) {
  return b.type === 'ban' ? `Esta conta foi banida do BattleCord. Motivo: ${b.reason}` : `Esta conta está suspensa. Motivo: ${b.reason}`;
}

module.exports = { signToken, verifyToken, requireAuth, JWT_SECRET, blockText, sessionRevoked };
