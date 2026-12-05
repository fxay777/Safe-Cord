// Loja de grupos prontos: modelos que o cliente personaliza (nome, cor, seções, cargos), paga e o grupo
// nasce montado — categorias, canais (texto, voz, avisos, fórum), cargos com permissões, regras,
// mensagem de boas-vindas e atendimento por ticket quando faz sentido.
const { v4: uuidv4 } = require('uuid');
const db = require('./db');

const ADMIN = ['ver_canais', 'enviar_mensagens', 'criar_canais', 'gerenciar_canais', 'gerenciar_cargos', 'gerenciar_membros', 'banir_membros', 'gerenciar_servidor', 'postar_avisos', 'gerenciar_topicos', 'gerenciar_eventos', 'gerenciar_tickets', 'gerenciar_soundboard', 'controlar_musica'];
const MOD = ['ver_canais', 'enviar_mensagens', 'banir_membros', 'postar_avisos', 'gerenciar_topicos', 'gerenciar_eventos', 'gerenciar_tickets', 'controlar_musica'];
const HELPER = ['ver_canais', 'enviar_mensagens', 'gerenciar_tickets', 'gerenciar_topicos'];
const MEMBER = ['ver_canais', 'enviar_mensagens'];

const rules = (extra = []) => [
  'Regras do servidor',
  '',
  '1. Respeito acima de tudo: sem ofensas, preconceito ou assédio.',
  '2. Nada de spam, flood ou divulgação sem permissão da staff.',
  '3. Conteúdo adulto, violento ou ilegal é proibido.',
  '4. Use cada canal pro assunto dele.',
  ...extra.map((r, i) => `${5 + i}. ${r}`),
  '',
  'Quebrou as regras? A staff pode avisar, silenciar ou banir. Dúvidas, chame alguém da staff.',
].join('\n');

const TEMPLATES = [
  {
    id: 'comunidade',
    name: 'Comunidade',
    tagline: 'Pra reunir a galera em volta de um assunto',
    description: 'Boas-vindas, regras, avisos, bate-papo, fórum de sugestões, voz e eventos. O básico bem feito.',
    price_cents: 1490,
    color: '#1E7BFF',
    icon: 'sparkles',
    roles: [
      { key: 'admin', name: 'Admin', color: '#F87171', icon: 'bolt', perms: ADMIN, hoist: true },
      { key: 'mod', name: 'Moderador', color: '#5B8CFF', icon: 'shield', perms: MOD, hoist: true },
      { key: 'vip', name: 'VIP', color: '#F0B429', icon: 'star', perms: MEMBER, hoist: true },
      { key: 'membro', name: 'Membro', color: '#94A3B8', perms: MEMBER, hoist: false },
    ],
    sections: [
      { key: 'inicio', name: 'Início', required: true, channels: [
        { name: 'boas-vindas', type: 'announcement', topic: 'Comece por aqui', message: (c) => `Bem-vindo ao ${c.name}!\n\nLeia as regras, se apresente no #geral e aproveite. Qualquer coisa, chame a staff.` },
        { name: 'regras', type: 'text', topic: 'Leia antes de participar', message: () => rules() },
        { name: 'avisos', type: 'announcement', topic: 'Novidades da staff' },
      ] },
      { key: 'conversa', name: 'Conversa', required: true, channels: [
        { name: 'geral', type: 'text', topic: 'Papo livre' },
        { name: 'memes', type: 'text', topic: 'Só memes', slowmode: 10 },
        { name: 'sugestoes', type: 'forum', topic: 'Ideias pro servidor' },
      ] },
      { key: 'voz', name: 'Voz', default: true, channels: [
        { name: 'Bate-papo', type: 'voice' },
        { name: 'Música', type: 'voice' },
        { name: 'Sala privada', type: 'voice', user_limit: 4 },
      ] },
      { key: 'eventos', name: 'Eventos', default: false, channels: [
        { name: 'eventos', type: 'announcement', topic: 'Agenda da comunidade' },
        { name: 'Palco', type: 'voice' },
      ] },
      { key: 'suporte', name: 'Suporte', default: false, tickets: { title: 'Fale com a staff', options: ['Dúvida', 'Denúncia', 'Parceria'] }, channels: [
        { name: 'suporte', type: 'text', topic: 'Abra um ticket e a staff responde' },
      ] },
    ],
  },
  {
    id: 'gamer',
    name: 'Clã / Gamer',
    tagline: 'Pra time, clã ou grupo de jogo',
    description: 'Procura de time, clipes, salas de squad com limite, ranqueada e torneios. Cargos de Líder a Recruta.',
    price_cents: 1990,
    color: '#8B5CF6',
    icon: 'game',
    roles: [
      { key: 'lider', name: 'Líder', color: '#F87171', icon: 'crown', perms: ADMIN, hoist: true },
      { key: 'capitao', name: 'Capitão', color: '#F0B429', icon: 'shield', perms: MOD, hoist: true },
      { key: 'jogador', name: 'Jogador', color: '#8B5CF6', icon: 'game', perms: MEMBER, hoist: true },
      { key: 'recruta', name: 'Recruta', color: '#94A3B8', perms: MEMBER, hoist: false },
    ],
    sections: [
      { key: 'base', name: 'Base', required: true, channels: [
        { name: 'boas-vindas', type: 'announcement', message: (c) => `Bem-vindo ao ${c.name}!\n\nLeia as regras, diga seu nick e jogo principal no #geral e chame um Capitão pra entrar no time.` },
        { name: 'regras', type: 'text', message: () => rules(['Sem trapaça, hack ou smurf em jogos do clã.', 'Respeite a call: quem está jogando tem prioridade.']) },
        { name: 'avisos', type: 'announcement' },
      ] },
      { key: 'jogo', name: 'Jogo', required: true, channels: [
        { name: 'geral', type: 'text' },
        { name: 'procurando-time', type: 'forum', topic: 'Monte sua squad: jogo, horário e rank' },
        { name: 'clipes', type: 'text', topic: 'Suas melhores jogadas', slowmode: 15 },
      ] },
      { key: 'calls', name: 'Calls', default: true, channels: [
        { name: 'Squad 1', type: 'voice', user_limit: 5 },
        { name: 'Squad 2', type: 'voice', user_limit: 5 },
        { name: 'Ranqueada', type: 'voice', user_limit: 5 },
        { name: 'AFK', type: 'voice' },
      ] },
      { key: 'torneios', name: 'Torneios', default: true, channels: [
        { name: 'torneios', type: 'announcement', topic: 'Inscrições, chaves e resultados' },
        { name: 'Arena', type: 'voice' },
      ] },
      { key: 'recrutamento', name: 'Recrutamento', default: false, tickets: { title: 'Quer entrar no clã?', options: ['Entrar no clã', 'Falar com a liderança'] }, channels: [
        { name: 'recrutamento', type: 'text', topic: 'Abra um ticket pra fazer o teste' },
      ] },
    ],
  },
  {
    id: 'loja',
    name: 'Loja / Vendas',
    tagline: 'Pra vender e atender clientes',
    description: 'Vitrine, novidades, avaliações e atendimento por ticket (comprar, suporte, parceria). Cargos de Gerente, Atendente, Cliente e VIP.',
    price_cents: 2490,
    color: '#10B981',
    icon: 'diamond',
    roles: [
      { key: 'gerente', name: 'Gerente', color: '#F87171', icon: 'crown', perms: ADMIN, hoist: true },
      { key: 'atendente', name: 'Atendente', color: '#10B981', icon: 'ticket', perms: HELPER, hoist: true },
      { key: 'vip', name: 'Cliente VIP', color: '#F0B429', icon: 'diamond', perms: MEMBER, hoist: true },
      { key: 'cliente', name: 'Cliente', color: '#94A3B8', perms: MEMBER, hoist: false },
    ],
    sections: [
      { key: 'inicio', name: 'Início', required: true, channels: [
        { name: 'boas-vindas', type: 'announcement', message: (c) => `Bem-vindo à ${c.name}!\n\nVeja os produtos na #vitrine e, pra comprar ou tirar dúvidas, abra um ticket em #atendimento. Respondemos o quanto antes.` },
        { name: 'regras', type: 'text', message: () => rules(['Negociação só pelo atendimento oficial (ticket). A loja não responde por acordos fora dele.', 'Avaliações falsas resultam em banimento.']) },
        { name: 'avisos', type: 'announcement' },
      ] },
      { key: 'produtos', name: 'Produtos', required: true, channels: [
        { name: 'vitrine', type: 'announcement', topic: 'Produtos e preços' },
        { name: 'novidades', type: 'announcement', topic: 'Lançamentos e promoções' },
        { name: 'avaliacoes', type: 'forum', topic: 'Conte como foi sua compra' },
      ] },
      { key: 'atendimento', name: 'Atendimento', required: true, tickets: { title: 'Atendimento', options: ['Comprar', 'Suporte', 'Parceria'] }, channels: [
        { name: 'atendimento', type: 'text', topic: 'Abra um ticket: compra, suporte ou parceria' },
      ] },
      { key: 'comunidade', name: 'Comunidade', default: true, channels: [
        { name: 'geral', type: 'text' },
        { name: 'Atendimento por voz', type: 'voice', user_limit: 2 },
      ] },
    ],
  },
  {
    id: 'estudos',
    name: 'Estudos',
    tagline: 'Pra turma, cursinho ou grupo de estudo',
    description: 'Fórum de dúvidas, materiais, salas de foco com limite de pessoas e avisos da turma.',
    price_cents: 990,
    color: '#F59E0B',
    icon: 'verified',
    roles: [
      { key: 'professor', name: 'Professor', color: '#F87171', icon: 'crown', perms: ADMIN, hoist: true },
      { key: 'monitor', name: 'Monitor', color: '#F59E0B', icon: 'shield', perms: MOD, hoist: true },
      { key: 'aluno', name: 'Aluno', color: '#60A5FA', perms: MEMBER, hoist: true },
    ],
    sections: [
      { key: 'turma', name: 'Turma', required: true, channels: [
        { name: 'boas-vindas', type: 'announcement', message: (c) => `Bem-vindo à ${c.name}!\n\nDúvidas vão no fórum #duvidas (um post por dúvida), materiais em #materiais. Bons estudos!` },
        { name: 'regras', type: 'text', message: () => rules(['Não poste respostas de prova ou atividade avaliada.']) },
        { name: 'avisos', type: 'announcement', topic: 'Datas de prova, entregas e recados' },
      ] },
      { key: 'estudo', name: 'Estudo', required: true, channels: [
        { name: 'duvidas', type: 'forum', topic: 'Um post por dúvida' },
        { name: 'materiais', type: 'text', topic: 'Resumos, links e arquivos' },
        { name: 'geral', type: 'text' },
      ] },
      { key: 'salas', name: 'Salas de estudo', default: true, channels: [
        { name: 'Foco 1', type: 'voice', user_limit: 4 },
        { name: 'Foco 2', type: 'voice', user_limit: 4 },
        { name: 'Aula ao vivo', type: 'voice' },
      ] },
    ],
  },
  {
    id: 'criador',
    name: 'Criador de conteúdo',
    tagline: 'Pra streamer, youtuber e influencer',
    description: 'Aviso de live e vídeo novo, clipes da comunidade, sugestões de conteúdo e call com os inscritos.',
    price_cents: 1990,
    color: '#EC4899',
    icon: 'rocket',
    roles: [
      { key: 'mod', name: 'Moderador', color: '#5B8CFF', icon: 'shield', perms: MOD, hoist: true },
      { key: 'apoiador', name: 'Apoiador', color: '#EC4899', icon: 'heart', perms: MEMBER, hoist: true },
      { key: 'seguidor', name: 'Seguidor', color: '#94A3B8', perms: MEMBER, hoist: false },
    ],
    sections: [
      { key: 'inicio', name: 'Início', required: true, channels: [
        { name: 'boas-vindas', type: 'announcement', message: (c) => `Bem-vindo à comunidade ${c.name}!\n\nLives e vídeos novos são avisados em #lives-e-videos. Mande seus clipes e ideias!` },
        { name: 'regras', type: 'text', message: () => rules(['Spoiler só com aviso.', 'Sem pedir divulgação de canal nos chats.']) },
        { name: 'lives-e-videos', type: 'announcement', topic: 'Aviso de live e vídeo novo' },
      ] },
      { key: 'comunidade', name: 'Comunidade', required: true, channels: [
        { name: 'geral', type: 'text' },
        { name: 'clipes', type: 'text', slowmode: 30 },
        { name: 'ideias-de-conteudo', type: 'forum', topic: 'O que você quer ver?' },
      ] },
      { key: 'voz', name: 'Voz', default: true, channels: [
        { name: 'Call com a comunidade', type: 'voice' },
        { name: 'Watch party', type: 'voice' },
      ] },
      { key: 'apoiadores', name: 'Apoiadores', default: false, channels: [
        { name: 'apoiadores', type: 'text', topic: 'Cantinho de quem apoia' },
        { name: 'Call dos apoiadores', type: 'voice' },
      ] },
    ],
  },
];

const HEX = /^#[0-9a-f]{6}$/i;
const byId = (id) => TEMPLATES.find((t) => t.id === id) || null;

/** Versão pro app (sem as funções das mensagens; com a prévia do texto). */
function publicTemplate(t) {
  return {
    id: t.id, name: t.name, tagline: t.tagline, description: t.description, price_cents: t.price_cents, color: t.color, icon: t.icon,
    roles: t.roles.map(({ key, name, color, icon, hoist, perms }) => ({ key, name, color, icon: icon || null, hoist, staff: perms.length > MEMBER.length })),
    sections: t.sections.map((s) => ({
      key: s.key, name: s.name, required: Boolean(s.required), default: s.required ? true : Boolean(s.default), tickets: s.tickets ? { title: s.tickets.title, options: s.tickets.options } : null,
      channels: s.channels.map((c) => ({ name: c.name, type: c.type, topic: c.topic || '', user_limit: c.user_limit || 0, slowmode: c.slowmode || 0 })),
    })),
    counts: {
      channels: t.sections.reduce((n, s) => n + s.channels.length, 0),
      roles: t.roles.length,
    },
  };
}

/**
 * Confere e limpa o que o cliente escolheu.
 * config = { name, color?, description?, sections?: [keys opcionais], roles?: { [key]: { name?, color? } } }
 */
function readConfig(t, raw = {}) {
  const name = String(raw.name || '').trim().slice(0, 60);
  if (name.length < 2) return { error: 'Dê um nome pro grupo (2 letras ou mais)' };
  const color = HEX.test(raw.color || '') ? raw.color : t.color;
  const description = String(raw.description || '').trim().slice(0, 300);
  const chosen = Array.isArray(raw.sections) ? new Set(raw.sections) : null;
  const sections = t.sections.filter((s) => s.required || (chosen ? chosen.has(s.key) : s.default)).map((s) => s.key);
  const roles = {};
  for (const r of t.roles) {
    const o = raw.roles?.[r.key] || {};
    const rn = String(o.name || '').trim().slice(0, 32);
    roles[r.key] = { name: rn || r.name, color: HEX.test(o.color || '') ? o.color : r.color };
  }
  return { name, color, description, sections, roles };
}

/** Cria o grupo inteiro numa transação e devolve o id do servidor. */
function build(templateId, ownerId, config) {
  const t = byId(templateId);
  if (!t) throw new Error('Modelo não encontrado');
  const c = readConfig(t, config);
  if (c.error) throw new Error(c.error);
  const T = require('./tickets');
  const serverId = uuidv4();
  const now = Date.now();
  const genInvite = () => { let code; do { code = Math.random().toString(36).slice(2, 10); } while (db.prepare('SELECT 1 FROM servers WHERE invite_code = ?').get(code)); return code; };
  const messages = []; // postadas depois da transação
  const panels = [];

  db.transaction(() => {
    db.prepare('INSERT INTO servers (id, name, owner_id, invite_code, created_at, color, description) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(serverId, c.name, ownerId, genInvite(), now, c.color, c.description || t.description);
    db.prepare('INSERT INTO server_members (server_id, user_id, joined_at) VALUES (?, ?, ?)').run(serverId, ownerId, now);

    const roleIds = {};
    const insRole = db.prepare('INSERT INTO roles (id, server_id, name, color, permissions, position, hoist, icon, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    t.roles.forEach((r, i) => {
      const id = uuidv4();
      roleIds[r.key] = id;
      insRole.run(id, serverId, c.roles[r.key].name, c.roles[r.key].color, JSON.stringify(r.perms), t.roles.length - i, r.hoist ? 1 : 0, r.icon || null, now);
    });
    const staffRoleIds = t.roles.filter((r) => r.perms.includes('gerenciar_tickets')).map((r) => roleIds[r.key]);

    const insCat = db.prepare('INSERT INTO categories (id, server_id, name, position, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)');
    const insCh = db.prepare('INSERT INTO channels (id, server_id, name, type, position, category_id, topic, user_limit, slowmode, tags, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const forumTags = JSON.stringify([{ id: 'duvida', name: 'Dúvida', color: '#5B8CFF' }, { id: 'ideia', name: 'Ideia', color: '#F0B429' }, { id: 'resolvido', name: 'Resolvido', color: '#34D399' }]);
    let pos = 0;
    t.sections.filter((s) => c.sections.includes(s.key)).forEach((s, si) => {
      const catId = uuidv4();
      insCat.run(catId, serverId, s.name, si, ownerId, now);
      s.channels.forEach((ch) => {
        const id = uuidv4();
        insCh.run(id, serverId, ch.name, ch.type, pos++, catId, ch.topic || '', ch.user_limit || 0, ch.slowmode || 0, ch.type === 'forum' ? forumTags : '[]', now);
        if (ch.message) messages.push({ channelId: id, content: ch.message(c) });
        if (s.tickets && ch.type === 'text' && !panels.some((p) => p.sectionKey === s.key)) panels.push({ sectionKey: s.key, channelId: id, ...s.tickets, staffRoleIds });
      });
    });

    // Tickets: categoria própria + painel com os botões do modelo
    for (const p of panels) {
      const catId = uuidv4();
      insCat.run(catId, serverId, 'Tickets', 99, ownerId, now);
      const panelId = uuidv4();
      db.prepare(`INSERT INTO ticket_panels (id, server_id, channel_id, title, description, color, staff_role_ids, category_id,
        max_open_per_user, welcome_message, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(panelId, serverId, p.channelId, p.title, 'Clique num botão pra abrir um atendimento privado com a staff.', c.color, JSON.stringify(p.staffRoleIds), catId, 1, 'Recebemos seu ticket! Conte os detalhes que alguém da staff já vem.', ownerId, now);
      p.options.forEach((label, i) => {
        db.prepare('INSERT INTO ticket_options (id, panel_id, label, description, color, icon, questions, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .run(uuidv4(), panelId, label, '', c.color, 'ticket', '[]', i);
      });
      p.panelId = panelId;
    }
  })();

  // Mensagens prontas (boas-vindas, regras) em nome do dono — ele pode editar depois — e os painéis de ticket
  const ins = db.prepare('INSERT INTO messages (id, channel_id, author_id, content, created_at, attachments) VALUES (?, ?, ?, ?, ?, ?)');
  messages.forEach((m, i) => ins.run(uuidv4(), m.channelId, ownerId, m.content, now + i, '[]'));
  for (const p of panels) {
    const ch = db.prepare('SELECT * FROM channels WHERE id = ?').get(p.channelId);
    const msg = T.postSpecialMessage(null, ch, ownerId, 'ticket_panel', { panelId: p.panelId });
    db.prepare('UPDATE ticket_panels SET message_id = ? WHERE id = ?').run(msg.id, p.panelId);
  }
  return serverId;
}

module.exports = { TEMPLATES, byId, publicTemplate, readConfig, build };
