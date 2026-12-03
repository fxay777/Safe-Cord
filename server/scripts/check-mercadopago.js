#!/usr/bin/env node
// Confere a configuração do Mercado Pago:  npm run check-mercadopago
// Lê o server/.env, testa as chaves no Mercado Pago e mostra os endereços pra cadastrar no painel deles.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const status = require('../src/mpStatus');

const ICON = { ok: '\x1b[32m✔\x1b[0m', warn: '\x1b[33m!\x1b[0m', error: '\x1b[31m✖\x1b[0m' };
const line = (i) => console.log(`  ${ICON[i.level]} ${i.label}\n      ${i.detail}`);

(async () => {
  const cfg = status.configChecks();
  console.log('\nBattleCord · pagamentos (Mercado Pago)\n');
  cfg.items.forEach(line);
  const live = await status.liveChecks();
  if (live.length) { console.log('\n  Testando as chaves no Mercado Pago…'); live.forEach(line); }
  const all = [...cfg.items, ...live];
  console.log(`\n  Cadastre no painel do Mercado Pago (Suas integrações → sua aplicação):`);
  console.log(`    URL de redirecionamento (OAuth): ${cfg.redirectUri}`);
  console.log(`    Webhook (evento "Pagamentos"):   ${cfg.webhookUrl}`);
  const sum = status.summarize(all);
  console.log(`\n  ${sum.state === 'ok' ? ICON.ok : sum.state === 'off' || sum.state === 'error' ? ICON.error : ICON.warn} ${sum.text}\n`);
  process.exit(all.some((i) => i.level === 'error') ? 1 : 0);
})();
