// Diagnóstico dos pagamentos (painel do admin) + renovação automática das conexões dos vendedores.
// Rode com o MP falso e: ADMIN_EMAILS=admin@t.com MERCADOPAGO_ACCESS_TOKEN=TEST-123 MERCADOPAGO_API_URL=http://localhost:4999
// MERCADOPAGO_CLIENT_ID=CID-1 MERCADOPAGO_CLIENT_SECRET=CSECRET-1 MERCADOPAGO_AUTH_URL=http://localhost:4999/auth MP_RENEW_FIRST_MS=6000
const { openVerifiedStore } = require('./helpers/kyc');
const B = 'http://localhost:4000/api';
const FAKE = 'http://localhost:4999';
let n = 0, fails = 0;
const ok = (c, l) => { n++; console.log(`${n}) ${l}: ${c ? 'OK' : 'FALHOU'}`); if (!c) fails++; };
const req = async (m, p, body, t, raw) => {
  const isForm = body instanceof FormData; // o helper de verificação manda fotos (multipart)
  const r = await fetch(p.startsWith('http') ? p : B + p, { method: m, headers: { ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}), ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: body ? (isForm ? body : JSON.stringify(body)) : undefined, redirect: 'manual' });
  if (raw) return r;
  let d = {}; try { d = await r.json(); } catch {} return { s: r.status, d };
};
const rnd = () => Math.random().toString(36).slice(2, 7);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function user(name, email) {
  const r = await req('POST', '/auth/register', { username: name + rnd(), password: 'senha123', email: email || `${name}${rnd()}@t.com` });
  await req('POST', '/auth/verify-email', { code: r.d.verification?.devCode }, r.d.token);
  return { token: r.d.token, id: r.d.user.id };
}
const fake = (p, body) => req(body ? 'POST' : 'GET', `${FAKE}${p}`, body);

(async () => {
  const t0 = Date.now();
  const admin = await user('adm', 'admin@t.com'), seller = await user('vend');
  // ── painel de pagamentos
  ok((await req('GET', '/market/admin/payments-status', null, seller.token)).s === 403, 'só admin vê o status dos pagamentos');
  const st = (await req('GET', '/market/admin/payments-status', null, admin.token)).d;
  ok(st.state === 'test' && st.mode === 'teste' && /modo TESTE/.test(st.text), 'token TEST- aparece como "modo teste" (nenhum dinheiro de verdade)');
  ok(st.redirectUri.endsWith('/api/payments/mercadopago/oauth/callback') && st.webhookUrl.endsWith('/api/payments/mercadopago/webhook'), 'mostra os endereços pra cadastrar no Mercado Pago');
  ok(st.items.find((i) => i.key === 'url')?.level === 'warn', 'avisa que sem domínio https o Mercado Pago não volta pro app');
  const live = (await req('GET', '/market/admin/payments-status?live=1', null, admin.token)).d;
  ok(live.items.find((i) => i.key === 'token-live')?.level === 'ok' && live.items.find((i) => i.key === 'split-live')?.level === 'ok', '"Testar chaves": token e client id/secret aceitos pelo Mercado Pago');

  // ── renovação automática: vendedor conectado com token vencendo em 1 dia (e sem vender nada)
  const { cpf } = await openVerifiedStore(req, seller.token, admin.token, { name: 'Loja Parada' });
  const { d } = await req('POST', '/market/mp/connect', null, seller.token);
  const u = new URL(d.url);
  const { d: c } = await fake('/__code', { challenge: u.searchParams.get('code_challenge'), identification: { type: 'CPF', number: cpf }, expiresIn: 86400 });
  await req('GET', `/payments/mercadopago/oauth/callback?${new URLSearchParams({ code: c.code, state: u.searchParams.get('state') })}`, null, null, true);
  ok((await req('GET', '/market/mp/status', null, seller.token)).d.connected, 'vendedor conectado (token vence em 1 dia)');
  const before = (await fake('/__refreshes')).d.refreshes;
  // a 1ª rodada da renovação acontece MP_RENEW_FIRST_MS depois de o servidor ligar
  await wait(Math.max(800, 7500 - (Date.now() - t0)));
  const after = (await fake('/__refreshes')).d.refreshes;
  const s2 = (await req('GET', '/market/mp/status', null, seller.token)).d;
  ok(after === before + 1 && s2.connected && !s2.expired, 'conexão renovada sozinha antes de vencer, sem precisar de venda');

  console.log(fails ? `\n${fails} FALHA(S)` : '\nTUDO OK');
  process.exit(fails ? 1 : 0);
})();
