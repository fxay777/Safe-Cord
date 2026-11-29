import React from 'react';
import { resolveAssetUrl } from '../api';
import { ShieldCheckIcon, CrownIcon, StarIcon, DiamondIcon, RocketIcon, HeartIcon, WandIcon, GameControllerIcon, MusicIcon, SparklesIcon, BugIcon, TicketIcon, CheckIcon, BoltIcon } from './Icons';

// Ícones prontos pra cargos (SVG, nada de emoji). A chave é o que fica salvo no servidor.
export const ROLE_ICONS = [
  ['shield', 'Escudo', ShieldCheckIcon], ['bolt', 'Raio', BoltIcon], ['crown', 'Coroa', CrownIcon], ['star', 'Estrela', StarIcon],
  ['diamond', 'Diamante', DiamondIcon], ['rocket', 'Foguete', RocketIcon], ['heart', 'Coração', HeartIcon], ['wand', 'Varinha', WandIcon],
  ['game', 'Controle', GameControllerIcon], ['music', 'Música', MusicIcon], ['sparkles', 'Brilho', SparklesIcon], ['bug', 'Inseto', BugIcon],
  ['ticket', 'Ticket', TicketIcon], ['verified', 'Verificado', CheckIcon],
];
const BY_KEY = Object.fromEntries(ROLE_ICONS.map(([k, , I]) => [k, I]));

export default function RoleIcon({ icon, color, size = 13, title, style }) {
  if (typeof icon === 'string' && icon.startsWith('emoji:')) {
    return <span title={title} style={{ fontFamily: 'var(--font-emoji)', fontSize: size + 1, lineHeight: 1, flexShrink: 0, ...style }} data-role-icon-emoji>{icon.slice(6)}</span>;
  }
  if (typeof icon === 'string' && icon.startsWith('/uploads/')) {
    return <img src={resolveAssetUrl(icon)} alt="" title={title} style={{ width: size + 3, height: size + 3, objectFit: 'contain', flexShrink: 0, ...style }} data-role-icon-img />;
  }
  const I = BY_KEY[icon];
  if (!I) return null;
  return <I size={size} style={{ color: color || 'currentColor', flexShrink: 0, ...style }} title={title} />;
}

export const NO_COLOR = '#99AAB5'; // cargo "sem cor" (o nome fica na cor normal)
const sorted = (roles = []) => [...roles].sort((a, b) => (b.position ?? 0) - (a.position ?? 0));
/** Cor do nome = cargo mais alto que tem cor. */
export function nameColorOf(roles) {
  return sorted(roles).find((r) => r.color && r.color.toLowerCase() !== NO_COLOR.toLowerCase())?.color || null;
}
/** Grupo na lista de membros = cargo mais alto marcado "exibir separado". */
export function hoistRoleOf(roles) {
  return sorted(roles).find((r) => r.hoist) || null;
}
/** Ícone mostrado ao lado do nome = cargo mais alto que tem ícone. */
export function iconRoleOf(roles) {
  return sorted(roles).find((r) => r.icon) || null;
}
