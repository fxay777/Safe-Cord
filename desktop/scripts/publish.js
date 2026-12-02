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
/** Baixa os instaladores de uma release do GitHub (gerada pelo GitHub Actions) e confere o SHA-256. */
async function fromGitHub(tag) {
  const pkg = require('../package.json');
  const repo = (pkg.repository?.url || '').match(/github\.com\/([^/]+\/[^/.]+)/)?.[1];
  if (!repo) throw new Error('repository.url do package.json não aponta pro GitHub');
  const version = tag ? tag.replace(/^desktop-v/, '') : pkg.version;
  const base = `https://github.com/${repo}/releases/download/desktop-v${version}`;
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'battlecord-'));
  const get = async (name) => {
    const r = await fetch(`${base}/${name}`);
    if (!r.ok) throw new Error(`${name}: ${r.status} (a release desktop-v${version} existe?)`);
    return Buffer.from(await r.arrayBuffer());
  };
  const sums = (await get('SHA256SUMS.txt')).toString().trim().split('\n').map((l) => l.trim().split(/\s+/));
  for (const [hash, name] of sums) {
    process.stdout.write(`  baixando ${name}… `);
    const buf = await get(name);
    const got = crypto.createHash('sha256').update(buf).digest('hex');
    if (got !== hash) throw new Error(`${name} veio diferente do esperado (SHA-256 não confere) — nada foi publicado`);
    fs.writeFileSync(path.join(tmp, name), buf);
    console.log(`${(buf.length / 1048576).toFixed(0)} MB ok`);
  }
  return tmp;
}

module.exports.fromGitHub = fromGitHub;
if (require.main === module) {
  (async () => {
    const gh = process.argv.indexOf('--github');
    const dir = gh >= 0 ? await fromGitHub(process.argv[gh + 1]) : path.resolve(process.argv[2] || path.join(__dirname, '..', 'release'));
    const done = publish(dir);
    console.log(done.length ? `✔ Publicado no servidor:\n  ${done.join('\n  ')}` : `✖ Nenhum instalador do BattleCord em ${dir}`);
  })().catch((e) => { console.error(`✖ ${e.message}`); process.exit(1); });
}
