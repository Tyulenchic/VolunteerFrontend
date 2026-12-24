import { useCallback, useEffect, useState } from 'react';
import { organizationsApi } from '../../api/organizations';
import { organizerApi } from '../../api/organizer';
import { useAuth } from '../../context/AuthContext';

export type OrganizationOption = { id: string; name: string };

export interface CoordinatorOrganizations {
  orgs: OrganizationOption[];
  /** loading — ещё грузим; failed — сбой: «нет организаций» показывать нельзя. */
  status: 'loading' | 'ready' | 'failed';
  retry: () => void;
}

/** Организации координатора: свои — организатору, действующие — администратору. Сбой виден через status. */
export function useCoordinatorOrganizationsState(): CoordinatorOrganizations {
  const { isAdmin } = useAuth();
  const [orgs, setOrgs] = useState<OrganizationOption[]>([]);
  const [status, setStatus] = useState<CoordinatorOrganizations['status']>('loading');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    const request = isAdmin
      ? organizationsApi.list({ take: 100 }).then(page => page.items)
      : organizerApi.summary().then(s => s.organizations);
    request
      .then(list => { if (alive) { setOrgs(list.map(o => ({ id: o.id, name: o.name }))); setStatus('ready'); } })
      .catch(() => { if (alive) setStatus('failed'); });
    return () => { alive = false; };
  }, [isAdmin, attempt]);

  const retry = useCallback(() => { setStatus('loading'); setAttempt(a => a + 1); }, []);
  return { orgs, status, retry };
}

/** Только список (для фильтров): при сбое пустой список, страница работает без отбора по организациям. */
export function useCoordinatorOrganizations(): OrganizationOption[] {
  return useCoordinatorOrganizationsState().orgs;
}
