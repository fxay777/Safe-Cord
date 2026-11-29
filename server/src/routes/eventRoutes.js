// Eventos agendados do servidor. Montado em /api/servers/:serverId/events.
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const db = require('../db');
const { requireAuth } = require('../auth');
const { hasPermission } = require('../permissions');
const { canViewChannel } = require('../tickets');
const { serverRooms, roomsOf, userCard } = require('../channelx');

const router = express.Router({ mergeParams: true });
router.use(requireAuth);
router.use((req, res, next) => {
  if (!db.prepare('SELECT 1 FROM server_members WHERE server_id = ? AND user_id = ?').get(req.params.serverId, req.user.id)) {
    return res.status(403).json({ error: 'Você não é membro deste servidor' });
  }
  next();
});
const canManage = (req) => hasPermission(req.params.serverId, req.user.id, 'gerenciar_eventos');
const getEvent = (req) => db.prepare('SELECT * FROM server_events WHERE id = ? AND server_id = ?').get(req.params.eventId, req.params.serverId);

function serialize(e, userId) {
  const channel = e.channel_id ? db.prepare('SELECT id, name, type FROM channels WHERE id = ?').get(e.channel_id) : null;
  return {
    ...e,
    reminded: undefined,
    channel,
    creator: userCard(e.created_by),
    interested_count: db.prepare('SELECT COUNT(*) n FROM event_interests WHERE event_id = ?').get(e.id).n,
    interested: Boolean(userId && db.prepare('SELECT 1 FROM event_interests WHERE event_id = ? AND user_id = ?').get(e.id, userId)),
  };
}
// O "interested" é por pessoa, então o broadcast manda sem ele e cada app mantém o seu
function broadcast(req, e) {
  const data = serialize(e, null);
  delete data.interested;
  req.app.get('io')?.to(serverRooms(e.server_id)).emit('event:updated', { serverId: e.server_id, event: data });
}

function validate(req, current = {}) {
  const b = req.body || {};
  const title = b.title !== undefined ? String(b.title).trim().slice(0, 100) : current.title;
  if (!title) return { error: 'Dê um nome pro evento' };
  const description = b.description !== undefined ? String(b.description).trim().slice(0, 1000) : (current.description || '');
  const starts = b.starts_at !== undefined ? Number(b.starts_at) : current.starts_at;
  if (!Number.isFinite(starts)) return { error: 'Escolha quando o evento começa' };
  if (b.starts_at !== undefined && starts < Date.now() - 60_000) return { error: 'O início precisa ser no futuro' };
  if (starts > Date.now() + 365 * 864e5) return { error: 'No máximo 1 ano pra frente' };
  const ends = b.ends_at !== undefined ? (b.ends_at ? Number(b.ends_at) : null) : (current.ends_at ?? null);
  if (ends !== null && (!Number.isFinite(ends) || ends <= starts)) return { error: 'O fim precisa ser depois do início' };
  const type = b.location_type !== undefined ? (b.location_type === 'external' ? 'external' : 'voice') : (current.location_type || 'voice');
  let channelId = null; let location = null;
  if (type === 'voice') {
    const id = b.channel_id !== undefined ? b.channel_id : current.channel_id;
    const ch = id ? db.prepare("SELECT * FROM channels WHERE id = ? AND server_id = ? AND type = 'voice'").get(id, req.params.serverId) : null;
    if (!ch || !canViewChannel(ch, req.user.id)) return { error: 'Escolha um canal de voz do servidor' };
    channelId = ch.id;
  } else {
    location = String(b.location !== undefined ? b.location : current.location || '').trim().slice(0, 200);
    if (!location) return { error: 'Diga onde vai ser (link ou endereço)' };
  }
  return { title, description, starts_at: starts, ends_at: ends, location_type: type, channel_id: channelId, location };
}

router.get('/', (req, res) => {
  const cutoff = Date.now() - 864e5; // eventos encerrados somem depois de 1 dia
  const rows = db.prepare(
    `SELECT * FROM server_events WHERE server_id = ? AND status != 'canceled'
       AND (status != 'ended' OR COALESCE(ends_at, starts_at) > ?) ORDER BY (status = 'active') DESC, starts_at ASC LIMIT 50`,
  ).all(req.params.serverId, cutoff);
  res.json({ events: rows.map((e) => serialize(e, req.user.id)), canManage: canManage(req) });
});

router.post('/', (req, res) => {
  if (!canManage(req)) return res.status(403).json({ error: 'Você não tem permissão pra criar eventos' });
  const open = db.prepare("SELECT COUNT(*) n FROM server_events WHERE server_id = ? AND status IN ('scheduled','active')").get(req.params.serverId).n;
  if (open >= 30) return res.status(400).json({ error: 'No máximo 30 eventos agendados por servidor' });
  const v = validate(req);
  if (v.error) return res.status(400).json(v);
  const id = uuidv4();
  db.prepare(
    `INSERT INTO server_events (id, server_id, title, description, starts_at, ends_at, location_type, channel_id, location, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, req.params.serverId, v.title, v.description, v.starts_at, v.ends_at, v.location_type, v.channel_id, v.location, req.user.id, Date.now());
  // quem cria já fica interessado (recebe o aviso quando começar)
  db.prepare('INSERT INTO event_interests (event_id, user_id, created_at) VALUES (?, ?, ?)').run(id, req.user.id, Date.now());
  const e = db.prepare('SELECT * FROM server_events WHERE id = ?').get(id);
  broadcast(req, e);
  res.status(201).json({ event: serialize(e, req.user.id) });
});

router.put('/:eventId', (req, res) => {
  const e = getEvent(req);
  if (!e) return res.status(404).json({ error: 'Evento não encontrado' });
  if (!canManage(req)) return res.status(403).json({ error: 'Você não tem permissão pra editar eventos' });
  if (['ended', 'canceled'].includes(e.status)) return res.status(400).json({ error: 'Esse evento já terminou' });
  const v = validate(req, e);
  if (v.error) return res.status(400).json(v);
  db.prepare('UPDATE server_events SET title = ?, description = ?, starts_at = ?, ends_at = ?, location_type = ?, channel_id = ?, location = ?, reminded = CASE WHEN ? != starts_at THEN 0 ELSE reminded END WHERE id = ?')
    .run(v.title, v.description, v.starts_at, v.ends_at, v.location_type, v.channel_id, v.location, v.starts_at, e.id);
  const updated = db.prepare('SELECT * FROM server_events WHERE id = ?').get(e.id);
  broadcast(req, updated);
  res.json({ event: serialize(updated, req.user.id) });
});

// Começar / encerrar / cancelar na mão
router.post('/:eventId/:action(start|end|cancel)', (req, res) => {
  const e = getEvent(req);
  if (!e) return res.status(404).json({ error: 'Evento não encontrado' });
  if (!canManage(req)) return res.status(403).json({ error: 'Você não tem permissão' });
  const next = { start: 'active', end: 'ended', cancel: 'canceled' }[req.params.action];
  const allowed = { start: ['scheduled'], end: ['active'], cancel: ['scheduled', 'active'] }[req.params.action];
  if (!allowed.includes(e.status)) return res.status(400).json({ error: 'Não dá pra fazer isso com o evento agora' });
  db.prepare('UPDATE server_events SET status = ?, ends_at = CASE WHEN ? = \'ended\' THEN ? ELSE ends_at END WHERE id = ?').run(next, next, Date.now(), e.id);
  const updated = db.prepare('SELECT * FROM server_events WHERE id = ?').get(e.id);
  if (next === 'active') notifyStart(req.app.get('io'), updated);
  broadcast(req, updated);
  res.json({ event: serialize(updated, req.user.id) });
});

router.post('/:eventId/interest', (req, res) => {
  const e = getEvent(req);
  if (!e || ['ended', 'canceled'].includes(e.status)) return res.status(404).json({ error: 'Evento não encontrado' });
  const has = db.prepare('SELECT 1 FROM event_interests WHERE event_id = ? AND user_id = ?').get(e.id, req.user.id);
  if (has) db.prepare('DELETE FROM event_interests WHERE event_id = ? AND user_id = ?').run(e.id, req.user.id);
  else db.prepare('INSERT INTO event_interests (event_id, user_id, created_at) VALUES (?, ?, ?)').run(e.id, req.user.id, Date.now());
  broadcast(req, e);
  res.json({ event: serialize(e, req.user.id) });
});

function notifyStart(io, e) {
  db.prepare('UPDATE server_events SET reminded = 1 WHERE id = ?').run(e.id);
  const ids = db.prepare('SELECT user_id FROM event_interests WHERE event_id = ?').all(e.id).map((r) => r.user_id);
  const server = db.prepare('SELECT name FROM servers WHERE id = ?').get(e.server_id);
  const channel = e.channel_id ? db.prepare('SELECT id, name FROM channels WHERE id = ?').get(e.channel_id) : null;
  io?.to(roomsOf(ids)).emit('event:starting', { serverId: e.server_id, serverName: server?.name, event: { id: e.id, title: e.title, channel, location: e.location, location_type: e.location_type } });
}

/** A cada 20s: começa os que chegaram na hora (e avisa quem marcou interesse) e encerra os que passaram do fim. */
function startEventScheduler(io) {
  const tick = () => {
    const now = Date.now();
    for (const e of db.prepare("SELECT * FROM server_events WHERE status = 'scheduled' AND starts_at <= ?").all(now)) {
      db.prepare("UPDATE server_events SET status = 'active' WHERE id = ?").run(e.id);
      const updated = { ...e, status: 'active' };
      if (!e.reminded) notifyStart(io, updated);
      io?.to(serverRooms(e.server_id)).emit('event:updated', { serverId: e.server_id, event: { ...serialize(updated, null), interested: undefined } });
    }
    for (const e of db.prepare("SELECT * FROM server_events WHERE status = 'active' AND ends_at IS NOT NULL AND ends_at <= ?").all(now)) {
      db.prepare("UPDATE server_events SET status = 'ended' WHERE id = ?").run(e.id);
      io?.to(serverRooms(e.server_id)).emit('event:updated', { serverId: e.server_id, event: { ...serialize({ ...e, status: 'ended' }, null), interested: undefined } });
    }
  };
  const t = setInterval(tick, Number(process.env.EVENT_TICK_MS || 20000));
  t.unref?.();
  tick();
}

module.exports = router;
module.exports.startEventScheduler = startEventScheduler;
