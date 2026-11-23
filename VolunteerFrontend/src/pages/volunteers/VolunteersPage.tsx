import { PAGE_TEXT_DEFAULT as PG } from '../../content/defaults';
import { useSiteText } from '../../context/SiteContentContext';
import { Link } from 'react-router-dom';
import { publicUsersApi } from '../../api/publicUsers';
import { AnimatedBackdrop } from '../../components/ui/AnimatedBackdrop';
import { PeopleDirectory } from '../../components/people/PeopleDirectory';

const FROM = { path: '/volunteers', label: 'Волонтёры' };

export function VolunteersPage() {
  const badge = useSiteText('pages.volunteers.badge', PG.volunteersBadge);
  const heroTitle = useSiteText('pages.volunteers.title', PG.volunteersTitle);
  const heroAccent = useSiteText('pages.volunteers.accent', PG.volunteersAccent);
  const heroTail = useSiteText('pages.volunteers.tail', PG.volunteersTail);
  const heroLead = useSiteText('pages.volunteers.lead', PG.volunteersLead);

  return (
    <>
      {/* HERO */}
      <section className="relative overflow-hidden py-12 sm:py-16">
        <AnimatedBackdrop variant="volunteers" />
        <div className="wrap relative z-10 max-w-3xl text-center">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full bg-primary/10 px-4 py-2 text-sm font-semibold text-primary">
            <i className="fas fa-heart" aria-hidden />{badge}
          </div>
          <h1 className="vol-h1 mb-5">
            {heroTitle} <span className="text-primary">{heroAccent}</span> {heroTail}
          </h1>
          <p className="vol-lead mx-auto">{heroLead}</p>
        </div>
      </section>

      {/* КАТАЛОГ */}
      <section className="pb-12 sm:pb-16">
        <div className="wrap">
          <PeopleDirectory load={publicUsersApi.getVolunteers} from={FROM}
            searchPlaceholder="Поиск волонтёра..." emptyText="Волонтёры не найдены" />
        </div>
      </section>

      {/* JOIN CTA */}
      <section className="py-12">
        <div className="wrap max-w-xl text-center">
          <h2 className="vol-compact mb-3">Присоединяйтесь к нам!</h2>
          <p className="mb-6 text-gray-600">Станьте частью волонтёрского движения Приднестровья.</p>
          <Link to="/register" className="inline-flex items-center rounded-xl bg-primary px-6 py-3 font-semibold text-white no-underline shadow-lg transition hover:bg-primary-dark">
            <i className="fas fa-user-plus mr-2" aria-hidden />Зарегистрироваться
          </Link>
        </div>
      </section>
    </>
  );
}
