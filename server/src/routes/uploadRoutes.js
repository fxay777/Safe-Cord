const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth');
const { saveProfileImage, upload, saveAvatar, saveBanner, saveServerIcon, saveServerBanner, removeIfLocalUpload, uploadAttachment, saveMessageAttachment } = require('../uploads');

const router = express.Router();
router.use(requireAuth);

function getUserRow(id) {
  return db
    .prepare('SELECT id, username, tag, avatar_color, display_name, avatar_url, banner_url, bio, status FROM users WHERE id = ?')
    .get(id);
}

// Trata erros do multer (tamanho, tipo de arquivo) com uma resposta JSON limpa
function handleUpload(field) {
  return (req, res, next) => {
    upload.single(field)(req, res, (err) => {
      if (err) return res.status(400).json({ error: err.message || 'Falha no upload' });
      next();
    });
  };
}

// Foto e banner do perfil seguem a assinatura (src/plans.js):
//   sem assinatura → só foto parada · Básica → + banner · Premium → foto e banner animados
const Plans = require('../plans');
const { getProfileForOthers, relatedUserIds } = require('../userUtils');

function broadcastProfile(req) {
  const io = req.app.get('io');
  if (!io) return;
  const rooms = [...relatedUserIds(req.user.id)].map((id) => `user:${id}`);
  if (rooms.length) io.to(rooms).emit('user:updated', { user: getProfileForOthers(req.user.id) });
}

function profileUpload(kind) {
  return async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Nenhuma imagem enviada' });
    const row = db.prepare('SELECT plan, pro_until, avatar_src, avatar_still, banner_src, banner_still FROM users WHERE id = ?').get(req.user.id);
    const planId = Plans.planOf(row);
    const perks = Plans.perksOf(planId);
    if (kind === 'banner' && !perks.banner) {
      return res.status(403).json({ error: 'Banner no perfil é das assinaturas Básica e Premium', code: 'PLAN_REQUIRED', needs: 'basic' });
    }
    try {
      const saved = await saveProfileImage(req.file.buffer, req.user.id, kind);
      db.prepare(`UPDATE users SET ${kind}_src = ?, ${kind}_still = ? WHERE id = ?`).run(saved.src, saved.still, req.user.id);
      removeIfLocalUpload(row[`${kind}_src`]);
      removeIfLocalUpload(row[`${kind}_still`]);
      Plans.applyPerks(req.user.id);
      broadcastProfile(req);
      const notice = saved.animated && !perks.animated
        ? `${kind === 'banner' ? 'Banner animado' : 'Foto animada'} é do Premium — por enquanto ${kind === 'banner' ? 'ele aparece parado' : 'ela aparece parada'}. Assine o Premium e o GIF passa a se mexer.`
        : null;
      res.json({ user: getUserRow(req.user.id), animated: saved.animated, shownAnimated: saved.animated && perks.animated, notice });
    } catch (e) {
      res.status(500).json({ error: 'Não foi possível processar a imagem' });
    }
  };
}

router.post('/avatar', handleUpload('avatar'), profileUpload('avatar'));
router.post('/banner', handleUpload('banner'), profileUpload('banner'));

function profileDelete(kind) {
  return (req, res) => {
    const row = db.prepare(`SELECT ${kind}_src s, ${kind}_still t, ${kind}_url u FROM users WHERE id = ?`).get(req.user.id);
    db.prepare(`UPDATE users SET ${kind}_src = NULL, ${kind}_still = NULL, ${kind}_url = NULL WHERE id = ?`).run(req.user.id);
    [row?.s, row?.t, row?.u].forEach(removeIfLocalUpload);
    broadcastProfile(req);
    res.json({ user: getUserRow(req.user.id) });
  };
}
router.delete('/avatar', profileDelete('avatar'));
router.delete('/banner', profileDelete('banner'));

// --- Ícone e banner do SERVIDOR (separados do avatar/banner pessoal do usuário) ---
// Só o dono do servidor pode trocar.

function getServerRow(id) {
  return db.prepare('SELECT id, name, owner_id, invite_code, icon_url, banner_url, created_at FROM servers WHERE id = ?').get(id);
}

function requireServerOwner(req, res, next) {
  const server = getServerRow(req.params.serverId);
  if (!server) return res.status(404).json({ error: 'Servidor não encontrado' });
  if (server.owner_id !== req.user.id) return res.status(403).json({ error: 'Só o dono do servidor pode alterar isso' });
  req.server = server;
  next();
}

router.post('/server/:serverId/icon', requireServerOwner, handleUpload('icon'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Nenhuma imagem enviada' });
  try {
    const url = await saveServerIcon(req.file.buffer, req.server.id);
    db.prepare('UPDATE servers SET icon_url = ? WHERE id = ?').run(url, req.server.id);
    removeIfLocalUpload(req.server.icon_url);
    res.json({ server: getServerRow(req.server.id) });
  } catch (e) {
    res.status(500).json({ error: 'Não foi possível processar a imagem' });
  }
});

router.post('/server/:serverId/banner', requireServerOwner, handleUpload('banner'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Nenhuma imagem enviada' });
  try {
    const url = await saveServerBanner(req.file.buffer, req.server.id);
    db.prepare('UPDATE servers SET banner_url = ? WHERE id = ?').run(url, req.server.id);
    removeIfLocalUpload(req.server.banner_url);
    res.json({ server: getServerRow(req.server.id) });
  } catch (e) {
    res.status(500).json({ error: 'Não foi possível processar a imagem' });
  }
});

router.delete('/server/:serverId/icon', requireServerOwner, (req, res) => {
  db.prepare('UPDATE servers SET icon_url = NULL WHERE id = ?').run(req.server.id);
  removeIfLocalUpload(req.server.icon_url);
  res.json({ server: getServerRow(req.server.id) });
});

router.delete('/server/:serverId/banner', requireServerOwner, (req, res) => {
  db.prepare('UPDATE servers SET banner_url = NULL WHERE id = ?').run(req.server.id);
  removeIfLocalUpload(req.server.banner_url);
  res.json({ server: getServerRow(req.server.id) });
});

// --- Anexo de imagem/vídeo em mensagem (canal de servidor ou DM) ---
// Qualquer usuário autenticado pode subir; a checagem de que ele pode mandar mensagem
// naquele canal/conversa acontece no socket, na hora do envio de verdade.
function handleAttachmentUpload(req, res, next) {
  uploadAttachment.single('file')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message || 'Falha no upload' });
    next();
  });
}

router.post('/message-attachment', handleAttachmentUpload, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Nenhum arquivo enviado' });
  try {
    const attachment = await saveMessageAttachment(req.file.buffer, req.file.mimetype, req.user.id, req.file.originalname, {
      width: req.body?.width, height: req.body?.height, duration: req.body?.duration,
    });
    res.json({ attachment });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.status ? e.message : 'Não foi possível processar o arquivo' });
  }
});

module.exports = router;
