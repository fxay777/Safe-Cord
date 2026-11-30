// Música nas calls, sem bot: o servidor só guarda a FILA e QUANDO a música atual começou.
// Cada app toca o mesmo vídeo no player oficial do YouTube, sincronizado — nenhum áudio passa
// pelo servidor e nada é extraído do YouTube (é isso que as regras do YouTube proíbem).
const { v4: uuidv4 } = require('uuid');
const db = require('./db');
const { hasPermission } = require('./permissions');

const MAX_QUEUE = 50;
const MAX_PER_USER = 5;
const START_LEAD_MS = 900; // folga pra todo mundo carregar antes de começar
const rooms = new Map(); // roomId -> { queue, current, startedAt, paused, position, votes:Set }
const metaCache = new Map();

/** Aceita link do YouTube (watch, youtu.be, shorts, music, embed, live) ou o próprio id. */
function parseYouTubeId(input) {
  const s = String(input || '').trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  let u;
  try { u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); } catch { return null; }
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  let id = null;
  if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v');
    else { const m = u.pathname.match(/^\/(shorts|embed|live|v)\/([^/?#]+)/); if (m) id = m[2]; }
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

/** Título/canal pelo oEmbed público do YouTube (sem chave). Se falhar, segue com o básico. */
async function fetchMeta(videoId) {
  if (metaCache.has(videoId)) return metaCache.get(videoId);
  const basic = { title: 'Vídeo do YouTube', author: '', placeholder: true, thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` };
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 3500);
    const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`, { signal: ctrl.signal });
    clearTimeout(t);
    if (r.status === 401 || r.status === 403) return { ...basic, blocked: true }; // dono não deixa incorporar
    if (r.status === 404 || r.status === 400) return { ...basic, missing: true };
    if (!r.ok) return basic;
    const d = await r.json();
    const meta = { title: String(d.title || basic.title).slice(0, 200), author: String(d.author_name || '').slice(0, 100), thumbnail: basic.thumbnail };
    metaCache.set(videoId, meta);
    return meta;
  } catch { return basic; }
}

function serverIdOf(roomId) {
  if (roomId.startsWith('dm:')) return null;
  return db.prepare('SELECT server_id FROM channels WHERE id = ?').get(roomId)?.server_id || null;
}
/** Em chamada privada todo mundo controla; em servidor, quem tem "Controlar a música". */
function canControl(roomId, userId) {
  const serverId = serverIdOf(roomId);
  return serverId ? hasPermission(serverId, userId, 'controlar_musica') : true;
}

function stateOf(roomId) {
  if (!rooms.has(roomId)) rooms.set(roomId, { queue: [], current: null, startedAt: 0, paused: false, position: 0, votes: new Set() });
  return rooms.get(roomId);
}
function publicState(roomId, listeners) {
  const st = rooms.get(roomId);
  if (!st) return { roomId, current: null, queue: [], paused: false, position: 0, startedAt: 0, votes: 0, needed: 1, serverNow: Date.now() };
  return {
    roomId, current: st.current, queue: st.queue, paused: st.paused, position: st.position, startedAt: st.startedAt,
    votes: st.votes.size, needed: Math.max(1, Math.ceil(listeners / 2)), serverNow: Date.now(),
  };
}

function attachMusic(io, socket, { voiceRooms }) {
  const listeners = (roomId) => voiceRooms.get(roomId)?.size || 0;
  const broadcast = (roomId) => io.to(`voice:${roomId}`).emit('music:state', publicState(roomId, listeners(roomId)));
  const reply = (ack) => (typeof ack === 'function' ? ack : () => {});
  const me = () => ({ id: socket.user.id, username: socket.user.username, display_name: socket.user.display_name || null });
  const elapsed = (st) => (st.paused ? st.position : Math.max(0, (Date.now() - st.startedAt) / 1000));
  function next(roomId) {
    const st = stateOf(roomId);
    st.current = st.queue.shift() || null;
    st.startedAt = Date.now() + START_LEAD_MS;
    st.paused = false; st.position = 0; st.votes = new Set();
    broadcast(roomId);
  }

  // Relógio do servidor (o app calcula a diferença pro próprio relógio e sincroniza certinho)
  socket.on('music:time', (_p, ack) => reply(ack)({ now: Date.now() }));

  socket.on('music:get', (_p, ack) => {
    const roomId = socket.data.voiceChannel;
    if (!roomId) return reply(ack)({ error: 'Você não está numa call' });
    reply(ack)({ state: publicState(roomId, listeners(roomId)), canControl: canControl(roomId, socket.user.id) });
  });

  socket.on('music:add', async ({ input } = {}, ack) => {
    const done = reply(ack);
    const roomId = socket.data.voiceChannel;
    if (!roomId) return done({ error: 'Entre numa call pra pôr música' });
    const videoId = parseYouTubeId(input);
    if (!videoId) return done({ error: 'Cole um link do YouTube (youtube.com/watch?v=… ou youtu.be/…)' });
    const st = stateOf(roomId);
    if (st.queue.length >= MAX_QUEUE) return done({ error: `A fila está cheia (máx. ${MAX_QUEUE})` });
    if (!canControl(roomId, socket.user.id) && st.queue.filter((q) => q.addedBy.id === socket.user.id).length >= MAX_PER_USER) {
      return done({ error: `Você já tem ${MAX_PER_USER} músicas na fila — espere tocar` });
    }
    const meta = await fetchMeta(videoId);
    if (meta.blocked) return done({ error: 'O dono desse vídeo não deixa ele tocar fora do YouTube' });
    if (meta.missing) return done({ error: 'Vídeo não encontrado (privado ou apagado?)' });
    if (socket.data.voiceChannel !== roomId) return done({ error: 'Você saiu da call' });
    const item = { id: uuidv4(), videoId, title: meta.title, author: meta.author, placeholder: Boolean(meta.placeholder), thumbnail: meta.thumbnail, duration: null, addedBy: me(), addedAt: Date.now() };
    if (!st.current) { st.queue.unshift(item); next(roomId); } else { st.queue.push(item); broadcast(roomId); }
    done({ ok: true, item, playingNow: st.current?.id === item.id });
  });

  socket.on('music:control', ({ action, itemId, position } = {}, ack) => {
    const done = reply(ack);
    const roomId = socket.data.voiceChannel;
    if (!roomId || !rooms.has(roomId)) return done({ error: 'Nada tocando nessa call' });
    const st = rooms.get(roomId);
    const ctrl = canControl(roomId, socket.user.id);
    const mine = (item) => item?.addedBy?.id === socket.user.id;
    switch (action) {
      case 'pause':
        if (!ctrl) return done({ error: 'Só quem pode controlar a música pausa' });
        if (!st.current || st.paused) return done({ ok: true });
        st.position = elapsed(st); st.paused = true; break;
      case 'resume':
        if (!ctrl) return done({ error: 'Só quem pode controlar a música continua' });
        if (!st.current || !st.paused) return done({ ok: true });
        st.startedAt = Date.now() - st.position * 1000; st.paused = false; break;
      case 'seek': {
        if (!ctrl) return done({ error: 'Só quem pode controlar a música avança' });
        const p = Math.max(0, Number(position) || 0);
        if (st.current?.duration && p > st.current.duration) return done({ error: 'Passou do fim da música' });
        if (st.paused) st.position = p; else st.startedAt = Date.now() - p * 1000;
        break;
      }
      case 'skip':
        if (!ctrl && !mine(st.current)) return done({ error: 'Vote pra pular — ou peça pra quem controla a música' });
        next(roomId); return done({ ok: true });
      case 'remove': {
        const item = st.queue.find((q) => q.id === itemId);
        if (!item) return done({ error: 'Essa música não está mais na fila' });
        if (!ctrl && !mine(item)) return done({ error: 'Você só tira da fila as músicas que você pôs' });
        st.queue = st.queue.filter((q) => q.id !== itemId); break;
      }
      case 'move': {
        if (!ctrl) return done({ error: 'Só quem controla a música reordena a fila' });
        const i = st.queue.findIndex((q) => q.id === itemId);
        if (i < 0) return done({ error: 'Música não está na fila' });
        const [item] = st.queue.splice(i, 1);
        st.queue.splice(Math.max(0, Math.min(st.queue.length, Number(position) || 0)), 0, item);
        break;
      }
      case 'clear':
        if (!ctrl) return done({ error: 'Só quem controla a música limpa a fila' });
        st.queue = []; break;
      case 'stop':
        if (!ctrl) return done({ error: 'Só quem controla a música para tudo' });
        st.queue = []; st.current = null; st.votes = new Set(); break;
      default: return done({ error: 'Ação desconhecida' });
    }
    broadcast(roomId);
    done({ ok: true });
  });

  // Votação pra pular: metade (arredondando pra cima) de quem está na call
  socket.on('music:vote-skip', (_p, ack) => {
    const done = reply(ack);
    const roomId = socket.data.voiceChannel;
    const st = roomId && rooms.get(roomId);
    if (!st?.current) return done({ error: 'Nada tocando' });
    if (st.votes.has(socket.user.id)) st.votes.delete(socket.user.id); else st.votes.add(socket.user.id);
    if (st.votes.size >= Math.max(1, Math.ceil(listeners(roomId) / 2))) next(roomId); else broadcast(roomId);
    done({ ok: true });
  });

  // O primeiro app que vê a música acabar avisa; ids repetidos são ignorados
  socket.on('music:ended', ({ itemId } = {}) => {
    const roomId = socket.data.voiceChannel;
    const st = roomId && rooms.get(roomId);
    if (!st?.current || st.current.id !== itemId || st.paused) return;
    if (elapsed(st) < 3) return; // proteção contra "acabou" falso logo no começo
    next(roomId);
  });
  // O player descobre a duração; guarda pra barra de progresso de todo mundo
  socket.on('music:duration', ({ itemId, duration } = {}) => {
    const roomId = socket.data.voiceChannel;
    const st = roomId && rooms.get(roomId);
    const d = Number(duration);
    if (!st?.current || st.current.id !== itemId || st.current.duration || !(d > 0 && d < 24 * 3600)) return;
    st.current.duration = Math.round(d);
    broadcast(roomId);
  });
  // Servidor não conseguiu o título (oEmbed fora do ar): o player conta. Só vale pra quem ainda não tem título.
  socket.on('music:meta', ({ itemId, title, author } = {}) => {
    const roomId = socket.data.voiceChannel;
    const st = roomId && rooms.get(roomId);
    if (!st?.current || st.current.id !== itemId || !st.current.placeholder) return;
    const t = String(title || '').trim().slice(0, 200);
    if (!t) return;
    st.current.title = t; st.current.author = String(author || '').trim().slice(0, 100); st.current.placeholder = false;
    metaCache.set(st.current.videoId, { title: st.current.title, author: st.current.author, thumbnail: st.current.thumbnail });
    broadcast(roomId);
  });

  // Vídeo que não toca incorporado (erro 101/150) ou sumiu: pula sozinho e avisa
  socket.on('music:error', ({ itemId, code } = {}) => {
    const roomId = socket.data.voiceChannel;
    const st = roomId && rooms.get(roomId);
    if (!st?.current || st.current.id !== itemId) return;
    if (![2, 5, 100, 101, 150, 153].includes(Number(code))) return;
    io.to(`voice:${roomId}`).emit('music:notice', { message: `"${st.current.title}" não pode tocar fora do YouTube — pulando` });
    next(roomId);
  });
}

/** Chamada esvaziou: a fila some junto. */
function clearRoom(roomId) { rooms.delete(roomId); }
/** Alguém saiu: refaz a conta de votos (e tira o voto de quem saiu). */
function onLeave(io, roomId, userId, listeners) {
  const st = rooms.get(roomId);
  if (!st) return;
  st.votes.delete(userId);
  io.to(`voice:${roomId}`).emit('music:state', publicState(roomId, listeners));
}

module.exports = { attachMusic, clearRoom, onLeave, parseYouTubeId, _rooms: rooms };
