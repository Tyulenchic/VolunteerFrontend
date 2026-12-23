import type { ParticipationResponseDto } from '../types/event';

/**
 * Сообщение после подачи заявки. На повторную подачу сервер отвечает успехом и прежней заявкой:
 * если организатор её уже отклонил, «Заявка подана» было бы неправдой (NEW-13).
 */
export function applyNote(p: ParticipationResponseDto, submitted: string): { text: string; type: 'success' | 'info' } {
  if (p.status !== 'Rejected') return { text: submitted, type: 'success' };
  return { text: `Организатор уже отклонил вашу заявку на это мероприятие${p.adminComment ? `: ${p.adminComment}` : '.'}`, type: 'info' };
}
