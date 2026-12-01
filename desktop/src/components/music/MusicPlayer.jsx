import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { loadYouTubeApi, fmtTime } from './youtube';
import { MusicIcon, PlayIcon, PauseIcon, SkipIcon, QueueIcon, CloseIcon, TrashIcon, VolumeIcon, ExternalLinkIcon, ChevronDownIcon } from '../Icons';

const VOL_KEY = 'battlecord_music_volume';
const DRIFT_LIMIT = 1.2; // segundos de diferença tolerados antes de corrigir

/**
 * Player da call. Fica visível enquanto toca (regra do YouTube: o player não pode ficar escondido
 * nem tocar com o app minimizado). "Parar pra mim" desliga só no seu app.
 */
export default function MusicPlayer({ music, open, onClose, deafened, roomLabel }) {
  const { state, canControl, notice } = music;
  const current = state?.current || null;
  const [showQueue, setShowQueue] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [volume, setVolume] = useState(() => { const v = Number(localStorage.getItem(VOL_KEY)); return Number.isFinite(v) && v >= 0 && v <= 100 && localStorage.getItem(VOL_KEY) !== null ? v : 50; });
  const [now, setNow] = useState(0);
  const [playerError, setPlayerError] = useState('');
  const hostRef = useRef(null);
  const playerRef = useRef(null);
  const readyRef = useRef(false);
  const loadedRef = useRef(null); // videoId+itemId carregado no player
  const musicRef = useRef(music);
  musicRef.current = music;

  // Aplica o estado do servidor no player: carrega, posiciona, pausa ou toca
  const apply = useCallback(() => {
    const p = playerRef.current;
    const m = musicRef.current;
    const cur = m.state?.current;
    if (!p || !readyRef.current) return;
    if (!cur) { try { p.stopVideo(); } catch { /* */ } loadedRef.current = null; return; }
    if (document.hidden) { try { p.pauseVideo(); } catch { /* */ } return; }
    const pos = m.expectedPosition();
    if (loadedRef.current !== cur.id) {
      loadedRef.current = cur.id;
      const wait = m.msUntilStart();
      if (m.state.paused || wait > 150) {
        p.cueVideoById({ videoId: cur.videoId, startSeconds: Math.max(0, pos) });
        if (!m.state.paused) setTimeout(() => { if (musicRef.current.state?.current?.id === cur.id) { try { p.seekTo(0, true); p.playVideo(); } catch { /* */ } } }, wait);
      } else {
        p.loadVideoById({ videoId: cur.videoId, startSeconds: Math.max(0, pos) });
      }
      return;
    }
    try {
      if (m.state.paused) {
        p.pauseVideo();
        if (Math.abs((p.getCurrentTime?.() || 0) - pos) > 0.5) p.seekTo(pos, true);
      } else if (m.msUntilStart() <= 0) {
        const t = p.getCurrentTime?.() || 0;
        if (Math.abs(t - pos) > DRIFT_LIMIT) p.seekTo(pos, true);
        const ps = p.getPlayerState?.();
        if (ps !== 1 && ps !== 3) p.playVideo();
      }
    } catch { /* player ainda montando */ }
  }, []);

  // Cria o player oficial quando a janela abre (e destrói ao fechar = parar pra mim)
  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    loadYouTubeApi().then((YT) => {
      if (!alive || !hostRef.current) return;
      const el = document.createElement('div');
      hostRef.current.innerHTML = '';
      hostRef.current.appendChild(el);
      playerRef.current = new YT.Player(el, {
        width: '100%', height: '100%',
        playerVars: { controls: 0, disablekb: 1, playsinline: 1, rel: 0, fs: 0, iv_load_policy: 3, ...(location.protocol.startsWith('http') ? { origin: location.origin } : {}) },
        events: {
          onReady: () => { readyRef.current = true; playerRef.current.setVolume(volume); if (deafened) playerRef.current.mute(); apply(); },
          onStateChange: (e) => {
            const cur = musicRef.current.state?.current;
            if (!cur) return;
            if (e.data === 0) musicRef.current.reportEnded(cur.id);
            if (e.data === 1) {
              setPlayerError('');
              const d = playerRef.current.getDuration?.();
              if (!cur.duration && d > 0) musicRef.current.reportDuration(cur.id, d);
              // Título/canal pelo próprio player, se o servidor não conseguiu descobrir
              const vd = playerRef.current.getVideoData?.();
              if (cur.placeholder && vd?.title) musicRef.current.reportMeta(cur.id, vd.title, vd.author);
            }
          },
          onError: (e) => {
            const cur = musicRef.current.state?.current;
            setPlayerError([101, 150].includes(e.data) ? 'Esse vídeo não pode tocar fora do YouTube' : e.data === 153 ? 'O YouTube não reconheceu o app (Referer) — atualize o BattleCord' : 'O YouTube não conseguiu tocar esse vídeo');
            if (cur) musicRef.current.reportError(cur.id, e.data);
          },
        },
      });
    }).catch((err) => setPlayerError(err.message));
    return () => {
      alive = false; readyRef.current = false; loadedRef.current = null;
      try { playerRef.current?.destroy(); } catch { /* */ }
      playerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => { apply(); }, [state, apply]);
  // Corrige atraso aos poucos (rede, aba que travou...) e atualiza a barra de progresso
  useEffect(() => {
    if (!open) return undefined;
    const t = setInterval(() => { setNow(Date.now()); apply(); }, 1000);
    return () => clearInterval(t);
  }, [open, apply]);
  // Minimizou/trocou de aba: pausa (regra do YouTube); voltou: ressincroniza
  useEffect(() => {
    const onVis = () => apply();
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [apply]);
  useEffect(() => { try { playerRef.current?.setVolume(volume); } catch { /* */ } localStorage.setItem(VOL_KEY, String(volume)); }, [volume]);
  useEffect(() => { try { if (deafened) playerRef.current?.mute(); else playerRef.current?.unMute(); } catch { /* */ } }, [deafened]);

  if (!open) return null;

  async function add(e) {
    e.preventDefault();
    if (!input.trim()) return;
    setBusy(true); setError('');
    const r = await music.add(input.trim());
    setBusy(false);
    if (r.error) setError(r.error); else setInput('');
  }
  const act = async (fn) => { const r = await fn(); if (r?.error) setError(r.error); };
  const pos = current ? Math.min(music.expectedPosition(), current.duration || Infinity) : 0;
  const pct = current?.duration ? Math.min(100, (pos / current.duration) * 100) : 0;
  const queue = state?.queue || [];
  void now;

  return createPortal(
    <div style={st.card} data-music-player>
      <div style={st.head}>
        <span style={st.headIcon}><MusicIcon size={15} /></span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={st.headTitle}>{current ? (state.paused ? 'Pausado' : 'Tocando na call') : 'Música na call'}</div>
          <div style={st.headSub}>{roomLabel}</div>
        </div>
        <button type="button" style={{ ...st.iconBtn, ...(showQueue ? st.iconOn : {}) }} onClick={() => setShowQueue((v) => !v)} title="Fila" data-music-queue-btn>
          <QueueIcon size={16} />{queue.length > 0 && <span style={st.badge}>{queue.length}</span>}
        </button>
        <button type="button" style={st.iconBtn} onClick={onClose} title="Parar pra mim (os outros continuam ouvindo)" data-music-close><CloseIcon size={15} /></button>
      </div>

      {/* Player oficial, sempre visível enquanto toca */}
      <div style={{ ...st.video, display: current ? 'block' : 'none' }}>
        <div ref={hostRef} style={{ width: '100%', height: '100%' }} data-music-video />
        {playerError && <div style={st.videoError}>{playerError}</div>}
      </div>

      {current ? (
        <>
          <div style={st.meta}>
            <a href={`https://www.youtube.com/watch?v=${current.videoId}`} target="_blank" rel="noreferrer" style={st.title} title="Abrir no YouTube" data-music-title>
              {current.title} <ExternalLinkIcon size={12} style={{ opacity: 0.6, flexShrink: 0 }} />
            </a>
            <div style={st.sub}>{current.author ? `${current.author} · ` : ''}pôs: {current.addedBy?.display_name || current.addedBy?.username}</div>
          </div>
          <div style={st.progressRow}>
            <span style={st.time}>{fmtTime(pos)}</span>
            <div
              style={{ ...st.bar, cursor: canControl && current.duration ? 'pointer' : 'default' }}
              onClick={(e) => {
                if (!canControl || !current.duration) return;
                const r = e.currentTarget.getBoundingClientRect();
                act(() => music.control('seek', { position: Math.round(((e.clientX - r.left) / r.width) * current.duration) }));
              }}
              data-music-bar
            >
              <div style={{ ...st.barFill, width: `${pct}%` }} />
            </div>
            <span style={st.time}>{current.duration ? fmtTime(current.duration) : '--:--'}</span>
          </div>
          <div style={st.controls}>
            {canControl && (
              <button type="button" style={st.playBtn} onClick={() => act(() => music.control(state.paused ? 'resume' : 'pause'))} title={state.paused ? 'Continuar' : 'Pausar'} data-music-toggle>
                {state.paused ? <PlayIcon size={17} /> : <PauseIcon size={17} />}
              </button>
            )}
            {canControl || current.addedBy?.id === music.meId ? (
              <button type="button" style={st.ctrlBtn} onClick={() => act(() => music.control('skip'))} title="Pular" data-music-skip><SkipIcon size={16} /></button>
            ) : (
              <button type="button" style={st.voteBtn} onClick={() => act(music.voteSkip)} title="Votar pra pular" data-music-vote>
                <SkipIcon size={14} /> Pular {state.votes}/{state.needed}
              </button>
            )}
            <span style={{ flex: 1 }} />
            <VolumeIcon size={15} style={{ color: deafened ? '#F87171' : 'var(--text-low)' }} title={deafened ? 'Você está com o áudio desligado' : 'Volume da música (só pra você)'} />
            <input type="range" min={0} max={100} value={volume} onChange={(e) => setVolume(Number(e.target.value))} style={st.vol} title={`Volume da música: ${volume}% (só pra você)`} data-music-volume />
          </div>
        </>
      ) : (
        <div style={st.empty}>
          <div style={st.emptyIcon}><MusicIcon size={24} /></div>
          <div style={{ fontWeight: 760, marginTop: 8 }}>Nada tocando</div>
          <div style={{ fontSize: 12.5, color: 'var(--text-low)', marginTop: 3, lineHeight: 1.45 }}>Cole um link do YouTube — todo mundo na call ouve junto, sincronizado.</div>
        </div>
      )}

      <form onSubmit={add} style={st.addRow}>
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Cole o link do YouTube" style={st.input} data-music-input />
        <button type="submit" disabled={busy || !input.trim()} style={{ ...st.addBtn, opacity: busy || !input.trim() ? 0.55 : 1 }} data-music-add>{busy ? '…' : current ? 'Pôr na fila' : 'Tocar'}</button>
      </form>
      {(error || notice) && <div style={st.error} data-music-error>{error || notice}</div>}

      {showQueue && (
        <div style={st.queue} data-music-queue>
          <div style={st.queueHead}>
            <span>Próximas · {queue.length}</span>
            {canControl && queue.length > 0 && <button type="button" style={st.linkBtn} onClick={() => act(() => music.control('clear'))}>Limpar fila</button>}
          </div>
          {queue.length === 0 ? <div style={{ fontSize: 12.5, color: 'var(--text-low)', padding: '6px 2px' }}>A fila está vazia.</div> : queue.map((q, i) => (
            <div key={q.id} style={st.qItem} data-music-item={q.videoId}>
              <img src={q.thumbnail} alt="" style={st.qThumb} onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={st.qTitle}>{q.title}</div>
                <div style={st.qSub}>{q.addedBy?.display_name || q.addedBy?.username}</div>
              </div>
              {canControl && i > 0 && <button type="button" style={st.qBtn} title="Tocar antes" onClick={() => act(() => music.control('move', { itemId: q.id, position: i - 1 }))}><ChevronDownIcon size={13} style={{ transform: 'rotate(180deg)' }} /></button>}
              {(canControl || q.addedBy?.id === music.meId) && <button type="button" style={st.qBtn} title="Tirar da fila" onClick={() => act(() => music.control('remove', { itemId: q.id }))}><TrashIcon size={13} /></button>}
            </div>
          ))}
        </div>
      )}
      <div style={st.legal}>
        Player oficial do YouTube · ao usar você concorda com os <a href="https://www.youtube.com/t/terms" target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>Termos do YouTube</a>
      </div>
    </div>,
    document.body,
  );
}

const st = {
  card: { position: 'fixed', right: 20, bottom: 96, zIndex: 320, width: 360, maxHeight: 'calc(100vh - 120px)', overflowY: 'auto', background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: 20, boxShadow: '0 22px 60px rgba(0,0,0,0.5)', color: 'var(--text-hi)', padding: 12, display: 'flex', flexDirection: 'column', gap: 10, animation: 'scFadeIn 140ms ease-out' },
  head: { display: 'flex', alignItems: 'center', gap: 9 },
  headIcon: { width: 30, height: 30, borderRadius: 10, background: 'color-mix(in srgb, var(--accent) 16%, transparent)', color: 'var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  headTitle: { fontSize: 13.5, fontWeight: 780 },
  headSub: { fontSize: 11.5, color: 'var(--text-low)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  iconBtn: { position: 'relative', width: 30, height: 30, borderRadius: 9, border: 'none', background: 'transparent', color: 'var(--text-mid)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' },
  iconOn: { background: 'color-mix(in srgb, var(--accent) 14%, transparent)', color: 'var(--accent)' },
  badge: { position: 'absolute', top: -2, right: -2, minWidth: 15, height: 15, borderRadius: 8, padding: '0 3px', background: 'var(--accent)', color: '#fff', fontSize: 9.5, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center' },
  video: { position: 'relative', width: '100%', aspectRatio: '16 / 9', minHeight: 200, borderRadius: 12, overflow: 'hidden', background: '#000' },
  videoError: { position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: 16, fontSize: 13, background: 'rgba(0,0,0,0.75)', color: '#fff' },
  meta: { minWidth: 0 },
  title: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 14, fontWeight: 760, color: 'var(--text-hi)', textDecoration: 'none', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  sub: { fontSize: 12, color: 'var(--text-low)', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  progressRow: { display: 'flex', alignItems: 'center', gap: 8 },
  time: { fontSize: 11, color: 'var(--text-low)', fontVariantNumeric: 'tabular-nums', minWidth: 32, textAlign: 'center' },
  bar: { flex: 1, height: 5, borderRadius: 3, background: 'var(--bg-elevated)', overflow: 'hidden' },
  barFill: { height: '100%', background: 'var(--accent)', borderRadius: 3, transition: 'width 900ms linear' },
  controls: { display: 'flex', alignItems: 'center', gap: 8 },
  playBtn: { width: 38, height: 38, borderRadius: 19, border: 'none', background: 'var(--accent)', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' },
  ctrlBtn: { width: 34, height: 34, borderRadius: 17, border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-hi)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' },
  voteBtn: { display: 'inline-flex', alignItems: 'center', gap: 5, height: 32, padding: '0 11px', borderRadius: 16, border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-hi)', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' },
  vol: { width: 92, accentColor: 'var(--accent)' },
  empty: { textAlign: 'center', padding: '14px 10px 4px', display: 'flex', flexDirection: 'column', alignItems: 'center' },
  emptyIcon: { width: 50, height: 50, borderRadius: 25, background: 'color-mix(in srgb, var(--accent) 14%, transparent)', color: 'var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center' },
  addRow: { display: 'flex', gap: 6 },
  input: { flex: 1, minWidth: 0, padding: '9px 11px', borderRadius: 11, border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-hi)', fontSize: 13, fontFamily: 'inherit', outline: 'none' },
  addBtn: { padding: '0 13px', borderRadius: 11, border: 'none', background: 'var(--accent)', color: '#fff', fontWeight: 750, fontSize: 12.5, cursor: 'pointer', whiteSpace: 'nowrap' },
  error: { fontSize: 12, color: '#F87171', marginTop: -4 },
  queue: { borderTop: '1px solid var(--border)', paddingTop: 8, display: 'flex', flexDirection: 'column', gap: 6 },
  queueHead: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12, fontWeight: 750, color: 'var(--text-mid)' },
  linkBtn: { border: 'none', background: 'transparent', color: '#F87171', fontSize: 12, fontWeight: 700, cursor: 'pointer' },
  qItem: { display: 'flex', alignItems: 'center', gap: 8, padding: 5, borderRadius: 10, background: 'var(--bg-elevated)' },
  qThumb: { width: 54, height: 34, borderRadius: 6, objectFit: 'cover', flexShrink: 0, background: '#000' },
  qTitle: { fontSize: 12.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  qSub: { fontSize: 11, color: 'var(--text-low)' },
  qBtn: { width: 26, height: 26, borderRadius: 8, border: 'none', background: 'transparent', color: 'var(--text-low)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  legal: { fontSize: 10.5, color: 'var(--text-low)', textAlign: 'center' },
};
