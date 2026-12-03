# Ligando os pagamentos do BattleCord (Mercado Pago)

O código já está pronto. Falta só criar a conta, pegar as chaves e colocar no servidor.
Leva uns 20 minutos. O painel do Mercado Pago muda de vez em quando — se algum nome
estiver diferente, procure pelo equivalente.

## Como o dinheiro anda

- **Vendedor com Mercado Pago conectado (recomendado):** o comprador paga e o Mercado Pago
  divide na hora. O vendedor recebe direto na conta dele, já sem a taxa do Mercado Pago e
  sem a taxa do BattleCord. A taxa do BattleCord cai na conta do BattleCord. Ninguém
  precisa repassar nada.
- **Vendedor sem Mercado Pago conectado:** o dinheiro cai na conta do BattleCord e aparece
  em *Mercado → Admin → Repasses*. Depois que o pedido é entregue, você faz o Pix pra conta
  bancária que o vendedor verificou e marca como repassado.

A taxa do BattleCord é `MARKET_FEE_PERCENT` no `server/.env` (hoje 10%).

## 1. Conta do BattleCord no Mercado Pago

Crie (ou use) a conta que vai receber as taxas. De preferência com **CNPJ** — vender como
plataforma com CPF complica imposto e limite de recebimento.

## 2. Criar a aplicação

1. Entre em <https://www.mercadopago.com.br/developers/panel/app> com essa conta.
2. **Criar aplicação**. Nome: *BattleCord*. Produto: **Checkout Pro**.
3. Quando perguntar o modelo, escolha **Marketplace** (é isso que permite os vendedores
   conectarem a conta deles e o Mercado Pago dividir o valor).

## 3. Pegar as chaves

Na aplicação, em **Credenciais**:

| No painel | No `server/.env` |
|---|---|
| Access Token | `MERCADOPAGO_ACCESS_TOKEN` |
| Client ID | `MERCADOPAGO_CLIENT_ID` |
| Client Secret | `MERCADOPAGO_CLIENT_SECRET` |

Comece com as credenciais de **teste** (o Access Token começa com `TEST-`). Nada é cobrado
de verdade.

## 4. Cadastrar os endereços do BattleCord

Precisa do domínio com https. Rode no servidor:

```bash
cd server
npm run check-mercadopago
```

Ele mostra os dois endereços certos pra copiar (também aparecem em
*Mercado → Admin → Pagamentos* no app):

- **URL de redirecionamento** → na aplicação, em *Configurações → URLs de redirecionamento*
- **Webhook** → em *Webhooks → Configurar notificações*, evento **Pagamentos**. Depois de
  salvar, copie a **assinatura secreta** pra `MERCADOPAGO_WEBHOOK_SECRET`.

## 5. Conferir

Reinicie o servidor e rode `npm run check-mercadopago` de novo (ou clique em
**Testar chaves** em *Mercado → Admin → Pagamentos*). Tudo verde = pronto.

Pra testar uma compra inteira, crie **contas de teste** no painel (uma vendedora, uma
compradora): a vendedora conecta no BattleCord, a compradora compra.

## 6. Valendo de verdade

1. No painel, **ative as credenciais de produção** (o Mercado Pago pede os dados do negócio).
2. Troque as três chaves pelas de produção (o Access Token começa com `APP_USR-`).
3. Reinicie e confira com `npm run check-mercadopago` — tem que dizer **Pagamentos funcionando**.

## Bom saber

- A conexão de cada vendedor dura uns 6 meses; o BattleCord renova sozinho antes de vencer.
  Se der problema, o vendedor vê "Conectar de novo" no painel da loja.
- No modelo de divisão, o reembolso total só funciona se o vendedor tiver saldo no Mercado
  Pago. Por isso os Termos deixam o vendedor responsável pelo produto e pelo atendimento.
- Nunca mande as chaves por chat ou coloque no GitHub — só no `server/.env`.
