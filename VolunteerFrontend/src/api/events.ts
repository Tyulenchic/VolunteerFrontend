import { apiClient } from './client';
import type {
  EventListResponseDto, EventResponseDto,
  CreateEventDto, UpdateEventDto,
  ParticipationResponseDto,
  EventStatus,
} from '../types/event';

export const eventsApi = {
  // ── Any authenticated user ────────────────────────────────────────────────
  getAll: async (skip = 0, take = 20, status?: EventStatus): Promise<EventListResponseDto> => {
    const { data } = await apiClient.get<EventListResponseDto>('/api/events', {
      params: { skip, take, ...(status ? { status } : {}) },
    });
    return data;
  },
  getById: async (id: string): Promise<EventResponseDto> => {
    const { data } = await apiClient.get<EventResponseDto>(`/api/events/${id}`);
    return data;
  },

  // ── Volunteer actions ─────────────────────────────────────────────────────
  /** taskIds — задачи, которые волонтёр хотел бы выполнять: только пожелание, его видят организаторы. */
  apply: async (eventId: string, taskIds: string[] = []): Promise<ParticipationResponseDto> => {
    const { data } = await apiClient.post<ParticipationResponseDto>(`/api/events/${eventId}/apply`, taskIds.length > 0 ? { taskIds } : undefined);
    return data;
  },
  withdraw: async (participationId: string): Promise<void> => {
    await apiClient.delete(`/api/participations/${participationId}`);
  },
  /** Отказ от участия (заявка на рассмотрении или принятая); причина необязательна и видна организаторам и администраторам. */
  cancelParticipation: async (participationId: string, reason?: string): Promise<void> => {
    await apiClient.post(`/api/participations/${participationId}/cancel`, { reason: reason || null });
  },
  getMyParticipations: async (): Promise<ParticipationResponseDto[]> => {
    const { data } = await apiClient.get<ParticipationResponseDto[]>('/api/users/me/participations');
    return data;
  },

  // ── Admin/Organizer CRUD ──────────────────────────────────────────────────
  create: async (dto: CreateEventDto): Promise<EventResponseDto> => {
    const { data } = await apiClient.post<EventResponseDto>('/api/events', dto);
    return data;
  },
  update: async (id: string, dto: UpdateEventDto): Promise<EventResponseDto> => {
    const { data } = await apiClient.put<EventResponseDto>(`/api/events/${id}`, dto);
    return data;
  },
  delete: async (id: string): Promise<void> => {
    await apiClient.delete(`/api/events/${id}`);
  },

  // ── Image management (Admin/Organizer) ────────────────────────────────────
  uploadImage: async (id: string, file: File): Promise<EventResponseDto> => {
    const form = new FormData();
    form.append('file', file);
    const { data } = await apiClient.post<EventResponseDto>(`/api/events/${id}/image`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return data;
  },
  deleteImage: async (id: string): Promise<void> => {
    await apiClient.delete(`/api/events/${id}/image`);
  },

  // ── Status transitions ────────────────────────────────────────────────────
  publish: async (id: string): Promise<void> => {
    await apiClient.post(`/api/events/${id}/publish`);
  },
  cancel: async (id: string): Promise<void> => {
    await apiClient.post(`/api/events/${id}/cancel`);
  },
  complete: async (id: string): Promise<void> => {
    await apiClient.post(`/api/events/${id}/complete`);
  },
};