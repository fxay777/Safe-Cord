#!/usr/bin/env node
// Gera o instalador do BattleCord e publica no servidor (server/downloads + latest.json).
//   npm run dist                 → instalador do sistema em que você está (Windows → .exe, Mac → .dmg, Linux → AppImage/.deb)
//   npm run dist -- --win|--mac|--linux
// Antes: preencha apiUrl no battlecord.config.json (ou BATTLECORD_API_URL=https://... npm run dist).
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const pkg = require('../package.json');
const cfgPath = path.join(root, 'battlecord.config.json');
const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
const apiUrl = (process.env.BATTLECORD_API_URL || cfg.apiUrl || '').replace(/\/$/, '');

const noServer = !apiUrl && process.env.BATTLECORD_ALLOW_NO_SERVER === '1';
if (!noServer && (!/^https?:\/\/[^/]+/.test(apiUrl) || (/localhost|127\.0\.0\.1/.test(apiUrl) && !process.env.BATTLECORD_ALLOW_LOCAL))) {
  console.error(`\n✖ Falta o endereço do servidor do BattleCord.
  Preencha "apiUrl" em desktop/battlecord.config.json (ex.: "https://battlecord.com.br")
  ou rode:  BATTLECORD_API_URL=https://seu-dominio npm run dist
  Sem domínio ainda? BATTLECORD_ALLOW_NO_SERVER=1 npm run dist gera um app que pergunta o servidor na primeira vez.\n`);
  process.exit(1);
}
if (noServer) console.log('\n⚠ Sem endereço de servidor: o app vai perguntar o servidor na primeira vez que abrir.');

const arg = process.argv.slice(2).find((a) => ['--win', '--mac', '--linux'].includes(a));
const platform = arg || { win32: '--win', darwin: '--mac', linux: '--linux' }[process.platform];
const run = (cmd, env = {}) => execSync(cmd, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } });

console.log(`\n▶ BattleCord ${pkg.version} · ${platform.slice(2)} · servidor ${apiUrl || '(a pessoa escolhe no app)'}\n`);
// O endereço vai junto no app (battlecord.config.json é empacotado); o original volta no fim
const original = fs.readFileSync(cfgPath, 'utf8');
fs.writeFileSync(cfgPath, JSON.stringify({ ...cfg, apiUrl, webOrigin: (process.env.BATTLECORD_WEB_ORIGIN || cfg.webOrigin || apiUrl || '').replace(/\/$/, '') }, null, 2));
try {
  run('npx vite build', apiUrl ? { VITE_API_URL: apiUrl } : {});
  run(`npx electron-builder ${platform} --publish never`);
} finally {
  fs.writeFileSync(cfgPath, original);
}

// Publica: copia pro servidor e atualiza o manifesto que o site lê
const { publish } = require('./publish');
const built = publish(path.join(root, 'release'));
console.log(built.length ? `\n✔ Publicado no servidor (server/downloads):\n  ${built.join('\n  ')}\n` : '\n✖ Nenhum instalador encontrado em release/\n');
