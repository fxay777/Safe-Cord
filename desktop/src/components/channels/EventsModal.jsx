import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarIcon, CloseIcon, SpeakerIcon, LinkIcon, PlusIcon, StarIcon, UsersIcon, ArrowLeftIcon } from '../Icons';
import { displayName } from './util';

const fmtWhen = (ts) => new Date(ts).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
function untilText(ts) {
  const m = Math.round((ts - Date.now()) / 60000);
  if (m <= 0) return 'agora';
  if (m < 60) return `em ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `em ${h} h`;
  const d = Math.round(h / 24);
  return `em ${d} ${d === 1 ? 'dia' : 'dias'}`;
}
const toLocalInput = (ts) => { const d = new Date(ts - new Date().getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };

export default function EventsModal({ api, server, events, canManage, voiceChannels, onClose, onChanged, onJoinVoice, onNotice }) {
  const [form, setForm] = useState(null); // null | {id?, ...}
  const act = async (fn) => { try { const { data } = await fn(); if (data?.event) onChanged(data.event); } catch (err) { onNotice?.(err?.response?.data?.error || 'Não deu certo'); } };
  const base = `/servers/${server.id}/events`;

  return createPortal(
    <div style={st.overlay} onMouseDown={onClose}>
      <div style={st.modal} onMouseDown={(e) => e.stopPropagation()} data-events-modal>
        <div style={st.head}>
          {form && <button type="button" style={st.iconBtn} onClick={() => setForm(null)} title="Voltar"><ArrowLeftIcon size={16} /></button>}
          <CalendarIcon size={19} style={{ color: 'var(--accent)' }} />
          <div style={{ flex: 1, fontSize: 16, fontWeight: 800 }}>{form ? (form.id ? 'Editar evento' : 'Novo evento') : `Eventos · ${server.name}`}</div>
          {!form && canManage && <button type="button" style={st.primarySm} onClick={() => setForm({ title: '', description: '', start: toLocalInput(Date.now() + 3600e3), end: '', location_type: 'voice', channel_id: voiceChannels[0]?.id || '', location: '' })} data-new-event><PlusIcon size={14} /> Criar evento</button>}
          <button type="button" style={st.iconBtn} onClick={onClose} title="Fechar"><CloseIcon size={16} /></button>
        </div>

        {form ? (
          <EventForm form={form} setForm={setForm} voiceChannels={voiceChannels}
            onSubmit={async (body) => {
              try {
                const { data } = form.id ? await api.put(`${base}/${form.id}`, body) : await api.post(base, body);
                onChanged(data.event); setForm(null);
              } catch (err) { return err?.response?.data?.error || 'Não deu pra salvar'; }
              return null;
            }} />
        ) : (
          <div style={st.list}>
            {events.length === 0 ? (
              <div style={st.empty}>
                <div style={st.emptyIcon}><CalendarIcon size={30} /></div>
                <div style={{ fontSize: 16, fontWeight: 780, marginTop: 12 }}>Nenhum evento marcado</div>
                <div style={{ fontSize: 13, color: 'var(--text-low)', marginTop: 5, maxWidth: 320, lineHeight: 1.5 }}>
                  {canManage ? 'Marque uma call, um campeonato ou uma live — quem tiver interesse recebe aviso na hora que começar.' : 'Quando a staff marcar alguma coisa, aparece aqui.'}
                </div>
              </div>
            ) : events.map((e) => {
              const live = e.status === 'active';
              const ended = e.status === 'ended';
              return (
                <div key={e.id} style={{ ...st.card, ...(live ? st.cardLive : {}) }} data-event={e.id}>
                  <div style={st.when}>
                    {live ? <span style={st.livePill}><span style={st.liveDot} /> Acontecendo agora</span>
                      : ended ? <span style={{ color: 'var(--text-low)' }}>Encerrado</span>
                        : <><CalendarIcon size={14} /> {fmtWhen(e.starts_at)} <span style={{ color: 'var(--accent)' }}>· {untilText(e.starts_at)}</span></>}
                  </div>
                  <div style={st.title}>{e.title}</div>
                  {e.description && <div style={st.desc}>{e.description}</div>}
                  <div style={st.meta}>
                    {e.location_type === 'voice'
                      ? <span style={st.metaItem}><SpeakerIcon size={14} /> {e.channel?.name || 'canal de voz'}</span>
                      : <span style={st.metaItem}><LinkIcon size={14} /> {e.location}</span>}
                    <span style={st.metaItem}><UsersIcon size={14} /> {e.interested_count} {e.interested_count === 1 ? 'interessado' : 'interessados'}</span>
                    <span>por {displayName(e.creator)}</span>
                  </div>
                  <div style={st.actions}>
                    {!ended && (
                      <button type="button" style={e.interested ? st.interestOn : st.ghost} onClick={() => act(() => api.post(`${base}/${e.id}/interest`))} data-interest>
                        <StarIcon size={14} /> {e.interested ? 'Interessado' : 'Tenho interesse'}
                      </button>
                    )}
                    {live && e.location_type === 'voice' && e.channel && <button type="button" style={st.primarySm} onClick={() => onJoinVoice(e.channel.id)}>Entrar na call</button>}
                    {live && e.location_type === 'external' && /^https?:\/\//.test(e.location || '') && <a href={e.location} target="_blank" rel="noreferrer" style={{ ...st.primarySm, textDecoration: 'none' }}>Abrir link</a>}
                    <span style={{ flex: 1 }} />
                    {canManage && e.status === 'scheduled' && <button type="button" style={st.ghost} onClick={() => setForm({ id: e.id, title: e.title, description: e.description, start: toLocalInput(e.starts_at), end: e.ends_at ? toLocalInput(e.ends_at) : '', location_type: e.location_type, channel_id: e.channel_id || '', location: e.location || '' })}>Editar</button>}
                    {canManage && e.status === 'scheduled' && <button type="button" style={st.ghost} onClick={() => act(() => api.post(`${base}/${e.id}/start`))} data-event-start>Começar agora</button>}
                    {canManage && live && <button type="button" style={st.ghost} onClick={() => act(() => api.post(`${base}/${e.id}/end`))}>Encerrar</button>}
                    {canManage && !ended && <button type="button" style={st.dangerGhost} onClick={() => act(() => api.post(`${base}/${e.id}/cancel`))}>Cancelar</button>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

function EventForm({ form, setForm, voiceChannels, onSubmit }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    const startsAt = new Date(form.start).getTime();
    const err = await onSubmit({
      title: form.title, description: form.description, starts_at: startsAt,
      ends_at: form.end ? new Date(form.end).getTime() : null,
      location_type: form.location_type, channel_id: form.channel_id || null, location: form.location,
    });
    setBusy(false);
    if (err) setError(err);
  }
  return (
    <form style={st.form} onSubmit={submit} data-event-form>
      <label style={st.label}>Nome</label>
      <input autoFocus value={form.title} onChange={set('title')} maxLength={100} placeholder="Noite de jogos, campeonato, live…" style={st.input} data-event-title />
      <label style={st.label}>Onde</label>
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" style={form.location_type === 'voice' ? st.segOn : st.seg} onClick={() => setForm((f) => ({ ...f, location_type: 'voice' }))}><SpeakerIcon size={14} /> Canal de voz</button>
        <button type="button" style={form.location_type === 'external' ? st.segOn : st.seg} onClick={() => setForm((f) => ({ ...f, location_type: 'external' }))}><LinkIcon size={14} /> Em outro lugar</button>
      </div>
      {form.location_type === 'voice' ? (
        <select value={form.channel_id} onChange={set('channel_id')} style={st.input}>
          {voiceChannels.length === 0 && <option value="">Crie um canal de voz primeiro</option>}
          {voiceChannels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      ) : <input value={form.location} onChange={set('location')} maxLength={200} placeholder="Link da live, endereço…" style={st.input} />}
      <div style={{ display: 'flex', gap: 10 }}>
        <div style={{ flex: 1 }}><label style={st.label}>Começa</label><input type="datetime-local" value={form.start} onChange={set('start')} style={st.input} data-event-start-at /></div>
        <div style={{ flex: 1 }}><label style={st.label}>Termina <span style={{ fontWeight: 500, color: 'var(--text-low)' }}>(opcional)</span></label><input type="datetime-local" value={form.end} onChange={set('end')} style={st.input} /></div>
      </div>
      <label style={st.label}>Descrição</label>
      <textarea value={form.description} onChange={set('description')} rows={3} maxLength={1000} placeholder="O que vai rolar? Regras, premiação, o que levar…" style={{ ...st.input, resize: 'vertical' }} />
      {error && <div style={{ color: '#F87171', fontSize: 13 }}>{error}</div>}
      <button type="submit" disabled={busy} style={{ ...st.primary, opacity: busy ? 0.6 : 1 }} data-event-save>{busy ? 'Salvando…' : form.id ? 'Salvar' : 'Criar evento'}</button>
    </form>
  );
}

const btn = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px', borderRadius: 10, fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' };
const st = {
  overlay: { position: 'fixed', inset: 0, zIndex: 400, background: 'rgba(3,6,14,0.62)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 },
  modal: { width: 'min(620px, 100%)', maxHeight: '86vh', display: 'flex', flexDirection: 'column', background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: 22, color: 'var(--text-hi)', boxShadow: '0 30px 80px rgba(0,0,0,0.45)', overflow: 'hidden' },
  head: { display: 'flex', alignItems: 'center', gap: 10, padding: '16px 16px 14px 20px', borderBottom: '1px solid var(--border)' },
  iconBtn: { width: 32, height: 32, borderRadius: 10, border: 'none', background: 'transparent', color: 'var(--text-mid)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' },
  list: { overflowY: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 12 },
  card: { padding: 16, borderRadius: 16, border: '1px solid var(--border)', background: 'var(--bg-elevated)' },
  cardLive: { borderColor: '#34D399', background: 'color-mix(in srgb, #34D399 7%, var(--bg-elevated))' },
  when: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 750, color: 'var(--text-mid)' },
  livePill: { display: 'inline-flex', alignItems: 'center', gap: 6, color: '#34D399' },
  liveDot: { width: 8, height: 8, borderRadius: 4, background: '#34D399', animation: 'scPulse 1.4s infinite' },
  title: { fontSize: 17, fontWeight: 800, marginTop: 6 },
  desc: { fontSize: 13.5, color: 'var(--text-mid)', marginTop: 5, lineHeight: 1.5, whiteSpace: 'pre-wrap' },
  meta: { display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: 12.5, color: 'var(--text-low)', marginTop: 10 },
  metaItem: { display: 'inline-flex', alignItems: 'center', gap: 5 },
  actions: { display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 14, alignItems: 'center' },
  ghost: { ...btn, border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-hi)' },
  dangerGhost: { ...btn, border: '1px solid color-mix(in srgb, #E5484D 50%, var(--border))', background: 'transparent', color: '#F87171' },
  interestOn: { ...btn, border: '1px solid #F0B429', background: 'color-mix(in srgb, #F0B429 16%, transparent)', color: 'var(--text-hi)' },
  primarySm: { ...btn, border: 'none', background: 'var(--accent)', color: '#fff' },
  primary: { ...btn, justifyContent: 'center', padding: '12px 14px', border: 'none', background: 'var(--accent)', color: '#fff', fontSize: 14, marginTop: 6 },
  empty: { padding: '36px 20px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center' },
  emptyIcon: { width: 68, height: 68, borderRadius: 34, background: 'color-mix(in srgb, var(--accent) 14%, transparent)', color: 'var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center' },
  form: { padding: 20, display: 'flex', flexDirection: 'column', gap: 7, overflowY: 'auto' },
  label: { fontSize: 12, fontWeight: 750, color: 'var(--text-mid)', marginTop: 6, display: 'block', marginBottom: 5 },
  input: { width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 11, border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-hi)', fontSize: 14, fontFamily: 'inherit', outline: 'none', colorScheme: 'dark' },
  seg: { ...btn, flex: 1, justifyContent: 'center', border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-mid)' },
  segOn: { ...btn, flex: 1, justifyContent: 'center', border: '1px solid var(--accent)', background: 'color-mix(in srgb, var(--accent) 14%, transparent)', color: 'var(--text-hi)' },
};
