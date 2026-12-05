// Loja de grupos prontos: catálogo de modelos e compra.
// O grupo é montado quando o pagamento cai (webhook ou "Já paguei"), em shopRoutes.fulfillPurchase.
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const db = require('../db');
const { requireAuth } = require('../auth');
const payments = require('../payments');
const Templates = require('../serverTemplates');

const router = express.Router();
router.use(requireAuth);

// Sem Mercado Pago, em desenvolvimento: SHOP_DEV_PAYMENTS=1 cria o grupo na hora (pra testar a loja)
const devPayments = () => !payments.provider() && process.env.SHOP_DEV_PAYMENTS === '1' && process.env.NODE_ENV !== 'production';

router.get('/', (req, res) => {
  res.json({
    templates: Templates.TEMPLATES.map(Templates.publicTemplate),
    paymentsEnabled: Boolean(payments.provider()),
    devPayments: devPayments(),
  });
});

router.post('/:id/buy', async (req, res) => {
  const t = Templates.byId(req.params.id);
  if (!t) return res.status(404).json({ error: 'Modelo não encontrado' });
  const config = Templates.readConfig(t, req.body?.config || {});
  if (config.error) return res.status(400).json({ error: config.error });
  const pending = db.prepare("SELECT COUNT(*) n FROM purchases WHERE user_id = ? AND product_id LIKE 'template_%' AND status = 'pending' AND created_at > ?").get(req.user.id, Date.now() - 3600000).n;
  if (pending >= 5) return res.status(429).json({ error: 'Você tem muitos pedidos de grupo esperando pagamento. Finalize ou espere um pouco.' });

  const purchaseId = uuidv4();
  const productId = `template_${t.id}`;
  const insert = (provider, ref) => db.prepare(
    `INSERT INTO purchases (id, user_id, product_id, amount_cents, currency, status, stripe_session_id, payment_provider, payload, created_at)
     VALUES (?, ?, ?, ?, 'brl', 'pending', ?, ?, ?, ?)`
  ).run(purchaseId, req.user.id, productId, t.price_cents, ref, provider, JSON.stringify(config), Date.now());

  if (devPayments()) {
    insert('dev', null);
    const shop = require('./shopRoutes');
    shop.fulfillPurchase(db.prepare('SELECT * FROM purchases WHERE id = ?').get(purchaseId));
    const done = db.prepare('SELECT result_ref FROM purchases WHERE id = ?').get(purchaseId);
    return res.json({ purchaseId, status: 'paid', serverId: done.result_ref, dev: true });
  }
  if (!payments.provider()) {
    return res.status(503).json({ error: 'Pagamentos indisponíveis: configure MERCADOPAGO_ACCESS_TOKEN no .env do servidor.' });
  }
  try {
    const checkout = await payments.createCheckout({
      reference: purchaseId,
      items: [{ title: `BattleCord — Grupo pronto: ${t.name}`, description: `Grupo "${config.name}" montado a partir do modelo ${t.name}`, unitCents: t.price_cents, quantity: 1 }],
      metadata: { kind: 'shop', userId: req.user.id, productId },
    });
    insert(checkout.provider, checkout.providerRef);
    res.json({ purchaseId, checkoutUrl: checkout.url, status: 'pending' });
  } catch (err) {
    res.status(502).json({ error: `Não foi possível criar a cobrança: ${err.message}` });
  }
});

module.exports = router;
