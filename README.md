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

## Gerando o instalador

```bash
cd desktop
npm run dist            # instalador do sistema em que você está
```

| Rodando em | Sai | Onde o site oferece |
|---|---|---|
| Windows | `BattleCord-Setup-x.y.z.exe` | `/download/windows` |
| Mac | `.dmg` Apple Silicon e Intel | `/download/mac`, `/download/mac-intel` |
| Linux | `.AppImage` e `.deb` | `/download/linux`, `/download/deb` |

O script compila o app, gera o instalador e **publica sozinho** em `server/downloads/`,
atualizando `latest.json` (versão, tamanho e SHA-256 que o site mostra). A versão antiga
de cada sistema é apagada. Pra lançar uma versão nova, aumente `version` em
`desktop/package.json` e rode de novo. O Windows precisa ser gerado num Windows e o Mac
num Mac. Sem assinatura de código o Windows mostra o aviso "Editor desconhecido" e o Mac
pede pra abrir pelo botão direito — pra tirar isso é preciso um certificado (Windows) e
uma conta de desenvolvedor Apple (Mac).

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
| `SMTP_*`, `MAIL_FROM` | E-mail de verificação (sem isso o código aparece no console) |
| `MERCADOPAGO_*`, `MARKET_FEE_PERCENT` | Pagamentos do mercado e taxa do BattleCord |
| `APP_URL` | Endereço público (retorno do Mercado Pago) |
| `CONTACT_EMAIL` | E-mail de contato mostrado no site |
| `DB_PATH`, `DOWNLOADS_DIR` | Onde ficam o banco e os instaladores (padrão: dentro de `server/`) |

## Testes

`server/tests/` tem os testes da API (rodam contra o servidor ligado). Os testes de tela
(navegador e app de computador) ficam fora do repositório.

## Antes de lançar

- `JWT_SECRET` e `DATA_ENCRYPTION_KEY` fortes e guardados em lugar seguro
- SMTP configurado, Mercado Pago em produção, HTTPS no domínio
- Revisar os Termos, a Privacidade e as Diretrizes com um advogado
- Backup diário do `battlecord.db` e da pasta `server/uploads`
