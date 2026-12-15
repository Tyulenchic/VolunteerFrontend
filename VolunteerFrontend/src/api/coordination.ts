import { apiClient } from './client';
import { downloadFile } from '../utils/downloadFile';
import type {
  Board, CoordinationEvent, HelpRequest, HelpRequestForm, HelpRequestStatus, HelpRequestStatusCounts, MyWork, ReportData, Volunteer,
  TaskLifecycle, VolunteerDetail,
} from '../types/coordination';
import type { Paged } from '../types/organization';

export interface TeamInput {
  name: string; direction: string | null; description: string | null; leaderId: string | null; memberIds?: string[];
  city?: string | null; district?: string | null;
}
export interface TaskInput {
  title: string; description: string | null; direction: string | null; teamId: string | null;
  responsibleId: string | null; startsAt?: string | null; dueAt: string | null; assigneeIds?: string[];
  /** Только для новой задачи: черновик (по умолчанию) или сразу опубликованная. */
  status?: 'Draft' | 'Published';
  city?: string | null; district?: string | null;
}
export interface NeedInput {
  name: string; unit: string; quantityNeeded: number; quantityReceived: number; note: string | null; responsibleId: string | null;
}
export interface ReportFilter { organizationId?: string; from?: string; to?: string; }
export type ExportFormat = 'xlsx' | 'pdf' | 'docx' | 'txt';

const BASE = '/api/coordination';

/** Пустые поля фильтра не отправляются: сервер отличает «не задано» от пустой строки. */
const clean = (params: object): Record<string, string> =>
  Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)]));

/** Кабинет координатора: команды, задачи, ресурсы, заявки на помощь, база волонтёров и отчёты. */
export const coordinationApi = {
  events: async (params: { search?: string; skip?: number; take?: number } = {}) =>
    (await apiClient.get<Paged<CoordinationEvent>>(`${BASE}/events`, { params: clean(params) })).data,
  board: async (eventId: string) => (await apiClient.get<Board>(`${BASE}/events/${eventId}`)).data,

  createTeam: async (eventId: string, input: TeamInput) => { await apiClient.post(`${BASE}/events/${eventId}/teams`, input); },
  updateTeam: async (id: string, input: TeamInput) => { await apiClient.put(`${BASE}/teams/${id}`, input); },
  deleteTeam: async (id: string) => { await apiClient.delete(`${BASE}/teams/${id}`); },
  addMember: async (teamId: string, userId: string) => { await apiClient.post(`${BASE}/teams/${teamId}/members`, { userId }); },
  removeMember: async (teamId: string, userId: string) => { await apiClient.delete(`${BASE}/teams/${teamId}/members/${userId}`); },

  createTask: async (eventId: string, input: TaskInput) => { await apiClient.post(`${BASE}/events/${eventId}/tasks`, input); },
  updateTask: async (id: string, input: TaskInput) => { await apiClient.put(`${BASE}/tasks/${id}`, input); },
  deleteTask: async (id: string) => { await apiClient.delete(`${BASE}/tasks/${id}`); },
  assign: async (taskId: string, input: { userIds?: string[]; wholeTeam?: boolean }) =>
    (await apiClient.post<{ assigned: number }>(`${BASE}/tasks/${taskId}/assignments`, input)).data.assigned,
  unassign: async (assignmentId: string) => { await apiClient.delete(`${BASE}/assignments/${assignmentId}`); },
  taskStatus: async (taskId: string, status: TaskLifecycle) => { await apiClient.post(`${BASE}/tasks/${taskId}/status`, { status }); },

  saveBringItems: async (eventId: string, items: { name: string; quantity: string | null }[]) => {
    await apiClient.put(`${BASE}/events/${eventId}/bring-items`, { items });
  },

  createNeed: async (eventId: string, input: NeedInput) => { await apiClient.post(`${BASE}/events/${eventId}/needs`, input); },
  updateNeed: async (id: string, input: NeedInput) => { await apiClient.put(`${BASE}/needs/${id}`, input); },
  deleteNeed: async (id: string) => { await apiClient.delete(`${BASE}/needs/${id}`); },

  helpRequests: async (params: { status?: HelpRequestStatus; search?: string; skip?: number; take?: number } = {}) =>
    (await apiClient.get<Paged<HelpRequest> & { statusCounts?: HelpRequestStatusCounts }>(`${BASE}/help-requests`, { params: clean(params) })).data,
  acceptHelpRequest: async (id: string, organizationId: string) => {
    await apiClient.post(`${BASE}/help-requests/${id}/accept`, { organizationId });
  },
  assignHelpRequest: async (id: string, responsibleId: string | null, eventId: string | null) => {
    await apiClient.put(`${BASE}/help-requests/${id}`, { responsibleId, eventId });
  },
  helpRequestStatus: async (id: string, status: HelpRequestStatus, comment: string) => {
    await apiClient.post(`${BASE}/help-requests/${id}/status`, { status, comment: comment.trim() || null });
  },

  volunteers: async (params: { search?: string; organizationId?: string; skip?: number; take?: number } = {}) =>
    (await apiClient.get<Paged<Volunteer>>(`${BASE}/volunteers`, { params: clean(params) })).data,
  volunteer: async (userId: string) => (await apiClient.get<VolunteerDetail>(`${BASE}/volunteers/${userId}`)).data,
  exportVolunteers: (format: ExportFormat, params: { search?: string; organizationId?: string }) =>
    downloadFile(`${BASE}/volunteers/export`, clean({ ...params, format }), `volunteers.${format}`),

  report: async (filter: ReportFilter) => (await apiClient.get<ReportData>(`${BASE}/report`, { params: clean(filter) })).data,
  exportReport: (format: ExportFormat, filter: ReportFilter) =>
    downloadFile(`${BASE}/report/export`, clean({ ...filter, format }), `report.${format}`),
};

/** То, что любой вошедший делает за себя: свои задачи и свои заявки на помощь. */
export const myCoordinationApi = {
  work: async () => (await apiClient.get<MyWork>('/api/my/tasks')).data,
  start: async (assignmentId: string) => { await apiClient.post(`/api/my/assignments/${assignmentId}/start`); },
  submit: async (assignmentId: string, hours: number, report: string) => {
    await apiClient.post(`/api/my/assignments/${assignmentId}/submit`, { hours, report: report.trim() || null });
  },
  helpRequests: async (skip = 0, take = 20) =>
    (await apiClient.get<Paged<HelpRequest>>('/api/help-requests/mine', { params: { skip, take } })).data,
  createHelpRequest: async (form: HelpRequestForm) =>
    (await apiClient.post<HelpRequest>('/api/help-requests', form)).data,
  cancelHelpRequest: async (id: string) => { await apiClient.post(`/api/help-requests/${id}/cancel`); },
};
