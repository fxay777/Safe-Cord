#!/usr/bin/env node
// Gera o instalador do BattleCord e publica no servidor (server/downloads + latest.json).
//   npm run dist                 → instalador do sistema em que você está (Windows → .exe, Mac → .dmg, Linux → AppImage/.deb)
//   npm run dist -- --win|--mac|--linux
// Antes: preencha apiUrl no battlecord.config.json (ou BATTLECORD_API_URL=https://... npm run dist).
const { execSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const pkg = require('../package.json');
const cfgPath = path.join(root, 'battlecord.config.json');
const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
const apiUrl = (process.env.BATTLECORD_API_URL || cfg.apiUrl || '').replace(/\/$/, '');

if (!/^https?:\/\/[^/]+/.test(apiUrl) || /localhost|127\.0\.0\.1/.test(apiUrl) && !process.env.BATTLECORD_ALLOW_LOCAL) {
  console.error(`\n✖ Falta o endereço do servidor do BattleCord.
  Preencha "apiUrl" em desktop/battlecord.config.json (ex.: "https://battlecord.com.br")
  ou rode:  BATTLECORD_API_URL=https://seu-dominio npm run dist
  (Um instalador apontando pra localhost só funcionaria no seu computador.)\n`);
  process.exit(1);
}

const arg = process.argv.slice(2).find((a) => ['--win', '--mac', '--linux'].includes(a));
const platform = arg || { win32: '--win', darwin: '--mac', linux: '--linux' }[process.platform];
const run = (cmd, env = {}) => execSync(cmd, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } });

console.log(`\n▶ BattleCord ${pkg.version} · ${platform.slice(2)} · servidor ${apiUrl}\n`);
// O endereço vai junto no app (battlecord.config.json é empacotado); o original volta no fim
const original = fs.readFileSync(cfgPath, 'utf8');
fs.writeFileSync(cfgPath, JSON.stringify({ ...cfg, apiUrl, webOrigin: (process.env.BATTLECORD_WEB_ORIGIN || cfg.webOrigin || apiUrl).replace(/\/$/, '') }, null, 2));
try {
  run('npx vite build', { VITE_API_URL: apiUrl });
  run(`npx electron-builder ${platform} --publish never`);
} finally {
  fs.writeFileSync(cfgPath, original);
}

// Publica: copia pro servidor e atualiza o manifesto que o site lê
const out = path.join(root, 'release');
const dest = path.join(root, '..', 'server', 'downloads');
fs.mkdirSync(dest, { recursive: true });
const manifestPath = path.join(dest, 'latest.json');
const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : { files: {} };
const kinds = [
  [/BattleCord-Setup-.*\.exe$/, 'windows'],
  [/BattleCord-.*-arm64\.dmg$/, 'mac_arm64'],
  [/BattleCord-.*-x64\.dmg$/, 'mac_x64'],
  [/BattleCord-.*\.AppImage$/, 'linux_appimage'],
  [/BattleCord-.*\.deb$/, 'linux_deb'],
];
const built = [];
for (const f of fs.readdirSync(out)) {
  const kind = kinds.find(([re]) => re.test(f))?.[1];
  if (!kind || !f.includes(pkg.version)) continue;
  const buf = fs.readFileSync(path.join(out, f));
  fs.copyFileSync(path.join(out, f), path.join(dest, f));
  const old = manifest.files[kind]?.file;
  if (old && old !== f && fs.existsSync(path.join(dest, old))) fs.unlinkSync(path.join(dest, old)); // versão antiga sai
  manifest.files[kind] = { file: f, size: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex'), version: pkg.version, builtAt: new Date().toISOString() };
  built.push(f);
}
manifest.version = pkg.version;
manifest.updatedAt = new Date().toISOString();
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
console.log(built.length ? `\n✔ Publicado no servidor (server/downloads):\n  ${built.join('\n  ')}\n` : '\n✖ Nenhum instalador encontrado em release/\n');
