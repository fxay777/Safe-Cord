// Painel BattleCord: equipe no banco, permissões por cargo, punições aplicadas de verdade, hierarquia e registro.
// Rode com: ADMIN_EMAILS=admin@t.com (vira o primeiro dono)
const { io } = require('socket.io-client');
const B = 'http://localhost:4000/api';
let n = 0, fails = 0;
const ok = (c, l) => { n++; console.log(`${n}) ${l}: ${c ? 'OK' : 'FALHOU'}`); if (!c) fails++; };
const req = async (m, p, body, t) => { const r = await fetch(B + p, { method: m, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: body ? JSON.stringify(body) : undefined }); let d = {}; try { d = await r.json(); } catch {} return { s: r.status, d }; };
const rnd = () => Math.random().toString(36).slice(2, 7);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function user(name, email) {
  const username = name + rnd();
  const r = await req('POST', '/auth/register', { username, password: 'senha123', email: email || `${username}@t.com` });
  await req('POST', '/auth/verify-email', { code: r.d.verification?.devCode }, r.d.token);
  return { token: r.d.token, id: r.d.user.id, username, email: email || `${username}@t.com` };
}
const connect = (u) => new Promise((resolve) => {
  const s = io('http://localhost:4000', { auth: { token: u.token }, transports: ['websocket'], reconnection: false });
  const ev = []; s.onAny((e, p) => ev.push([e, p]));
  s.on('connect', () => resolve({ s, ev, ok: true }));
  s.on('connect_error', (e) => resolve({ s, ev, ok: false, err: e.message }));
});

(async () => {
  const dono = await user('dono', 'admin@t.com'), adm = await user('adm'), mod = await user('mod'), fin = await user('fin'), alvo = await user('alvo'), comum = await user('comum');
  ok((await req('GET', '/staff/me', null, comum.token)).s === 403, 'quem não é da equipe não abre o painel');
  const me = (await req('GET', '/staff/me', null, dono.token)).d;
  ok(me.staff?.role === 'dono', 'ADMIN_EMAILS vira o primeiro Dono (só enquanto não tem dono)');
  for (const [u, role] of [[adm, 'admin'], [mod, 'moderador'], [fin, 'financeiro']]) await req('PUT', `/staff/team/${u.id}`, { role }, dono.token);
  ok((await req('GET', '/staff/team', null, mod.token)).d.team.length === 4, 'Dono monta a equipe (admin, moderador, financeiro)');
  ok((await req('PUT', `/staff/team/${comum.id}`, { role: 'admin' }, adm.token)).s === 403, 'Admin não mexe na equipe (só o Dono)');
  ok((await req('DELETE', `/staff/team/${dono.id}`, null, dono.token)).s === 400, 'não dá pra ficar sem nenhum Dono');

  // ── cada cargo vê só o que é dele
  ok((await req('GET', '/staff/users', null, fin.token)).s === 403 && (await req('GET', '/market/admin/payments-status', null, fin.token)).s === 200, 'Financeiro vê pagamentos, mas não contas');
  ok((await req('GET', '/market/admin/payments-status', null, mod.token)).s === 403 && (await req('GET', '/market/admin/overview', null, mod.token)).s === 403, 'Moderador não vê pagamentos nem o mercado');
  ok((await req('GET', '/staff/audit', null, mod.token)).s === 403, 'Moderador não vê o registro da equipe');
  const found = (await req('GET', `/staff/users?q=${encodeURIComponent(alvo.email)}`, null, mod.token)).d.users;
  ok(found.length === 1 && found[0].id === alvo.id, 'Moderador acha a conta pelo e-mail');

  // ── aviso
  ok((await req('POST', `/staff/users/${alvo.id}/sanctions`, { type: 'warn', reason: 'ok' }, mod.token)).s === 400, 'punição sem motivo é recusada');
  await req('POST', `/staff/users/${alvo.id}/sanctions`, { type: 'warn', reason: 'Divulgação em massa em vários servidores' }, mod.token);
  const st1 = (await req('GET', '/account/status', null, alvo.token)).d;
  ok(st1.warnings.length === 1 && /Divulgação/.test(st1.warnings[0].reason), 'aviso aparece pra pessoa');
  await req('POST', `/account/warnings/${st1.warnings[0].id}/ack`, null, alvo.token);
  ok((await req('GET', '/account/status', null, alvo.token)).d.warnings.length === 0, 'depois de confirmar, o aviso some');

  // ── silenciar
  const srv = (await req('POST', '/servers', { name: 'Teste' }, comum.token)).d.server;
  await req('POST', '/servers/join', { inviteCode: srv.invite_code }, alvo.token);
  const geral = srv.channels.find((c) => c.type === 'text');
  const a1 = await connect(alvo);
  await req('POST', `/staff/users/${alvo.id}/sanctions`, { type: 'mute', reason: 'Flood no chat', hours: 2 }, mod.token);
  await wait(150);
  ok(a1.ev.some(([e, p]) => e === 'account:restrictions' && p.mute?.type === 'mute'), 'silenciado: o app fica sabendo na hora');
  a1.s.emit('channel:join', geral.id); a1.s.emit('message:send', { channelId: geral.id, content: 'oi' }); await wait(200);
  ok(a1.ev.some(([e, p]) => e === 'message:rejected' && p.code === 'MUTED' && /silenciada até/.test(p.error)), 'silenciado não manda mensagem (e vê até quando)');
  ok((await req('POST', `/channels/${geral.id}/threads`, { title: 'x', content: 'y' }, alvo.token)).s === 403, 'silenciado não cria tópico/post');
  ok((await req('GET', '/auth/me', null, alvo.token)).s === 200, 'silenciado continua entrando no app');

  // ── suspender
  ok((await req('POST', `/staff/users/${alvo.id}/sanctions`, { type: 'suspend', reason: 'Golpe no mercado', hours: 24 * 60 }, mod.token)).s === 403, 'Moderador não suspende por mais de 30 dias');
  const sus = await req('POST', `/staff/users/${alvo.id}/sanctions`, { type: 'suspend', reason: 'Golpe no mercado', hours: 48 }, mod.token);
  await wait(600);
  ok(sus.s === 201 && a1.ev.some(([e]) => e === 'account:blocked') && !a1.s.connected, 'suspenso: recebe o aviso e é desconectado na hora');
  const blocked = await req('GET', '/auth/me', null, alvo.token);
  ok(blocked.s === 403 && blocked.d.code === 'ACCOUNT_BLOCKED' && blocked.d.sanction.type === 'suspend' && blocked.d.sanction.expires_at > Date.now(), 'suspenso: o app antigo para de funcionar (com motivo e data)');
  const login = await req('POST', '/auth/login', { username: alvo.email, password: 'senha123' });
  ok(login.s === 403 && login.d.code === 'ACCOUNT_BLOCKED' && /Golpe/.test(login.d.error), 'suspenso: não entra, e vê o motivo');
  const a2 = await connect(alvo);
  ok(!a2.ok && a2.err === 'account_blocked', 'suspenso: nem a conexão ao vivo abre');
  const bad = await req('POST', '/auth/login', { username: alvo.email, password: 'errada' });
  ok(bad.s === 401 && !bad.d.sanction, 'senha errada não revela que a conta está suspensa');
  await req('POST', `/staff/sanctions/${sus.d.sanction.id}/revoke`, { reason: 'Era engano' }, mod.token);
  ok((await req('POST', '/auth/login', { username: alvo.email, password: 'senha123' })).s === 200, 'suspensão retirada: entra de novo');

  // ── banir
  ok((await req('POST', `/staff/users/${alvo.id}/sanctions`, { type: 'ban', reason: 'Reincidência em golpe' }, mod.token)).s === 403, 'Moderador não bane');
  const ban = await req('POST', `/staff/users/${alvo.id}/sanctions`, { type: 'ban', reason: 'Reincidência em golpe' }, adm.token);
  const lb = await req('POST', '/auth/login', { username: alvo.email, password: 'senha123' });
  ok(ban.s === 201 && lb.s === 403 && lb.d.sanction.type === 'ban' && lb.d.sanction.expires_at === null, 'Admin bane: permanente');
  ok((await req('POST', `/staff/sanctions/${ban.d.sanction.id}/revoke`, {}, mod.token)).s === 403, 'Moderador não tira banimento');

  // ── hierarquia
  ok((await req('POST', `/staff/users/${adm.id}/sanctions`, { type: 'warn', reason: 'teste de hierarquia' }, mod.token)).s === 403, 'Moderador não pune Admin');
  ok((await req('POST', `/staff/users/${dono.id}/sanctions`, { type: 'suspend', reason: 'tentando derrubar o dono', hours: 5 }, adm.token)).s === 403, 'ninguém pune o Dono');
  ok((await req('POST', `/staff/users/${adm.id}/sanctions`, { type: 'warn', reason: 'punindo a si mesmo' }, adm.token)).s === 403, 'ninguém pune a própria conta');
  ok((await req('POST', `/staff/users/${mod.id}/sanctions`, { type: 'warn', reason: 'Atenção com os prazos' }, adm.token)).s === 201, 'Admin pode dar aviso pra Moderador');

  // ── detalhes e registro
  const det = (await req('GET', `/staff/users/${alvo.id}`, null, adm.token)).d;
  ok(det.sanctions.length === 4 && det.block?.type === 'ban' && det.sanctions.find((x) => x.type === 'suspend').revoke_reason === 'Era engano', 'histórico completo da conta, com quem fez e por quê');
  const log = (await req('GET', '/staff/audit', null, adm.token)).d.entries.map((e) => e.action);
  ok(['punicao.ban', 'punicao.suspend', 'punicao.retirar', 'punicao.mute', 'punicao.warn', 'equipe.adicionar', 'conta.ver'].every((a) => log.includes(a)), 'registro guarda tudo (inclusive quem olhou os dados de quem)');
  ok((await req('GET', '/market/admin/overview', null, fin.token)).s === 200 && (await req('GET', '/market/admin/overview', null, comum.token)).s === 403, 'painel do mercado: Financeiro entra, conta comum não');

  [a1, a2].forEach((x) => x.s.close());
  console.log(fails ? `\n${fails} FALHA(S)` : '\nTUDO OK');
  process.exit(fails ? 1 : 0);
})();
