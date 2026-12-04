import React, { useEffect, useState } from 'react';
import BattleCordMark from '../BattleCordMark';
import { SpaceBackground } from '../AuthScreen';
import { LockIcon, AlertIcon } from '../Icons';
import { fmtDateTime } from '../../accountStatus';
import { ui } from '../market/marketUtils';

function remaining(ms) {
  const d = ms - Date.now();
  if (d <= 0) return 'termina em instantes';
  const h = Math.floor(d / 3600000), days = Math.floor(h / 24);
  if (days >= 2) return `faltam ${days} dias`;
  if (h >= 1) return `faltam ${h} hora${h === 1 ? '' : 's'}`;
  return `faltam ${Math.max(1, Math.round(d / 60000))} minutos`;
}

/** Bloco com a punição (usado na tela cheia e dentro do login). */
export function SanctionCard({ sanction }) {
  const ban = sanction.type === 'ban';
  return (
    <div style={s.sanction} data-sanction={sanction.type}>
      <div style={s.sanctionHead}>
        <LockIcon size={16} />
        <span>{ban ? 'Conta banida' : 'Conta suspensa'}</span>
      </div>
      <div style={s.reasonLabel}>Motivo</div>
      <div style={s.reason}>{sanction.reason}</div>
      <div style={s.when}>
        {ban
          ? 'O banimento é permanente.'
          : sanction.expires_at
            ? <>Você pode entrar de novo em <strong>{fmtDateTime(sanction.expires_at)}</strong> ({remaining(sanction.expires_at)}).</>
            : 'A suspensão continua até a equipe retirar.'}
      </div>
    </div>
  );
}

/** Tela que substitui o app inteiro quando a conta está suspensa ou banida. */
export function BlockedScreen({ sanction, onLogout, onRetry }) {
  // Suspensão acabou com o app aberto: tenta voltar sozinho
  useEffect(() => {
    if (!sanction.expires_at) return undefined;
    const t = setTimeout(onRetry, Math.max(1000, Math.min(sanction.expires_at - Date.now() + 1500, 2 ** 31 - 1)));
    return () => clearTimeout(t);
  }, [sanction, onRetry]);
  return (
    <div style={s.wrap} data-blocked-screen>
      <SpaceBackground />
      <div style={s.card}>
        <div style={s.brand}><BattleCordMark size={28} /><span style={s.brandName}>BattleCord</span></div>
        <h1 style={s.title}>{sanction.type === 'ban' ? 'Sua conta foi banida' : 'Sua conta está suspensa'}</h1>
        <p style={s.sub}>A equipe do BattleCord aplicou essa punição por quebra das regras da plataforma.</p>
        <SanctionCard sanction={sanction} />
        <p style={s.help}>Acha que foi um engano? Fale com a equipe pelo site do BattleCord informando o seu nome#tag.</p>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" style={{ ...ui.btnPrimary, flex: 1 }} onClick={onLogout}>Sair desta conta</button>
          {sanction.type !== 'ban' && <button type="button" style={ui.btnGhost} onClick={onRetry}>Tentar de novo</button>}
        </div>
      </div>
    </div>
  );
}

/** Aviso da equipe: aparece por cima de tudo até a pessoa confirmar que leu. */
export function WarningModal({ warning, onAck }) {
  const [busy, setBusy] = useState(false);
  return (
    <div style={{ ...ui.overlay, zIndex: 400 }} data-warning-modal>
      <div style={{ ...ui.modal, maxWidth: 440, padding: 26 }} role="alertdialog" aria-labelledby="warn-title">
        <div style={s.warnIcon}><AlertIcon size={22} /></div>
        <h2 id="warn-title" style={{ ...s.title, color: 'var(--text-hi)', marginTop: 14 }}>Você recebeu um aviso</h2>
        <p style={{ ...s.sub, color: 'var(--text-mid)' }}>A equipe do BattleCord registrou um aviso na sua conta em {fmtDateTime(warning.created_at)}.</p>
        <div style={{ ...s.sanction, background: 'var(--bg-elevated)', borderColor: 'color-mix(in srgb, var(--warn) 45%, transparent)' }}>
          <div style={{ ...s.reasonLabel, color: 'var(--text-low)' }}>Motivo</div>
          <div style={{ ...s.reason, color: 'var(--text-hi)' }}>{warning.reason}</div>
        </div>
        <p style={{ ...s.help, color: 'var(--text-low)' }}>Novos avisos podem virar silenciamento, suspensão ou banimento.</p>
        <button type="button" style={{ ...ui.btnPrimary, width: '100%' }} disabled={busy} onClick={async () => { setBusy(true); await onAck(warning.id); setBusy(false); }}>
          Entendi
        </button>
      </div>
    </div>
  );
}

const s = {
  wrap: {
    position: 'relative', overflow: 'hidden', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
    background: 'radial-gradient(ellipse at 50% 40%, #1A0F1A 0%, #0D0A14 45%, #06060C 100%)',
    '--text-hi': '#F3EEF5', '--text-mid': '#C3B6C8', '--text-low': '#8E8098',
    '--bg-elevated': 'rgba(20,12,24,0.55)', '--border': 'rgba(190,120,150,0.22)', '--accent': '#1E7BFF', '--accent-contrast': '#FFFFFF',
  },
  card: {
    position: 'relative', zIndex: 2, width: 440, maxWidth: '100%', borderRadius: 22, padding: 30,
    background: 'linear-gradient(180deg, rgba(36,22,40,0.78), rgba(18,12,24,0.84))', backdropFilter: 'blur(18px)',
    border: '1px solid rgba(240,100,120,0.3)', boxShadow: '0 30px 80px rgba(0,0,0,0.5)',
  },
  brand: { display: 'flex', alignItems: 'center', gap: 10, marginBottom: 18 },
  brandName: { fontSize: 18, fontWeight: 750, color: 'var(--text-hi)', letterSpacing: -0.4 },
  title: { fontSize: 21, fontWeight: 750, color: 'var(--text-hi)', margin: '0 0 6px', letterSpacing: -0.3 },
  sub: { fontSize: 13.5, color: 'var(--text-mid)', margin: '0 0 16px', lineHeight: 1.55 },
  sanction: { border: '1px solid rgba(240,100,120,0.35)', background: 'rgba(240,80,100,0.08)', borderRadius: 16, padding: '14px 16px', margin: '0 0 14px' },
  sanctionHead: { display: 'flex', alignItems: 'center', gap: 8, color: '#FF8A9A', fontWeight: 700, fontSize: 14, marginBottom: 10 },
  reasonLabel: { fontSize: 12, color: 'var(--text-low)', marginBottom: 3 },
  reason: { fontSize: 14.5, color: 'var(--text-hi)', lineHeight: 1.5, whiteSpace: 'pre-wrap', wordBreak: 'break-word' },
  when: { fontSize: 13, color: 'var(--text-mid)', marginTop: 10, lineHeight: 1.5 },
  help: { fontSize: 12.5, color: 'var(--text-low)', lineHeight: 1.55, margin: '0 0 16px' },
  warnIcon: { width: 46, height: 46, borderRadius: 23, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'color-mix(in srgb, var(--warn) 18%, transparent)', color: 'var(--warn)' },
};
