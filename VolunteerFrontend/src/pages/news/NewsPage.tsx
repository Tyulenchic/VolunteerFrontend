import { PAGE_TEXT_DEFAULT as PG } from '../../content/defaults';
import { useSiteText } from '../../context/SiteContentContext';
import { useState, useEffect, useMemo, useRef } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { fromList } from '../../utils/listReturn';
import { loadErrorText } from '../../utils/apiError';
import { newsApi, type NewsResponseDto } from '../../api/news';
import { fetchAllPages } from '../../api/paging';
import { Spinner } from '../../components/Spinner';
import { PublicError } from '../../components/PublicStates';
import PhoneNewsImage from '../../assets/PhoneNews.webp';
import { IMAGE_POSITIONS } from '../../constants/imagePositions';
import { CroppedImage } from '../../components/ImageCropper';
import { MediaPlaceholder } from '../../components/ui/MediaPlaceholder';
import { VIEW_ICONS, ViewSwitcher, useViewMode, type ViewOption } from '../../components/ui/ViewSwitcher';

const fmtDate = (s: string) => new Date(s).toLocaleDateString('ru-RU', { day:'numeric', month:'long', year:'numeric' });

// Категория новости — свободный текст, который вводит администратор, поэтому список фильтров
// строится из загруженных новостей, а цвет метки берётся по хешу названия.
const CAT_PALETTE = ['bg-blue-100 text-blue-700', 'bg-purple-100 text-purple-700', 'bg-blue-100 text-blue-700', 'bg-amber-100 text-amber-700', 'bg-rose-100 text-rose-700'];
const catColor = (name: string) => CAT_PALETTE[[...name].reduce((h, ch) => h + ch.charCodeAt(0), 0) % CAT_PALETTE.length];

/** Метка, фильтр и счётчик сравнивают одно и то же значение: без пробелов по краям, пустая категория — её нет. */
const catOf = (n: NewsResponseDto) => n.category?.trim() || null;

const PER_PAGE = 9;
/** В плитке 4:5 карточки уже, поэтому на странице их больше: ряд из четырёх заполняется целиком. */
const PER_PAGE_PORTRAIT = 12;

type NewsView = 'cards' | 'portrait';
const VIEWS: ViewOption<NewsView>[] = [
  { value: 'cards', label: 'Карточки', hint: 'Фото, дата, начало текста', icon: VIEW_ICONS.cards },
  { value: 'portrait', label: 'Плитка 4:5', hint: 'Крупные фото, как в Instagram', icon: VIEW_ICONS.portrait },
];


export function NewsPage() {
  const heroTitle = useSiteText('pages.news.title', PG.newsTitle);
  const heroAccent = useSiteText('pages.news.accent', PG.newsAccent);
  const heroLead = useSiteText('pages.news.lead', PG.newsLead);
  const [items, setItems] = useState<NewsResponseDto[]>([]);
  const [loading, setLoading] = useState(true);
  // Отдельно от «ничего не найдено»: при ошибке сервера показываем «Повторить», а не пустой список.
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Страница, поиск, категория и вид — в адресе (?page=2&q=…&cat=…&view=…): при возврате из новости кнопкой «Назад»
  // список открывается тем же, что был. Меняются они с replace — без лишних записей в истории браузера.
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const cat = params.get('cat') || 'all';
  const search = (params.get('q') ?? '').trim();
  const page = Math.max(1, Math.floor(Number(params.get('page'))) || 1);
  const [searchRaw, setSearchRaw] = useState(params.get('q') ?? '');
  // Адрес сменился снаружи (ссылка «Новости» в меню, «Вперёд») — поле поиска показывает то, что в адресе.
  const urlQ = params.get('q') ?? '';
  const [seenQ, setSeenQ] = useState(urlQ);
  if (seenQ !== urlQ) {
    setSeenQ(urlQ);
    if (urlQ.trim() !== searchRaw.trim()) setSearchRaw(urlQ);
  }
  const [savedView, setViewRaw] = useViewMode<NewsView>('news', ['cards', 'portrait'], 'cards');
  const urlView = params.get('view');
  const view: NewsView = urlView === 'cards' || urlView === 'portrait' ? urlView : savedView;
  const patch = (next: Record<string, string | null>) => setParams(prev => {
    const p = new URLSearchParams(prev);
    for (const [k, v] of Object.entries(next)) { if (v === null || v === '') p.delete(k); else p.set(k, v); }
    return p;
  }, { replace: true });
  const setPage = (p: number) => patch({ page: p > 1 ? String(p) : null });
  const setCat = (c: string) => patch({ cat: c === 'all' ? null : c, page: null });
  const setSearch = (q: string) => patch({ q: q || null, page: null });
  const setView = (v: NewsView) => { setViewRaw(v); patch({ view: v, page: null }); };
  const perPage = view === 'portrait' ? PER_PAGE_PORTRAIT : PER_PAGE;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Поиск, категории и счётчик «Найдено» работают по всему списку, поэтому догружаются все страницы API.
  const [totalCount, setTotalCount] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setFailed(null);
    fetchAllPages((skip, take) => newsApi.getActual(skip, take))
      .then(res => { if (!alive) return; setItems(res.items); setTotalCount(res.truncated ? res.totalCount : null); })
      .catch(e => { if (alive) { setItems([]); setFailed(loadErrorText('Не удалось загрузить новости.', e)); } })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [attempt]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const onSearch = (v: string) => {
    setSearchRaw(v);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setSearch(v.trim()), 300);
  };

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const n of items) { const c = catOf(n); if (c) counts.set(c, (counts.get(c) ?? 0) + 1); }
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ru'));
  }, [items]);

  const filtered = items
    .filter(n => cat === 'all' || catOf(n) === cat)
    .filter(n => {
      if (!search) return true;
      const q = search.toLowerCase();
      return n.title.toLowerCase().includes(q) || (n.content || '').toLowerCase().includes(q);
    });

  const totalPages = Math.ceil(filtered.length / perPage);
  // Номер из адреса больше, чем страниц (новостей стало меньше), — показываем последнюю.
  const current = loading ? page : Math.min(page, Math.max(1, totalPages));
  const paged = filtered.slice((current - 1) * perPage, current * perPage);
  const linkState = fromList(location);

  const goPage = (p: number) => { setPage(p); window.scrollTo({ top: 300, behavior: 'smooth' }); };

   return (
     <>
       {/* HERO */}
       <section className="py-16 sm:py-24 relative overflow-hidden">
         {/* Background image: низ растворяется в фон страницы, чтобы не было шва с боковым декором */}
         <div className="absolute inset-0 [-webkit-mask-image:linear-gradient(to_bottom,#000_50%,transparent)] [mask-image:linear-gradient(to_bottom,#000_50%,transparent)]">
           <img
             src={PhoneNewsImage} 
             alt="Background" 
             className="w-full h-full object-cover"
             style={{ objectPosition: IMAGE_POSITIONS.news }}
           />
           <div className="absolute inset-0 bg-gradient-to-br from-blue-50/30 to-blue-50/30"></div>
         </div>
         <div className="wrap relative z-10">
           <div className="text-center max-w-3xl mx-auto">
             <h1 className="vol-h1 mb-6">
               {heroTitle} <span className="text-primary">{heroAccent}</span>
             </h1>
             <p className="vol-lead mx-auto">
               {heroLead}
             </p>
           </div>
         </div>
       </section>

      {/* FILTERS */}
      {/* без подложки на всю ширину: полоса перекрывала боковой декор страницы */}
      <section className="relative z-10 -mt-8 sm:-mt-12 pb-5">
        <div className="wrap">
          <div className="flex flex-col gap-4 items-center">
            {/* «стекло»: заходит на зону перехода от шапки и размывает то, что под ним */}
            <div className="relative w-full max-w-xl">
              <input
                value={searchRaw}
                onChange={e => onSearch(e.target.value)}
                placeholder="Поиск новостей..."
                className="w-full pl-10 pr-4 py-3 bg-white/60 backdrop-blur-md border border-white/80 rounded-2xl shadow-[0_10px_30px_-12px_rgba(11,32,56,.25)] placeholder:text-gray-500 focus:bg-white/80 focus:ring-2 focus:ring-primary focus:border-transparent outline-none transition"
              />
              <i className="fas fa-search absolute left-3.5 top-3 text-gray-400" />
              {searchRaw && (
                <button type="button" aria-label="Очистить поиск" onClick={() => { onSearch(''); setSearch(''); }}
                  className="absolute right-3 top-2.5 grid h-6 w-6 place-items-center rounded-full text-gray-400 hover:text-gray-700">
                  <i className="fas fa-times" />
                </button>
              )}
            </div>
            {/* категория из адреса могла исчезнуть: «Все» остаётся, чтобы выйти из пустого списка */}
            {(categories.length > 0 || (cat !== 'all' && items.length > 0)) && (
              <div className="flex gap-2 overflow-x-auto md:flex-wrap md:justify-center w-full md:w-auto pb-1 no-scrollbar">
                {[['all', 'Все', items.length] as const, ...categories.map(([c, n]) => [c, c, n] as const)].map(([key, label, count]) => (
                  <button key={key} onClick={() => setCat(key)} aria-pressed={cat === key}
                    className={`shrink-0 px-4 py-2 rounded-full text-sm font-medium whitespace-nowrap transition ${cat === key ? 'bg-primary text-white shadow-sm' : 'bg-white text-gray-600 hover:bg-gray-50 border border-gray-200'}`}>
                    {label} <span className="opacity-70">{count}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* GRID */}
      <section className="py-16 sm:py-20">
        <div className="wrap">
          <div className="mb-6 flex items-center justify-between gap-3">
            <p className="text-sm font-medium text-gray-600" aria-live="polite">{loading || failed ? '' : `Найдено: ${filtered.length}`}</p>
            <ViewSwitcher value={view} options={VIEWS} onChange={setView} />
          </div>
          {!loading && totalCount !== null && (
            <p className="mb-6 text-sm text-gray-500" role="note">Загружены первые {items.length} из {totalCount} новостей: поиск и фильтры работают по ним.</p>
          )}
          {loading ? (
            <div className="flex justify-center py-20"><Spinner /></div>
          ) : failed ? (
            <PublicError message={failed} onRetry={() => setAttempt(a => a + 1)} />
          ) : paged.length === 0 ? (
            <div className="text-center py-20">
              <div className="inline-flex items-center justify-center w-20 h-20 bg-gray-200 rounded-full mb-4">
                <i className="fas fa-search text-3xl text-gray-400" />
              </div>
              <h3 className="vol-h3 mb-2">Ничего не найдено</h3>
              <p className="text-gray-600">Попробуйте изменить параметры поиска или категорию.</p>
            </div>
          ) : view === 'portrait' ? (
            <div className="grid grid-cols-2 gap-4 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
              {paged.map(n => {
                const category = catOf(n);
                return (
                <article key={n.id} className="group relative overflow-hidden rounded-2xl border border-gray-200 bg-white transition hover:-translate-y-0.5 hover:shadow-xl">
                  <Link to={`/news/${n.id}`} state={linkState} className="block no-underline">
                    <div className="relative aspect-[4/5] overflow-hidden">
                      {/* полное фото (плитка крупнее миниатюры) и свой кадр 4:5; без него — заполнение вокруг центра основного кадра */}
                      <CroppedImage src={n.imageUrl ?? n.imageThumbnailUrl} crop={n.imageTileCrop} focus={n.imageCrop} fill alt={n.title}
                        className="!rounded-none transition duration-500 group-hover:scale-[1.03]"
                        placeholder={<MediaPlaceholder kind="news" />} />
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-black/80 via-black/40 to-transparent" aria-hidden />
                      {category && (
                        <span className={`absolute left-3 top-3 max-w-[calc(100%-1.5rem)] truncate rounded-full px-2.5 py-0.5 text-[0.75rem] font-semibold ${catColor(category)}`}>{category}</span>
                      )}
                      <div className="absolute inset-x-0 bottom-0 p-3.5 text-white sm:p-4">
                        <time className="text-[12px] text-white/80">{fmtDate(n.createdAt)}</time>
                        <h3 className="mt-1 font-display text-[14.5px] font-bold leading-snug line-clamp-3 sm:text-[15.5px]">{n.title}</h3>
                      </div>
                    </div>
                  </Link>
                </article>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,19rem),1fr))] gap-6">
              {paged.map(n => {
                const category = catOf(n);
                return (
                // Карточки одной высоты в ряду (grid stretch + flex-колонка): «Читать далее» всегда внизу,
                // независимо от длины заголовка/текста и наличия фото.
                <article key={n.id} className="flex h-full flex-col bg-white rounded-2xl overflow-hidden border border-gray-200 hover:shadow-xl transition-all duration-300 group">
                  <Link to={`/news/${n.id}`} state={linkState} className="flex flex-1 flex-col no-underline">
                    <div className="relative aspect-[16/10] overflow-hidden">
                      <CroppedImage src={n.imageThumbnailUrl ?? n.imageUrl} crop={n.imageCrop} fill alt={n.title}
                        className="!rounded-none transition duration-500 group-hover:scale-105"
                        placeholder={<MediaPlaceholder kind="news" />} />
                      {category && (
                        <div className="absolute inset-x-4 top-4 flex">
                          <span className={`max-w-full truncate px-3 py-1 ${catColor(category)} rounded-full text-[0.8125rem] font-semibold`}>
                            {category}
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="flex flex-1 flex-col p-6">
                      <time className="vol-meta flex items-center gap-2 mb-3">
                        <i className="far fa-calendar-alt text-primary" aria-hidden />{fmtDate(n.createdAt)}
                      </time>
                      <h3 className="vol-h3 mb-3 group-hover:text-primary transition line-clamp-2">{n.title}</h3>
                      <p className="vol-text-sm mb-4 line-clamp-3">{n.summary || n.content}</p>
                      <div className="mt-auto flex items-center justify-between pt-4 border-t border-gray-100">
                        {n.authorName && (
                          <div className="flex items-center gap-2 text-sm text-gray-600">
                            <i className="far fa-user text-primary" />
                            <span className="font-medium">{n.authorName}</span>
                          </div>
                        )}
                        <span className="inline-flex items-center gap-1 text-primary text-sm font-medium ml-auto">
                          Читать далее <i className="fas fa-arrow-right text-xs" />
                        </span>
                      </div>
                    </div>
                  </Link>
                </article>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* PAGINATION */}
      {totalPages > 1 && (
        <section className="py-8">
          <div className="wrap max-w-7xl">
            <div className="flex justify-center items-center gap-2">
              {current > 1 && (
                <button onClick={() => goPage(current - 1)} aria-label="Предыдущая страница" className="px-4 py-2 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition">
                  <i className="fas fa-chevron-left" />
                </button>
              )}
              {Array.from({ length: totalPages }, (_, i) => i + 1).map(p => {
                const show = p === 1 || p === totalPages || (p >= current - 1 && p <= current + 1);
                if (!show && p !== current - 2 && p !== current + 2) return null;
                if (p === current - 2 || p === current + 2) return <span key={p} className="px-2 text-gray-400">…</span>;
                return (
                  <button key={p} onClick={() => goPage(p)} aria-current={p === current ? 'page' : undefined} aria-label={`Страница ${p}`}
                    className={`px-4 py-2 rounded-lg transition ${p === current ? 'bg-primary text-white' : 'bg-white text-gray-700 border border-gray-300 hover:bg-gray-50'}`}>
                    {p}
                  </button>
                );
              })}
              {current < totalPages && (
                <button onClick={() => goPage(current + 1)} aria-label="Следующая страница" className="px-4 py-2 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition">
                  <i className="fas fa-chevron-right" />
                </button>
              )}
            </div>
          </div>
        </section>
      )}
    </>
  );
}
