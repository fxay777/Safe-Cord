# E-mails do BattleCord

O BattleCord manda 3 e-mails:

| E-mail | Quando |
|---|---|
| Código de confirmação | No cadastro e quando a pessoa troca de e-mail |
| Código para redefinir a senha | No "Esqueci minha senha" |
| Aviso de senha alterada | Sempre que a senha muda (pelo código ou nas configurações) |

Não usamos Supabase nem Firebase: o próprio servidor gera os códigos, guarda e confere.
Para **enviar**, ele usa SMTP, o padrão que todo serviço de e-mail aceita. Trocar de serviço
é só mudar o `.env`, sem mexer no código.

## Como funciona a segurança

- **Código de 6 números** gerado pelo sorteio criptográfico do sistema.
- **No banco fica só um hash** do código. Quem copiar o banco não consegue usar os códigos.
- **5 tentativas por código.** Depois disso, só pedindo outro.
- **Validade:** 30 minutos para confirmar o e-mail, 15 minutos para redefinir a senha. Cada código vale uma vez, e pedir outro invalida o anterior.
- **Limite de envios:** 1 minuto entre um código e outro, e no máximo 5 por hora por conta.
- **"Esqueci minha senha" não revela quem tem conta.** A resposta é a mesma para qualquer e-mail.
- **Limite por IP:** 10 pedidos de recuperação por hora.
- **Trocar a senha desconecta todos os outros aparelhos** na hora e manda um e-mail avisando.
- **Login contra chute de senha:**
  - Depois de 8 senhas erradas em 15 minutos, aquela conta trava por um tempo. As outras contas não são afetadas.
  - Um mesmo IP pode errar no máximo 40 vezes em 15 minutos.
- **Senha:** no mínimo 8 caracteres, não pode ser igual ao nome nem ao e-mail, e senhas óbvias como `12345678` são recusadas.
- **Trocar o e-mail de uma conta já confirmada pede a senha atual.**
- **Produção sem SMTP:** com `NODE_ENV=production` e sem SMTP configurado, o código **nunca** aparece na tela. Em desenvolvimento ele aparece, para facilitar os testes.

## Passo a passo para colocar no ar

### 1. Tenha um domínio

Por exemplo, `battlecord.com.br`. Os e-mails vão sair de algo como `nao-responda@battlecord.com.br`.

Mandar de um Gmail pessoal só serve para testar. O Gmail limita quantos e-mails saem por dia,
e o Gmail e o Outlook dos outros desconfiam e jogam muita coisa no spam.

### 2. Escolha um serviço de e-mail transacional

Todos funcionam pelo SMTP. Confira os preços e limites atuais no site de cada um.

| Serviço | Bom para |
|---|---|
| **Resend** | O mais simples de configurar. Bom para começar |
| **Amazon SES** | O mais barato quando tiver muito volume. Começa em modo de teste: é preciso pedir a liberação para produção |
| **Postmark** | Ótima entrega para e-mails de código e senha |
| **Brevo**, **SendGrid**, **Mailgun** | Também funcionam do mesmo jeito |

No serviço escolhido, adicione o seu domínio. Ele vai mostrar alguns registros DNS para você copiar.

### 3. Coloque os registros DNS no seu domínio

Isso é o que impede os e-mails de caírem no spam. Coloque os registros onde o domínio é gerenciado
(Registro.br, Cloudflare, Hostinger…):

| Registro | Pra quê | De onde vem |
|---|---|---|
| **SPF** (TXT) | Diz quais servidores podem mandar e-mail pelo seu domínio | O serviço mostra o valor |
| **DKIM** (TXT ou CNAME) | Assina cada e-mail, provando que não foi alterado | O serviço mostra o valor |
| **DMARC** (TXT em `_dmarc`) | Diz o que fazer com e-mail falso usando seu domínio | Você cria (abaixo) |

Para começar, crie o DMARC assim:

```
Nome:  _dmarc
Tipo:  TXT
Valor: v=DMARC1; p=none; rua=mailto:seu-email@seudominio.com
```

Depois de umas semanas sem problemas, troque `p=none` por `p=quarantine`. A partir daí, e-mail
falso usando seu domínio vai para o spam.

Volte no painel do serviço e espere todos os registros ficarem verdes. Pode levar de minutos a algumas horas.

### 4. Preencha o `.env` do servidor

```
SMTP_HOST=smtp.resend.com          # o serviço informa
SMTP_PORT=587
SMTP_USER=resend                   # o serviço informa
SMTP_PASS=re_sua_chave             # a chave/senha SMTP do serviço
MAIL_FROM=BattleCord <nao-responda@seudominio.com>
MAIL_REPLY_TO=suporte@seudominio.com   # opcional: pra onde vão as respostas
NODE_ENV=production
```

### 5. Teste

```bash
cd server
npm run test-email -- seu-email@gmail.com
```

O comando confere a conexão e manda os 3 e-mails. No Gmail, abra um deles, clique em
**⋮ → Mostrar original** e confira se **SPF, DKIM e DMARC** dizem **PASS**.

## Atrás de Cloudflare ou nginx

Se o servidor ficar atrás de um proxy, coloque `TRUST_PROXY=1` no `.env`. Assim o limite de
tentativas enxerga o IP real de cada pessoa, e não o do proxy.
