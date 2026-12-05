// Assinaturas do BattleCord.
//   Sem assinatura → foto de perfil parada, sem banner
//   Básica         → banner + foto (paradas)
//   Premium        → banner e foto animados (GIF)
// O arquivo enviado nunca é apagado quando a assinatura vence: fica guardado (avatar_src / banner_src)
// e o que aparece pros outros (avatar_url / banner_url) é recalculado por applyPerks — renovou, volta.
const db = require('./db');

const PLANS = {
  basic: {
    id: 'basic', product: 'sub_basic_monthly', name: 'Básica', amount_cents: 1290, badge: 'basic', color: '#9DB3D1', rank: 1,
    perks: { banner: true, animated: false },
    features: ['Banner no perfil', 'Foto de perfil e banner em imagem', 'Insígnia de assinante'],
  },
  premium: {
    id: 'premium', product: 'pro_monthly', name: 'Premium', amount_cents: 2490, badge: 'pro', color: '#3A9BFF', rank: 2,
    perks: { banner: true, animated: true },
    features: ['Tudo da Básica', 'Foto de perfil animada (GIF)', 'Banner animado (GIF)', 'Insígnia de diamante'],
  },
};
const DAYS = 30;
let ioRef = null; // pra avisar o app aberto quando a assinatura muda
const DAY_MS = 24 * 60 * 60 * 1000;

/** Plano ativo de uma linha de users (ou null). Conta antiga com "Pro" (plan vazio) = Premium. */
function planOf(row) {
  if (!row?.pro_until || row.pro_until <= Date.now()) return null;
  return PLANS[row.plan] ? row.plan : 'premium';
}
const perksOf = (planId) => (planId ? PLANS[planId].perks : { banner: false, animated: false });

/**
 * Compra de 30 dias de um plano.
 * - Mesmo plano: soma 30 dias ao que já tinha.
 * - Trocou de plano: o tempo que sobrava é convertido pelo valor (ex.: 10 dias de Básica viram ~5 de Premium)
 *   e somado aos 30 dias novos — ninguém perde o que pagou.
 */
function addPlanTime(userId, planId, days = DAYS) {
  const row = db.prepare('SELECT plan, pro_until FROM users WHERE id = ?').get(userId);
  const now = Date.now();
  const current = planOf(row);
  let remaining = current ? row.pro_until - now : 0;
  if (current && current !== planId) remaining = Math.floor(remaining * (PLANS[current].amount_cents / PLANS[planId].amount_cents));
  const until = now + remaining + days * DAY_MS;
  db.prepare('UPDATE users SET plan = ?, pro_until = ? WHERE id = ?').run(planId, until, userId);
  applyPerks(userId);
  ioRef?.to(`user:${userId}`).emit('account:refresh');
  return { plan: planId, until };
}

/** Recalcula o que aparece (foto, banner, insígnia) conforme o plano atual. */
function applyPerks(userId) {
  const row = db.prepare('SELECT id, plan, pro_until, avatar_src, avatar_still, banner_src, banner_still FROM users WHERE id = ?').get(userId);
  if (!row) return;
  const planId = planOf(row);
  const perks = perksOf(planId);
  const avatar = perks.animated ? (row.avatar_src || row.avatar_still) : (row.avatar_still || row.avatar_src);
  const banner = !perks.banner ? null : perks.animated ? (row.banner_src || row.banner_still) : (row.banner_still || row.banner_src);
  db.prepare('UPDATE users SET avatar_url = ?, banner_url = ?, perks_plan = ? WHERE id = ?').run(avatar || null, banner || null, planId, userId);
  // insígnia do plano: só a do plano atual
  for (const p of Object.values(PLANS)) {
    if (p.id === planId) db.prepare('INSERT OR IGNORE INTO user_badges (user_id, badge_id, granted_at) VALUES (?, ?, ?)').run(userId, p.badge, Date.now());
    else db.prepare('DELETE FROM user_badges WHERE user_id = ? AND badge_id = ?').run(userId, p.badge);
  }
}

/** Aplica as vantagens de quem venceu (ou mudou) desde a última vez. Roda ao ligar e a cada 5 minutos. */
function syncPerks() {
  const now = Date.now();
  const rows = db.prepare(`SELECT id FROM users WHERE
      (pro_until IS NOT NULL AND pro_until <= ? AND perks_plan IS NOT NULL)
   OR (pro_until > ? AND COALESCE(perks_plan, '') != COALESCE(plan, 'premium'))`).all(now, now);
  for (const r of rows) applyPerks(r.id);
  return rows.length;
}

function startPerksJob(io) {
  ioRef = io;
  const run = () => {
    try {
      const before = Date.now();
      const changed = db.prepare(`SELECT id FROM users WHERE (pro_until IS NOT NULL AND pro_until <= ? AND perks_plan IS NOT NULL)`).all(before).map((r) => r.id);
      syncPerks();
      // avisa quem estava online que a foto/banner mudou (venceu)
      if (io) {
        const { getProfileForOthers, relatedUserIds } = require('./userUtils');
        for (const id of changed) {
          io.to(`user:${id}`).emit('account:refresh'); // o próprio app recarrega a conta
          const rooms = [...relatedUserIds(id)].map((x) => `user:${x}`);
          if (rooms.length) io.to(rooms).emit('user:updated', { user: getProfileForOthers(id) });
        }
      }
    } catch (e) { console.warn('[planos]', e.message); }
  };
  run();
  setInterval(run, Number(process.env.PERKS_SYNC_MS || 5 * 60 * 1000)).unref?.();
}

// Contas de antes das assinaturas: o que estava em avatar_url/banner_url vira o "enviado" e as vantagens são aplicadas
{
  const legacy = db.prepare('SELECT id FROM users WHERE (avatar_url IS NOT NULL AND avatar_src IS NULL AND avatar_still IS NULL) OR (banner_url IS NOT NULL AND banner_src IS NULL AND banner_still IS NULL)').all();
  const mig = db.prepare(`UPDATE users SET
      avatar_still = CASE WHEN avatar_src IS NULL AND avatar_still IS NULL THEN avatar_url ELSE avatar_still END,
      banner_still = CASE WHEN banner_src IS NULL AND banner_still IS NULL THEN banner_url ELSE banner_still END
    WHERE id = ?`);
  for (const r of legacy) { mig.run(r.id); applyPerks(r.id); }
}

/** Resumo pro app: plano atual, até quando e o que libera. */
function planInfo(row) {
  const planId = planOf(row);
  return { plan: planId, plan_until: planId ? row.pro_until : null, perks: perksOf(planId) };
}

module.exports = { PLANS, DAYS, planOf, perksOf, addPlanTime, applyPerks, syncPerks, startPerksJob, planInfo };
