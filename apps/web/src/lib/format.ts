import type { CallView } from '@opencall/contracts';
import type { Language, T } from './i18n';

/** 65 -> "1:05" */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
}

/** 4000 -> "1 h 07" ; 125 -> "2 min 05" */
export function duration(seconds: number): string {
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')}`;
  return `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`;
}

export function when(iso: string, language: Language): string {
  const date = new Date(iso);
  const today = new Date();
  const time = date.toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' });
  if (date.toDateString() === today.toDateString()) return time;
  const sameYear = date.getFullYear() === today.getFullYear();
  return date.toLocaleDateString(language, {
    day: 'numeric',
    month: 'short',
    year: sameYear ? undefined : 'numeric',
  });
}

export const fullDate = (iso: string, language: Language) =>
  new Date(iso).toLocaleString(language, { dateStyle: 'full', timeStyle: 'short' });

export function outcomeLabel(call: CallView, t: T): string {
  switch (call.outcome) {
    case 'answered':
      return call.direction === 'inbound' ? t('Answered', 'Répondu') : t('Reached', 'Joint');
    case 'missed':
      if (call.missedReason === 'out_of_hours') return t('Missed, closed', 'Manqué, fermé');
      if (call.missedReason === 'no_agent')
        return t('Missed, nobody available', 'Manqué, personne disponible');
      return t('Missed', 'Manqué');
    case 'voicemail':
      return t('Voicemail', 'Message vocal');
    case 'busy':
      return t('Busy', 'Occupé');
    case 'no_answer':
      return t('No answer', 'Sans réponse');
    case 'invalid_number':
      return t('Invalid number', 'Numéro invalide');
    case 'cancelled':
      return t('Cancelled', 'Annulé');
    case 'failed':
      return t('Failed', 'Échec');
    default:
      return t('In progress', 'En cours');
  }
}
export const needsAttention = (call: CallView) =>
  call.direction === 'inbound' && (call.outcome === 'missed' || call.outcome === 'voicemail');
