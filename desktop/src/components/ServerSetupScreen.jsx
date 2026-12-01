import React, { useState } from 'react';
import BattleCordMark from './BattleCordMark';
import { connectToServer } from '../api';

// Aparece só no app instalado quando ele não veio com o endereço do servidor (ainda sem domínio).
export default function ServerSetupScreen() {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try { await connectToServer(value); } catch (err) { setError(err.message); setBusy(false); }
  }

  return (
    <div style={st.page} data-server-setup>
      <form style={st.card} onSubmit={submit}>
        <BattleCordMark size={64} style={{ margin: '0 auto 18px' }} />
        <h1 style={st.title}>Conectar a um servidor</h1>
        <p style={st.text}>Digite o endereço do servidor BattleCord. Você só precisa fazer isso uma vez.</p>
        <label style={st.label} htmlFor="server-url">Endereço do servidor</label>
        <input
          id="server-url"
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="ex.: battlecord.com.br ou 192.168.0.10:4000"
          style={st.input}
          spellCheck={false}
          autoCapitalize="off"
          data-server-input
        />
        {error && <div style={st.error} role="alert">{error}</div>}
        <button type="submit" disabled={busy || !value.trim()} style={{ ...st.button, opacity: busy || !value.trim() ? 0.6 : 1 }} data-server-connect>
          {busy ? 'Conectando…' : 'Conectar'}
        </button>
      </form>
    </div>
  );
}

const st = {
  page: { minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, background: 'radial-gradient(60% 50% at 50% 0%, rgba(30,123,255,0.22), transparent 70%), var(--bg-app, #0A1330)', color: 'var(--text-hi, #F3F6FF)' },
  card: { width: 'min(440px, 100%)', padding: '36px 32px', borderRadius: 24, background: 'var(--bg-surface, #101D45)', border: '1px solid var(--border, rgba(150,175,255,0.16))', boxShadow: '0 30px 80px rgba(0,0,0,0.45)', display: 'flex', flexDirection: 'column', textAlign: 'center' },
  title: { fontSize: 23, fontWeight: 800, margin: 0 },
  text: { fontSize: 14.5, color: 'var(--text-mid, #A7B3DA)', margin: '8px 0 22px', lineHeight: 1.5 },
  label: { fontSize: 12.5, fontWeight: 700, color: 'var(--text-mid, #A7B3DA)', textAlign: 'left', marginBottom: 6 },
  input: { padding: '12px 14px', borderRadius: 12, border: '1px solid var(--border, rgba(150,175,255,0.2))', background: 'var(--bg-elevated, #16285C)', color: 'inherit', fontSize: 15, fontFamily: 'inherit', outline: 'none' },
  error: { marginTop: 10, fontSize: 13, color: '#F87171', textAlign: 'left', lineHeight: 1.45 },
  button: { marginTop: 16, padding: '13px 16px', borderRadius: 12, border: 'none', background: 'var(--accent, #1E7BFF)', color: '#fff', fontSize: 15, fontWeight: 750, cursor: 'pointer' },
};
