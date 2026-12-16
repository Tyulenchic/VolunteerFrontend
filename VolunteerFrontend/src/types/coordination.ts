export type AssignmentStatus = 'Assigned' | 'InProgress' | 'Submitted' | 'Returned' | 'Accepted';
export type TaskStatus = 'Unassigned' | 'Assigned' | 'InProgress' | 'Review' | 'Done';
/** Статус самой задачи: черновик видят только организаторы и администраторы. */
export type TaskLifecycle = 'Draft' | 'Published' | 'InProgress' | 'Completed' | 'Cancelled';
export type NeedStatus = 'Needed' | 'Partial' | 'Fulfilled';
export type HelpRequestStatus = 'New' | 'Accepted' | 'InProgress' | 'Completed' | 'Rejected' | 'Cancelled' | 'Ignored';
export type HelpCategory = 'Household' | 'Food' | 'Medicine' | 'Transport' | 'Social' | 'Ecology' | 'Other';

export interface CoordinationEvent {
  id: string; title: string; status: string; startsAt: string; endsAt: string;
  organizationId: string | null; organizationName: string | null;
  participants: number; teams: number; tasks: number; pendingReviews: number; openNeeds: number;
}

export interface Person { id: string; name: string; }

export interface Team {
  id: string; name: string; direction: string | null; description: string | null;
  city?: string | null; district?: string | null;
  leaderId: string | null; leaderName: string | null; members: { userId: string; name: string }[];
}

export interface Assignment {
  id: string; status: AssignmentStatus; reportedHours: number | null; confirmedHours: number | null;
  report: string | null; reviewComment: string | null; submittedAt: string | null; reviewedAt: string | null;
}

export interface Task {
  id: string; title: string; description: string | null; direction: string | null;
  city?: string | null; district?: string | null;
  teamId: string | null; teamName: string | null; responsibleId: string | null; responsibleName: string | null;
  startsAt?: string | null; dueAt: string | null; status: TaskStatus; overdue: boolean;
  taskStatus: TaskLifecycle; volunteersNeeded: number | null; freeSeats: number | null; overLimit: boolean;
  assignments: (Assignment & { userId: string; userName: string })[];
}

export interface Need {
  id: string; name: string; unit: string; quantityNeeded: number; quantityReceived: number; status: NeedStatus;
  note: string | null; responsibleId: string | null; responsibleName: string | null;
}

export interface Board {
  event: {
    id: string; title: string; status: string; startsAt: string; endsAt: string; location: string;
    organizationId: string | null; organizationName: string | null; editable: boolean;
  };
  participants: { userId: string; name: string; status: string; hours: number; wishedTaskIds?: string[] }[];
  /** Кого можно назначить ответственным: участники и организаторы. */
  people: Person[];
  teams: Team[];
  tasks: Task[];
  needs: Need[];
  /** «Что взять с собой» — виден всем на странице мероприятия. */
  bringItems?: BringItem[];
}

export interface BringItem { id?: string; name: string; quantity: string | null; }

export interface MyTask extends Assignment {
  taskId: string; title: string; description: string | null; direction: string | null; startsAt?: string | null; dueAt: string | null; overdue: boolean;
  teamName: string | null; responsibleName: string | null; eventId: string; eventTitle: string; eventStartsAt: string; open: boolean;
  taskStatus?: TaskLifecycle; removed?: boolean; city?: string | null; district?: string | null;
}

export interface MyWork {
  confirmedHours: number; pendingHours: number; tasks: MyTask[];
  teams: { id: string; name: string; direction: string | null; eventId: string; eventTitle: string; isLeader: boolean; leaderName: string | null; members: string[] }[];
}

export interface HelpRequest {
  id: string; title: string; description: string; category: HelpCategory; city: string; address: string | null;
  contactName: string | null; contactPhone: string | null; contactEmail: string | null; contactsHidden: boolean; neededBy: string | null;
  /** Подана без входа на сайт. */
  fromGuest: boolean;
  /** Дойдёт ли до автора письмо: есть учётная запись или гость оставил адрес. */
  canEmail: boolean;
  status: HelpRequestStatus; organizationId: string | null; organizationName: string | null;
  responsibleId: string | null; responsibleName: string | null; eventId: string | null; eventTitle: string | null;
  resolutionComment: string | null; createdAt: string; closedAt: string | null;
}

/** Сколько заявок в каждом статусе (с учётом поиска, но без выбранной вкладки); All — все. */
export type HelpRequestStatusCounts = Partial<Record<HelpRequestStatus | 'All', number>>;

export interface HelpRequestForm {
  title: string; description: string; category: HelpCategory; city: string; address: string | null;
  contactName: string; contactPhone: string; contactEmail: string | null; neededBy: string | null; consent: boolean;
}

export interface Volunteer {
  userId: string; name: string; /** Миниатюра одобренного аватара; null — показываем инициал. */
  avatarThumbnailUrl?: string | null; email: string; phone: string | null; city: string | null; registeredAt: string;
  organizations: string[]; applications: number; attended: number; tasksDone: number; hours: number; lastEventAt: string | null;
}

export interface VolunteerDetail extends Volunteer {
  history: { eventId: string; title: string; startsAt: string; status: string; hours: number }[];
  tasks: { title: string; direction: string | null; eventTitle: string; status: AssignmentStatus; hours: number | null }[];
}

export interface ReportData {
  events: { total: number; published: number; completed: number; cancelled: number };
  applications: { total: number; accepted: number; attended: number };
  volunteers: number;
  tasks: { total: number; done: number; overdue: number };
  hours: { confirmed: number; pending: number };
  resources: { total: number; fulfilled: number };
  helpRequests: { total: number; new: number; accepted: number; inProgress: number; completed: number; rejected: number; cancelled: number; ignored: number };
  byEvent: { eventId: string; title: string; status: string; startsAt: string; organizationName: string | null; participants: number; attended: number; tasks: number; tasksDone: number; hours: number; needs: number; needsFulfilled: number }[];
  byVolunteer: { userId: string; name: string; events: number; attended: number; tasksDone: number; hours: number }[];
  byDirection: { direction: string; tasks: number; tasksDone: number; hours: number }[];
}
