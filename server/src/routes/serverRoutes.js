const express = require('express');
const { v4: uuidv4 } = require('uuid');
const db = require('../db');
const { visibleChannels } = require('../tickets');
const { requireAuth } = require('../auth');
const { getEffectivePermissions, requireServerPermission, topRolePosition } = require('../permissions');
const { effectiveStatus } = require('../statusUtils');

const { serverRooms, sanitizeForumTags } = require('../channelx');
const router = express.Router();
router.use(requireAuth);

function genInviteCode() {
  return Math.random().toString(36).slice(2, 8);
}

// Lista os servidores do usuário logado, com seus canais
router.get('/', (req, res) => {
  const servers = db
    .prepare(
      `SELECT s.* FROM servers s
       JOIN server_members m ON m.server_id = s.id
       WHERE m.user_id = ?
       ORDER BY s.created_at ASC`
    )
    .all(req.user.id);

  const result = servers.map((s) => ({
    ...s,
    channels: visibleChannels(s.id, req.user.id),
  }));

  res.json({ servers: result });
});

// Cria um servidor novo (dono vira membro automaticamente, cria canal #geral e #Sala de Voz)
router.post('/', (req, res) => {
  const { name } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'Nome do servidor é obrigatório' });

  const serverId = uuidv4();
  const now = Date.now();
  const inviteCode = genInviteCode();

  const tx = db.transaction(() => {
    db.prepare(
      'INSERT INTO servers (id, name, owner_id, invite_code, created_at, color) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(serverId, name.trim(), req.user.id, inviteCode, now, '#1A75FF');

    db.prepare(
      'INSERT INTO server_members (server_id, user_id, joined_at) VALUES (?, ?, ?)'
    ).run(serverId, req.user.id, now);

    const generalId = uuidv4();
    db.prepare(
      'INSERT INTO channels (id, server_id, name, type, position, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(generalId, serverId, 'geral', 'text', 0, now);

    const voiceId = uuidv4();
    db.prepare(
      'INSERT INTO channels (id, server_id, name, type, position, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(voiceId, serverId, 'Sala de Voz', 'voice', 1, now);

    // Cargos prontos pra staff (aparecem separados na lista de membros). O dono só atribui.
    const role = db.prepare('INSERT INTO roles (id, server_id, name, color, permissions, position, hoist, icon, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)');
    role.run(uuidv4(), serverId, 'Admin', '#F87171', JSON.stringify(['ver_canais', 'enviar_mensagens', 'criar_canais', 'gerenciar_canais', 'gerenciar_cargos', 'gerenciar_membros', 'banir_membros', 'postar_avisos', 'gerenciar_topicos', 'gerenciar_eventos', 'gerenciar_tickets', 'gerenciar_soundboard', 'controlar_musica']), 2, 'bolt', now);
    role.run(uuidv4(), serverId, 'Moderador', '#5B8CFF', JSON.stringify(['ver_canais', 'enviar_mensagens', 'banir_membros', 'postar_avisos', 'gerenciar_topicos', 'gerenciar_eventos', 'gerenciar_tickets', 'controlar_musica']), 1, 'shield', now);
  });
  tx();

  const server = db.prepare('SELECT * FROM servers WHERE id = ?').get(serverId);
  const channels = db.prepare('SELECT * FROM channels WHERE server_id = ?').all(serverId);
  res.status(201).json({ server: { ...server, channels } });
});

// Entrar em um servidor via código de convite
router.post('/join', (req, res) => {
  const { inviteCode } = req.body;
  const server = db.prepare('SELECT * FROM servers WHERE invite_code = ?').get(inviteCode);
  if (!server) return res.status(404).json({ error: 'Convite inválido' });

  const banned = db.prepare('SELECT 1 FROM server_bans WHERE server_id = ? AND user_id = ?').get(server.id, req.user.id);
  if (banned) return res.status(403).json({ error: 'Você foi banido deste servidor' });

  const already = db
    .prepare('SELECT 1 FROM server_members WHERE server_id = ? AND user_id = ?')
    .get(server.id, req.user.id);
  if (!already) {
    db.prepare(
      'INSERT INTO server_members (server_id, user_id, joined_at) VALUES (?, ?, ?)'
    ).run(server.id, req.user.id, Date.now());
  }

  const channels = visibleChannels(server.id, req.user.id);
  res.json({ server: { ...server, channels } });
});

// Sair de um servidor (o dono não pode sair — precisa excluir o servidor ou passar a posse antes)
router.post('/:serverId/leave', (req, res) => {
  const server = db.prepare('SELECT * FROM servers WHERE id = ?').get(req.params.serverId);
  if (!server) return res.status(404).json({ error: 'Servidor não encontrado' });
  if (server.owner_id === req.user.id) {
    return res.status(400).json({ error: 'Você é o dono — exclua o servidor em vez de sair' });
  }

  const isMember = db
    .prepare('SELECT 1 FROM server_members WHERE server_id = ? AND user_id = ?')
    .get(req.params.serverId, req.user.id);
  if (!isMember) return res.status(404).json({ error: 'Você não é membro deste servidor' });

  const tx = db.transaction(() => {
    db.prepare('DELETE FROM server_members WHERE server_id = ? AND user_id = ?').run(req.params.serverId, req.user.id);
    db.prepare('DELETE FROM member_roles WHERE server_id = ? AND user_id = ?').run(req.params.serverId, req.user.id);
  });
  tx();

  res.json({ ok: true });
});

// ─── Moderação: expulsar e banir ────────────────────────────────────────────
// Regras: ninguém mexe no dono nem em si mesmo; quem não é dono não mexe em outro moderador
// (quem também pode banir ou gerenciar o servidor).
function checkModerationTarget(req, res) {
  const server = db.prepare('SELECT * FROM servers WHERE id = ?').get(req.params.serverId);
  if (!server) { res.status(404).json({ error: 'Servidor não encontrado' }); return null; }
  const targetId = req.params.userId;
  if (targetId === req.user.id) { res.status(400).json({ error: 'Você não pode fazer isso com você mesmo' }); return null; }
  if (targetId === server.owner_id) { res.status(403).json({ error: 'Ninguém pode expulsar ou banir o dono' }); return null; }
  if (server.owner_id !== req.user.id) {
    if (topRolePosition(server.id, targetId) >= topRolePosition(server.id, req.user.id)) {
      res.status(403).json({ error: 'Essa pessoa está no mesmo nível ou acima de você' });
      return null;
    }
    const target = getEffectivePermissions(server.id, targetId);
    if (target.permissions.includes('banir_membros') || target.permissions.includes('gerenciar_servidor')) {
      res.status(403).json({ error: 'Só o dono pode expulsar ou banir outro moderador' });
      return null;
    }
  }
  return server;
}

function removeMember(serverId, userId) {
  db.transaction(() => {
    db.prepare('DELETE FROM server_members WHERE server_id = ? AND user_id = ?').run(serverId, userId);
    db.prepare('DELETE FROM member_roles WHERE server_id = ? AND user_id = ?').run(serverId, userId);
  })();
}

function notifyRemoved(req, serverId, userId, kind) {
  const io = req.app.get('io');
  io?.to(`user:${userId}`).emit('server:removed', { serverId, kind });
  io?.to(`server:${serverId}`).emit('server:member-removed', { serverId, userId });
}

router.post('/:serverId/members/:userId/kick', requireServerPermission('banir_membros'), (req, res) => {
  const server = checkModerationTarget(req, res);
  if (!server) return;
  const isMember = db.prepare('SELECT 1 FROM server_members WHERE server_id = ? AND user_id = ?').get(server.id, req.params.userId);
  if (!isMember) return res.status(404).json({ error: 'Essa pessoa não está no servidor' });
  removeMember(server.id, req.params.userId);
  notifyRemoved(req, server.id, req.params.userId, 'kick');
  res.json({ ok: true });
});

router.post('/:serverId/members/:userId/ban', requireServerPermission('banir_membros'), (req, res) => {
  const server = checkModerationTarget(req, res);
  if (!server) return;
  const target = db.prepare('SELECT id FROM users WHERE id = ?').get(req.params.userId);
  if (!target) return res.status(404).json({ error: 'Usuário não encontrado' });
  const reason = String(req.body?.reason || '').trim().slice(0, 200);
  db.prepare(`INSERT INTO server_bans (server_id, user_id, reason, banned_by, created_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(server_id, user_id) DO UPDATE SET reason = excluded.reason, banned_by = excluded.banned_by, created_at = excluded.created_at`)
    .run(server.id, target.id, reason, req.user.id, Date.now());
  removeMember(server.id, target.id);
  notifyRemoved(req, server.id, target.id, 'ban');
  res.json({ ok: true });
});

router.get('/:serverId/bans', requireServerPermission('banir_membros'), (req, res) => {
  const rows = db.prepare(
    `SELECT b.user_id, b.reason, b.created_at, b.banned_by,
            u.username, u.tag, u.display_name, u.avatar_url, u.avatar_color,
            m.username AS mod_username, m.display_name AS mod_display_name
     FROM server_bans b JOIN users u ON u.id = b.user_id LEFT JOIN users m ON m.id = b.banned_by
     WHERE b.server_id = ? ORDER BY b.created_at DESC`
  ).all(req.params.serverId);
  res.json({ bans: rows });
});

router.delete('/:serverId/bans/:userId', requireServerPermission('banir_membros'), (req, res) => {
  const r = db.prepare('DELETE FROM server_bans WHERE server_id = ? AND user_id = ?').run(req.params.serverId, req.params.userId);
  if (!r.changes) return res.status(404).json({ error: 'Esse usuário não está banido' });
  res.json({ ok: true });
});

// Exclui o servidor inteiro — só o dono. Apaga tudo em cascata (canais, mensagens, cargos, categorias, membros).
router.delete('/:serverId', (req, res) => {
  const server = db.prepare('SELECT * FROM servers WHERE id = ?').get(req.params.serverId);
  if (!server) return res.status(404).json({ error: 'Servidor não encontrado' });
  if (server.owner_id !== req.user.id) return res.status(403).json({ error: 'Só o dono pode excluir o servidor' });

  const members = db.prepare('SELECT user_id FROM server_members WHERE server_id = ?').all(req.params.serverId);
  db.prepare('DELETE FROM servers WHERE id = ?').run(req.params.serverId); // FKs em cascata cuidam do resto
  // Avisa todo mundo (inclusive outros aparelhos do dono) pra não ficar preso numa tela de servidor que não existe mais
  const io = req.app.get('io');
  for (const m of members) io?.to(`user:${m.user_id}`).emit('server:removed', { serverId: server.id, kind: 'deleted', name: server.name });
  res.json({ ok: true });
});

// Edita nome, cor de destaque e descrição do servidor — exige a permissão "gerenciar_servidor"
router.put('/:serverId', requireServerPermission('gerenciar_servidor'), (req, res) => {
  const server = db.prepare('SELECT * FROM servers WHERE id = ?').get(req.params.serverId);
  if (!server) return res.status(404).json({ error: 'Servidor não encontrado' });

  const { name, color, description } = req.body;
  const nextName = typeof name === 'string' && name.trim() ? name.trim().slice(0, 60) : server.name;
  const nextColor = typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color) ? color : server.color;
  const nextDescription = typeof description === 'string' ? description.slice(0, 300) : server.description;

  db.prepare('UPDATE servers SET name = ?, color = ?, description = ? WHERE id = ?')
    .run(nextName, nextColor, nextDescription, req.params.serverId);

  const updated = db.prepare('SELECT * FROM servers WHERE id = ?').get(req.params.serverId);
  res.json({ server: updated });
});

// Gera um novo código de convite pro servidor (invalida o antigo) — exige "gerenciar_servidor"
router.post('/:serverId/invite/regenerate', requireServerPermission('gerenciar_servidor'), (req, res) => {
  const server = db.prepare('SELECT * FROM servers WHERE id = ?').get(req.params.serverId);
  if (!server) return res.status(404).json({ error: 'Servidor não encontrado' });

  const newCode = genInviteCode();
  db.prepare('UPDATE servers SET invite_code = ? WHERE id = ?').run(newCode, req.params.serverId);
  res.json({ invite_code: newCode });
});

// Lista membros de um servidor (com status e cargos)
router.get('/:serverId/members', (req, res) => {
  // Só quem entrou no servidor (pelo convite) pode ver a lista — inclusive o banner e a
  // bio de cada membro. Sem isso, qualquer pessoa logada via o perfil de gente de
  // servidores em que nunca pôs os pés.
  const isMember = db
    .prepare('SELECT 1 FROM server_members WHERE server_id = ? AND user_id = ?')
    .get(req.params.serverId, req.user.id);
  if (!isMember) {
    return res.status(403).json({ error: 'Você precisa ser membro deste servidor para ver isso' });
  }

  const members = db
    .prepare(
      `SELECT u.id, u.username, u.tag, u.avatar_color, u.display_name, u.avatar_url, u.banner_url, u.bio, u.status, u.status_mode, u.last_seen_at,
              u.pronouns, u.status_text, u.theme_primary, u.theme_secondary, m.joined_at
       FROM server_members m JOIN users u ON u.id = m.user_id
       WHERE m.server_id = ?`
    )
    .all(req.params.serverId);

  const server = db.prepare('SELECT owner_id FROM servers WHERE id = ?').get(req.params.serverId);
  const roleRows = db
    .prepare(
      `SELECT mr.user_id, r.id, r.name, r.color, r.position, r.hoist, r.icon
       FROM member_roles mr JOIN roles r ON r.id = mr.role_id
       WHERE mr.server_id = ?
       ORDER BY r.position DESC`
    )
    .all(req.params.serverId);

  const rolesByUser = new Map();
  roleRows.forEach((row) => {
    if (!rolesByUser.has(row.user_id)) rolesByUser.set(row.user_id, []);
    rolesByUser.get(row.user_id).push({ id: row.id, name: row.name, color: row.color, position: row.position, hoist: Boolean(row.hoist), icon: row.icon });
  });

  const withRoles = members.map((m) => ({
    ...m,
    status: effectiveStatus(m.status_mode, m.status === 'online'),
    is_owner: server?.owner_id === m.id,
    roles: rolesByUser.get(m.id) || [],
  }));

  res.json({ members: withRoles });
});

// Cria um canal (dentro de uma categoria ou solto). Requer permissão 'criar_canais' ou ser dono.
router.post('/:serverId/channels', requireServerPermission('criar_canais'), (req, res) => {
  const { name, type, category_id } = req.body || {};
  if (!name || !name.trim()) return res.status(400).json({ error: 'Nome do canal é obrigatório' });
  const safeType = ['voice', 'announcement', 'forum'].includes(type) ? type : 'text';

  let categoryId = null;
  if (category_id) {
    const category = db.prepare('SELECT id FROM categories WHERE id = ? AND server_id = ?').get(category_id, req.params.serverId);
    if (!category) return res.status(400).json({ error: 'Categoria inválida' });
    categoryId = category.id;
  }

  const id = uuidv4();
  const now = Date.now();
  const maxPos = db
    .prepare('SELECT COALESCE(MAX(position), -1) as maxPos FROM channels WHERE server_id = ? AND parent_id IS NULL')
    .get(req.params.serverId).maxPos;
  // Fórum já nasce com etiquetas úteis (dá pra trocar nas configurações do canal)
  const tags = safeType === 'forum'
    ? JSON.stringify([{ id: 'duvida', name: 'Dúvida', color: '#5B8CFF' }, { id: 'ideia', name: 'Ideia', color: '#F0B429' }, { id: 'resolvido', name: 'Resolvido', color: '#34D399' }])
    : '[]';

  db.prepare(
    'INSERT INTO channels (id, server_id, name, type, position, category_id, tags, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(id, req.params.serverId, name.trim().slice(0, 60), safeType, maxPos + 1, categoryId, tags, now);

  const channel = db.prepare('SELECT * FROM channels WHERE id = ?').get(id);
  // Os outros membros veem o canal novo na hora (antes só depois de reabrir o app)
  req.app.get('io')?.to(serverRooms(req.params.serverId)).emit('channel:created', { serverId: req.params.serverId, channel });
  res.status(201).json({ channel });
});

// Move um canal pra outra categoria (ou tira de categoria, category_id: null)
router.put('/:serverId/channels/:channelId', requireServerPermission('gerenciar_canais'), (req, res) => {
  const channel = db.prepare('SELECT * FROM channels WHERE id = ? AND server_id = ?').get(req.params.channelId, req.params.serverId);
  if (!channel) return res.status(404).json({ error: 'Canal não encontrado' });

  const { name, category_id, topic } = req.body || {};
  const nextName = typeof name === 'string' && name.trim() ? name.trim().slice(0, 60) : channel.name;
  const nextTopic = typeof topic === 'string' ? topic.trim().slice(0, 160) : (channel.topic || '');

  let categoryId = channel.category_id;
  if (category_id !== undefined) {
    if (category_id === null) {
      categoryId = null;
    } else {
      const category = db.prepare('SELECT id FROM categories WHERE id = ? AND server_id = ?').get(category_id, req.params.serverId);
      if (!category) return res.status(400).json({ error: 'Categoria inválida' });
      categoryId = category.id;
    }
  }

  // Canal de voz: limite de pessoas (0 = sem limite, até 99) e qualidade do áudio (kbps)
  let userLimit = channel.user_limit || 0;
  let bitrate = channel.bitrate || 64;
  if (channel.type === 'voice') {
    if (req.body?.user_limit !== undefined) {
      const n = Number(req.body.user_limit);
      if (!Number.isInteger(n) || n < 0 || n > 99) return res.status(400).json({ error: 'Limite de pessoas entre 0 (sem limite) e 99' });
      userLimit = n;
    }
    if (req.body?.bitrate !== undefined) {
      const b = Number(req.body.bitrate);
      if (![32, 64, 96, 128].includes(b)) return res.status(400).json({ error: 'Qualidade de áudio inválida' });
      bitrate = b;
    }
  }

  // Modo lento (texto, avisos, fórum): 0 a 6h
  let slowmode = channel.slowmode || 0;
  if (req.body?.slowmode !== undefined && channel.type !== 'voice') {
    const n = Number(req.body.slowmode);
    if (!Number.isInteger(n) || n < 0 || n > 21600) return res.status(400).json({ error: 'Modo lento entre 0 e 6 horas' });
    slowmode = n;
  }
  // Texto ↔ avisos dá pra trocar (o histórico continua igual)
  let nextType = channel.type;
  if (req.body?.type && req.body.type !== channel.type) {
    if (!['text', 'announcement'].includes(req.body.type) || !['text', 'announcement'].includes(channel.type)) return res.status(400).json({ error: 'Só dá pra trocar entre canal de texto e de avisos' });
    nextType = req.body.type;
  }
  let tags = channel.tags || '[]';
  if (req.body?.tags !== undefined && channel.type === 'forum') {
    const clean = sanitizeForumTags(req.body.tags);
    if (!clean) return res.status(400).json({ error: 'Etiquetas inválidas' });
    tags = JSON.stringify(clean);
  }
  const locked = req.body?.locked !== undefined && channel.type === 'forum' ? (req.body.locked ? 1 : 0) : (channel.locked || 0);

  db.prepare('UPDATE channels SET name = ?, category_id = ?, topic = ?, user_limit = ?, bitrate = ?, slowmode = ?, type = ?, tags = ?, locked = ? WHERE id = ?')
    .run(nextName, categoryId, nextTopic, userLimit, bitrate, slowmode, nextType, tags, locked, channel.id);
  const updated = db.prepare('SELECT * FROM channels WHERE id = ?').get(channel.id);
  // Todo mundo no servidor vê a mudança (nome/descrição) na hora
  req.app.get('io')?.to(`server:${req.params.serverId}`).emit('channel:updated', { serverId: req.params.serverId, channel: updated });
  res.json({ channel: updated });
});

router.delete('/:serverId/channels/:channelId', requireServerPermission('gerenciar_canais'), (req, res) => {
  const channel = db.prepare('SELECT * FROM channels WHERE id = ? AND server_id = ?').get(req.params.channelId, req.params.serverId);
  if (!channel) return res.status(404).json({ error: 'Canal não encontrado' });

  if (channel.parent_id) return res.status(400).json({ error: 'Use a opção de apagar tópico' });
  const remaining = db.prepare('SELECT COUNT(*) as n FROM channels WHERE server_id = ? AND parent_id IS NULL').get(req.params.serverId).n;
  if (remaining <= 1) return res.status(400).json({ error: 'O servidor precisa ter pelo menos um canal' });

  db.transaction(() => {
    db.prepare('DELETE FROM channels WHERE parent_id = ?').run(channel.id); // tópicos/posts juntos
    db.prepare('DELETE FROM channels WHERE id = ?').run(channel.id);
  })();
  req.app.get('io')?.to(serverRooms(req.params.serverId)).emit('channel:deleted', { serverId: req.params.serverId, channelId: channel.id });
  res.json({ ok: true });
});

// Arrastar e soltar: ordem das categorias e dos canais (e de qual categoria cada um é), tudo de uma vez.
// body: { categories: [id...], channels: [{ id, category_id|null }...] } — a ordem do array é a posição.
router.put('/:serverId/layout', requireServerPermission('gerenciar_canais'), (req, res) => {
  const serverId = req.params.serverId;
  const cats = new Set(db.prepare('SELECT id FROM categories WHERE server_id = ?').all(serverId).map((c) => c.id));
  const chans = new Set(db.prepare('SELECT id FROM channels WHERE server_id = ? AND parent_id IS NULL').all(serverId).map((c) => c.id));
  const catOrder = Array.isArray(req.body?.categories) ? req.body.categories : [];
  const chanOrder = Array.isArray(req.body?.channels) ? req.body.channels : [];
  if (catOrder.some((id) => !cats.has(id)) || chanOrder.some((c) => !chans.has(c?.id) || (c.category_id && !cats.has(c.category_id)))) {
    return res.status(400).json({ error: 'Organização inválida (algum canal ou categoria não é deste servidor)' });
  }
  db.transaction(() => {
    catOrder.forEach((id, i) => db.prepare('UPDATE categories SET position = ? WHERE id = ?').run(i, id));
    chanOrder.forEach((c, i) => db.prepare('UPDATE channels SET position = ?, category_id = ? WHERE id = ?').run(i, c.category_id || null, c.id));
  })();
  const layout = {
    categories: db.prepare('SELECT * FROM categories WHERE server_id = ? ORDER BY position').all(serverId),
    channels: db.prepare('SELECT id, position, category_id FROM channels WHERE server_id = ? AND parent_id IS NULL').all(serverId),
  };
  req.app.get('io')?.to(serverRooms(serverId)).emit('server:layout', { serverId, ...layout });
  res.json(layout);
});

module.exports = router;
