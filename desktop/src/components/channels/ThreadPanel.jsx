import React, { useEffect, useMemo, useState } from 'react';
import ChatView from '../ChatView';
import { resolveAssetUrl } from '../../api';
import { ThreadIcon, CloseIcon, ArchiveIcon, LockIcon, PinIcon, TrashIcon, ArrowLeftIcon, EditIcon, CheckIcon } from '../Icons';
import { timeAgo, displayName } from './util';

/**
 * Painel lateral dos tópicos e posts de fórum. Três modos:
 *  - list:   tópicos do canal (ativos/arquivados)
 *  - draft:  criando tópico a partir de uma mensagem (ou do zero)
 *  - thread: conversa dentro do tópico (reusa o ChatView)
 */
export default function ThreadPanel({ api, socket, me, panel, parent, can, authorDecor, onClose, onOpen, onBack, onUploadAttachment, onOpenProfile, onNotice }) {
  return (
    <aside style={st.panel} data-thread-panel={panel.mode}>
      {panel.mode === 'list' && <ThreadList api={api} socket={socket} parent={parent} onClose={onClose} onOpen={onOpen} onNew={() => onOpen({ draft: true })} />}
      {panel.mode === 'draft' && <ThreadDraft api={api} parent={parent} message={panel.message} onClose={onClose} onCreated={onOpen} onNotice={onNotice} onBack={onBack} />}
      {panel.mode === 'thread' && (
        <ThreadConversation key={panel.thread.id} api={api} socket={socket} me={me} thread={panel.thread} parent={parent} can={can} authorDecor={authorDecor}
          onClose={onClose} onBack={onBack} onUploadAttachment={onUploadAttachment} onOpenProfile={onOpenProfile} onNotice={onNotice} />
      )}
    </aside>
  );
}

function Header({ title, subtitle, onClose, onBack, children }) {
  return (
    <div style={st.head}>
      {onBack && <button type="button" className="sc-icon-btn" style={st.iconBtn} onClick={onBack} title="Voltar"><ArrowLeftIcon size={16} /></button>}
      <ThreadIcon size={18} style={{ color: 'var(--accent)', flexShrink: 0 }} />
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={st.title} title={typeof title === 'string' ? title : undefined}>{title}</div>
        {subtitle && <div style={st.subtitle}>{subtitle}</div>}
      </div>
      {children}
      <button type="button" className="sc-icon-btn" style={st.iconBtn} onClick={onClose} title="Fechar"><CloseIcon size={16} /></button>
    </div>
  );
}

function ThreadList({ api, socket, parent, onClose, onOpen, onNew }) {
  const [archived, setArchived] = useState(false);
  const [data, setData] = useState(null);
  const load = () => api.get(`/channels/${parent.id}/threads${archived ? '?archived=1' : ''}`).then(({ data: d }) => setData(d)).catch(() => setData({ threads: [], counts: {} }));
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [parent.id, archived]);
  useEffect(() => {
    if (!socket) return undefined;
    const on = ({ parentId }) => { if (parentId === parent.id) load(); };
    ['thread:created', 'thread:updated', 'thread:deleted'].forEach((e) => socket.on(e, on));
    return () => ['thread:created', 'thread:updated', 'thread:deleted'].forEach((e) => socket.off(e, on));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, parent.id, archived]);

  return (
    <>
      <Header title="Tópicos" subtitle={`#${parent.name}`} onClose={onClose} />
      <div style={st.tabs}>
        <button type="button" style={{ ...st.tab, ...(!archived ? st.tabOn : {}) }} onClick={() => setArchived(false)}>Ativos {data?.counts?.active ? `· ${data.counts.active}` : ''}</button>
        <button type="button" style={{ ...st.tab, ...(archived ? st.tabOn : {}) }} onClick={() => setArchived(true)}>Arquivados {data?.counts?.archived ? `· ${data.counts.archived}` : ''}</button>
        <span style={{ flex: 1 }} />
        <button type="button" style={st.primarySm} onClick={onNew} data-new-thread>Novo tópico</button>
      </div>
      <div style={st.scroll}>
        {!data ? <div style={st.empty}>Carregando…</div> : data.threads.length === 0 ? (
          <div style={st.emptyBox}>
            <ThreadIcon size={30} style={{ color: 'var(--accent)' }} />
            <div style={{ fontWeight: 750, marginTop: 10 }}>{archived ? 'Nenhum tópico arquivado' : 'Nenhum tópico ainda'}</div>
            <div style={{ fontSize: 13, color: 'var(--text-low)', marginTop: 4, lineHeight: 1.45 }}>
              Tópicos separam uma conversa sem bagunçar o canal. Passe o mouse numa mensagem e clique no ícone de tópico.
            </div>
          </div>
        ) : data.threads.map((t) => (
          <button key={t.id} type="button" style={st.row} className="sc-forum-card" onClick={() => onOpen(t)} data-thread-row={t.id}>
            <div style={st.rowTitle}>
              {t.pinned && <PinIcon size={13} style={{ color: 'var(--accent)' }} />}
              {t.locked && <LockIcon size={13} style={{ color: 'var(--text-low)' }} />}
              <span style={st.ellipsis}>{t.name}</span>
            </div>
            <div style={st.rowMeta}>
              <Avatars users={t.participants} />
              <span>{t.message_count} {t.message_count === 1 ? 'mensagem' : 'mensagens'}</span>
              <span>·</span>
              <span>{timeAgo(t.last_message_at)}</span>
            </div>
          </button>
        ))}
      </div>
    </>
  );
}

function ThreadDraft({ api, parent, message, onClose, onCreated, onNotice, onBack }) {
  const [name, setName] = useState(() => (message?.content || '').split('\n')[0].slice(0, 80));
  const [first, setFirst] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function create(e) {
    e.preventDefault();
    if (!name.trim()) { setError('Dê um nome pro tópico'); return; }
    setBusy(true); setError('');
    try {
      const { data } = await api.post(`/channels/${parent.id}/threads`, { title: name.trim(), content: first.trim(), messageId: message?.id });
      onCreated(data.thread);
    } catch (err) {
      if (err?.response?.status === 409 && err.response.data.thread) { onCreated(err.response.data.thread); return; }
      setError(err?.response?.data?.error || 'Não deu pra criar o tópico');
      onNotice?.(err?.response?.data?.error);
    } finally { setBusy(false); }
  }
  const author = message ? displayName(message) : null;
  return (
    <>
      <Header title="Novo tópico" subtitle={`#${parent.name}`} onClose={onClose} onBack={onBack} />
      <form onSubmit={create} style={st.draft} data-thread-draft>
        {message && (
          <div style={st.quote}>
            <div style={{ fontSize: 12, fontWeight: 750, color: 'var(--text-mid)' }}>{author}</div>
            <div style={{ fontSize: 13.5, marginTop: 3, color: 'var(--text-hi)', whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: 120, overflow: 'hidden' }}>{message.content || (message.attachments?.length ? 'Foto/vídeo' : '')}</div>
          </div>
        )}
        <label style={st.label}>Nome do tópico</label>
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="Sobre o que é?" style={st.input} data-thread-name />
        <label style={st.label}>Primeira mensagem <span style={{ color: 'var(--text-low)', fontWeight: 500 }}>(opcional)</span></label>
        <textarea value={first} onChange={(e) => setFirst(e.target.value)} rows={4} maxLength={4000} placeholder="Comece a conversa…" style={{ ...st.input, resize: 'vertical', minHeight: 90 }} />
        {error && <div style={st.error}>{error}</div>}
        <button type="submit" disabled={busy} style={{ ...st.primary, opacity: busy ? 0.6 : 1 }}>{busy ? 'Criando…' : 'Criar tópico'}</button>
      </form>
    </>
  );
}

function ThreadConversation({ api, socket, me, thread: initial, parent, can, authorDecor, onClose, onBack, onUploadAttachment, onOpenProfile, onNotice }) {
  const [thread, setThread] = useState(initial);
  const [messages, setMessages] = useState(null);
  const [typing, setTyping] = useState([]);
  const [editing, setEditing] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const isForum = parent?.type === 'forum';
  const mod = can('gerenciar_topicos');
  const owner = thread.owner?.id === me?.id;

  useEffect(() => {
    let alive = true;
    api.get(`/messages/${thread.id}`).then(({ data }) => alive && setMessages(data.messages)).catch(() => alive && setMessages([]));
    socket?.emit('channel:join', thread.id);
    const onMsg = (m) => { if (m.channelId === thread.id) setMessages((prev) => (prev && !prev.some((x) => x.id === m.id) ? [...prev, m] : prev)); };
    const onUpd = ({ thread: t }) => { if (t.id === thread.id) setThread(t); };
    const onDel = ({ threadId }) => { if (threadId === thread.id) { onNotice?.('Esse tópico foi apagado'); onClose(); } };
    const onTyping = ({ channelId, username }) => {
      if (channelId !== thread.id) return;
      setTyping((p) => (p.includes(username) ? p : [...p, username]));
      setTimeout(() => setTyping((p) => p.filter((u) => u !== username)), 3000);
    };
    socket?.on('message:new', onMsg); socket?.on('thread:updated', onUpd); socket?.on('thread:deleted', onDel); socket?.on('typing', onTyping);
    return () => {
      alive = false;
      socket?.emit('channel:leave', thread.id);
      socket?.off('message:new', onMsg); socket?.off('thread:updated', onUpd); socket?.off('thread:deleted', onDel); socket?.off('typing', onTyping);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thread.id]);

  async function patch(body) {
    try { const { data } = await api.put(`/channels/${thread.id}/thread`, body); setThread(data.thread); }
    catch (err) { onNotice?.(err?.response?.data?.error || 'Não deu pra salvar'); }
  }
  async function remove() {
    try { await api.delete(`/channels/${thread.id}/thread`); onClose(); }
    catch (err) { onNotice?.(err?.response?.data?.error || 'Não deu pra apagar'); }
  }
  const forumTags = useMemo(() => {
    try { return typeof parent?.tags === 'string' ? JSON.parse(parent.tags) : parent?.tags || []; } catch { return []; }
  }, [parent?.tags]);

  const block = thread.locked && !mod ? 'Tópico trancado — só a staff responde' : '';
  const channelForChat = { ...thread, type: 'thread' };

  return (
    <>
      <Header
        onClose={onClose}
        onBack={onBack}
        title={editing !== null ? (
          <form onSubmit={(e) => { e.preventDefault(); if (editing.trim()) patch({ name: editing.trim() }); setEditing(null); }} style={{ display: 'flex', gap: 6 }}>
            <input autoFocus value={editing} onChange={(e) => setEditing(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setEditing(null)} maxLength={100} style={{ ...st.input, padding: '5px 9px', fontSize: 13.5 }} />
            <button type="submit" style={st.iconBtn} title="Salvar"><CheckIcon size={14} /></button>
          </form>
        ) : thread.name}
        subtitle={<>{isForum ? 'Post em ' : 'Tópico em '}#{parent?.name}{thread.archived ? ' · arquivado' : ''}{thread.locked ? ' · trancado' : ''}</>}
      >
        {(owner || mod) && editing === null && <button type="button" className="sc-icon-btn" style={st.iconBtn} title="Renomear" onClick={() => setEditing(thread.name)}><EditIcon size={15} /></button>}
        {(owner || mod) && <button type="button" className="sc-icon-btn" style={{ ...st.iconBtn, ...(thread.archived ? st.iconOn : {}) }} title={thread.archived ? 'Desarquivar' : 'Arquivar (some da lista; volta sozinho se alguém responder)'} onClick={() => patch({ archived: !thread.archived })} data-thread-archive><ArchiveIcon size={15} /></button>}
        {mod && <button type="button" className="sc-icon-btn" style={{ ...st.iconBtn, ...(thread.locked ? st.iconOn : {}) }} title={thread.locked ? 'Destrancar' : 'Trancar (só a staff responde)'} onClick={() => patch({ locked: !thread.locked })} data-thread-lock><LockIcon size={15} /></button>}
        {mod && isForum && <button type="button" className="sc-icon-btn" style={{ ...st.iconBtn, ...(thread.pinned ? st.iconOn : {}) }} title={thread.pinned ? 'Desafixar' : 'Fixar no topo do fórum'} onClick={() => patch({ pinned: !thread.pinned })}><PinIcon size={15} /></button>}
        {(owner || mod) && <button type="button" className="sc-icon-btn" style={st.iconBtn} title="Apagar" onClick={() => setConfirmDelete(true)}><TrashIcon size={15} /></button>}
      </Header>

      {isForum && (forumTags.length > 0) && (
        <div style={st.tagBar}>
          {forumTags.filter((t) => (owner || mod) || thread.tags.includes(t.id)).map((t) => {
            const on = thread.tags.includes(t.id);
            return (
              <button key={t.id} type="button" disabled={!(owner || mod)}
                onClick={() => patch({ tags: on ? thread.tags.filter((x) => x !== t.id) : [...thread.tags, t.id] })}
                style={{ ...st.tag(t.color, on), cursor: owner || mod ? 'pointer' : 'default' }} data-post-tag={t.id}>
                {t.name}
              </button>
            );
          })}
        </div>
      )}

      {confirmDelete && (
        <div style={st.confirm}>
          <span style={{ flex: 1 }}>Apagar {isForum ? 'o post' : 'o tópico'} e todas as mensagens dele?</span>
          <button type="button" style={st.ghostSm} onClick={() => setConfirmDelete(false)}>Cancelar</button>
          <button type="button" style={st.dangerSm} onClick={remove}>Apagar</button>
        </div>
      )}

      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        {messages === null ? <div style={st.empty}>Carregando…</div> : (
          <ChatView
            compact
            authorDecor={authorDecor}
            channel={channelForChat}
            messages={messages}
            onSend={(content, attachments) => socket.emit('message:send', { channelId: thread.id, content, attachments })}
            onTyping={() => socket.emit('typing', { channelId: thread.id })}
            onUploadAttachment={onUploadAttachment}
            typingUsers={typing}
            onOpenProfile={onOpenProfile}
            composerBlock={block}
            slowmode={can('gerenciar_canais') || mod ? 0 : parent?.slowmode || 0}
          />
        )}
      </div>
    </>
  );
}

function Avatars({ users = [] }) {
  return (
    <span style={{ display: 'inline-flex' }}>
      {users.slice(0, 3).map((u, i) => (u.avatar_url
        ? <img key={u.id} src={resolveAssetUrl(u.avatar_url)} alt="" style={{ ...st.av, marginLeft: i ? -6 : 0 }} />
        : <span key={u.id} style={{ ...st.av, marginLeft: i ? -6 : 0, background: u.avatar_color || 'var(--accent)' }}>{displayName(u)[0]?.toUpperCase()}</span>))}
    </span>
  );
}
export { Avatars };

const st = {
  panel: { width: 420, minWidth: 360, maxWidth: '38vw', display: 'flex', flexDirection: 'column', background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: 22, overflow: 'hidden', margin: '10px 10px 10px 0' },
  head: { display: 'flex', alignItems: 'center', gap: 9, padding: '14px 12px 12px 16px', borderBottom: '1px solid var(--border)' },
  title: { fontSize: 15, fontWeight: 760, color: 'var(--text-hi)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  subtitle: { fontSize: 12, color: 'var(--text-low)', marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  iconBtn: { width: 30, height: 30, borderRadius: 9, border: 'none', background: 'transparent', color: 'var(--text-mid)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  iconOn: { color: 'var(--accent)', background: 'color-mix(in srgb, var(--accent) 14%, transparent)' },
  tabs: { display: 'flex', alignItems: 'center', gap: 4, padding: '10px 12px', borderBottom: '1px solid var(--border)' },
  tab: { border: 'none', background: 'transparent', color: 'var(--text-low)', fontSize: 13, fontWeight: 700, padding: '6px 10px', borderRadius: 8, cursor: 'pointer' },
  tabOn: { background: 'var(--bg-elevated)', color: 'var(--text-hi)' },
  scroll: { flex: 1, overflowY: 'auto', padding: 10, display: 'flex', flexDirection: 'column', gap: 8 },
  row: { textAlign: 'left', padding: '11px 13px', borderRadius: 14, border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-hi)', cursor: 'pointer' },
  rowTitle: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 14, fontWeight: 720, minWidth: 0 },
  rowMeta: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-low)', marginTop: 7 },
  ellipsis: { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 },
  empty: { padding: 24, textAlign: 'center', color: 'var(--text-low)', fontSize: 13 },
  emptyBox: { margin: 'auto', padding: 24, textAlign: 'center', color: 'var(--text-hi)', display: 'flex', flexDirection: 'column', alignItems: 'center', maxWidth: 290 },
  draft: { padding: 16, display: 'flex', flexDirection: 'column', gap: 8, overflowY: 'auto' },
  quote: { padding: '10px 12px', borderLeft: '3px solid var(--accent)', background: 'var(--bg-elevated)', borderRadius: 10, marginBottom: 6 },
  label: { fontSize: 12, fontWeight: 750, color: 'var(--text-mid)', marginTop: 4 },
  input: { width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 11, border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-hi)', fontSize: 14, fontFamily: 'inherit', outline: 'none' },
  error: { color: '#F87171', fontSize: 12.5 },
  primary: { marginTop: 6, padding: '11px 14px', borderRadius: 12, border: 'none', background: 'var(--accent)', color: '#fff', fontWeight: 750, fontSize: 14, cursor: 'pointer' },
  primarySm: { padding: '6px 11px', borderRadius: 9, border: 'none', background: 'var(--accent)', color: '#fff', fontWeight: 720, fontSize: 12.5, cursor: 'pointer' },
  ghostSm: { padding: '6px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-hi)', fontSize: 12.5, cursor: 'pointer' },
  dangerSm: { padding: '6px 10px', borderRadius: 8, border: 'none', background: '#E5484D', color: '#fff', fontWeight: 700, fontSize: 12.5, cursor: 'pointer' },
  confirm: { display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', fontSize: 13, color: 'var(--text-hi)', background: 'color-mix(in srgb, #E5484D 10%, transparent)', borderBottom: '1px solid var(--border)' },
  tagBar: { display: 'flex', flexWrap: 'wrap', gap: 6, padding: '10px 14px', borderBottom: '1px solid var(--border)' },
  tag: (c, on) => ({ fontSize: 12, fontWeight: 700, padding: '4px 10px', borderRadius: 999, border: `1px solid ${on ? c : 'var(--border)'}`, background: on ? `color-mix(in srgb, ${c} 20%, transparent)` : 'transparent', color: on ? 'var(--text-hi)' : 'var(--text-low)' }),
  av: { width: 20, height: 20, borderRadius: 10, border: '2px solid var(--bg-elevated)', objectFit: 'cover', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: 9, fontWeight: 800 },
};
