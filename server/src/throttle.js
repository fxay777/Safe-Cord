// Limite de tentativas em memória (sem Redis): conta falhas por chave numa janela de tempo.
// Usado no login (por conta e por IP) e no "Esqueci minha senha" (por IP).
// Se um dia rodar mais de um servidor, troque por Redis — a interface é a mesma.
class Throttle {
  constructor({ max, windowMs }) { this.max = max; this.windowMs = windowMs; this.hits = new Map(); }
  _list(key) {
    const now = Date.now();
    const list = (this.hits.get(key) || []).filter((t) => now - t < this.windowMs);
    if (list.length) this.hits.set(key, list); else this.hits.delete(key);
    return list;
  }
  /** Segundos até liberar, ou 0 se pode tentar. */
  blockedFor(key) {
    const list = this._list(key);
    if (list.length < this.max) return 0;
    return Math.ceil((list[0] + this.windowMs - Date.now()) / 1000);
  }
  hit(key) { const list = this._list(key); list.push(Date.now()); this.hits.set(key, list); }
  reset(key) { this.hits.delete(key); }
}

const N = (v, d) => (Number.isFinite(Number(v)) && v !== undefined && v !== '' ? Number(v) : d);
const WINDOW = 15 * 60 * 1000;
const loginByAccount = new Throttle({ max: N(process.env.LOGIN_MAX_FAILS, 8), windowMs: WINDOW });
const loginByIp = new Throttle({ max: N(process.env.LOGIN_MAX_FAILS_IP, 40), windowMs: WINDOW });
const recoveryByIp = new Throttle({ max: N(process.env.RECOVERY_MAX_PER_IP, 10), windowMs: 60 * 60 * 1000 });

// Limpa chaves velhas de vez em quando pra memória não crescer
setInterval(() => { for (const t of [loginByAccount, loginByIp, recoveryByIp]) for (const k of [...t.hits.keys()]) t._list(k); }, 10 * 60 * 1000).unref();

const clientIp = (req) => req.ip || req.socket?.remoteAddress || 'desconhecido';
const waitText = (s) => (s >= 90 ? `${Math.ceil(s / 60)} minutos` : `${s} segundos`);

module.exports = { Throttle, loginByAccount, loginByIp, recoveryByIp, clientIp, waitText };
