// Assinaturas: sem plano (só foto parada), Básica (banner + foto parados), Premium (GIF animado).
// Rode com o Mercado Pago falso (tests/fake-mercadopago.js) e:
// MERCADOPAGO_ACCESS_TOKEN=TEST-123 MERCADOPAGO_API_URL=http://localhost:4999 PERKS_SYNC_MS=400
const fs = require('fs');
const path = require('path');
const B = 'http://localhost:4000/api', MP = 'http://localhost:4999';
let n = 0, fails = 0;
const ok = (c, l) => { n++; console.log(`${n}) ${l}: ${c ? 'OK' : 'FALHOU'}`); if (!c) fails++; };
const req = async (m, p, body, t) => {
  const isForm = body instanceof FormData;
  const r = await fetch(B + p, { method: m, headers: { ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}), ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
  let d = {}; try { d = await r.json(); } catch {} return { s: r.status, d };
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = () => Math.random().toString(36).slice(2, 7);
const FIX = path.join(__dirname, 'fixtures');
const file = (field, name, type) => { const f = new FormData(); f.append(field, new Blob([fs.readFileSync(path.join(FIX, name))], { type }), name); return f; };
const gif = (field) => file(field, 'anim.gif', 'image/gif');
const png = (field) => file(field, 'still.png', 'image/png');
const pay = (reference) => fetch(MP + '/__pay', { method: 'POST', body: JSON.stringify({ reference, status: 'approved' }) }).then((r) => r.json());
async function buy(productId, t) {
  const co = await req('POST', '/shop/checkout', { productId }, t);
  await pay(co.d.purchaseId);
  return (await req('POST', `/shop/purchases/${co.d.purchaseId}/confirm`, null, t)).d;
}
const me = async (t) => { const d = (await req('GET', '/auth/me', null, t)).d; return d.user || d; };
const pagesOf = async (url) => {
  const sharp = require(path.join(__dirname, '..', 'node_modules', 'sharp'));
  const buf = Buffer.from(await (await fetch('http://localhost:4000' + url)).arrayBuffer());
  return (await sharp(buf, { animated: true }).metadata()).pages || 1;
};
const DAY = 864e5;

(async () => {
  const r = await req('POST', '/auth/register', { username: 'leo' + rnd(), password: 'senha123', email: `leo${rnd()}@t.com` });
  const T = r.d.token;
  const r2 = await req('POST', '/auth/register', { username: 'amigo' + rnd(), password: 'senha123', email: `am${rnd()}@t.com` });

  // ── catálogo
  const cat = (await req('GET', '/shop/products', null, T)).d;
  const basic = cat.products.find((p) => p.plan === 'basic'), prem = cat.products.find((p) => p.plan === 'premium');
  ok(basic?.amount_cents === 1290 && prem?.amount_cents === 2490 && cat.subscription.plan === null, 'loja tem Básica R$12,90 e Premium R$24,90');

  // ── sem assinatura
  const a1 = await req('POST', '/uploads/avatar', png('avatar'), T);
  ok(a1.s === 200 && a1.d.user.avatar_url, 'sem assinatura: pode pôr foto normal');
  const a2 = await req('POST', '/uploads/avatar', gif('avatar'), T);
  ok(a2.s === 200 && a2.d.animated && !a2.d.shownAnimated && /Premium/.test(a2.d.notice) && await pagesOf(a2.d.user.avatar_url) === 1, 'sem assinatura: GIF vira foto parada (e avisa que animado é do Premium)');
  const b0 = await req('POST', '/uploads/banner', png('banner'), T);
  ok(b0.s === 403 && b0.d.code === 'PLAN_REQUIRED', 'sem assinatura: não pode pôr banner');

  // ── Básica
  const c1 = await buy('sub_basic_monthly', T);
  const u1 = await me(T);
  ok(c1.status === 'paid' && u1.plan === 'basic' && u1.badges.some((b) => b.id === 'basic') && Math.abs(u1.plan_until - (Date.now() + 30 * DAY)) < 60000, 'Básica liberada por 30 dias, com insígnia');
  const b1 = await req('POST', '/uploads/banner', gif('banner'), T);
  ok(b1.s === 200 && b1.d.user.banner_url && !b1.d.shownAnimated && await pagesOf(b1.d.user.banner_url) === 1, 'Básica: pode pôr banner, mas GIF aparece parado');
  ok(await pagesOf(u1.avatar_url) === 1, 'Básica: foto GIF continua parada');

  // ── Premium (troca de plano converte o tempo que sobrou)
  await buy('pro_monthly', T);
  const u2 = await me(T);
  const expected = Date.now() + 30 * DAY + 30 * DAY * (1290 / 2490);
  ok(u2.plan === 'premium' && Math.abs(u2.plan_until - expected) < 120000, 'trocar Básica → Premium converte os dias que sobravam (ninguém perde o que pagou)');
  ok(u2.badges.some((b) => b.id === 'pro') && !u2.badges.some((b) => b.id === 'basic'), 'Premium troca a insígnia pela de diamante');
  ok(await pagesOf(u2.avatar_url) > 1 && await pagesOf(u2.banner_url) > 1, 'Premium: o GIF já enviado passa a se mexer (foto e banner)');
  const a3 = await req('POST', '/uploads/avatar', gif('avatar'), T);
  ok(a3.d.shownAnimated && !a3.d.notice, 'Premium: GIF novo entra animado');
  const fr = (await req('POST', '/friends/request', { username: `${u2.username}#${u2.tag}` }, r2.d.token)).d;
  await req('POST', `/friends/${fr.friendship_id || fr.friendship?.id || fr.id}/accept`, null, T);
  const other = (await req('GET', `/users/${u2.id}/profile`, null, r2.d.token)).d;
  const prof = other.user || other.profile || other;
  ok(prof.id === u2.id && prof.plan === 'premium' && prof.plan_until === undefined && prof.pro_until === undefined, 'os outros não veem até quando vai a sua assinatura');

  // ── venceu
  const Database = require(path.join(__dirname, '..', 'node_modules', 'better-sqlite3'));
  const dbw = new Database(path.join(__dirname, '..', 'battlecord.db'));
  dbw.prepare('UPDATE users SET pro_until = ? WHERE id = ?').run(Date.now() - 1000, u2.id);
  await wait(1200);
  const u3 = await me(T);
  const row = dbw.prepare('SELECT avatar_src, banner_src, banner_still FROM users WHERE id = ?').get(u2.id);
  ok(u3.plan === null && !u3.banner_url && u3.avatar_url && await pagesOf(u3.avatar_url) === 1, 'assinatura venceu: banner some e a foto para de se mexer');
  ok(row.avatar_src && row.banner_src && fs.existsSync(path.join(__dirname, '..', row.banner_src)), 'os arquivos ficam guardados');
  ok(!u3.badges.some((b) => b.id === 'pro' || b.id === 'basic'), 'insígnia de assinante sai quando vence');

  // ── renovou
  await buy('pro_monthly', T);
  const u4 = await me(T);
  ok(u4.plan === 'premium' && await pagesOf(u4.banner_url) > 1 && await pagesOf(u4.avatar_url) > 1, 'renovou: banner e GIF voltam sozinhos');

  // ── apagar
  const del = await req('DELETE', '/uploads/banner', null, T);
  ok(del.s === 200 && !del.d.user.banner_url && !fs.existsSync(path.join(__dirname, '..', row.banner_src)), 'remover o banner apaga os arquivos');

  dbw.close();
  console.log(fails ? `\n${fails} FALHA(S)` : '\nTUDO OK');
  process.exit(fails ? 1 : 0);
})();
