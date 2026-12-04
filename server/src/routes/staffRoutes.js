// Painel BattleCord (equipe da plataforma) + status da própria conta.
//   /api/staff/*    → só equipe, cada rota com a permissão do cargo
//   /api/account/*  → qualquer pessoa logada vê os próprios avisos e restrições
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth');
const { ROLES, MOD_MAX_SUSPEND_HOURS, staffOf, requireStaff, rankOf, audit } = require('../staff');
const S = require('../sanctions');

const staff = express.Router();
const account = express.Router();
staff.use(requireAuth);
account.use(requireAuth);

const userCard = (u) => (u ? { id: u.id, username: u.username, tag: u.tag, display_name: u.display_name || null, avatar_url: u.avatar_url, avatar_color: u.avatar_color } : null);
const getUser = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);
const sanctionRow = (s) => ({ ...S.publicView(s), note: s.note, by: userCard(getUser(s.by_user_id)), revoked_at: s.revoked_at, revoked_by: userCard(getUser(s.revoked_by)), revoke_reason: s.revoke_reason, acknowledged_at: s.acknowledged_at, active: !s.revoked_at && (!s.expires_at || s.expires_at > Date.now()) && s.type !== 'warn' });

// ─── A própria conta ──────────────────────────────────────────────────────
account.get('/status', (req, res) => {
  res.json({ mute: S.muteOf(req.user.id), warnings: S.pendingWarnings(req.user.id), staff: staffOf(req.user.id) });
});
account.post('/warnings/:id/ack', (req, res) => {
  const r = db.prepare("UPDATE platform_sanctions SET acknowledged_at = ? WHERE id = ? AND user_id = ? AND type = 'warn' AND acknowledged_at IS NULL").run(Date.now(), req.params.id, req.user.id);
  res.json({ ok: r.changes > 0 });
});

// ─── Painel ───────────────────────────────────────────────────────────────
staff.get('/me', requireStaff('painel'), (req, res) => res.json({ staff: req.staff, roles: Object.fromEntries(Object.entries(ROLES).map(([k, v]) => [k, { label: v.label, perms: v.perms }])) }));

staff.get('/overview', requireStaff('painel'), (req, res) => {
  const now = Date.now();
  const n = (sql, ...a) => db.prepare(sql).get(...a).n;
  res.json({
    users: n('SELECT COUNT(*) n FROM users'),
    newUsers7d: n('SELECT COUNT(*) n FROM users WHERE created_at > ?', now - 7 * 864e5),
    online: n("SELECT COUNT(*) n FROM users WHERE status IS NOT NULL AND status != 'offline'"),
    servers: n('SELECT COUNT(*) n FROM servers'),
    messages24h: n('SELECT COUNT(*) n FROM messages WHERE created_at > ?', now - 864e5),
    activeSanctions: n("SELECT COUNT(*) n FROM platform_sanctions WHERE type IN ('mute','suspend','ban') AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)", now),
    pendingVerifications: (() => { try { return n("SELECT COUNT(*) n FROM seller_verifications WHERE status = 'pending'"); } catch { return 0; } })(),
    recent: db.prepare('SELECT * FROM platform_audit ORDER BY created_at DESC LIMIT 8').all().map(auditRow),
  });
});

// Buscar contas: nome, nome#tag, e-mail ou id
staff.get('/users', requireStaff('contas.ver'), (req, res) => {
  const q = String(req.query.q || '').trim();
  let rows;
  if (!q) rows = db.prepare('SELECT * FROM users ORDER BY created_at DESC LIMIT 30').all();
  else if (q.includes('#')) { const [u, t] = q.split('#'); rows = db.prepare('SELECT * FROM users WHERE username LIKE ? AND tag LIKE ? LIMIT 30').all(`${u}%`, `${t}%`); }
  else rows = db.prepare('SELECT * FROM users WHERE id = ? OR LOWER(email) LIKE ? OR username LIKE ? OR display_name LIKE ? ORDER BY created_at DESC LIMIT 30').all(q, `%${q.toLowerCase()}%`, `%${q}%`, `%${q}%`);
  res.json({ users: rows.map((u) => ({ ...userCard(u), email: u.email, created_at: u.created_at, staff: staffOf(u.id)?.label || null, block: S.blockOf(u.id), mute: S.muteOf(u.id) })) });
});

staff.get('/users/:id', requireStaff('contas.ver'), (req, res) => {
  const u = getUser(req.params.id);
  if (!u) return res.status(404).json({ error: 'Conta não encontrada' });
  const n = (sql) => db.prepare(sql).get(u.id).n;
  audit(req.user.id, 'conta.ver', 'user', u.id, {}); // quem olhou dados de quem fica registrado
  res.json({
    user: { ...userCard(u), email: u.email, email_verified: Boolean(u.email_verified), bio: u.bio, created_at: u.created_at, status: u.status },
    staff: staffOf(u.id),
    stats: {
      servers: n('SELECT COUNT(*) n FROM server_members WHERE user_id = ?'),
      ownedServers: n('SELECT COUNT(*) n FROM servers WHERE owner_id = ?'),
      messages: n('SELECT COUNT(*) n FROM messages WHERE author_id = ?'),
      friends: db.prepare("SELECT COUNT(*) n FROM friendships WHERE (requester_id = ? OR addressee_id = ?) AND status = 'accepted'").get(u.id, u.id).n,
    },
    block: S.blockOf(u.id),
    mute: S.muteOf(u.id),
    sanctions: db.prepare('SELECT * FROM platform_sanctions WHERE user_id = ? ORDER BY created_at DESC').all(u.id).map(sanctionRow),
    canPunish: canAct(req.user.id, u.id).ok,
  });
});

function canAct(actorId, targetId) {
  if (actorId === targetId) return { ok: false, error: 'Você não pode punir a própria conta' };
  const t = staffOf(targetId);
  if (t && t.rank >= rankOf(actorId)) return { ok: false, error: `Essa conta é ${t.label} da equipe — só alguém acima pode punir` };
  return { ok: true };
}

// Aplicar punição. body: { type: warn|mute|suspend|ban, reason, note?, hours? }
staff.post('/users/:id/sanctions', requireStaff('contas.punir'), (req, res) => {
  const u = getUser(req.params.id);
  if (!u) return res.status(404).json({ error: 'Conta não encontrada' });
  const { type, note } = req.body || {};
  const reason = String(req.body?.reason || '').trim().slice(0, 500);
  const hours = req.body?.hours == null ? null : Number(req.body.hours);
  if (!S.TYPES[type]) return res.status(400).json({ error: 'Tipo de punição inválido' });
  if (reason.length < 5) return res.status(400).json({ error: 'Escreva o motivo (a pessoa vai ler)' });
  if (type === 'ban' && !req.staff.perms.includes('contas.banir')) return res.status(403).json({ error: 'Banir é com Admin ou Dono' });
  if (['mute', 'suspend'].includes(type)) {
    if (!Number.isFinite(hours) || hours < 1 || hours > 24 * 365) return res.status(400).json({ error: 'Escolha a duração (de 1 hora a 1 ano)' });
    if (type === 'suspend' && !req.staff.perms.includes('contas.banir') && hours > MOD_MAX_SUSPEND_HOURS) return res.status(403).json({ error: 'Moderador suspende no máximo 30 dias — mais que isso é com Admin ou Dono' });
  }
  const ok = canAct(req.user.id, u.id);
  if (!ok.ok) return res.status(403).json({ error: ok.error });

  const s = S.create({ userId: u.id, type, reason, note: note ? String(note).slice(0, 1000) : null, byUserId: req.user.id, hours });
  audit(req.user.id, `punicao.${type}`, 'user', u.id, { motivo: reason, horas: hours, punicao: s.id });

  const io = req.app.get('io');
  const view = S.publicView(s);
  if (type === 'ban' || type === 'suspend') {
    // Derruba na hora: avisa o app (mostra a tela com o motivo) e desconecta
    io?.to(`user:${u.id}`).emit('account:blocked', view);
    setTimeout(() => io?.in(`user:${u.id}`).disconnectSockets(true), 300);
    db.prepare("UPDATE users SET status = 'offline' WHERE id = ?").run(u.id);
  } else if (type === 'mute') io?.to(`user:${u.id}`).emit('account:restrictions', { mute: view });
  else io?.to(`user:${u.id}`).emit('account:warning', view);
  res.status(201).json({ sanction: sanctionRow(s) });
});

staff.post('/sanctions/:id/revoke', requireStaff('contas.punir'), (req, res) => {
  const s = db.prepare('SELECT * FROM platform_sanctions WHERE id = ?').get(req.params.id);
  if (!s) return res.status(404).json({ error: 'Punição não encontrada' });
  if (s.revoked_at) return res.status(400).json({ error: 'Essa punição já foi retirada' });
  if (s.type === 'ban' && !req.staff.perms.includes('contas.banir')) return res.status(403).json({ error: 'Só Admin ou Dono tira banimento' });
  const by = staffOf(s.by_user_id);
  if (by && s.by_user_id !== req.user.id && by.rank > req.staff.rank) return res.status(403).json({ error: `Quem aplicou foi ${by.label} — só alguém do mesmo nível ou acima retira` });
  const reason = String(req.body?.reason || '').trim().slice(0, 500);
  db.prepare('UPDATE platform_sanctions SET revoked_at = ?, revoked_by = ?, revoke_reason = ? WHERE id = ?').run(Date.now(), req.user.id, reason || null, s.id);
  audit(req.user.id, `punicao.retirar`, 'user', s.user_id, { punicao: s.id, tipo: s.type, motivo: reason });
  if (s.type === 'mute') req.app.get('io')?.to(`user:${s.user_id}`).emit('account:restrictions', { mute: S.muteOf(s.user_id) });
  res.json({ sanction: sanctionRow(db.prepare('SELECT * FROM platform_sanctions WHERE id = ?').get(s.id)) });
});

// ─── Equipe (só dono) ─────────────────────────────────────────────────────
staff.get('/team', requireStaff('painel'), (req, res) => {
  const rows = db.prepare('SELECT s.*, u.username, u.tag, u.display_name, u.avatar_url, u.avatar_color, u.email FROM platform_staff s JOIN users u ON u.id = s.user_id ORDER BY s.created_at').all();
  res.json({ team: rows.map((r) => ({ user: { ...userCard({ ...r, id: r.user_id }), email: req.staff.perms.includes('equipe') ? r.email : undefined }, role: r.role, label: ROLES[r.role]?.label, since: r.created_at })), canManage: req.staff.perms.includes('equipe') });
});
staff.put('/team/:userId', requireStaff('equipe'), (req, res) => {
  const role = req.body?.role;
  if (!ROLES[role]) return res.status(400).json({ error: 'Cargo inválido' });
  const u = getUser(req.params.userId);
  if (!u) return res.status(404).json({ error: 'Conta não encontrada' });
  if (!u.email_verified) return res.status(400).json({ error: 'A conta precisa ter o e-mail confirmado pra entrar na equipe' });
  const cur = staffOf(u.id);
  if (cur?.role === 'dono' && role !== 'dono' && db.prepare("SELECT COUNT(*) n FROM platform_staff WHERE role = 'dono'").get().n <= 1) return res.status(400).json({ error: 'Precisa ter pelo menos um Dono' });
  if (S.blockOf(u.id)) return res.status(400).json({ error: 'Essa conta está suspensa ou banida' });
  db.prepare('INSERT INTO platform_staff (user_id, role, added_by, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET role = excluded.role').run(u.id, role, req.user.id, Date.now());
  audit(req.user.id, cur ? 'equipe.mudar_cargo' : 'equipe.adicionar', 'user', u.id, { cargo: role, antes: cur?.role || null });
  res.json({ ok: true, staff: staffOf(u.id) });
});
staff.delete('/team/:userId', requireStaff('equipe'), (req, res) => {
  const cur = staffOf(req.params.userId);
  if (!cur) return res.status(404).json({ error: 'Essa conta não está na equipe' });
  if (cur.role === 'dono' && db.prepare("SELECT COUNT(*) n FROM platform_staff WHERE role = 'dono'").get().n <= 1) return res.status(400).json({ error: 'Precisa ter pelo menos um Dono' });
  db.prepare('DELETE FROM platform_staff WHERE user_id = ?').run(req.params.userId);
  audit(req.user.id, 'equipe.remover', 'user', req.params.userId, { cargo: cur.role });
  res.json({ ok: true });
});

// ─── Registro (tudo que a equipe fez) ─────────────────────────────────────
function auditRow(a) {
  let details = {}; try { details = JSON.parse(a.details); } catch { /* */ }
  return { id: a.id, action: a.action, actor: userCard(getUser(a.actor_id)), target: a.target_type === 'user' ? userCard(getUser(a.target_id)) : null, details, created_at: a.created_at };
}
staff.get('/audit', requireStaff('registro'), (req, res) => {
  const before = Number(req.query.before) || Date.now() + 1;
  const rows = db.prepare('SELECT * FROM platform_audit WHERE created_at < ? ORDER BY created_at DESC LIMIT 50').all(before);
  res.json({ entries: rows.map(auditRow) });
});

module.exports = { staff, account };
