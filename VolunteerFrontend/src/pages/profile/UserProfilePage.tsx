import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { publicUsersApi } from '../../api/publicUsers';
import { Spinner } from '../../components/Spinner';
import { PublicError } from '../../components/PublicStates';
import { isNotFoundError, loadErrorText } from '../../utils/apiError';
import { ProfileView, publicName } from '../../components/profile/ProfileView';
import { ShareProfileButton } from '../../components/profile/ShareProfileButton';
import { ReportUserButton } from '../../components/profile/ReportUserDialog';
import { ProfilePage } from './ProfilePage';
import { useAuth } from '../../context/AuthContext';
import type { PublicUserDto } from '../../types/user';

/**
 * Профиль по адресу /users/:id — один адрес для всех. Свой профиль открывается как кабинет (данные, активность, настройки),
 * чужой — как публичная страница с тем, что владелец разрешил показывать.
 */
export function UserProfilePage() {
  const { id } = useParams<{ id: string }>();
  const { user: me } = useAuth();
  if (me && id && me.id.toLowerCase() === id.toLowerCase()) return <ProfilePage />;
  return <OtherUserProfile id={id} />;
}

function OtherUserProfile({ id }: { id?: string }) {
  const location = useLocation();
  const { user: me } = useAuth();
  const [user, setUser] = useState<PublicUserDto | null>(null);
  const [loading, setLoading] = useState(true);
  // «Не найден» — только если сервер ответил 404; сбой связи или сервера показываем как ошибку с «Повторить».
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const from: { path: string; label: string } = location.state?.from ?? { path: '/volunteers', label: 'Волонтёры' };

  useEffect(() => {
    if (!id) return;
    let alive = true;
    setLoading(true);
    setFailed(null);
    publicUsersApi.getById(id)
      .then(u => { if (alive) setUser(u); })
      .catch(e => {
        console.error('Не удалось загрузить профиль', e);
        if (alive) { setUser(null); setFailed(isNotFoundError(e) ? null : loadErrorText('Не удалось загрузить профиль.', e)); }
      })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [id, attempt]);

  if (loading) return <div className="flex justify-center py-12"><Spinner /></div>;
  if (failed) {
    return (
      <div className="wrap py-12 text-center">
        <PublicError message={failed} onRetry={() => setAttempt(a => a + 1)} />
        <Link to={from.path} className="text-primary hover:underline inline-block">← {from.label}</Link>
      </div>
    );
  }
  if (!user) {
    return (
      <div className="wrap py-12 text-center">
        <p className="text-gray-500">Пользователь не найден</p>
        <Link to={from.path} className="text-primary hover:underline mt-2 inline-block">← {from.label}</Link>
      </div>
    );
  }
  const name = publicName(user);
  return (
    <div className="wrap py-5 sm:py-8">
      <nav aria-label="Хлебные крошки" className="mb-4 flex items-center gap-2 text-sm">
        <Link to={from.path} className="text-gray-500 hover:text-primary">{from.label}</Link>
        <i className="fas fa-chevron-right text-gray-300 text-xs" aria-hidden />
        <span className="text-gray-700">{name}</span>
      </nav>
      <ProfileView user={user}
        actions={!user.isClosed || me ? (
          <>
            {!user.isClosed && <ShareProfileButton userId={user.id} name={name} />}
            {me && <ReportUserButton userId={user.id} userName={name} compact />}
          </>
        ) : undefined} />
    </div>
  );
}
