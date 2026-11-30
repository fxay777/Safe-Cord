import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Estado da música da call em que você está. O servidor manda "a música X começou no instante T"
 * (relógio dele); a gente mede a diferença pro nosso relógio e calcula onde o vídeo deveria estar.
 */
export default function useRoomMusic(socket, roomId) {
  const [state, setState] = useState(null);
  const [canControl, setCanControl] = useState(false);
  const [notice, setNotice] = useState('');
  const offsetRef = useRef(0); // serverNow - localNow

  const measureClock = useCallback(() => {
    if (!socket) return;
    const t0 = Date.now();
    socket.emit('music:time', null, (r) => {
      const t1 = Date.now();
      if (r?.now && t1 - t0 < 3000) offsetRef.current = r.now - (t0 + t1) / 2;
    });
  }, [socket]);

  useEffect(() => {
    setState(null); setCanControl(false);
    if (!socket || !roomId) return undefined;
    measureClock();
    const t = setInterval(measureClock, 60000);
    socket.emit('music:get', null, (r) => { if (r?.state) { setState(r.state); setCanControl(Boolean(r.canControl)); } });
    const onState = (s) => { if (s.roomId === roomId) setState(s); };
    const onNotice = ({ message }) => { setNotice(message); setTimeout(() => setNotice(''), 5000); };
    socket.on('music:state', onState);
    socket.on('music:notice', onNotice);
    return () => { clearInterval(t); socket.off('music:state', onState); socket.off('music:notice', onNotice); };
  }, [socket, roomId, measureClock]);

  /** Onde o vídeo deveria estar agora (segundos). */
  const expectedPosition = useCallback(() => {
    if (!state?.current) return 0;
    if (state.paused) return state.position;
    return Math.max(0, (Date.now() + offsetRef.current - state.startedAt) / 1000);
  }, [state]);
  /** Milissegundos até a música começar (a folga inicial). */
  const msUntilStart = useCallback(() => (state?.current && !state.paused ? state.startedAt - (Date.now() + offsetRef.current) : 0), [state]);

  const call = (event, payload) => new Promise((resolve) => {
    if (!socket) return resolve({ error: 'Sem conexão' });
    socket.emit(event, payload, (r) => resolve(r || {}));
  });
  return {
    state, canControl, notice, expectedPosition, msUntilStart,
    add: (input) => call('music:add', { input }),
    control: (action, extra = {}) => call('music:control', { action, ...extra }),
    voteSkip: () => call('music:vote-skip', null),
    reportEnded: (itemId) => socket?.emit('music:ended', { itemId }),
    reportDuration: (itemId, duration) => socket?.emit('music:duration', { itemId, duration }),
    reportError: (itemId, code) => socket?.emit('music:error', { itemId, code }),
    reportMeta: (itemId, title, author) => socket?.emit('music:meta', { itemId, title, author }),
  };
}
