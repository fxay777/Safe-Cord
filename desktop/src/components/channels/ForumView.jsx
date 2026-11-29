import React, { useEffect, useMemo, useRef, useState } from 'react';
import { resolveAssetUrl } from '../../api';
import { ForumIcon, SearchIcon, PlusIcon, PinIcon, LockIcon, ImageIcon, CloseIcon, ChatIcon, ArchiveIcon } from '../Icons';
import { Avatars } from './ThreadPanel';
import { timeAgo, displayName } from './util';

const SORTS = [['recent', 'Atividade recente'], ['new', 'Mais novos'], ['top', 'Mais respondidos']];

// Canal de fórum: lista de posts em cartões, com busca, etiquetas e ordenação (como no Discord)
export default function ForumView({ api, socket, channel, can, openThreadId, onOpenPost, onUploadAttachment, onNotice }) {
  const [q, setQ] = useState('');
  const [tag, setTag] = useState('');
  const [sort, setSort] = useState('recent');
  const [archived, setArchived] = useState(false);
  const [data, setData] = useState(null);
  const [composing, setComposing] = useState(false);
  const tags = useMemo(() => { try { return JSON.parse(channel.tags || '[]'); } catch { return []; } }, [channel.tags]);
  const tagById = useMemo(() => new Map(tags.map((t) => [t.id, t])), [tags]);

  const load = () => {
    const p = new URLSearchParams({ sort });
    if (archived) p.set('archived', '1');
    if (tag) p.set('tag', tag);
    if (q.trim()) p.set('q', q.trim());
    return api.get(`/channels/${channel.id}/threads?${p}`).then(({ data: d }) => setData(d)).catch(() => setData({ threads: [], counts: {} }));
  };
  useEffect(() => { const t = setTimeout(load, q ? 220 : 0); return () => clearTimeout(t); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [channel.id, sort, tag, archived, q]);
  useEffect(() => {
    if (!socket) return undefined;
    const on = ({ parentId }) => { if (parentId === channel.id) load(); };
    const evs = ['thread:created', 'thread:updated', 'thread:deleted'];
    evs.forEach((e) => socket.on(e, on));
    return () => evs.forEach((e) => socket.off(e, on));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, channel.id, sort, tag, archived, q]);

  const canPost = !channel.locked || can('gerenciar_topicos');

  return (
    <div style={st.wrap} data-forum={channel.id}>
      <header style={st.header}>
        <div style={st.icon}><ForumIcon size={18} /></div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={st.name}>{channel.name}</div>
          <div style={st.topic}>{channel.topic || 'Cada post é uma conversa separada. Use as etiquetas pra organizar.'}</div>
        </div>
      </header>

      <div style={st.toolbar}>
        <label style={st.search}>
          <SearchIcon size={15} style={{ color: 'var(--text-low)' }} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar posts pelo título" style={st.searchInput} data-forum-search />
          {q && <button type="button" style={st.clear} onClick={() => setQ('')}><CloseIcon size={12} /></button>}
        </label>
        <select value={sort} onChange={(e) => setSort(e.target.value)} style={st.select} title="Ordenar">
          {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        {canPost && (
          <button type="button" style={st.newBtn} onClick={() => setComposing(true)} data-new-post>
            <PlusIcon size={15} /> Novo post
          </button>
        )}
      </div>

      {tags.length > 0 && (
        <div style={st.tagRow}>
          <button type="button" style={st.chip('var(--accent)', !tag)} onClick={() => setTag('')}>Todos</button>
          {tags.map((t) => (
            <button key={t.id} type="button" style={st.chip(t.color, tag === t.id)} onClick={() => setTag(tag === t.id ? '' : t.id)} data-forum-tag={t.id}>
              <span style={st.dot(t.color)} />{t.name}
            </button>
          ))}
          <span style={{ flex: 1 }} />
          <button type="button" style={st.archBtn(archived)} onClick={() => setArchived((v) => !v)} data-forum-archived>
            <ArchiveIcon size={14} /> {archived ? 'Ver ativos' : `Arquivados${data?.counts?.archived ? ` (${data.counts.archived})` : ''}`}
          </button>
        </div>
      )}

      {composing && (
        <PostComposer api={api} channel={channel} tags={tags} onUploadAttachment={onUploadAttachment} onNotice={onNotice}
          onCancel={() => setComposing(false)}
          onCreated={(t) => { setComposing(false); load(); onOpenPost(t); }} />
      )}

      <div style={st.list}>
        {!data ? <div style={st.empty}>Carregando posts…</div> : data.threads.length === 0 ? (
          <div style={st.emptyBox}>
            <div style={st.emptyIcon}><ForumIcon size={30} /></div>
            <div style={{ fontSize: 17, fontWeight: 780, marginTop: 14 }}>{q || tag ? 'Nenhum post encontrado' : archived ? 'Nada arquivado' : 'Nenhum post ainda'}</div>
            <div style={{ fontSize: 13.5, color: 'var(--text-low)', marginTop: 6, maxWidth: 340, lineHeight: 1.5 }}>
              {q || tag ? 'Tente outra busca ou etiqueta.' : 'Comece a primeira conversa — dúvidas, ideias, divulgação, o que fizer sentido aqui.'}
            </div>
            {canPost && !q && !tag && !archived && <button type="button" style={{ ...st.newBtn, marginTop: 16 }} onClick={() => setComposing(true)}><PlusIcon size={15} /> Criar o primeiro post</button>}
          </div>
        ) : data.threads.map((t) => (
          <button key={t.id} type="button" className="sc-forum-card" style={{ ...st.card, ...(openThreadId === t.id ? st.cardOn : {}) }} onClick={() => onOpenPost(t)} data-post={t.id}>
            <div style={{ flex: 1, minWidth: 0 }}>
              {(t.tags.length > 0 || t.pinned || t.locked) && (
                <div style={st.cardTags}>
                  {t.pinned && <span style={st.flag}><PinIcon size={12} /> Fixado</span>}
                  {t.locked && <span style={st.flag}><LockIcon size={12} /> Trancado</span>}
                  {t.tags.map((id) => tagById.get(id)).filter(Boolean).map((tg) => <span key={tg.id} style={st.cardTag(tg.color)}>{tg.name}</span>)}
                </div>
              )}
              <div style={st.cardTitle}>{t.name}</div>
              {t.preview?.content && (
                <div style={st.cardPreview}><b style={{ color: 'var(--text-mid)' }}>{displayName(t.owner)}:</b> {t.preview.content}</div>
              )}
              <div style={st.cardMeta}>
                <Avatars users={t.participants} />
                <span style={st.metaItem}><ChatIcon size={13} /> {Math.max(0, t.message_count - 1)}</span>
                <span>·</span>
                <span>{timeAgo(t.last_message_at)}</span>
              </div>
            </div>
            {t.preview?.image && <img src={resolveAssetUrl(t.preview.image.url)} alt="" loading="lazy" style={st.thumb} />}
          </button>
        ))}
      </div>
    </div>
  );
}

function PostComposer({ api, channel, tags, onUploadAttachment, onCancel, onCreated, onNotice }) {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [picked, setPicked] = useState([]);
  const [files, setFiles] = useState([]); // [{url,...} | {uploading,name}]
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef(null);

  async function addFiles(list) {
    for (const f of Array.from(list || []).slice(0, 4)) {
      if (!f.type.startsWith('image/') && !f.type.startsWith('video/')) continue;
      const key = `${Date.now()}${Math.random()}`;
      setFiles((p) => [...p, { key, uploading: true, name: f.name, preview: URL.createObjectURL(f), type: f.type }]);
      try {
        const up = await onUploadAttachment(f, {});
        setFiles((p) => p.map((x) => (x.key === key ? { ...x, ...up, uploading: false } : x)));
      } catch (err) {
        setFiles((p) => p.filter((x) => x.key !== key));
        setError(err?.response?.data?.error || 'Falha ao enviar o arquivo');
      }
    }
  }
  async function submit(e) {
    e.preventDefault();
    if (!title.trim()) { setError('Dê um título pro post'); return; }
    if (!content.trim() && !files.length) { setError('Escreva alguma coisa no post'); return; }
    if (files.some((f) => f.uploading)) { setError('Espere os arquivos terminarem de subir'); return; }
    setBusy(true); setError('');
    try {
      const { data } = await api.post(`/channels/${channel.id}/threads`, {
        title: title.trim(), content: content.trim(), tags: picked,
        attachments: files.map(({ url, name, size, width, height, type, duration, animated }) => ({ url, name, size, width, height, type, duration, animated })),
      });
      onCreated(data.thread);
    } catch (err) {
      setError(err?.response?.data?.error || 'Não deu pra publicar');
      onNotice?.(err?.response?.data?.error);
    } finally { setBusy(false); }
  }

  return (
    <form style={st.composer} onSubmit={submit} data-post-composer>
      <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} placeholder="Título do post" style={st.composerTitle} data-post-title />
      <textarea value={content} onChange={(e) => setContent(e.target.value)} maxLength={4000} rows={4} placeholder="Conte os detalhes…" style={st.composerBody} data-post-body />
      {files.length > 0 && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {files.map((f) => (
            <div key={f.key} style={st.fileThumb}>
              {f.type?.startsWith('video/') ? <video src={f.preview} muted style={st.fileImg} /> : <img src={f.preview} alt="" style={st.fileImg} />}
              {f.uploading && <span style={st.fileUp}>…</span>}
              <button type="button" style={st.fileX} onClick={() => setFiles((p) => p.filter((x) => x.key !== f.key))}>×</button>
            </div>
          ))}
        </div>
      )}
      {tags.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-low)', marginRight: 2 }}>Etiquetas</span>
          {tags.map((t) => {
            const on = picked.includes(t.id);
            return (
              <button key={t.id} type="button" style={st.chip(t.color, on)} data-compose-tag={t.id}
                onClick={() => setPicked((p) => (on ? p.filter((x) => x !== t.id) : p.length >= 5 ? p : [...p, t.id]))}>
                <span style={st.dot(t.color)} />{t.name}
              </button>
            );
          })}
        </div>
      )}
      {error && <div style={{ color: '#F87171', fontSize: 12.5 }}>{error}</div>}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <input ref={fileRef} type="file" accept="image/*,video/*" multiple style={{ display: 'none' }} onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
        <button type="button" style={st.ghost} onClick={() => fileRef.current?.click()}><ImageIcon size={15} /> Foto ou vídeo</button>
        <span style={{ flex: 1 }} />
        <button type="button" style={st.ghost} onClick={onCancel}>Cancelar</button>
        <button type="submit" disabled={busy} style={{ ...st.newBtn, opacity: busy ? 0.6 : 1 }} data-post-submit>{busy ? 'Publicando…' : 'Publicar'}</button>
      </div>
    </form>
  );
}

const st = {
  wrap: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', height: '100%' },
  header: { display: 'flex', alignItems: 'center', gap: 12, padding: '18px 24px 14px', borderBottom: '1px solid var(--border)' },
  icon: { width: 38, height: 38, borderRadius: 12, background: 'color-mix(in srgb, var(--accent) 14%, transparent)', color: 'var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  name: { fontSize: 18, fontWeight: 800, color: 'var(--text-hi)' },
  topic: { fontSize: 13, color: 'var(--text-low)', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  toolbar: { display: 'flex', gap: 10, padding: '14px 24px 8px', alignItems: 'center' },
  search: { flex: 1, display: 'flex', alignItems: 'center', gap: 8, padding: '0 12px', height: 40, borderRadius: 12, border: '1px solid var(--border)', background: 'var(--bg-elevated)' },
  searchInput: { flex: 1, border: 'none', outline: 'none', background: 'transparent', color: 'var(--text-hi)', fontSize: 14, fontFamily: 'inherit' },
  clear: { border: 'none', background: 'transparent', color: 'var(--text-low)', cursor: 'pointer', display: 'flex' },
  select: { height: 40, borderRadius: 12, border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-hi)', padding: '0 10px', fontSize: 13, fontFamily: 'inherit' },
  newBtn: { display: 'inline-flex', alignItems: 'center', gap: 6, height: 40, padding: '0 16px', borderRadius: 12, border: 'none', background: 'var(--accent)', color: '#fff', fontWeight: 750, fontSize: 14, cursor: 'pointer', whiteSpace: 'nowrap' },
  ghost: { display: 'inline-flex', alignItems: 'center', gap: 6, height: 36, padding: '0 12px', borderRadius: 10, border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-hi)', fontSize: 13, cursor: 'pointer' },
  tagRow: { display: 'flex', flexWrap: 'wrap', gap: 6, padding: '4px 24px 10px', alignItems: 'center' },
  chip: (c, on) => ({ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 700, padding: '5px 11px', borderRadius: 999, cursor: 'pointer', border: `1px solid ${on ? c : 'var(--border)'}`, background: on ? `color-mix(in srgb, ${c} 18%, transparent)` : 'transparent', color: on ? 'var(--text-hi)' : 'var(--text-mid)' }),
  dot: (c) => ({ width: 7, height: 7, borderRadius: 4, background: c }),
  archBtn: (on) => ({ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 700, padding: '5px 10px', borderRadius: 9, border: 'none', cursor: 'pointer', background: on ? 'var(--bg-elevated)' : 'transparent', color: on ? 'var(--text-hi)' : 'var(--text-low)' }),
  list: { flex: 1, overflowY: 'auto', padding: '6px 24px 24px', display: 'flex', flexDirection: 'column', gap: 10 },
  card: { display: 'flex', gap: 14, textAlign: 'left', padding: '14px 16px', borderRadius: 16, border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-hi)', cursor: 'pointer', alignItems: 'center' },
  cardOn: { borderColor: 'var(--accent)', background: 'color-mix(in srgb, var(--accent) 8%, var(--bg-elevated))' },
  cardTags: { display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 6 },
  flag: { display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 750, color: 'var(--text-mid)', padding: '2px 7px', borderRadius: 6, background: 'var(--bg-surface)' },
  cardTag: (c) => ({ fontSize: 11, fontWeight: 750, padding: '2px 8px', borderRadius: 6, color: 'var(--text-hi)', background: `color-mix(in srgb, ${c} 22%, transparent)` }),
  cardTitle: { fontSize: 15.5, fontWeight: 780, lineHeight: 1.3 },
  cardPreview: { fontSize: 13, color: 'var(--text-low)', marginTop: 4, lineHeight: 1.45, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' },
  cardMeta: { display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, color: 'var(--text-low)', marginTop: 9 },
  metaItem: { display: 'inline-flex', alignItems: 'center', gap: 4 },
  thumb: { width: 84, height: 84, borderRadius: 12, objectFit: 'cover', flexShrink: 0, border: '1px solid var(--border)' },
  empty: { padding: 40, textAlign: 'center', color: 'var(--text-low)' },
  emptyBox: { margin: '40px auto', textAlign: 'center', color: 'var(--text-hi)', display: 'flex', flexDirection: 'column', alignItems: 'center' },
  emptyIcon: { width: 72, height: 72, borderRadius: 36, background: 'color-mix(in srgb, var(--accent) 14%, transparent)', color: 'var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center' },
  composer: { margin: '4px 24px 10px', padding: 16, borderRadius: 18, border: '1px solid color-mix(in srgb, var(--accent) 40%, var(--border))', background: 'var(--bg-elevated)', display: 'flex', flexDirection: 'column', gap: 10 },
  composerTitle: { border: 'none', outline: 'none', background: 'transparent', color: 'var(--text-hi)', fontSize: 17, fontWeight: 760, fontFamily: 'inherit' },
  composerBody: { border: '1px solid var(--border)', borderRadius: 12, outline: 'none', background: 'var(--bg-surface)', color: 'var(--text-hi)', fontSize: 14, padding: '10px 12px', fontFamily: 'inherit', resize: 'vertical' },
  fileThumb: { position: 'relative', width: 70, height: 70, borderRadius: 10, overflow: 'hidden', border: '1px solid var(--border)' },
  fileImg: { width: '100%', height: '100%', objectFit: 'cover' },
  fileUp: { position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.5)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' },
  fileX: { position: 'absolute', top: 3, right: 3, width: 20, height: 20, borderRadius: 10, border: 'none', background: 'rgba(0,0,0,0.65)', color: '#fff', cursor: 'pointer', lineHeight: '18px' },
};
