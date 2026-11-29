// Hierarquia de cargos (como no Discord) + cargos separados na lista. Servidor normal, banco zerado.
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
  const events = []; s.onAny((e, p) => events.push([e, p]));
  return { token: r.d.token, id: r.d.user.id, sock: s, events };
}
(async () => {
  const dono = await user('dono'), mod = await user('mod'), adm = await user('adm'), ana = await user('ana');
  const srv = (await req('POST', '/servers', { name: 'Hierarquia' }, dono.token)).d.server;
  for (const u of [mod, adm, ana]) await req('POST', '/servers/join', { inviteCode: srv.invite_code }, u.token);
  const roles = (await req('GET', `/servers/${srv.id}/roles`, null, dono.token)).d.roles;
  const admin = roles.find((r) => r.name === 'Admin'), moder = roles.find((r) => r.name === 'Moderador');
  ok(admin && moder && admin.hoist && moder.hoist && admin.position > moder.position, 'servidor novo já vem com Admin e Moderador separados na lista');

  await req('PUT', `/servers/${srv.id}/roles/members/${adm.id}`, { roleIds: [admin.id] }, dono.token);
  await req('PUT', `/servers/${srv.id}/roles/members/${mod.id}`, { roleIds: [moder.id] }, dono.token);
  ana.sock.emit('server:join', srv.id); await wait(150);
  const vip = (await req('POST', `/servers/${srv.id}/roles`, { name: 'VIP', color: '#F0B429', hoist: true, icon: 'diamond', permissions: ['ver_canais'] }, adm.token));
  await wait(150);
  ok(vip.s === 201 && vip.d.role.position === 0 && vip.d.role.hoist && vip.d.role.icon === 'diamond', 'Admin cria cargo VIP (nasce embaixo de todos, com ícone e separado)');
  ok(ana.events.some(([e]) => e === 'roles:changed'), 'todo mundo recebe aviso pra atualizar a lista na hora');

  // ── a brecha: ninguém vira dono por conta própria ──
  ok((await req('POST', `/servers/${srv.id}/roles`, { name: 'Deus', permissions: ['gerenciar_servidor'] }, adm.token)).s === 403, 'Admin não cria cargo com permissão que ele não tem (gerenciar servidor)');
  ok((await req('PUT', `/servers/${srv.id}/roles/${admin.id}`, { permissions: [...admin.permissions, 'gerenciar_servidor'] }, adm.token)).s === 403, 'Admin não edita o próprio cargo (mesmo nível)');
  const novo = (await req('POST', `/servers/${srv.id}/roles`, { name: 'Ajudante' }, adm.token)).d.role;
  ok((await req('PUT', `/servers/${srv.id}/roles/${novo.id}`, { permissions: ['gerenciar_servidor'] }, adm.token)).s === 403, 'Admin não coloca permissão que não tem num cargo abaixo');
  ok((await req('PUT', `/servers/${srv.id}/roles/members/${ana.id}`, { roleIds: [admin.id] }, adm.token)).s === 403, 'Admin não dá o cargo Admin pra ninguém (mesmo nível)');
  ok((await req('PUT', `/servers/${srv.id}/roles/members/${ana.id}`, { roleIds: [moder.id, vip.d.role.id] }, adm.token)).s === 200, 'Admin dá Moderador e VIP (abaixo dele)');
  ok((await req('PUT', `/servers/${srv.id}/roles/members/${mod.id}`, { roleIds: [] }, ana.token)).s === 403, 'quem não tem "Gerenciar membros" não mexe em cargos');
  ok((await req('PUT', `/servers/${srv.id}/roles/members/${dono.id}`, { roleIds: [vip.d.role.id] }, adm.token)).s === 403, 'ninguém mexe nos cargos do dono');
  ok((await req('DELETE', `/servers/${srv.id}/roles/${admin.id}`, null, adm.token)).s === 403, 'Admin não apaga o próprio cargo');
  ok((await req('POST', `/servers/${srv.id}/members/${adm.id}/kick`, null, mod.token)).s === 403, 'Moderador não expulsa o Admin (acima dele)');

  // ── ordem ──
  const all = (await req('GET', `/servers/${srv.id}/roles`, null, adm.token)).d.roles;
  const adminNow = all.find((r) => r.id === admin.id);
  const below = all.filter((r) => r.position < adminNow.position).map((r) => r.id);
  ok((await req('PUT', `/servers/${srv.id}/roles/order/all`, { roleIds: all.map((r) => r.id) }, adm.token)).s === 400, 'Admin não reordena incluindo o próprio cargo');
  const re = await req('PUT', `/servers/${srv.id}/roles/order/all`, { roleIds: [...below].reverse() }, adm.token);
  if (re.s !== 200) console.log('resposta:', re.s, re.d);
  const after = re.d.roles || [];
  ok(re.s === 200 && after[0].id === admin.id && after[1].id === below[below.length - 1], 'Admin reordena só os de baixo, e continua no topo');
  const vipAfter = after.find((r) => r.id === vip.d.role.id);
  ok(vipAfter.position > after.find((r) => r.id === moder.id).position, 'VIP subiu acima do Moderador');

  // ── lista de membros traz o que a tela precisa ──
  const mem = (await req('GET', `/servers/${srv.id}/members`, null, ana.token)).d.members;
  const anaM = mem.find((m) => m.id === ana.id);
  ok(anaM.roles.length === 2 && anaM.roles.every((r) => typeof r.hoist === 'boolean') && anaM.roles[0].position >= anaM.roles[1].position, 'membros vêm com cargos ordenados do mais alto, com "separado" e ícone');

  // ── ícone: pronto, emoji ou imagem ──
  const vipId = vip.d.role.id;
  ok((await req('PUT', `/servers/${srv.id}/roles/${vipId}`, { icon: 'emoji:💎' }, dono.token)).d.role?.icon === 'emoji:💎', 'ícone pode ser um emoji');
  ok((await req('PUT', `/servers/${srv.id}/roles/${vipId}`, { icon: 'emoji:👩🏽‍💻' }, dono.token)).d.role?.icon === 'emoji:👩🏽‍💻', 'emoji com tom de pele e junção também');
  ok((await req('PUT', `/servers/${srv.id}/roles/${vipId}`, { icon: 'emoji:<script>' }, dono.token)).s === 400, 'texto qualquer fingindo ser emoji é recusado');
  ok((await req('PUT', `/servers/${srv.id}/roles/${vipId}`, { icon: '/uploads/avatars/de-outro.webp' }, dono.token)).s === 400, 'não aceita apontar pra imagem de outra pessoa');
  const sharp = require('sharp');
  const png = await sharp({ create: { width: 300, height: 120, channels: 4, background: { r: 240, g: 180, b: 40, alpha: 1 } } }).png().toBuffer();
  const fd = new FormData(); fd.append('icon', new Blob([png], { type: 'image/png' }), 'icone.png');
  const upR = await fetch(`${B}/servers/${srv.id}/roles/${vipId}/icon`, { method: 'POST', headers: { Authorization: `Bearer ${dono.token}` }, body: fd });
  const up = await upR.json();
  const img = up.role?.icon ? Buffer.from(await (await fetch('http://localhost:4000' + up.role.icon)).arrayBuffer()) : null;
  const meta = img ? await sharp(img).metadata() : {};
  ok(upR.status === 200 && /^\/uploads\/role-icons\//.test(up.role.icon) && meta.width === 64 && meta.height === 64 && meta.hasAlpha, 'imagem enviada vira ícone 64×64 com fundo transparente (sem cortar)');
  const fd2 = new FormData(); fd2.append('icon', new Blob([png], { type: 'image/png' }), 'x.png');
  ok((await fetch(`${B}/servers/${srv.id}/roles/${admin.id}/icon`, { method: 'POST', headers: { Authorization: `Bearer ${adm.token}` }, body: fd2 })).status === 403, 'Admin não troca o ícone do próprio cargo');
  ok((await req('PUT', `/servers/${srv.id}/roles/${vipId}`, { name: 'VIP+' }, dono.token)).d.role?.icon === up.role.icon, 'editar o nome mantém a imagem');

  for (const u of [dono, mod, adm, ana]) u.sock.close();
  console.log(fails ? `\n${fails} FALHA(S)` : '\nTUDO OK');
  process.exit(fails ? 1 : 0);
})();
