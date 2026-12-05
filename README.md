# BattleCord

Chat, call e comunidade num lugar só, pra quem joga junto. Servidores com canais de texto,
voz, avisos e fórum; chamadas com tela compartilhada e música sincronizada; cargos com
hierarquia; tickets; eventos; e um mercado com vendedores verificados.

```
battlecord/
├── server/   → API + WebSocket + site + downloads (Node, Express, Socket.io, SQLite)
├── desktop/  → App de computador e versão web (Electron + React + Vite)
├── site/     → Site público (página inicial, download, termos, privacidade, diretrizes)
└── mobile/   → App de celular (Expo / React Native) — em desenvolvimento
```

## Rodando no seu computador

```bash
cd server && npm install && cp .env.example .env && npm run dev   # http://localhost:4000
cd desktop && npm install && npm run dev                          # app em modo desenvolvimento
```

Com o servidor rodando:

| Endereço | O que é |
|---|---|
| `http://localhost:4000/` | Site do BattleCord |
| `http://localhost:4000/download` | Página de download (detecta o sistema da pessoa) |
| `http://localhost:4000/app/` | O app no navegador (rode `npm run build` no `desktop` antes) |
| `http://localhost:4000/download/windows` | Baixa o instalador direto (`windows`, `mac`, `mac-intel`, `linux`, `deb`) |

SQLite é criado sozinho (`server/battlecord.db`) — não precisa instalar banco nenhum.

## Quando tiver o domínio

Hoje o BattleCord não tem domínio, então o app de computador **não sabe pra onde se conectar**
quando instalado — e isso é de propósito: o instalador se recusa a ser gerado sem endereço,
pra nunca sair um app falando com o servidor errado.

1. Coloque o servidor no ar com HTTPS no seu domínio (ex.: `https://battlecord.com.br`).
2. Preencha `desktop/battlecord.config.json`:
   ```json
   { "apiUrl": "https://battlecord.com.br", "webOrigin": "https://battlecord.com.br" }
   ```
3. No `server/.env`: `APP_URL`, `MAIL_FROM` (com o e-mail do domínio) e `CONTACT_EMAIL`
   (aparece nos Termos e na Privacidade).
4. Gere os instaladores de novo (abaixo).

## Gerando os instaladores

Quem gera é o **GitHub Actions** (aba Actions → "Instaladores do app"), em máquinas Windows, Mac
e Linux de verdade, toda vez que algo em `desktop/` muda no `main`. O resultado vai pra
release `desktop-v<versão>` do repositório, com os 5 instaladores e o `SHA256SUMS.txt`.

| Sistema | Arquivo | Link do site |
|---|---|---|
| Windows | `BattleCord-Setup-x.y.z.exe` | `/download/windows` |
| Mac (Apple Silicon) | `BattleCord-x.y.z-arm64.dmg` | `/download/mac` |
| Mac (Intel) | `BattleCord-x.y.z-x64.dmg` | `/download/mac-intel` |
| Linux | `.AppImage` e `.deb` | `/download/linux`, `/download/deb` |

Pra levar pro servidor (confere o SHA-256 de cada arquivo antes de publicar):

```bash
cd desktop
node scripts/publish.js --github desktop-v1.0.0
```

**Versão nova:** aumente `version` em `desktop/package.json`, faça push no `main`, espere a
release aparecer (uns 10 minutos) e rode o comando acima com a versão nova. A antiga sai sozinha.

**Sem domínio ainda**, o app instalado pergunta o endereço do servidor na primeira vez (dá pra
trocar depois na tela de login). Com domínio, crie a variável `BATTLECORD_API_URL` em
Settings → Secrets and variables → Actions → Variables: os próximos instaladores já saem com ele.

Gerar no próprio computador também funciona (`npm run dist`, só o sistema em que você está).

**Avisos na instalação:** sem certificado de assinatura, o Windows mostra "O Windows protegeu o
computador" (Mais informações → Executar assim mesmo) e o Mac pede pra abrir pelo botão direito.
A página de download explica isso. Pra tirar os avisos: certificado de assinatura de código
(Windows) e conta de desenvolvedor Apple (Mac, US$ 99/ano) — depois é só configurar `CSC_LINK`
e `CSC_KEY_PASSWORD` nos secrets do repositório.

## Editando o site

As páginas ficam em `site/src/` (cabeçalho e rodapé em `_head.html` e `_foot.html`).
Depois de mexer, rode `python3 site/build.py` pra montar os arquivos finais.
As fotos do app em `site/assets/img/` são telas reais, geradas pelo script de testes.

## Configuração (`server/.env`)

Tudo é opcional pra rodar localmente — o `.env.example` explica cada item.

| Variável | Pra quê |
|---|---|
| `JWT_SECRET` | Assina os logins. **Troque antes de colocar no ar.** |
| `DATA_ENCRYPTION_KEY` | Criptografa documentos e dados bancários de vendedores |
| `SMTP_*`, `MAIL_FROM` | E-mails de código e senha — passo a passo em [EMAIL.md](EMAIL.md); teste com `npm run test-email -- seu@email.com` |
| `NODE_ENV`, `TRUST_PROXY` | `production` ao lançar; `TRUST_PROXY=1` atrás de Cloudflare/nginx |
| `MERCADOPAGO_*`, `MARKET_FEE_PERCENT` | Pagamentos do mercado e taxa do BattleCord — passo a passo em [MERCADO-PAGO.md](MERCADO-PAGO.md); confira com `npm run check-mercadopago` |
| `ADMIN_EMAILS` | Seu e-mail: vira o primeiro Dono do Painel BattleCord |
| `APP_URL` | Endereço público (retorno do Mercado Pago) |
| `CONTACT_EMAIL` | E-mail de contato mostrado no site |
| `DB_PATH`, `DOWNLOADS_DIR` | Onde ficam o banco e os instaladores (padrão: dentro de `server/`) |

## Painel BattleCord (equipe)

Só quem está na tabela `platform_staff` vê o painel (Início → **Painel BattleCord**). Cargos:

| Cargo | Pode |
|---|---|
| Dono | Tudo, inclusive montar a equipe |
| Admin | Tudo, menos mexer na equipe |
| Moderador | Procurar contas, avisar, silenciar e suspender (até 30 dias). Não bane |
| Financeiro | Só mercado (verificações, repasses) e pagamentos |

O primeiro Dono é o e-mail do `ADMIN_EMAILS`. Depois disso, pelo painel (aba Equipe) ou no terminal:

```bash
cd server
npm run equipe                                       # lista
npm run equipe -- adicionar email@x.com moderador    # ou nome#tag
npm run equipe -- remover email@x.com
```

Punições: **aviso** (aparece ao abrir o app), **silenciar** (não manda mensagens até o prazo),
**suspender** (não entra até a data, cai na hora se estiver online) e **banir** (permanente).
Toda punição pode ser retirada, e tudo fica no **Registro** — inclusive quem abriu os dados de quem.
Ninguém pune a própria conta nem alguém de cargo igual ou acima.

## Assinaturas e grupos prontos

| Plano | Preço (30 dias) | Libera |
|---|---|---|
| Sem assinatura | — | Foto de perfil parada |
| Básica | R$ 12,90 | Banner + foto (imagem parada) |
| Premium | R$ 24,90 | Foto e banner animados (GIF) |

Preços e vantagens ficam em `server/src/plans.js`. Quando vence, banner e GIF ficam guardados e voltam ao renovar.

**Grupos prontos** (Início → Grupos prontos): 5 modelos (Comunidade, Clã/Gamer, Loja/Vendas, Estudos,
Criador de conteúdo) com categorias, canais, cargos com permissões, regras, boas-vindas e tickets.
O cliente escolhe nome, cor, seções e cargos, paga e o grupo é criado na hora. Modelos e preços ficam em
`server/src/serverTemplates.js`. Pra testar sem Mercado Pago: `SHOP_DEV_PAYMENTS=1` no `.env` (nunca em produção).

## Testes

`server/tests/` tem os testes da API (rodam contra o servidor ligado). Os testes de tela
(navegador e app de computador) ficam fora do repositório.

## Antes de lançar

- `JWT_SECRET` e `DATA_ENCRYPTION_KEY` fortes e guardados em lugar seguro
- E-mail com domínio próprio, SPF/DKIM/DMARC passando e `NODE_ENV=production` ([EMAIL.md](EMAIL.md))
- HTTPS no domínio, Mercado Pago em produção ([MERCADO-PAGO.md](MERCADO-PAGO.md))
- Revisar os Termos, a Privacidade e as Diretrizes com um advogado
- Backup diário do `battlecord.db` e da pasta `server/uploads`
