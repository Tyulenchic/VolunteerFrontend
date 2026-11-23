import { useEffect, useMemo, useRef, useState } from 'react';
import { Spinner } from '../Spinner';
import { VolIcon } from '../afisha/VolIcon';
import { PersonCard, personName, type PeopleView } from './PersonCard';
import { personStats } from './personStats';
import type { PublicUserDto, UserListResponseDto } from '../../types/user';

type Sort = 'new' | 'name' | 'active';
const SORTS: Array<{ v: Sort; label: string }> = [
  { v: 'new', label: 'Сначала новые' },
  { v: 'active', label: 'По активности' },
  { v: 'name', label: 'По алфавиту' },
];
const PAGE = 48;
const VIEW_KEY = 'people-view';

function readView(): PeopleView {
  try { return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid'; } catch { return 'grid'; }
}

interface Props {
  load: (skip: number, take: number, search?: string) => Promise<UserListResponseDto>;
  from: { path: string; label: string };
  searchPlaceholder: string;
  emptyText: string;
}

const ctrl = 'h-12 w-full rounded-[14px] border border-vol-line bg-vol-surface text-ctrl text-vol-fg outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/30';

/**
 * Каталог людей (волонтёры, организаторы): поиск по имени на сервере, фильтр по городу, сортировка,
 * плитка или список. Цифры карточек считаются из самого списка (см. personStats).
 */
export function PeopleDirectory({ load, from, searchPlaceholder, emptyText }: Props) {
  const [items, setItems] = useState<PublicUserDto[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [searchRaw, setSearchRaw] = useState('');
  const [search, setSearch] = useState('');
  const [city, setCity] = useState('');
  const [sort, setSort] = useState<Sort>('new');
  const [view, setView] = useState<PeopleView>(readView);
  const req = useRef(0);

  useEffect(() => {
    const t = window.setTimeout(() => setSearch(searchRaw.trim()), 300);
    return () => window.clearTimeout(t);
  }, [searchRaw]);

  /* eslint-disable react-hooks/set-state-in-effect -- новый поиск начинает список заново */
  useEffect(() => {
    const id = ++req.current;
    setLoading(true);
    setFailed(false);
    load(0, PAGE, search || undefined)
      .then(res => {
        if (id !== req.current) return;
        // Сервер не отдаёт тех, кто скрыл ФИО или фото; страховка на случай старой версии API — без имени карточку не рисуем.
        setItems(res.items.filter(u => u.firstName || u.lastName));
        setTotal(res.totalCount);
      })
      .catch(() => { if (id === req.current) { setItems([]); setTotal(0); setFailed(true); } })
      .finally(() => { if (id === req.current) setLoading(false); });
  }, [load, search]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const more = () => {
    const id = req.current;
    setLoadingMore(true);
    load(items.length, PAGE, search || undefined)
      .then(res => {
        if (id !== req.current) return;
        setItems(prev => {
          const seen = new Set(prev.map(u => u.id));
          return [...prev, ...res.items.filter(u => (u.firstName || u.lastName) && !seen.has(u.id))];
        });
        setTotal(res.totalCount);
      })
      .finally(() => setLoadingMore(false));
  };

  const changeView = (v: PeopleView) => {
    setView(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* приватный режим — просто не запоминаем */ }
  };

  const cities = useMemo(() => [...new Set(items.map(u => u.city).filter((c): c is string => !!c))].sort((a, b) => a.localeCompare(b, 'ru')), [items]);
  const filtered = useMemo(() => (city ? items.filter(u => u.city === city) : items), [items, city]);

  const stats = useMemo(() => new Map(items.map(u => [u.id, personStats(u)])), [items]);

  const shown = useMemo(() => {
    const list = [...filtered];
    if (sort === 'name') return list.sort((a, b) => personName(a).localeCompare(personName(b), 'ru'));
    const byNew = (a: PublicUserDto, b: PublicUserDto) => (b.createdAt || '').localeCompare(a.createdAt || '');
    if (sort === 'active') {
      const score = (u: PublicUserDto) => { const s = stats.get(u.id); return [s?.events ?? -1, s?.achievements ?? -1, s?.orgs ?? -1]; };
      return list.sort((a, b) => {
        const x = score(a), y = score(b);
        return y[0] - x[0] || y[1] - x[1] || y[2] - x[2] || byNew(a, b);
      });
    }
    return list.sort(byNew);
  }, [filtered, sort, stats]);

  return (
    <>
      {/* ── Панель: поиск, город, сортировка, вид ── */}
      <div className="flex flex-wrap items-center gap-2.5">
        <label className="relative order-1 min-w-0 grow basis-[calc(100%-6.5rem)] lg:basis-0">
          <span className="sr-only">Поиск по имени</span>
          <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-vol-muted" aria-hidden><VolIcon n="search" size={18} /></span>
          <input type="search" value={searchRaw} onChange={e => setSearchRaw(e.target.value)} placeholder={searchPlaceholder}
            className={`${ctrl} pl-11 pr-4 placeholder:text-vol-faint`} />
        </label>

        <label className="relative order-3 w-[calc(50%-0.3125rem)] min-w-0 lg:order-2 lg:w-56">
          <span className="sr-only">Город</span>
          <span className="pointer-events-none absolute left-3 sm:left-3.5 top-1/2 -translate-y-1/2 text-vol-muted" aria-hidden><VolIcon n="pin" size={17} /></span>
          <select value={city} onChange={e => setCity(e.target.value)} className={`${ctrl} appearance-none truncate pl-9 pr-7 sm:pl-10 sm:pr-9`}>
            <option value="">Все города</option>
            {cities.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <i className="fas fa-chevron-down pointer-events-none absolute right-3 sm:right-3.5 top-1/2 -translate-y-1/2 text-[11px] text-vol-muted" aria-hidden />
        </label>

        <label className="relative order-3 w-[calc(50%-0.3125rem)] min-w-0 lg:w-56">
          <span className="sr-only">Сортировка</span>
          <i className="fas fa-signal pointer-events-none absolute left-3 sm:left-3.5 top-1/2 -translate-y-1/2 text-[14px] text-vol-muted" aria-hidden />
          <select value={sort} onChange={e => setSort(e.target.value as Sort)} className={`${ctrl} appearance-none truncate pl-9 pr-7 sm:pl-10 sm:pr-9`}>
            {SORTS.map(s => <option key={s.v} value={s.v}>{s.label}</option>)}
          </select>
          <i className="fas fa-chevron-down pointer-events-none absolute right-3 sm:right-3.5 top-1/2 -translate-y-1/2 text-[11px] text-vol-muted" aria-hidden />
        </label>

        <div role="group" aria-label="Вид списка" className="order-2 flex h-12 shrink-0 rounded-[14px] border border-vol-line bg-vol-surface p-1 lg:order-4">
          {([['grid', 'grid', 'Плиткой'], ['list', 'menu', 'Списком']] as const).map(([v, icon, label]) => (
            <button key={v} type="button" aria-pressed={view === v} aria-label={label} title={label} onClick={() => changeView(v)}
              className={`grid w-10 place-items-center rounded-[10px] transition ${view === v ? 'bg-vol-accent-soft text-primary' : 'text-vol-muted hover:text-vol-fg'}`}>
              <VolIcon n={icon} size={18} />
            </button>
          ))}
        </div>
      </div>

      <p className="mt-4 min-h-[1.25rem] text-meta text-vol-muted" role="status" aria-live="polite">
        {loading ? '' : city ? `В городе ${city}: ${filtered.length}` : total > 0 ? `Всего: ${total}` : ''}
      </p>

      {/* ── Карточки ── */}
      <div className="mt-3">
        {loading ? (
          <div className="flex justify-center py-20"><Spinner /></div>
        ) : shown.length === 0 ? (
          <div className="py-20 text-center text-vol-muted">
            <i className="fas fa-search mb-3 block text-4xl opacity-40" aria-hidden />
            {failed ? 'Не удалось загрузить список. Обновите страницу.' : emptyText}
          </div>
        ) : (
          <div className={view === 'grid' ? 'grid gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4' : 'flex flex-col gap-3'}>
            {shown.map(u => (
              <PersonCard key={u.id} user={u} stats={stats.get(u.id)} view={view} from={from} />
            ))}
          </div>
        )}
        {!loading && items.length < total && (
          <div className="mt-8 flex justify-center">
            <button type="button" onClick={more} disabled={loadingMore}
              className="vol-profile-btn min-w-[12rem] justify-center disabled:opacity-60">
              {loadingMore ? <Spinner /> : <><i className="fas fa-arrow-down" aria-hidden />Показать ещё</>}
            </button>
          </div>
        )}
      </div>
    </>
  );
}
