// Equipe do BattleCord: quem pode abrir o Painel BattleCord e o que cada um pode fazer.
// Quem está na equipe fica no banco (tabela platform_staff). Pra adicionar: npm run equipe.
// ADMIN_EMAILS (.env) só serve pra criar o PRIMEIRO dono: enquanto não existe nenhum dono,
// a conta com esse e-mail (já confirmado) vira dono sozinha. Depois disso, quem manda é o banco.
const { v4: uuidv4 } = require('uuid');
const db = require('./db');

const ROLES = {
  dono: { label: 'Dono', rank: 4, perms: ['painel', 'contas.ver', 'contas.punir', 'contas.banir', 'mercado', 'pagamentos', 'registro', 'equipe'] },
  admin: { label: 'Admin', rank: 3, perms: ['painel', 'contas.ver', 'contas.punir', 'contas.banir', 'mercado', 'pagamentos', 'registro'] },
  moderador: { label: 'Moderador', rank: 2, perms: ['painel', 'contas.ver', 'contas.punir'] },
  financeiro: { label: 'Financeiro', rank: 1, perms: ['painel', 'mercado', 'pagamentos'] },
};
const MOD_MAX_SUSPEND_HOURS = 30 * 24; // moderador suspende no máximo 30 dias; banir é com admin/dono

function bootstrapOwners() {
  return (process.env.ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
}

function staffOf(userId) {
  if (!userId) return null;
  let row = db.prepare('SELECT * FROM platform_staff WHERE user_id = ?').get(userId);
  if (!row) {
    // Primeiro dono pelo ADMIN_EMAILS (só enquanto não existe dono nenhum)
    const list = bootstrapOwners();
    if (list.length && !db.prepare("SELECT 1 FROM platform_staff WHERE role = 'dono'").get()) {
      const u = db.prepare('SELECT email, email_verified FROM users WHERE id = ?').get(userId);
      if (u?.email && u.email_verified && list.includes(u.email.toLowerCase())) {
        db.prepare("INSERT INTO platform_staff (user_id, role, added_by, created_at) VALUES (?, 'dono', 'ADMIN_EMAILS', ?)").run(userId, Date.now());
        audit(null, 'equipe.dono_inicial', 'user', userId, { origem: 'ADMIN_EMAILS' });
        row = db.prepare('SELECT * FROM platform_staff WHERE user_id = ?').get(userId);
      }
    }
  }
  if (!row || !ROLES[row.role]) return null;
  return { role: row.role, label: ROLES[row.role].label, rank: ROLES[row.role].rank, perms: ROLES[row.role].perms };
}

const can = (userId, perm) => Boolean(staffOf(userId)?.perms.includes(perm));
const rankOf = (userId) => staffOf(userId)?.rank || 0;

function requireStaff(perm = 'painel') {
  return (req, res, next) => {
    const s = staffOf(req.user?.id);
    if (!s) return res.status(403).json({ error: 'Só a equipe do BattleCord' });
    if (!s.perms.includes(perm)) return res.status(403).json({ error: `Seu cargo (${s.label}) não pode fazer isso` });
    req.staff = s;
    next();
  };
}

function audit(actorId, action, targetType, targetId, details = {}) {
  db.prepare('INSERT INTO platform_audit (id, actor_id, action, target_type, target_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(uuidv4(), actorId || null, action, targetType || null, targetId || null, JSON.stringify(details), Date.now());
}

module.exports = { ROLES, MOD_MAX_SUSPEND_HOURS, staffOf, can, rankOf, requireStaff, audit };
