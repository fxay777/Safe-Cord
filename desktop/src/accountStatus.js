import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

// Situação da própria conta: avisos pendentes, silenciada até quando, se é da equipe
// e se foi suspensa/banida (aí o app inteiro troca pela tela de bloqueio).
export const AccountStatusContext = createContext({ mute: null, staff: null });
export const useAccountStatus = () => useContext(AccountStatusContext);

export const fmtDateTime = (ms) => new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export function muteText(mute) {
  if (!mute) return '';
  return `Sua conta está silenciada até ${fmtDateTime(mute.expires_at)} e não pode enviar mensagens. Motivo: ${mute.reason}`;
}

export function useAccountStatusState(api, socket, token, onSessionRevoked) {
  const revokedRef = useRef(onSessionRevoked);
  revokedRef.current = onSessionRevoked;
  const [mute, setMute] = useState(null);
  const [warnings, setWarnings] = useState([]);
  const [staff, setStaff] = useState(null);
  const [block, setBlock] = useState(null);

  const refresh = useCallback(() => {
    if (!token) return;
    api.get('/account/status').then(({ data }) => {
      setMute(data.mute); setWarnings(data.warnings || []); setStaff(data.staff || null);
    }).catch(() => {});
  }, [api, token]);

  useEffect(() => { setBlock(null); setMute(null); setWarnings([]); setStaff(null); refresh(); }, [refresh]);

  // Qualquer resposta "conta bloqueada" da API troca o app pela tela de bloqueio
  useEffect(() => {
    const id = api.interceptors.response.use((r) => r, (err) => {
      const d = err?.response?.data;
      if (err?.response?.status === 403 && d?.code === 'ACCOUNT_BLOCKED') setBlock(d.sanction || { type: 'suspend', reason: d.error });
      // Senha trocada (em outro aparelho ou pelo "Esqueci minha senha"): este login não vale mais
      if (err?.response?.status === 401 && d?.code === 'SESSION_REVOKED') revokedRef.current?.(d.error);
      return Promise.reject(err);
    });
    return () => api.interceptors.response.eject(id);
  }, [api]);

  // Silenciar passa sozinho quando acaba o prazo
  useEffect(() => {
    if (!mute?.expires_at) return undefined;
    const t = setTimeout(refresh, Math.max(1000, Math.min(mute.expires_at - Date.now() + 500, 2 ** 31 - 1)));
    return () => clearTimeout(t);
  }, [mute, refresh]);

  useEffect(() => {
    if (!socket) return undefined;
    const onBlocked = (s) => setBlock(s);
    const onRestr = ({ mute: m }) => setMute(m || null);
    const onWarn = (w) => setWarnings((prev) => (prev.some((x) => x.id === w.id) ? prev : [...prev, w]));
    // conexão recusada por bloqueio: pergunta à API, que devolve o motivo (o interceptor acima pega)
    const onConnErr = (e) => { if (e?.message === 'account_blocked' || e?.message === 'session_revoked') api.get('/auth/me').catch(() => {}); };
    socket.on('account:blocked', onBlocked);
    socket.on('account:restrictions', onRestr);
    socket.on('account:warning', onWarn);
    socket.on('connect_error', onConnErr);
    return () => {
      socket.off('account:blocked', onBlocked); socket.off('account:restrictions', onRestr);
      socket.off('account:warning', onWarn); socket.off('connect_error', onConnErr);
    };
  }, [socket, api]);

  const ackWarning = useCallback(async (id) => {
    setWarnings((prev) => prev.filter((w) => w.id !== id));
    try { await api.post(`/account/warnings/${id}/ack`); } catch { /* aparece de novo na próxima abertura */ }
  }, [api]);

  // "Tentar de novo" na tela de bloqueio: se a API já deixa passar, volta pro app
  const retry = useCallback(async () => {
    try { await api.get('/auth/me'); setBlock(null); refresh(); if (socket && !socket.connected) socket.connect(); } catch { /* continua bloqueado */ }
  }, [api, socket, refresh]);

  return { mute, warnings, staff, block, ackWarning, refresh, retry };
}
