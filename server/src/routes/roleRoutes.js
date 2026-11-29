const express = require('express');
const { v4: uuidv4 } = require('uuid');
const db = require('../db');
const { requireAuth } = require('../auth');
const { sanitizePermissions, parsePermissions, requireServerPermission, PERMISSIONS, getEffectivePermissions, topRolePosition } = require('../permissions');

const { upload, saveRoleIcon, removeIfLocalUpload } = require('../uploads');
const router = express.Router({ mergeParams: true });
router.use(requireAuth);

function serializeRole(row) {
  return { ...row, hoist: Boolean(row.hoist), permissions: parsePermissions(row.permissions) };
}

function requireMembership(req, res, next) {
  const isMember = db
    .prepare('SELECT 1 FROM server_members WHERE server_id = ? AND user_id = ?')
    .get(req.params.serverId, req.user.id);
  if (!isMember) return res.status(403).json({ error: 'Você não é membro deste servidor' });
  next();
}

router.get('/permissions-catalog', requireMembership, (req, res) => {
  res.json({ permissions: PERMISSIONS });
});

router.get('/', requireMembership, (req, res) => {
  const roles = db
    .prepare('SELECT * FROM roles WHERE server_id = ? ORDER BY position DESC, created_at ASC')
    .all(req.params.serverId);
  res.json({ roles: roles.map(serializeRole) });
});

const ROLE_ICONS = new Set(['shield', 'crown', 'star', 'diamond', 'rocket', 'heart', 'wand', 'game', 'music', 'sparkles', 'bug', 'ticket', 'verified', 'bolt']);
const HEX = /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/;
// Ícone do cargo: chave de ícone pronto | "emoji:😀" | imagem enviada ("/uploads/role-icons/…", só pela rota de upload)
const EMOJI_RE = /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|\u200d|\ufe0f|\p{Regional_Indicator})+$/u;
function cleanIcon(icon, current) {
  if (icon === null || icon === '') return null;
  if (typeof icon !== 'string') return current ?? null;
  if (ROLE_ICONS.has(icon)) return icon;
  if (icon.startsWith('emoji:')) {
    const e = icon.slice(6);
    if (e && [...e].length <= 12 && EMOJI_RE.test(e) && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(e)) return `emoji:${e}`;
    return undefined;
  }
  if (icon === current) return current; // a imagem já enviada continua
  return undefined;
}
const isOwner = (req) => db.prepare('SELECT owner_id FROM servers WHERE id = ?').get(req.params.serverId)?.owner_id === req.user.id;

// Avisa todo mundo do servidor pra recarregar cargos/membros (lista lateral muda na hora)
function broadcastRoles(req) {
  const { serverRooms } = require('../channelx');
  req.app.get('io')?.to(serverRooms(req.params.serverId)).emit('roles:changed', { serverId: req.params.serverId });
}

/** Não-dono só dá permissões que ele mesmo tem. */
function checkGrant(req, perms) {
  if (isOwner(req)) return null;
  const mine = new Set(getEffectivePermissions(req.params.serverId, req.user.id).permissions);
  const extra = perms.filter((p) => !mine.has(p));
  return extra.length ? 'Você não pode dar permissões que você mesmo não tem' : null;
}
function aboveMe(req, role) {
  return role.position >= topRolePosition(req.params.serverId, req.user.id);
}

router.post('/', requireServerPermission('gerenciar_cargos'), (req, res) => {
  const { name, color, permissions, hoist, icon } = req.body || {};
  if (!name || !name.trim()) return res.status(400).json({ error: 'Nome do cargo é obrigatório' });
  const perms = sanitizePermissions(permissions);
  const denied = checkGrant(req, perms);
  if (denied) return res.status(403).json({ error: denied });
  const count = db.prepare('SELECT COUNT(*) n FROM roles WHERE server_id = ?').get(req.params.serverId).n;
  if (count >= 100) return res.status(400).json({ error: 'No máximo 100 cargos por servidor' });

  const id = uuidv4();
  // Cargo novo nasce embaixo de todos (como no Discord) — daí ninguém cria cargo acima de si
  db.transaction(() => {
    db.prepare('UPDATE roles SET position = position + 1 WHERE server_id = ?').run(req.params.serverId);
    db.prepare(
      'INSERT INTO roles (id, server_id, name, color, permissions, position, hoist, icon, created_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)'
    ).run(id, req.params.serverId, name.trim().slice(0, 40), HEX.test(color || '') ? color : '#99AAB5', JSON.stringify(perms),
      hoist ? 1 : 0, cleanIcon(icon, null) ?? null, Date.now());
  })();

  const role = db.prepare('SELECT * FROM roles WHERE id = ?').get(id);
  broadcastRoles(req);
  res.status(201).json({ role: serializeRole(role) });
});

router.put('/:roleId', requireServerPermission('gerenciar_cargos'), (req, res) => {
  const role = db.prepare('SELECT * FROM roles WHERE id = ? AND server_id = ?').get(req.params.roleId, req.params.serverId);
  if (!role) return res.status(404).json({ error: 'Cargo não encontrado' });
  if (aboveMe(req, role)) return res.status(403).json({ error: 'Esse cargo está acima ou no mesmo nível do seu' });

  const { name, color, permissions, hoist, icon } = req.body || {};
  const nextName = typeof name === 'string' && name.trim() ? name.trim().slice(0, 40) : role.name;
  const nextColor = HEX.test(color || '') ? color : role.color;
  const nextPermissions = permissions !== undefined ? sanitizePermissions(permissions) : parsePermissions(role.permissions);
  if (permissions !== undefined) {
    // só checa o que está sendo ADICIONADO (tirar permissão que você não tem é ok)
    const before = new Set(parsePermissions(role.permissions));
    const denied = checkGrant(req, nextPermissions.filter((p) => !before.has(p)));
    if (denied) return res.status(403).json({ error: denied });
  }
  const nextHoist = hoist === undefined ? role.hoist : hoist ? 1 : 0;
  const nextIcon = icon === undefined ? role.icon : cleanIcon(icon, role.icon);
  if (nextIcon === undefined) return res.status(400).json({ error: 'Ícone inválido (use um ícone pronto, um emoji ou envie uma imagem)' });
  if (role.icon && role.icon !== nextIcon && role.icon.startsWith('/uploads/role-icons/')) removeIfLocalUpload(role.icon);

  db.prepare('UPDATE roles SET name = ?, color = ?, permissions = ?, hoist = ?, icon = ? WHERE id = ?')
    .run(nextName, nextColor, JSON.stringify(nextPermissions), nextHoist, nextIcon, role.id);

  const updated = db.prepare('SELECT * FROM roles WHERE id = ?').get(role.id);
  broadcastRoles(req);
  res.json({ role: serializeRole(updated) });
});

// Envia uma imagem como ícone do cargo (PNG/JPG/WEBP/GIF até 6 MB → 64×64 WEBP)
router.post('/:roleId/icon', requireServerPermission('gerenciar_cargos'), (req, res, next) => {
  upload.single('icon')(req, res, (err) => (err ? res.status(400).json({ error: err.message || 'Falha no upload' }) : next()));
}, async (req, res) => {
  const role = db.prepare('SELECT * FROM roles WHERE id = ? AND server_id = ?').get(req.params.roleId, req.params.serverId);
  if (!role) return res.status(404).json({ error: 'Cargo não encontrado' });
  if (aboveMe(req, role)) return res.status(403).json({ error: 'Esse cargo está acima ou no mesmo nível do seu' });
  if (!req.file) return res.status(400).json({ error: 'Escolha uma imagem' });
  let url;
  try { url = await saveRoleIcon(req.file.buffer, role.id); } catch { return res.status(400).json({ error: 'Não deu pra ler essa imagem' }); }
  if (role.icon?.startsWith('/uploads/role-icons/')) removeIfLocalUpload(role.icon);
  db.prepare('UPDATE roles SET icon = ? WHERE id = ?').run(url, role.id);
  broadcastRoles(req);
  res.json({ role: serializeRole(db.prepare('SELECT * FROM roles WHERE id = ?').get(role.id)) });
});

// Ordem dos cargos (de cima pra baixo). Não-dono só reordena os que estão abaixo do seu.
router.put('/order/all', requireServerPermission('gerenciar_cargos'), (req, res) => {
  const ids = Array.isArray(req.body?.roleIds) ? req.body.roleIds : null;
  if (!ids) return res.status(400).json({ error: 'roleIds deve ser uma lista' });
  const myTop = topRolePosition(req.params.serverId, req.user.id);
  const manageable = db.prepare('SELECT id, position FROM roles WHERE server_id = ? AND position < ? ORDER BY position DESC').all(req.params.serverId, myTop);
  const set = new Set(manageable.map((r) => r.id));
  if (ids.length !== set.size || ids.some((id) => !set.has(id)) || new Set(ids).size !== ids.length) {
    return res.status(400).json({ error: 'Mande exatamente os cargos que você pode mexer' });
  }
  const slots = manageable.map((r) => r.position); // mesmas posições, outra ordem → ninguém sobe acima de você
  db.transaction(() => ids.forEach((id, i) => db.prepare('UPDATE roles SET position = ? WHERE id = ?').run(slots[i], id)))();
  broadcastRoles(req);
  res.json({ roles: db.prepare('SELECT * FROM roles WHERE server_id = ? ORDER BY position DESC').all(req.params.serverId).map(serializeRole) });
});

router.delete('/:roleId', requireServerPermission('gerenciar_cargos'), (req, res) => {
  const role = db.prepare('SELECT * FROM roles WHERE id = ? AND server_id = ?').get(req.params.roleId, req.params.serverId);
  if (!role) return res.status(404).json({ error: 'Cargo não encontrado' });
  if (aboveMe(req, role)) return res.status(403).json({ error: 'Esse cargo está acima ou no mesmo nível do seu' });

  db.prepare('DELETE FROM roles WHERE id = ?').run(role.id); // member_roles cai junto via ON DELETE CASCADE
  if (role.icon?.startsWith('/uploads/role-icons/')) removeIfLocalUpload(role.icon);
  broadcastRoles(req);
  res.json({ ok: true });
});

// Define a lista completa de cargos de um membro (substitui o que ele tinha)
router.put('/members/:userId', requireServerPermission('gerenciar_membros'), (req, res) => {
  const { roleIds } = req.body || {};
  if (!Array.isArray(roleIds)) return res.status(400).json({ error: 'roleIds deve ser uma lista' });

  const serverId = req.params.serverId;
  const targetId = req.params.userId;
  const isTargetMember = db.prepare('SELECT 1 FROM server_members WHERE server_id = ? AND user_id = ?').get(serverId, targetId);
  if (!isTargetMember) return res.status(404).json({ error: 'Membro não encontrado neste servidor' });

  const myTop = topRolePosition(serverId, req.user.id);
  const owner = myTop === Infinity;
  if (!owner && targetId !== req.user.id && topRolePosition(serverId, targetId) >= myTop) {
    return res.status(403).json({ error: 'Essa pessoa está no mesmo nível ou acima de você' });
  }

  // Garante que todo roleId pertence mesmo a esse servidor (evita atribuir cargo de outro server)
  const all = new Map(db.prepare('SELECT id, position FROM roles WHERE server_id = ?').all(serverId).map((r) => [r.id, r.position]));
  const wanted = new Set([...new Set(roleIds)].filter((id) => all.has(id)));
  const current = new Set(db.prepare('SELECT role_id FROM member_roles WHERE server_id = ? AND user_id = ?').all(serverId, targetId).map((r) => r.role_id));
  const changed = [...wanted].filter((id) => !current.has(id)).concat([...current].filter((id) => !wanted.has(id)));
  if (!owner && changed.some((id) => all.get(id) >= myTop)) {
    return res.status(403).json({ error: 'Você só dá ou tira cargos que estão abaixo do seu' });
  }

  db.transaction(() => {
    db.prepare('DELETE FROM member_roles WHERE server_id = ? AND user_id = ?').run(serverId, targetId);
    const insert = db.prepare('INSERT INTO member_roles (server_id, user_id, role_id) VALUES (?, ?, ?)');
    wanted.forEach((roleId) => insert.run(serverId, targetId, roleId));
  })();
  broadcastRoles(req);
  res.json({ roleIds: [...wanted] });
});

module.exports = router;
