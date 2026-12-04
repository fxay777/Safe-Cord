#!/usr/bin/env node
// Equipe do BattleCord pelo terminal (no servidor):
//   npm run equipe                                  → lista quem está na equipe
//   npm run equipe -- adicionar email@x.com dono    → adiciona (dono, admin, moderador ou financeiro)
//   npm run equipe -- remover email@x.com           → tira da equipe
// A conta precisa já existir no BattleCord. Também aceita nome#0000 no lugar do e-mail.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const db = require('../src/db');
const { ROLES, audit } = require('../src/staff');

const [cmd = 'listar', who, role] = process.argv.slice(2);
function findUser(q) {
  if (!q) return null;
  if (q.includes('@')) return db.prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(q.toLowerCase());
  const [name, tag] = q.split('#');
  return tag ? db.prepare('SELECT * FROM users WHERE username = ? AND tag = ?').get(name, tag) : db.prepare('SELECT * FROM users WHERE username = ?').get(name);
}
const show = () => {
  const rows = db.prepare('SELECT s.role, s.created_at, u.username, u.tag, u.email FROM platform_staff s JOIN users u ON u.id = s.user_id ORDER BY s.created_at').all();
  if (!rows.length) return console.log('\nNinguém na equipe ainda. Adicione você:  npm run equipe -- adicionar seu@email.com dono\n');
  console.log('\nEquipe do BattleCord:');
  for (const r of rows) console.log(`  ${ROLES[r.role]?.label.padEnd(11)} ${r.username}#${r.tag}  <${r.email || 'sem e-mail'}>`);
  console.log('');
};

if (cmd === 'listar') show();
else if (cmd === 'adicionar') {
  const u = findUser(who);
  if (!u) { console.error(`✖ Não achei a conta "${who}". Ela precisa já ter sido criada no BattleCord.`); process.exit(1); }
  if (!ROLES[role]) { console.error(`✖ Cargo inválido. Use: ${Object.keys(ROLES).join(', ')}`); process.exit(1); }
  db.prepare('INSERT INTO platform_staff (user_id, role, added_by, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET role = excluded.role').run(u.id, role, 'terminal', Date.now());
  audit(null, 'equipe.definir', 'user', u.id, { cargo: role, origem: 'terminal' });
  console.log(`✔ ${u.username}#${u.tag} agora é ${ROLES[role].label} da equipe.`);
  show();
} else if (cmd === 'remover') {
  const u = findUser(who);
  if (!u) { console.error(`✖ Não achei a conta "${who}".`); process.exit(1); }
  db.prepare('DELETE FROM platform_staff WHERE user_id = ?').run(u.id);
  audit(null, 'equipe.remover', 'user', u.id, { origem: 'terminal' });
  console.log(`✔ ${u.username}#${u.tag} saiu da equipe.`);
  show();
} else {
  console.error('Uso: npm run equipe [-- adicionar <email> <cargo> | remover <email>]');
  process.exit(1);
}
