// Só aceita o que esperamos de um anexo. O arquivo já subiu por REST antes da mensagem;
// aqui é só repassar os metadados, nunca confiar cegamente no que o cliente mandou.
function sanitizeAttachments(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((a) => a && typeof a.url === 'string' && a.url.startsWith('/uploads/'))
    .slice(0, 10) // no máximo 10 arquivos por mensagem (mesmo limite do app)
    .map((a) => ({
      url: a.url,
      name: typeof a.name === 'string' ? a.name.slice(0, 200) : 'arquivo',
      size: typeof a.size === 'number' ? a.size : null,
      width: typeof a.width === 'number' ? a.width : null,
      height: typeof a.height === 'number' ? a.height : null,
      type: typeof a.type === 'string' && /^(image|video)\/[a-z0-9.+-]+$/.test(a.type) ? a.type : 'image/webp',
      duration: typeof a.duration === 'number' ? a.duration : null,
      animated: Boolean(a.animated),
      sticker: a.sticker && typeof a.sticker === 'object' ? { id: String(a.sticker.id || '').slice(0, 64), pack: String(a.sticker.pack || '').slice(0, 64) } : undefined,
    }));
}

module.exports = { sanitizeAttachments };
