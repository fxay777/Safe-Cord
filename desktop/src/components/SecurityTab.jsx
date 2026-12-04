import React, { useState } from 'react';
import { CheckIcon, AlertIcon, MailIcon, LockIcon } from './Icons';
import { passwordIssue, StrengthBar } from './auth/passwordRules';

// Configurações → Segurança: e-mail da conta e senha.
export default function SecurityTab({ api, user, onPasswordChanged, onUserUpdated }) {
  return (
    <div>
      <h3 style={s.title}>Segurança</h3>
      <EmailBlock api={api} user={user} onUserUpdated={onUserUpdated} />
      <PasswordBlock api={api} user={user} onPasswordChanged={onPasswordChanged} />
    </div>
  );
}

function EmailBlock({ api, user, onUserUpdated }) {
  const [editing, setEditing] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function save(e) {
    e.preventDefault();
    setError(''); setBusy(true);
    try {
      const { data } = await api.put('/auth/me/email', { email: email.trim(), password });
      // e-mail novo fica "não confirmado" → o app pede o código antes de continuar
      onUserUpdated(data.user, data.devCode);
    } catch (err) {
      setError(err.response?.data?.error || 'Não foi possível trocar o e-mail');
      setBusy(false);
    }
  }

  return (
    <section style={s.block} data-security-email>
      <div style={s.row}>
        <span style={s.icon}><MailIcon size={16} /></span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={s.label}>E-mail</div>
          <div style={s.value}>{user?.email || 'Nenhum e-mail'}</div>
          <div style={{ ...s.state, color: user?.email_verified ? 'var(--success, #34D399)' : 'var(--warn, #F0B429)' }}>
            {user?.email_verified ? <><CheckIcon size={12} /> Confirmado</> : <><AlertIcon size={12} /> Ainda não confirmado</>}
          </div>
        </div>
        {!editing && <button type="button" style={s.btnGhost} onClick={() => setEditing(true)}>Trocar e-mail</button>}
      </div>
      {editing && (
        <form onSubmit={save} style={s.form}>
          <input style={s.input} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Novo e-mail" autoFocus />
          {user?.email_verified && <input style={s.input} type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Sua senha atual" autoComplete="current-password" />}
          <div style={s.help}>Vamos mandar um código para o novo e-mail. Até você confirmar, a conta fica como não confirmada.</div>
          {error && <div style={s.error}>{error}</div>}
          <div style={s.actions}>
            <button type="button" style={s.btnGhost} onClick={() => { setEditing(false); setError(''); }}>Cancelar</button>
            <button type="submit" style={s.btnPrimary} disabled={busy || !email.trim()}>{busy ? 'Enviando…' : 'Enviar código'}</button>
          </div>
        </form>
      )}
    </section>
  );
}

function PasswordBlock({ api, user, onPasswordChanged }) {
  const [editing, setEditing] = useState(false);
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function save(e) {
    e.preventDefault();
    setError('');
    const weak = passwordIssue(password, { username: user?.username, email: user?.email });
    if (weak) return setError(weak);
    if (password !== confirm) return setError('As duas senhas novas não são iguais.');
    setBusy(true);
    try {
      const { data } = await api.put('/auth/me/password', { current, password });
      onPasswordChanged(data.token, data.user);
      setDone(true); setEditing(false); setCurrent(''); setPassword(''); setConfirm('');
    } catch (err) {
      setError(err.response?.data?.error || 'Não foi possível trocar a senha');
    } finally { setBusy(false); }
  }

  return (
    <section style={s.block} data-security-password>
      <div style={s.row}>
        <span style={s.icon}><LockIcon size={16} /></span>
        <div style={{ flex: 1 }}>
          <div style={s.label}>Senha</div>
          <div style={s.help}>{done ? 'Senha alterada. Os outros aparelhos foram desconectados e mandamos um aviso por e-mail.' : 'Trocar a senha desconecta todos os outros aparelhos da sua conta.'}</div>
        </div>
        {!editing && <button type="button" style={s.btnGhost} onClick={() => { setEditing(true); setDone(false); }} data-change-password>Trocar senha</button>}
      </div>
      {editing && (
        <form onSubmit={save} style={s.form}>
          <input style={s.input} type="password" value={current} onChange={(e) => setCurrent(e.target.value)} placeholder="Senha atual" autoComplete="current-password" autoFocus data-current-password />
          <div>
            <input style={s.input} type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Senha nova (mín. 8 caracteres)" autoComplete="new-password" data-new-password />
            <StrengthBar password={password} />
          </div>
          <input style={s.input} type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Repita a senha nova" autoComplete="new-password" data-confirm-password />
          {error && <div style={s.error}>{error}</div>}
          <div style={s.actions}>
            <button type="button" style={s.btnGhost} onClick={() => { setEditing(false); setError(''); }}>Cancelar</button>
            <button type="submit" style={s.btnPrimary} disabled={busy || !current || !password} data-save-password>{busy ? 'Salvando…' : 'Salvar senha'}</button>
          </div>
        </form>
      )}
    </section>
  );
}

const s = {
  title: { fontFamily: 'var(--font-display)', fontSize: 20, fontWeight: 700, margin: '0 0 16px', color: 'var(--text-hi)' },
  block: { border: '1px solid var(--border)', background: 'var(--bg-elevated)', borderRadius: 16, padding: 16, marginBottom: 12 },
  row: { display: 'flex', alignItems: 'flex-start', gap: 12 },
  icon: { width: 34, height: 34, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-surface)', color: 'var(--text-mid)', flexShrink: 0 },
  label: { fontSize: 13, fontWeight: 650, color: 'var(--text-hi)' },
  value: { fontSize: 13.5, color: 'var(--text-mid)', marginTop: 2, wordBreak: 'break-all' },
  state: { display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 600, marginTop: 4 },
  help: { fontSize: 12.5, color: 'var(--text-low)', lineHeight: 1.5, marginTop: 2 },
  form: { display: 'flex', flexDirection: 'column', gap: 10, marginTop: 14, paddingLeft: 46 },
  input: { width: '100%', boxSizing: 'border-box', background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: 11, padding: '10px 12px', color: 'var(--text-hi)', fontSize: 14, outline: 'none', fontFamily: 'inherit' },
  error: { fontSize: 12.5, color: 'var(--danger)', background: 'color-mix(in srgb, var(--danger) 10%, transparent)', borderRadius: 10, padding: '8px 11px' },
  actions: { display: 'flex', justifyContent: 'flex-end', gap: 8 },
  btnGhost: { border: '1px solid var(--border)', background: 'var(--bg-surface)', color: 'var(--text-hi)', fontWeight: 600, fontSize: 13, padding: '8px 13px', borderRadius: 11, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' },
  btnPrimary: { border: 'none', background: 'var(--accent)', color: 'var(--accent-contrast, #fff)', fontWeight: 650, fontSize: 13, padding: '8px 15px', borderRadius: 11, cursor: 'pointer', fontFamily: 'inherit' },
};
