// Compatibilidade: "admin do Mercado" agora é quem está na equipe do BattleCord com acesso ao Mercado.
const { can, requireStaff } = require('./staff');

const isAdmin = (userId) => can(userId, 'mercado');
const requireAdmin = requireStaff('mercado');

module.exports = { isAdmin, requireAdmin };
