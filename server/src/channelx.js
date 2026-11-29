// Regras compartilhadas dos canais avançados: tópicos, fórum, avisos e modo lento.
const db = require('./db');
const { hasPermission } = require('./permissions');
const { getTicket, ticketAudience } = require('./tickets');

const THREAD_TYPES = new Set(['thread']);
const PARENT_TYPES = new Set(['text', 'announcement', 'forum']); // onde dá pra abrir tópico/post
const getChannel = (id) => (id ? db.prepare('SELECT * FROM channels WHERE id = ?').get(id) : null);
const rootOf = (ch) => (ch?.parent_id ? getChannel(ch.parent_id) : ch);

/** user ids que recebem eventos do canal (tópico herda do canal de origem). */
function channelAudienceIds(channel) {
  const root = rootOf(channel);
  if (!root) return [];
  if (root.ticket_id) return ticketAudience(getTicket(root.ticket_id));
  return db.prepare('SELECT user_id FROM server_members WHERE server_id = ?').all(root.server_id).map((m) => m.user_id);
}
const roomsOf = (ids) => ids.map((u) => `user:${u}`);
const serverRooms = (serverId) => roomsOf(db.prepare('SELECT user_id FROM server_members WHERE server_id = ?').all(serverId).map((m) => m.user_id));

function parseJson(s, fb) { try { const v = JSON.parse(s || ''); return v ?? fb; } catch { return fb; } }

/** Pode escrever? Devolve null se pode, ou a mensagem de erro. */
function writeBlock(channel, userId) {
  if (channel.type === 'voice') return 'Canal de voz não tem chat';
  if (channel.type === 'forum') return 'No fórum, crie um post (ou responda dentro de um)';
  const root = rootOf(channel);
  if (channel.type === 'announcement' && !hasPermission(channel.server_id, userId, 'postar_avisos')) {
    return 'Só quem pode postar avisos escreve aqui';
  }
  if (channel.type === 'thread') {
    if (channel.locked && !hasPermission(channel.server_id, userId, 'gerenciar_topicos')) return 'Esse tópico está trancado';
    // Tópico de canal de avisos: todo mundo comenta (é o lugar pra conversar sobre o aviso)
    if (root?.type === 'forum' && root.locked) return 'Esse fórum está trancado';
  }
  return null;
}

// Modo lento — memória basta (reinício zera, o que é aceitável)
const lastSent = new Map();
function slowmodeWait(channel, userId) {
  const secs = channel.type === 'thread' ? (rootOf(channel)?.slowmode || 0) : (channel.slowmode || 0);
  if (!secs) return 0;
  if (hasPermission(channel.server_id, userId, 'gerenciar_canais') || hasPermission(channel.server_id, userId, 'gerenciar_topicos')) return 0;
  const key = `${channel.id}:${userId}`;
  const last = lastSent.get(key) || 0;
  const wait = last + secs * 1000 - Date.now();
  return wait > 0 ? Math.ceil(wait / 1000) : 0;
}
function markSent(channel, userId) { lastSent.set(`${channel.id}:${userId}`, Date.now()); }

const userCard = (id) => db.prepare('SELECT id, username, tag, display_name, avatar_url, avatar_color FROM users WHERE id = ?').get(id) || null;

/** Resumo de um tópico/post pra listas e cartões. */
function threadSummary(t) {
  const first = db.prepare("SELECT content, attachments, author_id FROM messages WHERE channel_id = ? ORDER BY created_at ASC LIMIT 1").get(t.id);
  const atts = parseJson(first?.attachments, []);
  const image = Array.isArray(atts) ? atts.find((a) => a.type?.startsWith('image/')) : null;
  const recent = db.prepare(
    `SELECT DISTINCT m.author_id FROM messages m WHERE m.channel_id = ? ORDER BY m.created_at DESC LIMIT 12`,
  ).all(t.id).map((r) => r.author_id).slice(0, 3);
  return {
    id: t.id,
    parent_id: t.parent_id,
    server_id: t.server_id,
    name: t.name,
    type: 'thread',
    owner: userCard(t.owner_id),
    starter_message_id: t.starter_message_id,
    archived: Boolean(t.archived),
    locked: Boolean(t.locked),
    pinned: Boolean(t.pinned),
    tags: parseJson(t.tags, []),
    message_count: t.message_count || 0,
    last_message_at: t.last_message_at || t.created_at,
    created_at: t.created_at,
    preview: first ? { content: (first.content || '').slice(0, 220), image: image ? { url: image.url, width: image.width, height: image.height } : null } : null,
    participants: recent.map(userCard).filter(Boolean),
  };
}

/** Tags do fórum: [{id, name, color}] até 20. */
function sanitizeForumTags(input) {
  if (!Array.isArray(input)) return null;
  const out = [];
  const seen = new Set();
  for (const t of input.slice(0, 20)) {
    const name = String(t?.name || '').trim().slice(0, 24);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    const id = /^[a-z0-9-]{1,40}$/i.test(t?.id || '') ? t.id : `t${Math.random().toString(36).slice(2, 9)}`;
    const color = /^#[0-9a-f]{6}$/i.test(t?.color || '') ? t.color : '#5B8CFF';
    out.push({ id, name, color });
  }
  return out;
}

module.exports = { THREAD_TYPES, PARENT_TYPES, getChannel, rootOf, channelAudienceIds, roomsOf, serverRooms, writeBlock, slowmodeWait, markSent, threadSummary, sanitizeForumTags, parseJson, userCard };
