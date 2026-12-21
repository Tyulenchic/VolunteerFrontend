import { useEffect, useState } from 'react';
import { organizerApi } from '../../api/organizer';
import { EmptyState, ErrorState } from '../../components/ui/PageStates';
import { ListSkeleton } from '../../components/ui/Skeleton';
import type { OrganizationSummary } from '../../types/organization';
import { adminErrorMessage } from '../../utils/adminErrors';
import { AdminVideoLinksPage } from '../admin/AdminVideoLinksPage';

/**
 * Видео организации в кабинете организатора. Та же страница, что и у администратора, но ограниченная его
 * организациями: ссылка на любое видео (YouTube, VK, Telegram, файл…), своя обложка, порядок показа.
 */
export function OrganizerVideosPage() {
  const [orgs, setOrgs] = useState<OrganizationSummary[] | null>(null);
  // Сбой загрузки — не «у вас нет организации»: показываем ошибку с «Повторить».
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    organizerApi.summary()
      .then(s => { if (alive) setOrgs(s.organizations); })
      .catch(err => { if (alive) setError(adminErrorMessage(err, 'Не удалось загрузить ваши организации.')); });
    return () => { alive = false; };
  }, [attempt]);

  const retry = () => { setError(null); setOrgs(null); setAttempt(a => a + 1); };

  if (error) return <ErrorState message={error} onRetry={retry} />;
  if (orgs === null) return <ListSkeleton />;
  if (orgs.length === 0) {
    return <EmptyState icon="fa-film" title="Нет организации для видео"
      hint="Видео публикуют организаторы организаций. Попросите администратора назначить вас в организацию." />;
  }
  return <AdminVideoLinksPage organizations={orgs} />;
}
