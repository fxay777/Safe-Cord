#!/usr/bin/env node
// Publica instaladores no servidor: copia pra server/downloads e atualiza latest.json (versão, tamanho, SHA-256).
//   node scripts/publish.js [pasta-com-instaladores]   (padrão: release/)
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const KINDS = [
  [/^BattleCord-Setup-(\d+\.\d+\.\d+)\.exe$/, 'windows'],
  [/^BattleCord-(\d+\.\d+\.\d+)-arm64\.dmg$/, 'mac_arm64'],
  [/^BattleCord-(\d+\.\d+\.\d+)-x64\.dmg$/, 'mac_x64'],
  [/^BattleCord-(\d+\.\d+\.\d+)\.AppImage$/, 'linux_appimage'],
  [/^BattleCord-(\d+\.\d+\.\d+)\.deb$/, 'linux_deb'],
];

function publish(srcDir, dest = path.join(__dirname, '..', '..', 'server', 'downloads')) {
  fs.mkdirSync(dest, { recursive: true });
  const manifestPath = path.join(dest, 'latest.json');
  const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : { files: {} };
  const done = [];
  for (const f of fs.readdirSync(srcDir)) {
    const hit = KINDS.map(([re, kind]) => [f.match(re), kind]).find(([m]) => m);
    if (!hit) continue;
    const [[, version], kind] = hit;
    const prev = manifest.files[kind];
    if (prev && compare(prev.version, version) > 0) { console.log(`  pulando ${f} (já tem ${prev.version} mais nova)`); continue; }
    const buf = fs.readFileSync(path.join(srcDir, f));
    fs.copyFileSync(path.join(srcDir, f), path.join(dest, f));
    if (prev?.file && prev.file !== f && fs.existsSync(path.join(dest, prev.file))) fs.unlinkSync(path.join(dest, prev.file)); // a antiga sai
    manifest.files[kind] = { file: f, size: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex'), version, builtAt: new Date().toISOString() };
    done.push(f);
  }
  const versions = Object.values(manifest.files).map((x) => x.version).sort(compare);
  manifest.version = versions[versions.length - 1] || null;
  manifest.updatedAt = new Date().toISOString();
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  return done;
}
function compare(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i += 1) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

module.exports = { publish };
if (require.main === module) {
  const dir = path.resolve(process.argv[2] || path.join(__dirname, '..', 'release'));
  const done = publish(dir);
  console.log(done.length ? `✔ Publicado no servidor:\n  ${done.join('\n  ')}` : `✖ Nenhum instalador do BattleCord em ${dir}`);
}
