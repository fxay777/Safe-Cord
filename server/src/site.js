// Site do BattleCord (pasta /site), downloads do app (server/downloads) e versão web (/app).
const express = require('express');
const fs = require('fs');
const path = require('path');
const db = require('./db');

const ROOT = path.join(__dirname, '..', '..');
const SITE_DIR = path.join(ROOT, 'site');
const DOWNLOADS_DIR = process.env.DOWNLOADS_DIR || path.join(__dirname, '..', 'downloads');
const WEB_APP_DIR = path.join(ROOT, 'desktop', 'dist');

db.exec(`CREATE TABLE IF NOT EXISTS download_stats (
  platform TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  last_at INTEGER
)`);

// Nomes que o site usa → chave no latest.json
const PLATFORMS = {
  windows: { key: 'windows', label: 'Windows' },
  mac: { key: 'mac_arm64', label: 'macOS (Apple Silicon)' },
  'mac-intel': { key: 'mac_x64', label: 'macOS (Intel)' },
  linux: { key: 'linux_appimage', label: 'Linux (AppImage)' },
  deb: { key: 'linux_deb', label: 'Linux (.deb — Ubuntu, Debian, Mint)' },
};

function readManifest() {
  try { return JSON.parse(fs.readFileSync(path.join(DOWNLOADS_DIR, 'latest.json'), 'utf8')); } catch { return null; }
}

function mountSite(app) {
  // Informações públicas dos instaladores (o site monta os botões com isso)
  app.get('/api/downloads', (req, res) => {
    const m = readManifest();
    const platforms = Object.entries(PLATFORMS).map(([id, p]) => {
      const f = m?.files?.[p.key];
      const exists = f && fs.existsSync(path.join(DOWNLOADS_DIR, f.file));
      return { id, label: p.label, available: Boolean(exists), version: exists ? f.version : null, size: exists ? f.size : null, sha256: exists ? f.sha256 : null, file: exists ? f.file : null, url: `/download/${id}` };
    });
    res.set('Cache-Control', 'no-cache');
    res.json({ version: m?.version || null, updatedAt: m?.updatedAt || null, platforms, contactEmail: process.env.CONTACT_EMAIL || null });
  });

  // Baixar: /download/windows etc. Conta o download e manda o arquivo com o nome certo (aceita retomar)
  app.get('/download/:platform', (req, res, next) => {
    const p = PLATFORMS[req.params.platform];
    if (!p) return next();
    const f = readManifest()?.files?.[p.key];
    const file = f && path.join(DOWNLOADS_DIR, path.basename(f.file));
    if (!file || !fs.existsSync(file)) return res.redirect(302, `/download?indisponivel=${req.params.platform}`);
    if (!req.headers.range || /^bytes=0-/.test(req.headers.range)) {
      db.prepare(`INSERT INTO download_stats (platform, count, last_at) VALUES (?, 1, ?)
        ON CONFLICT(platform) DO UPDATE SET count = count + 1, last_at = excluded.last_at`).run(req.params.platform, Date.now());
    }
    res.set('Cache-Control', 'no-cache');
    res.download(file, path.basename(file), { acceptRanges: true });
  });

  // Versão web do app (o mesmo app do instalador, no navegador)
  if (fs.existsSync(WEB_APP_DIR)) {
    app.use('/app', express.static(WEB_APP_DIR, { index: 'index.html', maxAge: '1h' }));
  }

  // Páginas do site: /, /download, /termos, /privacidade, /diretrizes (sem .html na URL)
  app.use('/assets', express.static(path.join(SITE_DIR, 'assets'), { maxAge: '7d' }));
  const pages = { '/': 'index.html', '/download': 'download.html', '/termos': 'termos.html', '/privacidade': 'privacidade.html', '/diretrizes': 'diretrizes.html' };
  for (const [route, file] of Object.entries(pages)) {
    app.get(route, (req, res) => { res.set('Cache-Control', 'no-cache'); res.sendFile(path.join(SITE_DIR, file)); });
  }
  app.get(['/favicon.ico', '/favicon.png'], (req, res) => res.sendFile(path.join(SITE_DIR, 'assets', 'img', 'favicon.png')));
  app.get('/robots.txt', (req, res) => res.type('text/plain').send('User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /app/\n'));
}

/** Página não encontrada do site (as rotas /api continuam respondendo JSON). */
function siteNotFound(req, res, next) {
  if (req.method !== 'GET' || req.path.startsWith('/api') || req.path.startsWith('/uploads') || req.path.startsWith('/socket.io')) return next();
  res.status(404).sendFile(path.join(SITE_DIR, '404.html'));
}

module.exports = { mountSite, siteNotFound, PLATFORMS };
