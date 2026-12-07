import { useEffect, useState } from 'react';
import { organizationsApi } from '../../api/organizations';
import { organizerApi } from '../../api/organizer';
import { useAuth } from '../../context/AuthContext';

export type OrganizationOption = { id: string; name: string };

/** Организации координатора: свои — организатору, действующие — администратору. */
export function useCoordinatorOrganizations(): OrganizationOption[] {
  const { isAdmin } = useAuth();
  const [orgs, setOrgs] = useState<OrganizationOption[]>([]);
  useEffect(() => {
    let alive = true;
    const request = isAdmin
      ? organizationsApi.list({ take: 100 }).then(page => page.items)
      : organizerApi.summary().then(s => s.organizations);
    request
      .then(list => { if (alive) setOrgs(list.map(o => ({ id: o.id, name: o.name }))); })
      .catch(() => { /* без списка организаций страница работает, но без отбора по ним */ });
    return () => { alive = false; };
  }, [isAdmin]);
  return orgs;
}
