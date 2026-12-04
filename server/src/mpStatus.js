// Diagnóstico dos pagamentos: o que está configurado, o que falta e se as chaves funcionam.
// Usado pelo comando `npm run check-mercadopago` e pelo painel de admin do Mercado.
const payments = require('./payments');

const MP_API = (process.env.MERCADOPAGO_API_URL || 'https://api.mercadopago.com').replace(/\/$/, '');
const env = (k) => (process.env[k] || '').trim();

/** Checagens sem internet: só olha o .env. Cada item: { ok, level: 'ok'|'warn'|'error', label, detail } */
function configChecks() {
  const token = env('MERCADOPAGO_ACCESS_TOKEN');
  const appUrl = env('APP_URL') || 'http://localhost:4000';
  const publicHttps = /^https:\/\//.test(appUrl) && !/localhost|127\.0\.0\.1/.test(appUrl);
  const mode = token.startsWith('TEST-') ? 'teste' : token.startsWith('APP_USR-') ? 'produção' : token ? 'desconhecido' : null;
  const fee = Number(env('MARKET_FEE_PERCENT') || 10);
  let encOk = true; let encDetail = 'Configurada';
  try { require('./secureData').loadKey(); } catch (e) { encOk = false; encDetail = e.message; }
  if (!env('DATA_ENCRYPTION_KEY')) { encOk = false; encDetail = 'Falta. Sem ela, as conexões dos vendedores e os documentos não ficam protegidos. Gere com: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"'; }
  return {
    mode,
    redirectUri: `${appUrl.replace(/\/$/, '')}/api/payments/mercadopago/oauth/callback`,
    webhookUrl: `${appUrl.replace(/\/$/, '')}/api/payments/mercadopago/webhook`,
    feePercent: fee,
    items: [
      { key: 'token', level: token ? 'ok' : 'error', label: 'Access Token (cobrar as compras)', detail: token ? `Configurado — modo ${mode}` : 'Falta MERCADOPAGO_ACCESS_TOKEN. Sem ele o Mercado não cobra nada.' },
      { key: 'split', level: env('MERCADOPAGO_CLIENT_ID') && env('MERCADOPAGO_CLIENT_SECRET') ? 'ok' : 'warn', label: 'Client ID e Client Secret (pagamento direto pro vendedor)', detail: env('MERCADOPAGO_CLIENT_ID') && env('MERCADOPAGO_CLIENT_SECRET') ? 'Configurados — vendedores podem conectar a conta deles' : 'Faltam. Sem eles o dinheiro cai na conta do BattleCord e você repassa manualmente por Pix.' },
      { key: 'webhook', level: env('MERCADOPAGO_WEBHOOK_SECRET') ? 'ok' : 'warn', label: 'Assinatura do webhook (confirmação automática)', detail: env('MERCADOPAGO_WEBHOOK_SECRET') ? 'Configurada' : 'Falta MERCADOPAGO_WEBHOOK_SECRET. O pagamento ainda é confirmado quando a pessoa volta do Mercado Pago, mas o aviso automático é mais seguro.' },
      { key: 'url', level: publicHttps ? 'ok' : token ? 'warn' : 'warn', label: 'Endereço público (APP_URL)', detail: publicHttps ? appUrl : `Está "${appUrl}". O Mercado Pago só consegue voltar pro app e avisar pagamentos num endereço público com https (precisa do domínio).` },
      // Sem chave, em desenvolvimento usa uma de teste (aviso); em produção isso é grave (erro)
      { key: 'encryption', level: encOk ? 'ok' : process.env.NODE_ENV === 'production' ? 'error' : 'warn', label: 'Chave de criptografia (DATA_ENCRYPTION_KEY)', detail: encDetail },
      { key: 'fee', level: fee >= 0 && fee <= 50 ? 'ok' : 'error', label: 'Taxa do BattleCord', detail: `${fee}% sobre o valor dos produtos (MARKET_FEE_PERCENT)` },
      (() => { let n = 0; try { n = require('./db').prepare("SELECT COUNT(*) n FROM platform_staff WHERE role IN ('dono','admin','financeiro')").get().n; } catch { /* */ } return { key: 'admins', level: n || env('ADMIN_EMAILS') ? 'ok' : 'warn', label: 'Equipe com acesso a pagamentos', detail: n ? `${n} pessoa(s) na equipe com acesso (Dono, Admin ou Financeiro)` : env('ADMIN_EMAILS') ? 'O primeiro Dono vira equipe ao abrir o app (ADMIN_EMAILS)' : 'Ninguém da equipe ainda. Rode: npm run equipe -- adicionar seu@email.com dono' }; })(),
      ...(env('MARKET_DEV_PAYMENTS') === '1' && token ? [{ key: 'dev', level: 'warn', label: 'MARKET_DEV_PAYMENTS', detail: 'Está ligado, mas é ignorado porque o Mercado Pago está configurado. Deixe 0.' }] : []),
    ],
  };
}

async function call(method, path, { token, form } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10000);
  try {
    const r = await fetch(`${MP_API}${path}`, {
      method,
      signal: ctrl.signal,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
      body: form ? new URLSearchParams(form).toString() : undefined,
    });
    let data = {}; try { data = await r.json(); } catch { /* */ }
    return { status: r.status, data };
  } finally { clearTimeout(t); }
}

/** Checagens com internet: as chaves funcionam de verdade no Mercado Pago? */
async function liveChecks() {
  const out = [];
  const token = env('MERCADOPAGO_ACCESS_TOKEN');
  if (token) {
    try {
      const r = await call('GET', '/users/me', { token });
      if (r.status === 200) {
        const site = r.data.site_id ? ` · país ${r.data.site_id}` : '';
        out.push({ key: 'token-live', level: r.data.site_id && r.data.site_id !== 'MLB' ? 'warn' : 'ok', label: 'Access Token aceito pelo Mercado Pago', detail: `Conta: ${r.data.nickname || r.data.id}${site}${r.data.site_id && r.data.site_id !== 'MLB' ? ' — não é uma conta do Brasil (MLB)' : ''}` });
      } else {
        out.push({ key: 'token-live', level: 'error', label: 'Access Token recusado', detail: `O Mercado Pago respondeu ${r.status}: ${r.data.message || 'token inválido ou de outra aplicação'}. Copie de novo em Suas integrações → Credenciais.` });
      }
    } catch (e) { out.push({ key: 'token-live', level: 'error', label: 'Não deu pra falar com o Mercado Pago', detail: e.name === 'AbortError' ? 'Demorou demais pra responder' : e.message }); }
  }
  if (env('MERCADOPAGO_CLIENT_ID') && env('MERCADOPAGO_CLIENT_SECRET')) {
    try {
      const r = await call('POST', '/oauth/token', { form: { grant_type: 'client_credentials', client_id: env('MERCADOPAGO_CLIENT_ID'), client_secret: env('MERCADOPAGO_CLIENT_SECRET') } });
      out.push(r.status === 200
        ? { key: 'split-live', level: 'ok', label: 'Client ID e Secret aceitos', detail: 'Vendedores conseguem conectar a conta Mercado Pago' }
        : { key: 'split-live', level: 'error', label: 'Client ID ou Secret recusados', detail: `O Mercado Pago respondeu ${r.status}: ${r.data.message || r.data.error || 'credenciais inválidas'}. Confira se são da MESMA aplicação do Access Token.` });
    } catch (e) { out.push({ key: 'split-live', level: 'error', label: 'Não deu pra conferir o Client ID/Secret', detail: e.message }); }
  }
  return out;
}

/** Resumo de uma linha pro painel. */
function summarize(items) {
  if (items.some((i) => i.key === 'token' && i.level === 'error')) return { state: 'off', text: 'Pagamentos desligados — falta configurar o Mercado Pago' };
  if (items.some((i) => i.level === 'error')) return { state: 'error', text: 'Tem algo errado na configuração dos pagamentos' };
  const cfg = configChecks();
  if (cfg.mode === 'teste') return { state: 'test', text: 'Mercado Pago em modo TESTE — nenhum dinheiro de verdade é cobrado' };
  if (items.some((i) => i.level === 'warn')) return { state: 'partial', text: 'Pagamentos funcionando, com pontos a ajustar' };
  return { state: 'ok', text: 'Pagamentos funcionando' };
}

module.exports = { configChecks, liveChecks, summarize, provider: payments.provider };
