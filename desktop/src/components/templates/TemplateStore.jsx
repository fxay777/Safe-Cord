import React, { useEffect, useMemo, useState } from 'react';
import RoleIcon from '../RoleIcon';
import {
  HashIcon, SpeakerIcon, MegaphoneIcon, ForumIcon, TicketIcon, ChevronDownIcon, ArrowLeftIcon, CheckIcon,
  SparklesIcon, GameControllerIcon, DiamondIcon, RocketIcon, ShieldCheckIcon, UsersIcon, ClockIcon,
} from '../Icons';

// Grupos prontos: escolhe um modelo, personaliza (nome, cor, seções, cargos), paga e o grupo nasce montado.
const brl = (c) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const SWATCHES = ['#1E7BFF', '#8B5CF6', '#EC4899', '#EF4444', '#F59E0B', '#10B981', '#06B6D4', '#64748B'];
const TEMPLATE_ICON = { sparkles: SparklesIcon, game: GameControllerIcon, diamond: DiamondIcon, rocket: RocketIcon, verified: ShieldCheckIcon };
const CHANNEL_ICON = { text: HashIcon, voice: SpeakerIcon, announcement: MegaphoneIcon, forum: ForumIcon };
const TYPE_LABEL = { text: 'texto', voice: 'voz', announcement: 'avisos', forum: 'fórum' };

export default function TemplateStore({ api, onOpenServer }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState(null);
  useEffect(() => { api.get('/templates').then((r) => setData(r.data)).catch((e) => setError(e?.response?.data?.error || 'Não foi possível carregar os modelos')); }, [api]);

  if (error) return <div style={s.page}><div style={s.error}>{error}</div></div>;
  if (!data) return <div style={s.page}><div style={s.hint}>Carregando…</div></div>;
  if (picked) return <Configurator api={api} template={picked} store={data} onBack={() => setPicked(null)} onOpenServer={onOpenServer} />;

  return (
    <div style={s.page} data-template-store>
      <header style={s.head}>
        <h1 style={s.h1}>Grupos prontos</h1>
        <p style={s.lead}>Escolha um modelo, deixe com a sua cara e o grupo nasce montado: canais, cargos com permissões, regras, boas-vindas e atendimento por ticket.</p>
      </header>
      {!data.paymentsEnabled && !data.devPayments && (
        <div style={s.warn}>Pagamentos desligados: configure o Mercado Pago no servidor para vender grupos prontos.</div>
      )}
      <div style={s.grid}>
        {data.templates.map((t) => {
          const Icon = TEMPLATE_ICON[t.icon] || SparklesIcon;
          return (
            <button key={t.id} type="button" style={s.card} onClick={() => setPicked(t)} data-template={t.id}>
              <div style={{ ...s.cardTop, background: `linear-gradient(135deg, ${t.color}, color-mix(in srgb, ${t.color} 45%, #0B1020))` }}>
                <span style={s.cardIcon}><Icon size={22} /></span>
                <MiniSidebar template={t} color={t.color} />
              </div>
              <div style={s.cardBody}>
                <div style={s.cardName}>{t.name}</div>
                <div style={s.cardTag}>{t.tagline}</div>
                <div style={s.cardMeta}>{t.counts.channels} canais · {t.counts.roles} cargos{t.sections.some((x) => x.tickets) ? ' · tickets' : ''}</div>
                <div style={s.cardFoot}>
                  <span style={s.price}>{brl(t.price_cents)}</span>
                  <span style={{ ...s.cardCta, color: t.color }}>Personalizar</span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
      <p style={s.foot}>Pagamento único. O grupo é seu: depois de criado dá pra mudar tudo nas configurações, como qualquer outro grupo.</p>
    </div>
  );
}

/** Desenho pequeno do grupo no cartão do modelo. */
function MiniSidebar({ template }) {
  const sec = template.sections.filter((x) => x.default).slice(0, 2);
  return (
    <div style={s.mini} aria-hidden>
      {sec.map((x) => (
        <div key={x.key}>
          <div style={s.miniCat}>{x.name}</div>
          {x.channels.slice(0, 3).map((c) => {
            const I = CHANNEL_ICON[c.type] || HashIcon;
            return <div key={c.name} style={s.miniCh}><I size={10} /> {c.name}</div>;
          })}
        </div>
      ))}
    </div>
  );
}

function Configurator({ api, template: t, store, onBack, onOpenServer }) {
  const [name, setName] = useState('');
  const [color, setColor] = useState(t.color);
  const [sections, setSections] = useState(() => new Set(t.sections.filter((x) => x.default).map((x) => x.key)));
  const [roles, setRoles] = useState(() => Object.fromEntries(t.roles.map((r) => [r.key, { name: r.name, color: r.color }])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(null); // { purchaseId }
  const [checking, setChecking] = useState(false);

  const included = useMemo(() => t.sections.filter((x) => x.required || sections.has(x.key)), [t, sections]);
  const channelCount = included.reduce((n, x) => n + x.channels.length, 0);
  const shownName = name.trim() || 'Seu grupo';

  function toggle(key) {
    setSections((prev) => { const n = new Set(prev); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  }

  async function buy() {
    setError('');
    if (name.trim().length < 2) { setError('Dê um nome pro grupo.'); return; }
    setBusy(true);
    try {
      const { data } = await api.post(`/templates/${t.id}/buy`, { config: { name: name.trim(), color, sections: [...sections], roles } });
      if (data.status === 'paid' && data.serverId) { onOpenServer(data.serverId); return; }
      setPending({ purchaseId: data.purchaseId });
      window.open(data.checkoutUrl, '_blank', 'noopener');
    } catch (e) {
      setError(e?.response?.data?.error || 'Não foi possível iniciar o pagamento');
    } finally { setBusy(false); }
  }

  async function check() {
    setChecking(true); setError('');
    try {
      const { data } = await api.post(`/shop/purchases/${pending.purchaseId}/confirm`);
      if (data.status === 'paid' && data.serverId) onOpenServer(data.serverId);
      else setError('O pagamento ainda não caiu. Conclua no navegador e tente de novo.');
    } catch (e) {
      setError(e?.response?.data?.error || 'Não foi possível checar o pagamento');
    } finally { setChecking(false); }
  }

  return (
    <div style={s.cfgWrap} data-configurator={t.id}>
      <div style={s.cfgForm}>
        <button type="button" style={s.back} onClick={onBack}><ArrowLeftIcon size={13} /> Todos os modelos</button>
        <h1 style={s.h1}>{t.name}</h1>
        <p style={s.lead}>{t.description}</p>

        <Field label="Nome do grupo">
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder={t.id === 'loja' ? 'Ex.: Loja do Zé' : t.id === 'gamer' ? 'Ex.: Clã Fênix' : 'Ex.: Turma do Rock'} style={s.input} data-cfg-name />
        </Field>

        <Field label="Cor do grupo">
          <div style={s.swatches}>
            {SWATCHES.map((c) => (
              <button key={c} type="button" onClick={() => setColor(c)} aria-label={`Cor ${c}`} style={{ ...s.swatch, background: c, ...(color === c ? s.swatchOn : {}) }}>
                {color === c && <CheckIcon size={13} />}
              </button>
            ))}
            <label style={s.swatchCustom} title="Outra cor">
              <input type="color" value={color} onChange={(e) => setColor(e.target.value)} style={s.colorInput} />
              <span style={{ ...s.swatchDot, background: color }} />
            </label>
          </div>
        </Field>

        <Field label="O que vem no grupo">
          <div style={s.sections}>
            {t.sections.map((x) => {
              const on = x.required || sections.has(x.key);
              return (
                <label key={x.key} style={{ ...s.section, ...(on ? s.sectionOn : {}), cursor: x.required ? 'default' : 'pointer' }} data-section={x.key}>
                  <input type="checkbox" checked={on} disabled={x.required} onChange={() => toggle(x.key)} style={{ accentColor: color }} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={s.sectionName}>{x.name}{x.required && <span style={s.sectionReq}> · sempre incluída</span>}</span>
                    <span style={s.sectionCh}>
                      {x.channels.map((c) => c.name).join(', ')}
                      {x.tickets ? ` · atendimento por ticket (${x.tickets.options.join(', ')})` : ''}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </Field>

        <Field label="Cargos">
          <div style={s.roles}>
            {t.roles.map((r) => (
              <div key={r.key} style={s.roleRow}>
                <label style={{ ...s.roleColor, background: roles[r.key].color }} title="Cor do cargo">
                  <input type="color" value={roles[r.key].color} onChange={(e) => setRoles((p) => ({ ...p, [r.key]: { ...p[r.key], color: e.target.value } }))} style={s.colorInput} />
                </label>
                <input
                  value={roles[r.key].name}
                  onChange={(e) => setRoles((p) => ({ ...p, [r.key]: { ...p[r.key], name: e.target.value } }))}
                  maxLength={32}
                  style={{ ...s.input, padding: '8px 10px' }}
                  data-role-name={r.key}
                />
                <span style={s.roleKind}>{r.staff ? 'Staff' : 'Membro'}</span>
              </div>
            ))}
          </div>
          <div style={s.note}>Staff já vem com as permissões certas (moderar, atender tickets…). Você distribui os cargos depois.</div>
        </Field>
      </div>

      <aside style={s.cfgSide}>
        <div style={s.previewLabel}>Prévia</div>
        <div style={s.preview} data-preview>
          <div style={{ ...s.previewBanner, background: `linear-gradient(135deg, ${color}, color-mix(in srgb, ${color} 40%, #0B1020))` }}>
            <span style={s.previewName}>{shownName}</span>
          </div>
          <div style={s.previewList}>
            {included.map((x) => (
              <div key={x.key} style={{ marginBottom: 10 }}>
                <div style={s.pCat}><ChevronDownIcon size={11} /> {x.name}</div>
                {x.channels.map((c) => {
                  const I = CHANNEL_ICON[c.type] || HashIcon;
                  return (
                    <div key={c.name} style={s.pCh} title={TYPE_LABEL[c.type]}>
                      <I size={14} />
                      <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name}</span>
                      {c.user_limit > 0 && <span style={s.pBadge}>{c.user_limit}</span>}
                      {c.slowmode > 0 && <ClockIcon size={11} style={{ opacity: 0.6 }} />}
                    </div>
                  );
                })}
                {x.tickets && <div style={{ ...s.pCh, color }}><TicketIcon size={14} /> painel de tickets</div>}
              </div>
            ))}
          </div>
          <div style={s.pRoles}>
            {t.roles.map((r) => (
              <span key={r.key} style={{ ...s.pRole, color: roles[r.key].color }}>
                {r.icon && <RoleIcon icon={r.icon} color={roles[r.key].color} size={12} />}
                {roles[r.key].name || r.name}
              </span>
            ))}
          </div>
        </div>

        <div style={s.summary}>
          <div style={s.sumRow}><span>{channelCount} canais</span><span>{t.roles.length} cargos</span><span><UsersIcon size={12} /> você é o dono</span></div>
          <div style={s.total}><span>Total</span><strong>{brl(t.price_cents)}</strong></div>
          {error && <div style={s.error}>{error}</div>}
          {pending ? (
            <>
              <div style={s.pending}>Finalize o pagamento no navegador. O grupo aparece sozinho quando o pagamento cair.</div>
              <button type="button" style={{ ...s.buy, background: color }} onClick={check} disabled={checking} data-cfg-check>{checking ? 'Checando…' : 'Já paguei'}</button>
            </>
          ) : (
            <button type="button" style={{ ...s.buy, background: color, opacity: busy ? 0.7 : 1 }} onClick={buy} disabled={busy} data-cfg-buy>
              {busy ? 'Abrindo pagamento…' : store.devPayments ? 'Criar grupo (modo de teste)' : `Comprar por ${brl(t.price_cents)}`}
            </button>
          )}
        </div>
      </aside>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <div style={{ marginTop: 20 }}>
      <div style={s.label}>{label}</div>
      {children}
    </div>
  );
}

const s = {
  page: { height: '100%', overflowY: 'auto', padding: '28px 32px 40px', boxSizing: 'border-box' },
  head: { maxWidth: 640, marginBottom: 22 },
  h1: { fontSize: 24, fontWeight: 800, color: 'var(--text-hi)', margin: 0, letterSpacing: -0.5 },
  lead: { fontSize: 14, color: 'var(--text-mid)', lineHeight: 1.55, margin: '8px 0 0' },
  hint: { color: 'var(--text-low)', fontSize: 13 },
  warn: { fontSize: 13, color: 'var(--text-mid)', background: 'color-mix(in srgb, var(--warn) 12%, transparent)', border: '1px solid color-mix(in srgb, var(--warn) 35%, transparent)', borderRadius: 12, padding: '10px 13px', marginBottom: 18, maxWidth: 640 },
  error: { fontSize: 13, color: 'var(--danger)', background: 'color-mix(in srgb, var(--danger) 10%, transparent)', borderRadius: 10, padding: '9px 12px', margin: '10px 0' },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 14 },
  card: { display: 'flex', flexDirection: 'column', textAlign: 'left', padding: 0, border: '1px solid var(--border)', background: 'var(--bg-elevated)', borderRadius: 18, overflow: 'hidden', cursor: 'pointer', fontFamily: 'inherit', color: 'inherit' },
  cardTop: { position: 'relative', height: 130, display: 'flex', alignItems: 'flex-end', justifyContent: 'flex-end', padding: '0 14px', overflow: 'hidden' },
  cardIcon: { position: 'absolute', left: 14, top: 14, width: 40, height: 40, borderRadius: 12, background: 'rgba(255,255,255,0.18)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' },
  mini: { width: 132, background: 'rgba(8,12,24,0.72)', borderRadius: '10px 10px 0 0', padding: '8px 9px 4px', marginBottom: -2 },
  miniCat: { fontSize: 8.5, fontWeight: 700, color: 'rgba(255,255,255,0.55)', margin: '2px 0 3px' },
  miniCh: { display: 'flex', alignItems: 'center', gap: 4, fontSize: 9.5, color: 'rgba(255,255,255,0.85)', padding: '1.5px 0', whiteSpace: 'nowrap', overflow: 'hidden' },
  cardBody: { padding: '14px 16px 16px', display: 'flex', flexDirection: 'column', flex: 1 },
  cardName: { fontSize: 16, fontWeight: 750, color: 'var(--text-hi)' },
  cardTag: { fontSize: 13, color: 'var(--text-mid)', marginTop: 3, lineHeight: 1.45 },
  cardMeta: { fontSize: 12, color: 'var(--text-low)', marginTop: 8 },
  cardFoot: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: 14 },
  price: { fontSize: 17, fontWeight: 800, color: 'var(--text-hi)' },
  cardCta: { fontSize: 13, fontWeight: 700 },
  foot: { fontSize: 12.5, color: 'var(--text-low)', marginTop: 18, lineHeight: 1.5 },

  cfgWrap: { display: 'flex', height: '100%', minHeight: 0 },
  cfgForm: { flex: 1, minWidth: 0, overflowY: 'auto', padding: '24px 30px 40px' },
  cfgSide: { width: 330, flexShrink: 0, borderLeft: '1px solid var(--border)', padding: '24px 20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 },
  back: { display: 'inline-flex', alignItems: 'center', gap: 6, border: 'none', background: 'none', color: 'var(--text-mid)', fontSize: 13, fontWeight: 600, padding: '0 0 14px', cursor: 'pointer', fontFamily: 'inherit' },
  label: { fontSize: 13, fontWeight: 700, color: 'var(--text-hi)', marginBottom: 8 },
  input: { width: '100%', boxSizing: 'border-box', background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 11, padding: '11px 13px', color: 'var(--text-hi)', fontSize: 14, outline: 'none', fontFamily: 'inherit' },
  swatches: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' },
  swatch: { width: 32, height: 32, borderRadius: 10, border: '2px solid transparent', cursor: 'pointer', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 },
  swatchOn: { borderColor: 'var(--text-hi)' },
  swatchCustom: { position: 'relative', width: 32, height: 32, borderRadius: 10, border: '1px dashed var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' },
  swatchDot: { width: 14, height: 14, borderRadius: 7 },
  colorInput: { position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer', width: '100%', height: '100%' },
  sections: { display: 'flex', flexDirection: 'column', gap: 8 },
  section: { display: 'flex', alignItems: 'flex-start', gap: 10, border: '1px solid var(--border)', borderRadius: 12, padding: '10px 12px', background: 'var(--bg-elevated)', opacity: 0.7 },
  sectionOn: { opacity: 1 },
  sectionName: { display: 'block', fontSize: 13.5, fontWeight: 650, color: 'var(--text-hi)' },
  sectionReq: { fontWeight: 500, color: 'var(--text-low)', fontSize: 12 },
  sectionCh: { display: 'block', fontSize: 12, color: 'var(--text-low)', marginTop: 2, lineHeight: 1.45 },
  roles: { display: 'flex', flexDirection: 'column', gap: 8 },
  roleRow: { display: 'flex', alignItems: 'center', gap: 10 },
  roleColor: { position: 'relative', width: 30, height: 30, borderRadius: 15, flexShrink: 0, cursor: 'pointer' },
  roleKind: { fontSize: 11.5, color: 'var(--text-low)', width: 54, textAlign: 'right', flexShrink: 0 },
  note: { fontSize: 12, color: 'var(--text-low)', marginTop: 8, lineHeight: 1.45 },

  previewLabel: { fontSize: 12, fontWeight: 650, color: 'var(--text-low)' },
  preview: { border: '1px solid var(--border)', borderRadius: 16, overflow: 'hidden', background: 'var(--bg-surface)' },
  previewBanner: { height: 64, display: 'flex', alignItems: 'flex-end', padding: '0 14px 10px' },
  previewName: { fontSize: 15, fontWeight: 750, color: '#fff', textShadow: '0 1px 8px rgba(0,0,0,0.35)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  previewList: { padding: '12px 10px 4px', maxHeight: 340, overflowY: 'auto' },
  pCat: { display: 'flex', alignItems: 'center', gap: 4, fontSize: 11.5, fontWeight: 700, color: 'var(--text-low)', margin: '0 0 4px 2px' },
  pCh: { display: 'flex', alignItems: 'center', gap: 7, fontSize: 13, color: 'var(--text-mid)', padding: '4px 8px', borderRadius: 7 },
  pBadge: { fontSize: 10.5, color: 'var(--text-low)', border: '1px solid var(--border)', borderRadius: 6, padding: '0 5px' },
  pRoles: { display: 'flex', flexWrap: 'wrap', gap: 6, padding: '10px 12px 12px', borderTop: '1px solid var(--border)' },
  pRole: { display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 650, background: 'color-mix(in srgb, currentColor 12%, transparent)', borderRadius: 999, padding: '3px 9px' },
  summary: { border: '1px solid var(--border)', borderRadius: 16, padding: 14, background: 'var(--bg-elevated)' },
  sumRow: { display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12, color: 'var(--text-low)', flexWrap: 'wrap' },
  total: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', fontSize: 14, color: 'var(--text-mid)', margin: '12px 0' },
  buy: { width: '100%', border: 'none', color: '#fff', fontWeight: 750, fontSize: 14.5, padding: '12px 14px', borderRadius: 12, cursor: 'pointer', fontFamily: 'inherit' },
  pending: { fontSize: 12.5, color: 'var(--text-mid)', lineHeight: 1.5, marginBottom: 10 },
};
