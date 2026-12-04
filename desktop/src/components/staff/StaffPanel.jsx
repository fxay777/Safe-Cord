import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { resolveAssetUrl } from '../../api';
import { ui, errorText } from '../market/marketUtils';
import VerificationAdmin from '../market/VerificationAdmin';
import { PayoutsAdmin, PaymentsStatus } from '../market/MarketAdmin';
import { fmtDateTime } from '../../accountStatus';
import {
  ChartIcon, UsersIcon, ShieldCheckIcon, WalletIcon, GearIcon, HistoryIcon, SearchIcon, CloseIcon, ArrowLeftIcon,
  AlertIcon, MuteChatIcon, ClockIcon, BanIcon, CrownIcon, TrashIcon, GavelIcon,
} from '../Icons';

// Painel BattleCord — só aparece pra quem está na equipe (tabela platform_staff).
// Cada seção só aparece pra quem tem a permissão do cargo; o servidor confere de novo em toda rota.
const SECTIONS = [
  { id: 'geral', label: 'Visão geral', Icon: ChartIcon, perm: 'painel' },
  { id: 'contas', label: 'Contas', Icon: UsersIcon, perm: 'contas.ver' },
  { id: 'verificacoes', label: 'Verificações', Icon: ShieldCheckIcon, perm: 'mercado' },
  { id: 'repasses', label: 'Repasses', Icon: WalletIcon, perm: 'mercado' },
  { id: 'pagamentos', label: 'Pagamentos', Icon: GearIcon, perm: 'pagamentos' },
  { id: 'equipe', label: 'Equipe', Icon: CrownIcon, perm: 'painel' },
  { id: 'registro', label: 'Registro', Icon: HistoryIcon, perm: 'registro' },
];

const PUNISH = {
  warn: { label: 'Avisar', verb: 'Aviso', Icon: AlertIcon, color: 'var(--warn)', help: 'A pessoa vê o aviso na próxima vez que abrir o app e precisa confirmar que leu.' },
  mute: { label: 'Silenciar', verb: 'Silenciada', Icon: MuteChatIcon, color: '#A78BFA', help: 'Continua entrando, mas não manda mensagens nem cria tópicos até o prazo acabar.' },
  suspend: { label: 'Suspender', verb: 'Suspensa', Icon: ClockIcon, color: '#FB923C', help: 'Não consegue entrar até a data. Se estiver online, cai na hora.' },
  ban: { label: 'Banir', verb: 'Banida', Icon: BanIcon, color: 'var(--danger)', help: 'Não entra mais. Só Admin ou Dono consegue retirar.' },
};
const DURATIONS = [[1, '1 hora'], [6, '6 horas'], [24, '1 dia'], [72, '3 dias'], [168, '7 dias'], [336, '14 dias'], [720, '30 dias'], [2160, '90 dias'], [8760, '1 ano']];
const ROLE_HELP = {
  dono: 'Tudo, inclusive montar a equipe',
  admin: 'Tudo, menos mexer na equipe',
  moderador: 'Procura contas e pune (suspende até 30 dias, não bane)',
  financeiro: 'Só mercado e pagamentos',
};

const handle = (u) => (u ? `${u.username}#${u.tag}` : '—');
const nameOf = (u) => u?.display_name || u?.username || 'Conta removida';

function Avatar({ user, size = 34 }) {
  const url = resolveAssetUrl(user?.avatar_url);
  const st = { width: size, height: size, borderRadius: size / 2, flexShrink: 0, objectFit: 'cover' };
  if (url) return <img src={url} alt="" style={st} />;
  return (
    <span style={{ ...st, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: user?.avatar_color || 'var(--accent)', color: '#fff', fontWeight: 700, fontSize: size * 0.4 }}>
      {(nameOf(user)[0] || '?').toUpperCase()}
    </span>
  );
}

function StateChips({ block, mute, staff }) {
  return (
    <>
      {staff && <span style={{ ...s.chip, color: 'var(--accent)' }}>{staff}</span>}
      {block && <span style={{ ...s.chip, color: PUNISH[block.type].color }}>{block.type === 'ban' ? 'Banida' : `Suspensa até ${fmtDateTime(block.expires_at)}`}</span>}
      {mute && <span style={{ ...s.chip, color: PUNISH.mute.color }}>Silenciada até {fmtDateTime(mute.expires_at)}</span>}
    </>
  );
}

export default function StaffPanel({ api, staff, userId }) {
  const sections = useMemo(() => SECTIONS.filter((x) => staff?.perms?.includes(x.perm)), [staff]);
  const [section, setSection] = useState('geral');
  const [openUser, setOpenUser] = useState(null); // id da conta aberta em "Contas"
  const go = (id, userId = null) => { setSection(id); setOpenUser(userId); };

  return (
    <div style={s.wrap} data-staff-panel>
      <nav style={s.nav}>
        <div style={s.navHead}>
          <GavelIcon size={18} />
          <div>
            <div style={s.navTitle}>Painel BattleCord</div>
            <div style={s.navRole}>{staff?.label}</div>
          </div>
        </div>
        {sections.map(({ id, label, Icon }) => (
          <button key={id} type="button" data-staff-section={id} onClick={() => go(id)} style={{ ...s.navBtn, ...(section === id ? s.navBtnActive : {}) }}>
            <Icon size={16} /> {label}
          </button>
        ))}
      </nav>
      <main style={s.main}>
        {section === 'geral' && <Overview api={api} onOpenUser={(id) => go('contas', id)} canSeeUsers={staff.perms.includes('contas.ver')} />}
        {section === 'contas' && (openUser
          ? <UserDetail api={api} staff={staff} userId={openUser} onBack={() => setOpenUser(null)} />
          : <UserSearch api={api} onOpen={setOpenUser} />)}
        {section === 'verificacoes' && <Section title="Verificações de vendedores"><VerificationAdmin api={api} /></Section>}
        {section === 'repasses' && <Section title="Repasses para as lojas"><PayoutsAdmin api={api} /></Section>}
        {section === 'pagamentos' && <Section title="Pagamentos (Mercado Pago)"><PaymentsStatus api={api} /></Section>}
        {section === 'equipe' && <Team api={api} meId={userId} />}
        {section === 'registro' && <AuditLog api={api} onOpenUser={staff.perms.includes('contas.ver') ? (id) => go('contas', id) : null} />}
      </main>
    </div>
  );
}

function Section({ title, sub, right, children }) {
  return (
    <div style={{ maxWidth: 1000 }}>
      <div style={s.secHead}>
        <div>
          <h2 style={s.h2}>{title}</h2>
          {sub && <p style={s.sub}>{sub}</p>}
        </div>
        {right}
      </div>
      {children}
    </div>
  );
}

// ─── Visão geral ──────────────────────────────────────────────────────────
function Overview({ api, onOpenUser, canSeeUsers }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { api.get('/staff/overview').then((r) => setD(r.data)).catch((e) => setErr(errorText(e))); }, [api]);
  if (err) return <div style={ui.error}>{err}</div>;
  if (!d) return <div style={s.hint}>Carregando…</div>;
  const tiles = [
    [d.users, 'contas', `+${d.newUsers7d} nos últimos 7 dias`],
    [d.online, 'online agora', null],
    [d.servers, 'servidores', null],
    [d.messages24h, 'mensagens em 24h', null],
    [d.activeSanctions, 'punições ativas', 'silenciadas, suspensas e banidas'],
    [d.pendingVerifications, 'verificações esperando', 'vendedores aguardando análise'],
  ];
  return (
    <Section title="Visão geral">
      <div style={s.tiles}>
        {tiles.map(([v, l, h]) => (
          <div key={l} style={s.tile}>
            <div style={s.tileValue}>{Number(v).toLocaleString('pt-BR')}</div>
            <div style={s.tileLabel}>{l}</div>
            {h && <div style={s.tileHint}>{h}</div>}
          </div>
        ))}
      </div>
      <h3 style={s.h3}>Últimas ações da equipe</h3>
      <AuditList entries={d.recent} onOpenUser={canSeeUsers ? onOpenUser : null} empty="Nada registrado ainda." />
    </Section>
  );
}

// ─── Contas ───────────────────────────────────────────────────────────────
function UserSearch({ api, onOpen }) {
  const [q, setQ] = useState('');
  const [users, setUsers] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    const t = setTimeout(() => {
      api.get('/staff/users', { params: { q: q.trim() || undefined } }).then((r) => { setUsers(r.data.users); setErr(''); }).catch((e) => setErr(errorText(e)));
    }, 250);
    return () => clearTimeout(t);
  }, [api, q]);
  return (
    <Section title="Contas" sub="Procure por nome, nome#tag, e-mail ou ID. Sem busca, aparecem as contas mais novas.">
      <label style={s.search}>
        <SearchIcon size={15} style={{ color: 'var(--text-low)' }} />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar conta…" style={s.searchInput} data-staff-search />
        {q && <button type="button" style={s.iconBtn} onClick={() => setQ('')} aria-label="Limpar"><CloseIcon size={12} /></button>}
      </label>
      {err && <div style={ui.error}>{err}</div>}
      {!users ? <div style={s.hint}>Carregando…</div> : users.length === 0 ? <div style={s.hint}>Nenhuma conta encontrada.</div> : (
        <div style={s.list}>
          {users.map((u) => (
            <button key={u.id} type="button" style={s.userRow} onClick={() => onOpen(u.id)} data-staff-user={u.username}>
              <Avatar user={u} />
              <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                <div style={s.userName}>{nameOf(u)} <span style={s.handle}>{handle(u)}</span></div>
                <div style={s.meta}>{u.email || 'sem e-mail'} · criada em {fmtDateTime(u.created_at)}</div>
              </div>
              <div style={s.chips}><StateChips block={u.block} mute={u.mute} staff={u.staff} /></div>
            </button>
          ))}
        </div>
      )}
    </Section>
  );
}

function UserDetail({ api, staff, userId, onBack }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [punish, setPunish] = useState(null); // tipo sendo aplicado
  const [revoking, setRevoking] = useState(null);
  const load = useCallback(() => { api.get(`/staff/users/${userId}`).then((r) => { setD(r.data); setErr(''); }).catch((e) => setErr(errorText(e))); }, [api, userId]);
  useEffect(() => { load(); }, [load]);

  if (err && !d) return <div><button type="button" style={s.back} onClick={onBack}><ArrowLeftIcon /> Voltar</button><div style={ui.error}>{err}</div></div>;
  if (!d) return <div style={s.hint}>Carregando…</div>;
  const u = d.user;
  const types = Object.keys(PUNISH).filter((t) => (t === 'ban' ? staff.perms.includes('contas.banir') : true));

  return (
    <div style={{ maxWidth: 900 }}>
      <button type="button" style={s.back} onClick={onBack}><ArrowLeftIcon /> Todas as contas</button>
      <div style={s.profile}>
        <Avatar user={u} size={64} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ ...s.userName, fontSize: 20 }}>{nameOf(u)}</div>
          <div style={s.meta}>{handle(u)} · {u.email || 'sem e-mail'}{u.email && !u.email_verified ? ' (não confirmado)' : ''}</div>
          <div style={s.meta}>Conta criada em {fmtDateTime(u.created_at)} · ID {u.id}</div>
          <div style={{ ...s.chips, marginTop: 8, justifyContent: 'flex-start' }}><StateChips block={d.block} mute={d.mute} staff={d.staff?.label} /></div>
        </div>
      </div>

      <div style={{ ...s.tiles, gridTemplateColumns: 'repeat(4, 1fr)', marginBottom: 18 }}>
        {[[d.stats.servers, 'servidores'], [d.stats.ownedServers, 'é dono de'], [d.stats.messages, 'mensagens'], [d.stats.friends, 'amigos']].map(([v, l]) => (
          <div key={l} style={s.tile}><div style={{ ...s.tileValue, fontSize: 20 }}>{v}</div><div style={s.tileLabel}>{l}</div></div>
        ))}
      </div>

      {d.canPunish ? (
        <div style={s.actions}>
          {types.map((t) => {
            const P = PUNISH[t];
            return (
              <button key={t} type="button" data-punish={t} onClick={() => setPunish(t)} style={{ ...s.punishBtn, color: P.color, borderColor: `color-mix(in srgb, ${P.color} 40%, transparent)` }}>
                <P.Icon size={16} /> {P.label}
              </button>
            );
          })}
        </div>
      ) : (
        <div style={s.note}>{d.staff ? `Essa conta é ${d.staff.label} da equipe — só alguém de cargo acima pode punir.` : 'Você não pode punir esta conta.'}</div>
      )}

      <h3 style={s.h3}>Histórico de punições</h3>
      {d.sanctions.length === 0 ? <div style={s.hint}>Nenhuma punição nesta conta.</div> : (
        <div style={s.list}>
          {d.sanctions.map((x) => {
            const P = PUNISH[x.type];
            const expired = x.expires_at && x.expires_at <= Date.now();
            const status = x.revoked_at ? 'Retirada' : x.type === 'warn' ? (x.acknowledged_at ? 'Lida' : 'Ainda não lida') : expired ? 'Terminou' : 'Ativa';
            return (
              <div key={x.id} style={{ ...s.sanction, opacity: x.active || (x.type === 'warn' && !x.revoked_at) ? 1 : 0.62 }} data-sanction-row={x.type}>
                <span style={{ ...s.sanctionIcon, color: P.color }}><P.Icon size={16} /></span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={s.sanctionTitle}>
                    {x.label} <span style={{ ...s.status, color: status === 'Ativa' ? P.color : 'var(--text-low)' }}>{status}</span>
                  </div>
                  <div style={s.reason}>{x.reason}</div>
                  {x.note && <div style={s.internal}>Nota interna: {x.note}</div>}
                  <div style={s.meta}>
                    {fmtDateTime(x.created_at)} por {x.by ? handle(x.by) : 'terminal'}
                    {x.expires_at ? ` · até ${fmtDateTime(x.expires_at)}` : x.type === 'ban' ? ' · permanente' : ''}
                  </div>
                  {x.revoked_at && <div style={s.meta}>Retirada em {fmtDateTime(x.revoked_at)} por {handle(x.revoked_by)}{x.revoke_reason ? ` — ${x.revoke_reason}` : ''}</div>}
                </div>
                {!x.revoked_at && (x.active || (x.type === 'warn')) && (x.type !== 'ban' || staff.perms.includes('contas.banir')) && (
                  <button type="button" style={ui.btnGhost} onClick={() => setRevoking(x)} data-revoke={x.type}>Retirar</button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {punish && <PunishModal api={api} staff={staff} user={u} type={punish} onClose={() => setPunish(null)} onDone={() => { setPunish(null); load(); }} />}
      {revoking && <RevokeModal api={api} sanction={revoking} onClose={() => setRevoking(null)} onDone={() => { setRevoking(null); load(); }} />}
    </div>
  );
}

function PunishModal({ api, staff, user, type, onClose, onDone }) {
  const P = PUNISH[type];
  const timed = type === 'mute' || type === 'suspend';
  const maxH = type === 'suspend' && !staff.perms.includes('contas.banir') ? 720 : Infinity;
  const [hours, setHours] = useState(type === 'mute' ? 24 : 72);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function submit(e) {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      await api.post(`/staff/users/${user.id}/sanctions`, { type, reason, note: note || undefined, hours: timed ? hours : undefined });
      onDone();
    } catch (ex) { setErr(errorText(ex)); setBusy(false); }
  }
  return (
    <div style={ui.overlay} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form style={{ ...ui.modal, maxWidth: 480, padding: 24, gap: 14 }} onSubmit={submit} data-punish-modal={type}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ ...s.sanctionIcon, color: P.color, width: 40, height: 40 }}><P.Icon size={19} /></span>
          <div style={{ flex: 1 }}>
            <div style={s.h2}>{P.label} {nameOf(user)}</div>
            <div style={s.meta}>{handle(user)}</div>
          </div>
          <button type="button" style={ui.closeBtn} onClick={onClose} aria-label="Fechar"><CloseIcon size={14} /></button>
        </div>
        <p style={{ ...s.sub, margin: 0 }}>{P.help}</p>
        {timed && (
          <div>
            <span style={ui.label}>Por quanto tempo</span>
            <div style={s.durations}>
              {DURATIONS.filter(([h]) => h <= maxH).map(([h, l]) => (
                <button key={h} type="button" onClick={() => setHours(h)} style={{ ...s.dur, ...(hours === h ? s.durActive : {}) }}>{l}</button>
              ))}
            </div>
            {maxH < Infinity && <div style={{ ...s.meta, marginTop: 6 }}>Moderador suspende no máximo 30 dias.</div>}
          </div>
        )}
        <label>
          <span style={ui.label}>Motivo (a pessoa vai ler)</span>
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500} placeholder="Ex.: divulgação de golpe no mercado" style={{ ...ui.input, resize: 'vertical' }} data-punish-reason />
        </label>
        <label>
          <span style={ui.label}>Nota interna (só a equipe vê, opcional)</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder="Links, prints, número do ticket…" style={ui.input} />
        </label>
        {err && <div style={ui.error}>{err}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" style={ui.btnGhost} onClick={onClose}>Cancelar</button>
          <button type="submit" disabled={busy || reason.trim().length < 5} style={{ ...ui.btnPrimary, background: P.color, color: '#fff', opacity: busy || reason.trim().length < 5 ? 0.55 : 1 }} data-punish-confirm>
            {busy ? 'Aplicando…' : P.label}
          </button>
        </div>
      </form>
    </div>
  );
}

function RevokeModal({ api, sanction, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function submit(e) {
    e.preventDefault();
    setBusy(true); setErr('');
    try { await api.post(`/staff/sanctions/${sanction.id}/revoke`, { reason }); onDone(); } catch (ex) { setErr(errorText(ex)); setBusy(false); }
  }
  return (
    <div style={ui.overlay} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form style={{ ...ui.modal, maxWidth: 420, padding: 24, gap: 14 }} onSubmit={submit}>
        <div style={s.h2}>Retirar {sanction.label.toLowerCase()}?</div>
        <p style={{ ...s.sub, margin: 0 }}>A punição deixa de valer na hora e fica no histórico como retirada.</p>
        <label>
          <span style={ui.label}>Por quê? (opcional)</span>
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: era engano, recurso aceito" style={ui.input} data-revoke-reason />
        </label>
        {err && <div style={ui.error}>{err}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" style={ui.btnGhost} onClick={onClose}>Cancelar</button>
          <button type="submit" disabled={busy} style={ui.btnPrimary} data-revoke-confirm>{busy ? 'Retirando…' : 'Retirar punição'}</button>
        </div>
      </form>
    </div>
  );
}

// ─── Equipe ───────────────────────────────────────────────────────────────
function Team({ api, meId }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [adding, setAdding] = useState(false);
  const load = useCallback(() => { api.get('/staff/team').then((r) => { setD(r.data); setErr(''); }).catch((e) => setErr(errorText(e))); }, [api]);
  useEffect(() => { load(); }, [load]);

  async function setRole(userId, role) {
    try { await api.put(`/staff/team/${userId}`, { role }); load(); } catch (e) { setErr(errorText(e)); }
  }
  async function remove(m) {
    if (!window.confirm(`Tirar ${nameOf(m.user)} da equipe?`)) return;
    try { await api.delete(`/staff/team/${m.user.id}`); load(); } catch (e) { setErr(errorText(e)); }
  }

  return (
    <Section
      title="Equipe"
      sub={d?.canManage ? 'Quem entra aqui ganha acesso a este painel. Só o Dono mexe na equipe.' : 'Quem tem acesso a este painel. Só o Dono mexe na equipe.'}
      right={d?.canManage && <button type="button" style={ui.btnPrimary} onClick={() => setAdding(true)} data-team-add>Adicionar pessoa</button>}
    >
      {err && <div style={{ ...ui.error, marginBottom: 12 }}>{err}</div>}
      {!d ? <div style={s.hint}>Carregando…</div> : (
        <div style={s.list}>
          {d.team.map((m) => (
            <div key={m.user.id} style={s.userRow} data-team-member={m.user.username}>
              <Avatar user={m.user} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={s.userName}>{nameOf(m.user)} <span style={s.handle}>{handle(m.user)}</span>{m.user.id === meId ? <span style={s.handle}> (você)</span> : null}</div>
                <div style={s.meta}>{ROLE_HELP[m.role]} · desde {fmtDateTime(m.since)}</div>
              </div>
              {d.canManage ? (
                <>
                  <select value={m.role} onChange={(e) => setRole(m.user.id, e.target.value)} style={s.select} aria-label="Cargo">
                    {Object.keys(ROLE_HELP).map((r) => <option key={r} value={r}>{r[0].toUpperCase() + r.slice(1)}</option>)}
                  </select>
                  <button type="button" style={s.iconBtn} onClick={() => remove(m)} aria-label="Tirar da equipe"><TrashIcon size={15} /></button>
                </>
              ) : <span style={{ ...s.chip, color: 'var(--accent)' }}>{m.label}</span>}
            </div>
          ))}
        </div>
      )}
      <div style={{ ...s.note, marginTop: 16 }}>
        Também dá pra mexer pelo terminal do servidor: <code style={s.code}>npm run equipe -- adicionar email@exemplo.com moderador</code>
      </div>
      {adding && <AddMember api={api} onClose={() => setAdding(false)} onDone={() => { setAdding(false); load(); }} />}
    </Section>
  );
}

function AddMember({ api, onClose, onDone }) {
  const [q, setQ] = useState('');
  const [users, setUsers] = useState([]);
  const [pick, setPick] = useState(null);
  const [role, setRole] = useState('moderador');
  const [err, setErr] = useState('');
  useEffect(() => {
    if (q.trim().length < 2) { setUsers([]); return undefined; }
    const t = setTimeout(() => api.get('/staff/users', { params: { q: q.trim() } }).then((r) => setUsers(r.data.users)).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [api, q]);
  async function save() {
    try { await api.put(`/staff/team/${pick.id}`, { role }); onDone(); } catch (e) { setErr(errorText(e)); }
  }
  return (
    <div style={ui.overlay} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div style={{ ...ui.modal, maxWidth: 480, padding: 24, gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <div style={{ ...s.h2, flex: 1 }}>Adicionar à equipe</div>
          <button type="button" style={ui.closeBtn} onClick={onClose} aria-label="Fechar"><CloseIcon size={14} /></button>
        </div>
        {pick ? (
          <div style={s.userRow}>
            <Avatar user={pick} />
            <div style={{ flex: 1 }}><div style={s.userName}>{nameOf(pick)}</div><div style={s.meta}>{handle(pick)}</div></div>
            <button type="button" style={ui.btnGhost} onClick={() => setPick(null)}>Trocar</button>
          </div>
        ) : (
          <>
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome, nome#tag ou e-mail" style={ui.input} data-team-search />
            <div style={{ ...s.list, maxHeight: 240, overflowY: 'auto' }}>
              {users.map((u) => (
                <button key={u.id} type="button" style={s.userRow} onClick={() => setPick(u)} data-team-pick={u.username}>
                  <Avatar user={u} size={28} />
                  <div style={{ flex: 1, textAlign: 'left' }}><div style={s.userName}>{nameOf(u)} <span style={s.handle}>{handle(u)}</span></div></div>
                  {u.staff && <span style={{ ...s.chip, color: 'var(--accent)' }}>{u.staff}</span>}
                </button>
              ))}
            </div>
          </>
        )}
        <div>
          <span style={ui.label}>Cargo</span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {Object.entries(ROLE_HELP).map(([r, h]) => (
              <label key={r} style={{ ...s.roleOpt, ...(role === r ? s.roleOptActive : {}) }}>
                <input type="radio" name="role" checked={role === r} onChange={() => setRole(r)} />
                <span><strong style={{ color: 'var(--text-hi)' }}>{r[0].toUpperCase() + r.slice(1)}</strong> — {h}</span>
              </label>
            ))}
          </div>
        </div>
        {err && <div style={ui.error}>{err}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" style={ui.btnGhost} onClick={onClose}>Cancelar</button>
          <button type="button" disabled={!pick} style={{ ...ui.btnPrimary, opacity: pick ? 1 : 0.5 }} onClick={save} data-team-save>Adicionar</button>
        </div>
      </div>
    </div>
  );
}

// ─── Registro ─────────────────────────────────────────────────────────────
const ACTION_TEXT = {
  'punicao.warn': 'deu um aviso para',
  'punicao.mute': 'silenciou',
  'punicao.suspend': 'suspendeu',
  'punicao.ban': 'baniu',
  'punicao.retirar': 'retirou uma punição de',
  'equipe.adicionar': 'colocou na equipe',
  'equipe.mudar_cargo': 'mudou o cargo de',
  'equipe.remover': 'tirou da equipe',
  'conta.ver': 'abriu os dados de',
};
const HOURS_TEXT = Object.fromEntries(DURATIONS);

function AuditList({ entries, onOpenUser, empty }) {
  if (!entries.length) return <div style={s.hint}>{empty}</div>;
  return (
    <div style={s.list}>
      {entries.map((e) => {
        const d = e.details || {};
        const extra = [d.cargo && `como ${d.cargo}`, d.horas && `por ${HOURS_TEXT[d.horas] || `${d.horas}h`}`, d.tipo && `(${d.tipo})`, d.motivo && `— ${d.motivo}`, d.origem === 'terminal' && 'pelo terminal'].filter(Boolean).join(' ');
        return (
          <div key={e.id} style={s.auditRow} data-audit={e.action}>
            <Avatar user={e.actor} size={26} />
            <div style={{ flex: 1, minWidth: 0, fontSize: 13.5, color: 'var(--text-mid)', lineHeight: 1.5 }}>
              <strong style={{ color: 'var(--text-hi)' }}>{e.actor ? nameOf(e.actor) : 'Terminal'}</strong> {ACTION_TEXT[e.action] || e.action}{' '}
              {e.target && (onOpenUser
                ? <button type="button" style={s.linkBtn} onClick={() => onOpenUser(e.target.id)}>{nameOf(e.target)}</button>
                : <strong style={{ color: 'var(--text-hi)' }}>{nameOf(e.target)}</strong>)}
              {extra && <span> {extra}</span>}
            </div>
            <span style={s.time}>{fmtDateTime(e.created_at)}</span>
          </div>
        );
      })}
    </div>
  );
}

function AuditLog({ api, onOpenUser }) {
  const [entries, setEntries] = useState(null);
  const [more, setMore] = useState(true);
  const [err, setErr] = useState('');
  const load = useCallback((before) => {
    api.get('/staff/audit', { params: { before } }).then((r) => {
      setEntries((prev) => (before ? [...(prev || []), ...r.data.entries] : r.data.entries));
      setMore(r.data.entries.length === 50);
    }).catch((e) => setErr(errorText(e)));
  }, [api]);
  useEffect(() => { load(); }, [load]);
  return (
    <Section title="Registro" sub="Tudo o que a equipe fez: punições, mudanças na equipe e quem abriu os dados de quem.">
      {err && <div style={ui.error}>{err}</div>}
      {!entries ? <div style={s.hint}>Carregando…</div> : <AuditList entries={entries} onOpenUser={onOpenUser} empty="Nada registrado ainda." />}
      {entries && more && entries.length > 0 && (
        <button type="button" style={{ ...ui.btnGhost, marginTop: 12 }} onClick={() => load(entries[entries.length - 1].created_at)}>Carregar mais</button>
      )}
    </Section>
  );
}

const s = {
  wrap: { display: 'flex', height: '100%', minHeight: 0 },
  nav: { width: 210, flexShrink: 0, borderRight: '1px solid var(--border)', padding: '18px 12px', display: 'flex', flexDirection: 'column', gap: 2, overflowY: 'auto' },
  navHead: { display: 'flex', alignItems: 'center', gap: 10, padding: '4px 8px 16px', color: 'var(--accent)' },
  navTitle: { fontSize: 14.5, fontWeight: 750, color: 'var(--text-hi)', letterSpacing: -0.2 },
  navRole: { fontSize: 12, color: 'var(--text-low)' },
  navBtn: { display: 'flex', alignItems: 'center', gap: 10, border: 'none', background: 'transparent', color: 'var(--text-mid)', fontSize: 13.5, fontWeight: 600, padding: '9px 10px', borderRadius: 10, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' },
  navBtnActive: { background: 'var(--bg-elevated)', color: 'var(--text-hi)' },
  main: { flex: 1, minWidth: 0, overflowY: 'auto', padding: '24px 28px 40px' },
  secHead: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, marginBottom: 16 },
  h2: { fontSize: 19, fontWeight: 750, color: 'var(--text-hi)', margin: 0, letterSpacing: -0.3 },
  h3: { fontSize: 14, fontWeight: 700, color: 'var(--text-hi)', margin: '24px 0 10px' },
  sub: { fontSize: 13, color: 'var(--text-low)', margin: '4px 0 0', lineHeight: 1.5 },
  hint: { color: 'var(--text-low)', fontSize: 13, padding: '18px 0' },
  note: { fontSize: 12.5, color: 'var(--text-low)', lineHeight: 1.55 },
  code: { fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 12, background: 'var(--bg-elevated)', padding: '2px 6px', borderRadius: 6, color: 'var(--text-mid)' },
  tiles: { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 },
  tile: { ...ui.card, padding: '14px 16px' },
  tileValue: { fontSize: 24, fontWeight: 800, color: 'var(--text-hi)', letterSpacing: -0.5 },
  tileLabel: { fontSize: 12.5, color: 'var(--text-mid)', marginTop: 2 },
  tileHint: { fontSize: 11.5, color: 'var(--text-low)', marginTop: 4 },
  search: { display: 'flex', alignItems: 'center', gap: 8, background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 12, padding: '0 12px', marginBottom: 14 },
  searchInput: { flex: 1, border: 'none', outline: 'none', background: 'transparent', color: 'var(--text-hi)', fontSize: 14, padding: '11px 0', fontFamily: 'inherit' },
  iconBtn: { border: 'none', background: 'transparent', color: 'var(--text-low)', cursor: 'pointer', padding: 6, borderRadius: 8, display: 'flex' },
  list: { display: 'flex', flexDirection: 'column', gap: 6 },
  userRow: { ...ui.card, display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', borderRadius: 14, cursor: 'pointer', fontFamily: 'inherit', color: 'inherit', width: '100%', boxSizing: 'border-box' },
  userName: { fontSize: 14, fontWeight: 700, color: 'var(--text-hi)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  handle: { fontWeight: 500, color: 'var(--text-low)', fontSize: 12.5 },
  meta: { fontSize: 12, color: 'var(--text-low)', marginTop: 2, lineHeight: 1.45 },
  chips: { display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' },
  chip: { fontSize: 11.5, fontWeight: 650, background: 'color-mix(in srgb, currentColor 13%, transparent)', borderRadius: 999, padding: '3px 9px', whiteSpace: 'nowrap' },
  back: { display: 'inline-flex', alignItems: 'center', gap: 6, border: 'none', background: 'none', color: 'var(--text-mid)', fontSize: 13, fontWeight: 600, cursor: 'pointer', padding: '0 0 14px', fontFamily: 'inherit' },
  profile: { display: 'flex', gap: 16, alignItems: 'flex-start', marginBottom: 18 },
  actions: { display: 'flex', gap: 8, flexWrap: 'wrap' },
  punishBtn: { display: 'inline-flex', alignItems: 'center', gap: 8, border: '1px solid', background: 'var(--bg-elevated)', fontSize: 13.5, fontWeight: 650, padding: '9px 16px', borderRadius: 12, cursor: 'pointer', fontFamily: 'inherit' },
  sanction: { ...ui.card, display: 'flex', gap: 12, alignItems: 'flex-start', padding: '12px 14px', borderRadius: 14 },
  sanctionIcon: { width: 32, height: 32, borderRadius: 10, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'color-mix(in srgb, currentColor 14%, transparent)', flexShrink: 0 },
  sanctionTitle: { fontSize: 14, fontWeight: 700, color: 'var(--text-hi)', display: 'flex', alignItems: 'center', gap: 8 },
  status: { fontSize: 11.5, fontWeight: 650 },
  reason: { fontSize: 13.5, color: 'var(--text-mid)', marginTop: 3, lineHeight: 1.5, whiteSpace: 'pre-wrap', wordBreak: 'break-word' },
  internal: { fontSize: 12.5, color: 'var(--text-low)', marginTop: 4, fontStyle: 'italic' },
  durations: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  dur: { border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-mid)', fontSize: 12.5, fontWeight: 600, padding: '7px 11px', borderRadius: 10, cursor: 'pointer', fontFamily: 'inherit' },
  durActive: { background: 'var(--accent)', borderColor: 'var(--accent)', color: 'var(--accent-contrast, #fff)' },
  select: { background: 'var(--bg-elevated)', border: '1px solid var(--border)', color: 'var(--text-hi)', borderRadius: 10, padding: '7px 10px', fontSize: 13, fontFamily: 'inherit' },
  roleOpt: { display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, color: 'var(--text-mid)', border: '1px solid var(--border)', borderRadius: 12, padding: '9px 12px', cursor: 'pointer' },
  roleOptActive: { borderColor: 'var(--accent)', background: 'color-mix(in srgb, var(--accent) 8%, transparent)' },
  auditRow: { display: 'flex', alignItems: 'flex-start', gap: 10, padding: '9px 4px', borderBottom: '1px solid var(--border)' },
  time: { fontSize: 11.5, color: 'var(--text-low)', whiteSpace: 'nowrap', marginTop: 2 },
  linkBtn: { border: 'none', background: 'none', padding: 0, color: 'var(--accent)', fontWeight: 650, fontSize: 'inherit', cursor: 'pointer', fontFamily: 'inherit' },
};
