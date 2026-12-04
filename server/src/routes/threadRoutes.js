// Tópicos (threads) em canais de texto/avisos e posts de fórum. Montado em /api/channels.
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const db = require('../db');
const { requireAuth } = require('../auth');
const { hasPermission } = require('../permissions');
const { canViewChannel } = require('../tickets');
const X = require('../channelx');
const { sanitizeAttachments } = require('../attachments');

const router = express.Router();
router.use(requireAuth);

function loadVisible(req, res, id) {
  const ch = X.getChannel(id);
  if (!ch || !canViewChannel(ch, req.user.id)) { res.status(404).json({ error: 'Canal não encontrado' }); return null; }
  return ch;
}
const canModerate = (ch, userId) => hasPermission(ch.server_id, userId, 'gerenciar_topicos');

function emitThread(req, thread, event = 'thread:updated') {
  const io = req.app.get('io');
  io?.to(X.roomsOf(X.channelAudienceIds(thread))).emit(event, { serverId: thread.server_id, parentId: thread.parent_id, thread: X.threadSummary(thread) });
}

// Lista tópicos/posts de um canal. ?archived=1 pra ver os fechados. Fórum: ?tag=id&sort=recent|new|top&q=texto
router.get('/:channelId/threads', (req, res) => {
  const ch = loadVisible(req, res, req.params.channelId); if (!ch) return;
  if (!X.PARENT_TYPES.has(ch.type)) return res.status(400).json({ error: 'Esse canal não tem tópicos' });
  const archived = req.query.archived === '1' ? 1 : 0;
  const sort = { new: 'created_at DESC', top: 'message_count DESC, last_message_at DESC' }[req.query.sort] || 'COALESCE(last_message_at, created_at) DESC';
  let rows = db.prepare(`SELECT * FROM channels WHERE parent_id = ? AND archived = ? ORDER BY pinned DESC, ${sort} LIMIT 200`).all(ch.id, archived);
  if (req.query.tag) rows = rows.filter((t) => X.parseJson(t.tags, []).includes(req.query.tag));
  if (req.query.q) { const q = String(req.query.q).toLowerCase(); rows = rows.filter((t) => t.name.toLowerCase().includes(q)); }
  res.json({ threads: rows.map(X.threadSummary), tags: ch.type === 'forum' ? X.parseJson(ch.tags, []) : [], counts: {
    active: db.prepare('SELECT COUNT(*) n FROM channels WHERE parent_id = ? AND archived = 0').get(ch.id).n,
    archived: db.prepare('SELECT COUNT(*) n FROM channels WHERE parent_id = ? AND archived = 1').get(ch.id).n,
  } });
});

// Um tópico (pra abrir direto por link/notificação)
router.get('/:channelId/thread', (req, res) => {
  const t = loadVisible(req, res, req.params.channelId); if (!t) return;
  if (t.type !== 'thread') return res.status(400).json({ error: 'Não é um tópico' });
  res.json({ thread: X.threadSummary(t), parent: X.getChannel(t.parent_id) });
});

// Cria tópico (canal de texto/avisos, opcionalmente a partir de uma mensagem) ou post (fórum: título + 1ª mensagem obrigatórios)
router.post('/:channelId/threads', (req, res) => {
  const parent = loadVisible(req, res, req.params.channelId); if (!parent) return;
  const muted = require('../sanctions').muteMessage(req.user.id);
  if (muted) return res.status(403).json({ error: muted, code: 'MUTED' });
  if (!X.PARENT_TYPES.has(parent.type)) return res.status(400).json({ error: 'Não dá pra criar tópico nesse canal' });
  if (parent.ticket_id) return res.status(400).json({ error: 'Tickets não têm tópicos' });
  const title = String(req.body?.title || '').trim().slice(0, 100);
  const content = String(req.body?.content || '').trim().slice(0, 4000);
  const attachments = sanitizeAttachments(req.body?.attachments);
  const userId = req.user.id;

  let starter = null;
  if (req.body?.messageId) {
    starter = db.prepare('SELECT * FROM messages WHERE id = ? AND channel_id = ?').get(req.body.messageId, parent.id);
    if (!starter) return res.status(404).json({ error: 'Mensagem não encontrada' });
    const existing = db.prepare('SELECT * FROM channels WHERE starter_message_id = ?').get(starter.id);
    if (existing) return res.status(409).json({ error: 'Essa mensagem já tem um tópico', thread: X.threadSummary(existing) });
  }
  if (parent.type === 'forum') {
    if (!title) return res.status(400).json({ error: 'Dê um título pro post' });
    if (!content && attachments.length === 0) return res.status(400).json({ error: 'Escreva alguma coisa no post' });
    if (parent.locked && !canModerate(parent, userId)) return res.status(403).json({ error: 'Esse fórum está trancado' });
  }
  const name = title || (starter ? (starter.content || 'Tópico').slice(0, 60) : '');
  if (!name) return res.status(400).json({ error: 'Dê um nome pro tópico' });
  const wait = X.slowmodeWait(parent, userId);
  if (wait) return res.status(429).json({ error: `Modo lento: espere ${wait}s`, retryAfter: wait });

  let tags = [];
  if (parent.type === 'forum' && Array.isArray(req.body?.tags)) {
    const available = new Set(X.parseJson(parent.tags, []).map((t) => t.id));
    tags = [...new Set(req.body.tags.filter((t) => available.has(t)))].slice(0, 5);
  }

  const id = uuidv4();
  const now = Date.now();
  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO channels (id, server_id, name, type, position, parent_id, owner_id, starter_message_id, tags, last_message_at, message_count, created_at)
       VALUES (?, ?, ?, 'thread', 0, ?, ?, ?, ?, ?, 0, ?)`,
    ).run(id, parent.server_id, name, parent.id, userId, starter?.id || null, JSON.stringify(tags), now, now);
    if (content || attachments.length) {
      db.prepare('INSERT INTO messages (id, channel_id, author_id, content, created_at, attachments) VALUES (?, ?, ?, ?, ?, ?)')
        .run(uuidv4(), id, userId, content, now, JSON.stringify(attachments));
      db.prepare('UPDATE channels SET message_count = 1 WHERE id = ?').run(id);
    }
  });
  tx();
  X.markSent(parent, userId);
  const thread = X.getChannel(id);
  emitThread(req, thread, 'thread:created');
  res.status(201).json({ thread: X.threadSummary(thread) });
});

// Edita: nome/tags (dono do tópico ou staff), arquivar, trancar e fixar (staff; arquivar também o dono)
router.put('/:channelId/thread', (req, res) => {
  const t = loadVisible(req, res, req.params.channelId); if (!t) return;
  if (t.type !== 'thread') return res.status(400).json({ error: 'Não é um tópico' });
  const mod = canModerate(t, req.user.id);
  const owner = t.owner_id === req.user.id;
  if (!mod && !owner) return res.status(403).json({ error: 'Só quem criou ou a staff pode mexer nesse tópico' });
  const b = req.body || {};
  if ((b.locked !== undefined || b.pinned !== undefined) && !mod) return res.status(403).json({ error: 'Só a staff tranca ou fixa' });
  if (t.locked && !mod && b.archived === false) return res.status(403).json({ error: 'Tópico trancado: só a staff reabre' });
  const name = typeof b.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 100) : t.name;
  let tags = X.parseJson(t.tags, []);
  if (Array.isArray(b.tags)) {
    const parent = X.getChannel(t.parent_id);
    const available = new Set(X.parseJson(parent?.tags, []).map((x) => x.id));
    tags = [...new Set(b.tags.filter((x) => available.has(x)))].slice(0, 5);
  }
  const flag = (v, cur) => (v === undefined ? cur : v ? 1 : 0);
  if (b.pinned && !t.pinned) {
    const n = db.prepare('SELECT COUNT(*) n FROM channels WHERE parent_id = ? AND pinned = 1').get(t.parent_id).n;
    if (n >= 5) return res.status(400).json({ error: 'No máximo 5 posts fixados' });
  }
  db.prepare('UPDATE channels SET name = ?, tags = ?, archived = ?, locked = ?, pinned = ? WHERE id = ?')
    .run(name, JSON.stringify(tags), flag(b.archived, t.archived), flag(b.locked, t.locked), flag(b.pinned, t.pinned), t.id);
  const updated = X.getChannel(t.id);
  emitThread(req, updated);
  res.json({ thread: X.threadSummary(updated) });
});

router.delete('/:channelId/thread', (req, res) => {
  const t = loadVisible(req, res, req.params.channelId); if (!t) return;
  if (t.type !== 'thread') return res.status(400).json({ error: 'Não é um tópico' });
  if (!canModerate(t, req.user.id) && t.owner_id !== req.user.id) return res.status(403).json({ error: 'Só quem criou ou a staff pode apagar' });
  const audience = X.channelAudienceIds(t);
  db.prepare('DELETE FROM channels WHERE id = ?').run(t.id);
  req.app.get('io')?.to(X.roomsOf(audience)).emit('thread:deleted', { serverId: t.server_id, parentId: t.parent_id, threadId: t.id });
  res.json({ ok: true });
});

module.exports = router;
