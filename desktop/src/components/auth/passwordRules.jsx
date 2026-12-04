import React from 'react';
// Mesmas regras do servidor (authRoutes.passwordProblem) — o servidor confere de novo.
export const MIN_PASSWORD = 8;

export function passwordIssue(p, { username, email } = {}) {
  const s = String(p || '');
  if (s.length < MIN_PASSWORD) return `A senha precisa ter pelo menos ${MIN_PASSWORD} caracteres.`;
  if ([username, email, (email || '').split('@')[0]].filter(Boolean).some((x) => s.toLowerCase() === String(x).toLowerCase())) return 'A senha não pode ser igual ao seu nome ou e-mail.';
  if (/^(\d)\1+$|^(12345678|123456789|1234567890|password|qwerty123|abcdefgh)$/i.test(s)) return 'Essa senha é fácil demais de adivinhar.';
  return '';
}

/** 0 a 4 + texto, pra barrinha de força. */
export function passwordStrength(p) {
  const s = String(p || '');
  if (!s) return { score: 0, label: '' };
  let score = 0;
  if (s.length >= MIN_PASSWORD) score++;
  if (s.length >= 12) score++;
  if (/[a-z]/.test(s) && /[A-Z]/.test(s)) score++;
  if (/\d/.test(s) && /[^a-zA-Z0-9]/.test(s)) score++;
  if (passwordIssue(s)) score = Math.min(score, 1);
  return { score, label: ['Fraca', 'Fraca', 'Razoável', 'Boa', 'Forte'][score] };
}

export function StrengthBar({ password }) {
  const { score, label } = passwordStrength(password);
  if (!password) return null;
  const color = ['#F87171', '#F87171', '#F0B429', '#34D399', '#22C55E'][score];
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8 }} data-strength={score}>
      <div style={{ flex: 1, display: 'flex', gap: 4 }}>
        {[1, 2, 3, 4].map((i) => <span key={i} style={{ flex: 1, height: 4, borderRadius: 4, background: i <= Math.max(score, 1) ? color : 'var(--border)' }} />)}
      </div>
      <span style={{ fontSize: 12, color, fontWeight: 650, minWidth: 58, textAlign: 'right' }}>{label}</span>
    </div>
  );
}
