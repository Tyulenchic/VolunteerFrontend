import { apiClient } from './client';
import type { Paged } from '../types/organization';

/** Кого можно пригласить: participant — уже участник, pending — заявка ждёт решения, invited / declined — приглашение отправлено / отклонено. */
export type CandidateState = 'participant' | 'pending' | 'invited' | 'declined' | null;
export interface InviteCandidate { id: string; name: string; email: string; state: CandidateState; }

export interface Invitation {
  id: string; status: 'Pending' | 'Accepted' | 'Declined';
  eventId: string; eventTitle: string; invitedByName: string | null; createdAt: string;
  /** Задачи, на которые человек уже отмечался (после принятия). */
  wishedTaskIds: string[] | null;
}

export const invitationsApi = {
  candidates: async (eventId: string, params: { search?: string; skip?: number; take?: number }) =>
    (await apiClient.get<Paged<InviteCandidate>>(`/api/coordination/events/${eventId}/invite-candidates`, { params })).data,
  invite: async (eventId: string, userIds: string[]) =>
    (await apiClient.post<{ invited: number }>(`/api/coordination/events/${eventId}/invitations`, { userIds })).data.invited,
  get: async (id: string) => (await apiClient.get<Invitation>(`/api/invitations/${id}`)).data,
  accept: async (id: string, taskIds: string[]) =>
    (await apiClient.post<{ assignedTaskIds: string[] }>(`/api/invitations/${id}/accept`, { taskIds })).data,
  decline: async (id: string) => { await apiClient.post(`/api/invitations/${id}/decline`); },
};
