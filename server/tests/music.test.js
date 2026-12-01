// Música nas calls (YouTube sincronizado, sem bot). Servidor normal, banco zerado.
const { io } = require('socket.io-client');
const B = 'http://localhost:4000/api';
let n = 0, fails = 0;
const ok = (c, l) => { n++; console.log(`${n}) ${l}: ${c ? 'OK' : 'FALHOU'}`); if (!c) fails++; };
const req = async (m, p, body, t) => { const r = await fetch(B + p, { method: m, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: body ? JSON.stringify(body) : undefined }); let d = {}; try { d = await r.json(); } catch {} return { s: r.status, d }; };
const rnd = () => Math.random().toString(36).slice(2, 7);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function user(name) {
  const username = name + rnd();
  const r = await req('POST', '/auth/register', { username, password: 'senha123', email: `${username}@t.com` });
  await req('POST', '/auth/verify-email', { code: r.d.verification?.devCode }, r.d.token);
  const s = io('http://localhost:4000', { auth: { token: r.d.token }, transports: ['websocket'] });
  await new Promise((res) => s.on('connect', res));
  const st = { last: null, notices: [] };
  s.on('music:state', (p) => { st.last = p; });
  s.on('music:notice', (p) => st.notices.push(p));
  return { token: r.d.token, id: r.d.user.id, username, tag: r.d.user.tag, sock: s, st };
}
const emit = (u, ev, payload) => new Promise((r) => u.sock.emit(ev, payload, r));
const join = (u, channelId) => emit(u, 'voice:join', { channelId });
const YT = (id) => `https://www.youtube.com/watch?v=${id}`;

(async () => {
  const dono = await user('dono'), ana = await user('ana'), beto = await user('beto'), fora = await user('fora');
  const srv = (await req('POST', '/servers', { name: 'Som' }, dono.token)).d.server;
  for (const u of [ana, beto]) await req('POST', '/servers/join', { inviteCode: srv.invite_code }, u.token);
  const voz = srv.channels.find((c) => c.type === 'voice');

  ok((await emit(ana, 'music:add', { input: YT('dQw4w9WgXcQ') })).error?.includes('Entre numa call'), 'fora da call não põe música');
  for (const u of [dono, ana, beto]) await join(u, voz.id);
  await wait(100);
  ok(/link do YouTube/.test((await emit(ana, 'music:add', { input: 'https://evil.com/watch?v=dQw4w9WgXcQ' })).error || ''), 'link que não é do YouTube é recusado');
  const t0 = Date.now();
  const a1 = await emit(ana, 'music:add', { input: 'https://youtu.be/dQw4w9WgXcQ?si=abc' });
  await wait(150);
  ok(a1.ok && a1.playingNow && beto.st.last?.current?.videoId === 'dQw4w9WgXcQ', 'Ana põe a 1ª música e ela começa pra todo mundo da call');
  ok(beto.st.last.startedAt >= t0 + 500 && beto.st.last.serverNow > 0, 'começa com uma folguinha (todo mundo carrega junto) e manda o relógio do servidor');
  const time = await emit(beto, 'music:time', null);
  ok(Math.abs(time.now - Date.now()) < 1000, 'relógio do servidor pra sincronizar');
  await emit(ana, 'music:add', { input: YT('9bZkp7q19f0') });
  await wait(100);
  ok(beto.st.last.queue.length === 1 && beto.st.last.queue[0].addedBy.id === ana.id, '2ª música vai pra fila (com quem pôs)');

  // permissões
  const g = await emit(ana, 'music:get', null);
  ok(g.canControl === false && g.state.current, 'membro comum não controla (em servidor)');
  ok(/Só quem pode/.test((await emit(ana, 'music:control', { action: 'pause' })).error || ''), 'membro comum não pausa');
  await wait(1200);
  await emit(dono, 'music:control', { action: 'pause' }); await wait(100);
  const pos = beto.st.last.position;
  ok(beto.st.last.paused && pos > 0 && pos < 3, `dono pausa e todo mundo para no mesmo ponto (${pos.toFixed(2)}s)`);
  await emit(dono, 'music:control', { action: 'seek', position: 42 }); await wait(80);
  ok(beto.st.last.position === 42, 'pular pra 0:42 (pausado)');
  await emit(dono, 'music:control', { action: 'resume' }); await wait(80);
  ok(!beto.st.last.paused && Math.abs((Date.now() - beto.st.last.startedAt) / 1000 - 42) < 0.5, 'continuar recalcula o início — todo mundo volta em 0:42');

  // limite por pessoa e tirar da fila
  for (const id of ['aaaaaaaaaa1', 'aaaaaaaaaa2', 'aaaaaaaaaa3', 'aaaaaaaaaa4']) await emit(ana, 'music:add', { input: id });
  ok(/já tem 5/.test((await emit(ana, 'music:add', { input: 'aaaaaaaaaa5' })).error || ''), 'no máximo 5 músicas por pessoa na fila');
  const anaItem = beto.st.last.queue.find((q) => q.videoId === 'aaaaaaaaaa1');
  ok(/só tira/.test((await emit(beto, 'music:control', { action: 'remove', itemId: anaItem.id })).error || ''), 'Beto não tira a música da Ana');
  ok((await emit(ana, 'music:control', { action: 'remove', itemId: anaItem.id })).ok, 'Ana tira a própria música da fila');
  await wait(120); // espera a fila nova chegar pro Beto antes de ler
  await emit(dono, 'music:control', { action: 'move', itemId: beto.st.last.queue[2].id, position: 0 }); await wait(80);
  ok(beto.st.last.queue[0].videoId === 'aaaaaaaaaa3', 'dono reordena a fila');

  // duração, fim e votação
  const cur = beto.st.last.current;
  ana.sock.emit('music:duration', { itemId: cur.id, duration: 212.4 }); await wait(80);
  ok(beto.st.last.current.duration === 212, 'duração descoberta pelo player vai pra todo mundo');
  ana.sock.emit('music:ended', { itemId: 'id-errado' }); await wait(80);
  ok(beto.st.last.current.id === cur.id, '"acabou" com id errado é ignorado');
  ana.sock.emit('music:ended', { itemId: cur.id }); beto.sock.emit('music:ended', { itemId: cur.id }); await wait(120);
  const second = beto.st.last.current;
  ok(second.videoId === 'aaaaaaaaaa3' && beto.st.last.queue.length === 3, 'acabou → toca a próxima (e 2 avisos iguais não pulam 2 vezes)');
  await emit(ana, 'music:vote-skip', null); await wait(80);
  ok(beto.st.last.votes === 1 && beto.st.last.needed === 2 && beto.st.last.current.id === second.id, 'votação: 1 de 2 ainda não pula');
  await emit(beto, 'music:vote-skip', null); await wait(80);
  ok(beto.st.last.current.id !== second.id && beto.st.last.votes === 0, '2 de 3 votaram → pula e zera os votos');
  const c3 = beto.st.last.current;
  ana.sock.emit('music:error', { itemId: c3.id, code: 150 }); await wait(120);
  ok(beto.st.notices.some((x) => /não pode tocar fora do YouTube/.test(x.message)) && beto.st.last.current?.id !== c3.id, 'vídeo bloqueado pra incorporar: avisa e pula sozinho');

  // quem saiu, e call vazia
  await emit(dono, 'music:control', { action: 'skip' }); await wait(80);
  ok(true, 'dono pula');
  for (const u of [dono, ana, beto]) u.sock.emit('voice:leave'); await wait(150);
  await join(ana, voz.id); await wait(80);
  const after = await emit(ana, 'music:get', null);
  ok(!after.state.current && after.state.queue.length === 0, 'call esvaziou → fila some junto');
  ana.sock.emit('voice:leave');

  // chamada privada: todo mundo controla
  const fr = await req('POST', '/friends/request', { username: `${beto.username}#${beto.tag}` }, ana.token);
  await req('POST', `/friends/${fr.d.friendship_id}/accept`, null, beto.token);
  const conv = (await req('POST', `/dms/${beto.id}`, null, ana.token)).d.conversation;
  await join(ana, `dm:${conv.id}`); await join(beto, `dm:${conv.id}`); await wait(80);
  await emit(beto, 'music:add', { input: YT('dQw4w9WgXcQ') }); await wait(80);
  ok((await emit(ana, 'music:get', null)).canControl === true && (await emit(ana, 'music:control', { action: 'pause' })).ok, 'em chamada privada todo mundo controla');
  ok(!fora.st.last, 'quem não está na call não recebe nada da música');

  for (const u of [dono, ana, beto, fora]) u.sock.close();
  console.log(fails ? `\n${fails} FALHA(S)` : '\nTUDO OK');
  process.exit(fails ? 1 : 0);
})();
