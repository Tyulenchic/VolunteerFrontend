import { PAGE_TEXT_DEFAULT as PG } from '../../content/defaults';
import { useSiteText } from '../../context/SiteContentContext';
import { publicUsersApi } from '../../api/publicUsers';
import { AnimatedBackdrop } from '../../components/ui/AnimatedBackdrop';
import { PeopleDirectory } from '../../components/people/PeopleDirectory';
import { useFeedback } from '../../context/FeedbackContext';

const FROM = { path: '/organizers', label: 'Организаторы' };

export function OrganizersPage() {
  const badge = useSiteText('pages.organizers.badge', PG.organizersBadge);
  const heroTitle = useSiteText('pages.organizers.title', PG.organizersTitle);
  const heroAccent = useSiteText('pages.organizers.accent', PG.organizersAccent);
  const heroTail = useSiteText('pages.organizers.tail', PG.organizersTail);
  const heroLead = useSiteText('pages.organizers.lead', PG.organizersLead);
  const { openFeedback } = useFeedback();

  return (
    <>
      {/* HERO */}
      <section className="relative overflow-hidden py-12 sm:py-16">
        <AnimatedBackdrop variant="organizers" />
        <div className="wrap relative z-10 max-w-3xl text-center">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full bg-primary/10 px-4 py-2 text-sm font-semibold text-primary">
            <i className="fas fa-star" aria-hidden />{badge}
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
          <PeopleDirectory load={publicUsersApi.getOrganizers} from={FROM}
            searchPlaceholder="Поиск организатора..." emptyText="Организаторы не найдены" />
        </div>
      </section>

      {/* CTA */}
      <section className="py-12">
        <div className="wrap max-w-xl text-center">
          <h2 className="vol-compact mb-3">Хотите стать организатором?</h2>
          <p className="mb-6 text-gray-600">Если вы хотите возглавить направление или организовать своё мероприятие — свяжитесь с нами!</p>
          <button type="button" onClick={openFeedback}
            className="inline-flex items-center rounded-xl bg-primary px-6 py-3 font-semibold text-white shadow-lg transition hover:bg-primary-dark">
            <i className="fas fa-envelope mr-2" aria-hidden />Написать нам
          </button>
        </div>
      </section>
    </>
  );
}
