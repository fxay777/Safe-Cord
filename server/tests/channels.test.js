// Canais avançados: avisos, fórum, tópicos, modo lento, arrastar e soltar, eventos, ao vivo. Servidor normal, banco zerado.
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
  const s = io('http://localhost:4000', { auth: { token: r.d.token }, transports: ['websocket'] });
  await new Promise((res) => s.on('connect', res));
  const events = [];
  s.onAny((e, p) => events.push([e, p]));
  return { token: r.d.token, id: r.d.user.id, sock: s, events, got: (e, f = () => true) => events.filter(([x, p]) => x === e && f(p)) };
}
const send = (u, channelId, content) => u.sock.emit('message:send', { channelId, content });

(async () => {
  const dono = await user('dono'), ana = await user('ana'), fora = await user('fora');
  const srv = (await req('POST', '/servers', { name: 'Canais' }, dono.token)).d.server;
  await req('POST', '/servers/join', { inviteCode: srv.invite_code }, ana.token);
  const geral = srv.channels.find((c) => c.type === 'text');
  for (const u of [dono, ana, fora]) { u.sock.emit('server:join', srv.id); u.sock.emit('channel:join', geral.id); }
  await wait(200);

  // ── ao vivo + segurança ──
  const av = (await req('POST', `/servers/${srv.id}/channels`, { name: 'avisos', type: 'announcement' }, dono.token)).d.channel;
  await wait(200);
  ok(av.type === 'announcement' && ana.got('channel:created', (p) => p.channel.id === av.id).length === 1, 'canal novo aparece na hora pros outros membros');
  ok(fora.got('channel:created').length === 0, 'quem não é membro não escuta os eventos do servidor (server:join conferido)');

  // ── avisos ──
  send(ana, av.id, 'oi'); await wait(250);
  ok(ana.got('message:rejected', (p) => /avisos/.test(p.error)).length === 1, 'membro comum não posta no canal de avisos');
  send(dono, av.id, 'Atualização 2.0 saiu!'); await wait(250);
  const aviso = ana.got('message:new', (p) => p.channelId === av.id)[0]?.[1];
  ok(Boolean(aviso), 'quem pode postar avisos posta, e todo mundo recebe');
  const tAviso = await req('POST', `/channels/${av.id}/threads`, { messageId: aviso.id }, ana.token);
  ok(tAviso.s === 201 && tAviso.d.thread.starter_message_id === aviso.id, 'qualquer um abre tópico a partir do aviso pra comentar');
  send(ana, tAviso.d.thread.id, 'top demais'); await wait(250);
  ok(dono.got('message:new', (p) => p.channelId === tAviso.d.thread.id && p.parentId === av.id).length === 1, 'comentário no tópico chega com o canal de origem (parentId)');
  const hist = await req('GET', `/messages/${av.id}`, null, dono.token);
  ok(hist.d.messages[0].thread?.message_count === 1, 'mensagem original mostra o cartão do tópico com 1 resposta');
  ok((await req('POST', `/channels/${av.id}/threads`, { messageId: aviso.id }, dono.token)).s === 409, 'não cria 2 tópicos pra mesma mensagem');
  ok((await req('GET', `/servers`, null, ana.token)).d.servers[0].channels.every((c) => c.type !== 'thread'), 'tópicos não poluem a lista lateral de canais');
  ok((await req('GET', `/messages/${tAviso.d.thread.id}`, null, fora.token)).s === 404, 'quem não é do servidor não lê o tópico');

  // ── fórum ──
  const forum = (await req('POST', `/servers/${srv.id}/channels`, { name: 'suporte', type: 'forum' }, dono.token)).d.channel;
  const tags = JSON.parse(forum.tags);
  ok(tags.length === 3, 'fórum nasce com etiquetas (Dúvida, Ideia, Resolvido)');
  send(ana, forum.id, 'solto'); await wait(200);
  ok(ana.got('message:rejected', (p) => /fórum/.test(p.error)).length === 1, 'no fórum não dá pra mandar mensagem solta, só post');
  ok((await req('POST', `/channels/${forum.id}/threads`, { title: '', content: 'x' }, ana.token)).s === 400, 'post sem título é recusado');
  const post = await req('POST', `/channels/${forum.id}/threads`, { title: 'Como mudo o avatar?', content: 'Não acho a opção', tags: ['duvida', 'inventada'] }, ana.token);
  ok(post.s === 201 && post.d.thread.tags.join() === 'duvida' && post.d.thread.preview.content === 'Não acho a opção' && post.d.thread.message_count === 1, 'post criado com título, 1ª mensagem e só etiquetas válidas');
  await req('POST', `/channels/${forum.id}/threads`, { title: 'Ideia: modo escuro OLED', content: 'seria massa', tags: ['ideia'] }, dono.token);
  const lista = await req('GET', `/channels/${forum.id}/threads?tag=duvida`, null, ana.token);
  ok(lista.d.threads.length === 1 && lista.d.tags.length === 3, 'filtro por etiqueta funciona');
  ok((await req('GET', `/channels/${forum.id}/threads?q=oled`, null, ana.token)).d.threads.length === 1, 'busca por título funciona');
  const pid = post.d.thread.id;
  ok((await req('PUT', `/channels/${pid}/thread`, { locked: true }, ana.token)).s === 403, 'autora não tranca (só staff)');
  ok((await req('PUT', `/channels/${pid}/thread`, { tags: ['duvida', 'resolvido'] }, ana.token)).d.thread.tags.length === 2, 'autora marca "Resolvido" no próprio post');
  await req('PUT', `/channels/${pid}/thread`, { locked: true, pinned: true }, dono.token);
  send(ana, pid, 'ainda tô aqui'); await wait(200);
  ok(ana.got('message:rejected', (p) => /trancado/.test(p.error)).length === 1, 'post trancado: só a staff responde');
  ok((await req('GET', `/channels/${forum.id}/threads`, null, ana.token)).d.threads[0].id === pid, 'post fixado fica no topo');
  await req('PUT', `/channels/${pid}/thread`, { archived: true }, dono.token);
  const arq = await req('GET', `/channels/${forum.id}/threads?archived=1`, null, ana.token);
  ok(arq.d.threads.length === 1 && arq.d.counts.active === 1, 'arquivar tira da lista principal (vai pra "Arquivados")');

  // ── modo lento ──
  ok((await req('PUT', `/servers/${srv.id}/channels/${geral.id}`, { slowmode: 99999 }, dono.token)).s === 400, 'modo lento acima de 6h é recusado');
  await req('PUT', `/servers/${srv.id}/channels/${geral.id}`, { slowmode: 2 }, dono.token);
  send(ana, geral.id, 'um'); await wait(150); send(ana, geral.id, 'dois'); await wait(200);
  const rej = ana.got('message:rejected', (p) => /Modo lento/.test(p.error));
  ok(rej.length === 1 && rej[0][1].retryAfter >= 1, 'modo lento segura a 2ª mensagem e diz quanto esperar');
  send(dono, geral.id, 'a'); await wait(100); send(dono, geral.id, 'b'); await wait(200);
  ok(dono.got('message:rejected', (p) => /Modo lento/.test(p.error)).length === 0, 'staff não é afetada pelo modo lento');
  await wait(2100); send(ana, geral.id, 'três'); await wait(200);
  ok(ana.got('message:rejected', (p) => /Modo lento/.test(p.error)).length === 1, 'depois do tempo, manda normal');

  // ── arrastar e soltar ──
  const cat = (await req('POST', `/servers/${srv.id}/categories`, { name: 'Comunidade' }, dono.token)).d.category;
  await wait(150);
  ok(ana.got('categories:changed').length >= 1, 'categoria nova aparece na hora pros outros');
  const all = (await req('GET', '/servers', null, dono.token)).d.servers[0].channels;
  const order = [forum, av, geral].map((c) => ({ id: c.id, category_id: c.id === geral.id ? null : cat.id })).concat(all.filter((c) => ![forum.id, av.id, geral.id].includes(c.id)).map((c) => ({ id: c.id, category_id: null })));
  ok((await req('PUT', `/servers/${srv.id}/layout`, { categories: [cat.id], channels: order }, ana.token)).s === 403, 'membro comum não reorganiza canais');
  const lay = await req('PUT', `/servers/${srv.id}/layout`, { categories: [cat.id], channels: order }, dono.token);
  await wait(200);
  const f = lay.d.channels.find((c) => c.id === forum.id);
  ok(lay.s === 200 && f.position === 0 && f.category_id === cat.id && ana.got('server:layout').length === 1, 'reorganizar salva ordem + categoria e avisa todo mundo');
  ok((await req('PUT', `/servers/${srv.id}/layout`, { categories: [], channels: [{ id: tAviso.d.thread.id }] }, dono.token)).s === 400, 'não aceita tópico nem canal de fora na organização');

  // ── apagar canal leva os tópicos junto ──
  const del = await req('DELETE', `/servers/${srv.id}/channels/${av.id}`, null, dono.token); await wait(150);
  ok(del.s === 200 && (await req('GET', `/messages/${tAviso.d.thread.id}`, null, dono.token)).s === 404 && ana.got('channel:deleted').length === 1, 'apagar canal apaga os tópicos e some na hora pros outros');

  // ── eventos ──
  const voz = all.find((c) => c.type === 'voice');
  const soon = Date.now() + 3600e3;
  ok((await req('POST', `/servers/${srv.id}/events`, { title: 'Noite de jogos', starts_at: soon, channel_id: voz.id }, ana.token)).s === 403, 'membro comum não cria evento');
  ok((await req('POST', `/servers/${srv.id}/events`, { title: 'Passado', starts_at: Date.now() - 3600e3, channel_id: voz.id }, dono.token)).s === 400, 'evento no passado é recusado');
  ok((await req('POST', `/servers/${srv.id}/events`, { title: 'Fora', starts_at: soon, location_type: 'external' }, dono.token)).s === 400, 'evento externo sem local é recusado');
  const ev = await req('POST', `/servers/${srv.id}/events`, { title: 'Noite de jogos', description: 'Among e Gartic', starts_at: soon, ends_at: soon + 7200e3, channel_id: voz.id }, dono.token);
  ok(ev.s === 201 && ev.d.event.interested && ev.d.event.interested_count === 1, 'evento criado (quem cria já fica interessado)');
  const i1 = await req('POST', `/servers/${srv.id}/events/${ev.d.event.id}/interest`, null, ana.token);
  ok(i1.d.event.interested && i1.d.event.interested_count === 2, '"Tenho interesse" soma');
  ok((await req('GET', `/servers/${srv.id}/events`, null, fora.token)).s === 403, 'quem não é membro não vê os eventos');
  await req('POST', `/servers/${srv.id}/events/${ev.d.event.id}/start`, null, dono.token); await wait(200);
  ok(ana.got('event:starting', (p) => p.event.id === ev.d.event.id).length === 1, 'ao começar, quem marcou interesse recebe o aviso');
  const ev2 = await req('POST', `/servers/${srv.id}/events`, { title: 'Live', starts_at: Date.now() + 1500, location_type: 'external', location: 'https://twitch.tv/x' }, dono.token);
  await wait(2600);
  ok(dono.got('event:starting', (p) => p.event.id === ev2.d.event.id).length === 1, 'na hora marcada o evento começa sozinho e avisa');
  const l = await req('GET', `/servers/${srv.id}/events`, null, ana.token);
  ok(l.d.events.filter((e) => e.status === 'active').length === 2 && l.d.events.find((e) => e.id === ev.d.event.id).interested === true && !l.d.canManage, 'lista mostra os ativos primeiro e o "interessado" de cada um');

  for (const u of [dono, ana, fora]) u.sock.close();
  console.log(fails ? `\n${fails} FALHA(S)` : '\nTUDO OK');
  process.exit(fails ? 1 : 0);
})();
