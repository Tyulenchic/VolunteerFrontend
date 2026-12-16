import { apiClient } from './client';
import type { EventListResponseDto, EventResponseDto, EventCategory } from '../types/event';

export interface PublicTask {
  id: string; title: string; description: string | null; direction: string | null; city: string | null; district: string | null;
  startsAt?: string | null; dueAt: string | null; status: 'Published' | 'InProgress' | 'Completed'; teamName: string | null;
  volunteersNeeded: number | null; assigned: number; freeSeats: number | null;
}
export interface PublicEventTasks { tasks: PublicTask[]; bring: { id: string; name: string; quantity: string | null }[] }

export const publicEventsApi = {
  getActual: async (skip = 0, take = 20, category?: EventCategory): Promise<EventListResponseDto> => {
    const { data } = await apiClient.get<EventListResponseDto>('/api/events/actual', {
      params: { skip, take, ...(category ? { ctg: category } : {}) },
    });
    return data;
  },
  /** Недавно завершённые мероприятия («чем занимаются волонтёры»); давно прошедшие уходят в архив и здесь не видны. */
  getCompleted: async (skip = 0, take = 20, category?: EventCategory): Promise<EventListResponseDto> => {
    const { data } = await apiClient.get<EventListResponseDto>('/api/events/completed', {
      params: { skip, take, ...(category ? { ctg: category } : {}) },
    });
    return data;
  },
  /** Опубликованные задачи мероприятия и «Что взять с собой»: черновики и отменённые задачи не приходят. */
  tasks: async (id: string): Promise<PublicEventTasks> => (await apiClient.get<PublicEventTasks>(`/api/events/${id}/tasks`)).data,
  getById: async (id: string): Promise<EventResponseDto> => {
    const { data } = await apiClient.get<EventResponseDto>(`/api/events/${id}`);
    return data;
  },
};
