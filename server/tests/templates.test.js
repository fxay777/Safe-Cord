// Loja de grupos prontos: catálogo, personalização, pagamento (Mercado Pago falso) e o grupo montado.
// MERCADOPAGO_ACCESS_TOKEN=TEST-123 MERCADOPAGO_WEBHOOK_SECRET=segredo-webhook MERCADOPAGO_API_URL=http://localhost:4999
const crypto = require('crypto');
const { io } = require('socket.io-client');
const B = 'http://localhost:4000/api', MP = 'http://localhost:4999', SECRET = 'segredo-webhook';
let n = 0, fails = 0;
const ok = (c, l) => { n++; console.log(`${n}) ${l}: ${c ? 'OK' : 'FALHOU'}`); if (!c) fails++; };
const req = async (m, p, body, t, headers = {}) => { const r = await fetch(B + p, { method: m, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(t ? { Authorization: `Bearer ${t}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined }); let d = {}; try { d = await r.json(); } catch {} return { s: r.status, d }; };
const pay = (reference) => fetch(MP + '/__pay', { method: 'POST', body: JSON.stringify({ reference, status: 'approved' }) }).then((r) => r.json());
const prefs = () => fetch(MP + '/__prefs').then((r) => r.json());
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = () => Math.random().toString(36).slice(2, 7);
const webhook = (id) => {
  const ts = Date.now(), reqId = crypto.randomUUID();
  const sig = `ts=${ts},v1=${crypto.createHmac('sha256', SECRET).update(`id:${id};request-id:${reqId};ts:${ts};`).digest('hex')}`;
  return req('POST', `/payments/mercadopago/webhook?data.id=${id}&type=payment`, { type: 'payment', action: 'payment.updated', data: { id: String(id) } }, null, { 'x-signature': sig, 'x-request-id': reqId });
};

(async () => {
  const r = await req('POST', '/auth/register', { username: 'dono' + rnd(), password: 'senha123', email: `d${rnd()}@t.com` });
  const T = r.d.token;

  // ── catálogo
  const cat = (await req('GET', '/templates', null, T)).d;
  const ids = cat.templates.map((t) => t.id);
  ok(['comunidade', 'gamer', 'loja', 'estudos', 'criador'].every((x) => ids.includes(x)) && cat.paymentsEnabled, 'catálogo tem os 5 modelos');
  const loja = cat.templates.find((t) => t.id === 'loja');
  ok(loja.price_cents === 2490 && loja.counts.channels >= 8 && loja.sections.find((s) => s.key === 'atendimento').tickets, 'modelo mostra preço, canais e atendimento por ticket (pra prévia)');
  ok(!JSON.stringify(cat).includes('ver_canais'), 'catálogo não expõe detalhes internos de permissão');

  // ── validação
  ok((await req('POST', '/templates/loja/buy', { config: { name: 'x' } }, T)).s === 400, 'nome curto demais é recusado');
  ok((await req('POST', '/templates/nao-existe/buy', { config: { name: 'Teste' } }, T)).s === 404, 'modelo inexistente: 404');

  // ── compra da Loja personalizada
  const sock = io('http://localhost:4000', { auth: { token: T }, transports: ['websocket'] });
  const added = [];
  sock.on('server:added', (p) => added.push(p));
  await new Promise((res) => sock.on('connect', res));
  const buy = await req('POST', '/templates/loja/buy', { config: {
    name: 'Loja do Zé', color: '#FF5500',
    roles: { gerente: { name: 'Chefe' }, atendente: { color: '#00AAFF' } },
    sections: [], // tira a seção opcional "Comunidade"
  } }, T);
  const pref = (await prefs()).at(-1);
  ok(buy.s === 200 && /mercadopago/.test(buy.d.checkoutUrl) && pref.items[0].unit_price === 24.9, 'compra abre o pagamento de R$ 24,90');
  ok((await req('GET', '/servers', null, T)).d.servers.length === 0, 'antes de pagar, nenhum grupo é criado');
  await pay(buy.d.purchaseId);
  const conf = await req('POST', `/shop/purchases/${buy.d.purchaseId}/confirm`, null, T);
  await wait(300);
  ok(conf.d.status === 'paid' && conf.d.serverId, 'pagou: o grupo é criado');
  ok(added.length === 1 && added[0].server.id === conf.d.serverId && added[0].server.channels.length > 0, 'o grupo aparece na hora no app aberto');

  const sid = conf.d.serverId;
  const server = (await req('GET', '/servers', null, T)).d.servers.find((s) => s.id === sid);
  ok(server.name === 'Loja do Zé' && server.color === '#FF5500' && server.owner_id === r.d.user.id, 'nome, cor e dono do jeito que o cliente pediu');
  const names = server.channels.map((c) => c.name);
  ok(['boas-vindas', 'regras', 'vitrine', 'avaliacoes', 'atendimento'].every((x) => names.includes(x)) && !names.includes('geral'), 'canais do modelo, sem a seção que o cliente tirou');
  ok(server.channels.find((c) => c.name === 'avaliacoes').type === 'forum' && server.channels.find((c) => c.name === 'vitrine').type === 'announcement', 'tipos certos: fórum e canal de avisos');
  const cats = (await req('GET', `/servers/${sid}/categories`, null, T)).d.categories.map((c) => c.name);
  ok(['Início', 'Produtos', 'Atendimento', 'Tickets'].every((x) => cats.includes(x)) && !cats.includes('Comunidade'), 'categorias organizadas (e a de tickets)');
  const roles = (await req('GET', `/servers/${sid}/roles`, null, T)).d.roles;
  const chefe = roles.find((x) => x.name === 'Chefe'), atend = roles.find((x) => x.name === 'Atendente');
  ok(chefe && atend?.color === '#00AAFF' && roles.some((x) => x.name === 'Cliente VIP'), 'cargos com os nomes e cores que o cliente escolheu');
  ok(chefe.permissions.includes('gerenciar_servidor') && atend.permissions.includes('gerenciar_tickets') && !atend.permissions.includes('banir_membros'), 'cada cargo com as permissões certas');
  const panels = (await req('GET', `/servers/${sid}/tickets/panels`, null, T)).d.panels;
  ok(panels.length === 1 && panels[0].options.map((o) => o.label).join() === 'Comprar,Suporte,Parceria' && panels[0].staff_role_ids.includes(atend.id), 'painel de atendimento pronto (Comprar, Suporte, Parceria) e atendido pelos atendentes');
  const welcome = server.channels.find((c) => c.name === 'boas-vindas');
  const msgs = (await req('GET', `/messages/${welcome.id}`, null, T)).d;
  const list = msgs.messages || msgs;
  ok(list.some((m) => /Bem-vindo à Loja do Zé/.test(m.content)), 'mensagem de boas-vindas com o nome do grupo');

  // ── confirmar de novo não cria outro grupo
  await req('POST', `/shop/purchases/${buy.d.purchaseId}/confirm`, null, T);
  ok((await req('GET', '/servers', null, T)).d.servers.length === 1, 'confirmar duas vezes não duplica o grupo');

  // ── compra liberada pelo aviso do Mercado Pago (sem a pessoa clicar em "Já paguei")
  const b2 = await req('POST', '/templates/gamer/buy', { config: { name: 'Clã Fênix', sections: ['recrutamento'] } }, T);
  const p2 = await pay(b2.d.purchaseId);
  await webhook(p2.id || p2.paymentId || p2.payment_id);
  await wait(400);
  const all = (await req('GET', '/servers', null, T)).d.servers;
  const fenix = all.find((s) => s.name === 'Clã Fênix');
  ok(fenix && added.some((a) => a.server.id === fenix.id), 'aviso de pagamento do Mercado Pago monta o grupo sozinho');
  const fn = fenix.channels.map((c) => c.name);
  ok(fn.includes('recrutamento') && !fn.includes('Squad 1') && !fn.includes('torneios'), 'só as seções opcionais escolhidas (recrutamento sim, calls e torneios não)');
  ok(fenix.channels.find((c) => c.name === 'clipes').slowmode === 15, 'modo lento configurado onde o modelo pede');

  sock.close();
  console.log(fails ? `\n${fails} FALHA(S)` : '\nTUDO OK');
  process.exit(fails ? 1 : 0);
})();
