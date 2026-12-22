/**
 * Разделы админ-панели, которые системный администратор может открыть администратору контента галочками.
 * Ключи совпадают с AdminSection на сервере. Системные страницы (состояние системы, журнал, база данных, импорт)
 * ни к какому разделу не относятся: их видит только системный администратор.
 */
export const ADMIN_SECTIONS = [
  { key: 'dashboard', label: 'Дашборд', hint: 'Сводка и последние события' },
  { key: 'analytics', label: 'Аналитика', hint: 'Графики и статистика' },
  { key: 'events', label: 'Мероприятия', hint: 'Создание и редактирование, свои категории и теги' },
  { key: 'participations', label: 'Заявки', hint: 'Заявки волонтёров на мероприятия' },
  { key: 'users', label: 'Пользователи', hint: 'Список, досье, блокировка' },
  { key: 'organizations', label: 'Организации', hint: 'Создание, редактирование, публикации организаций' },
  { key: 'feedback', label: 'Обращения', hint: 'Сообщения «Написать нам» и ответы на них' },
  { key: 'news', label: 'Новости', hint: 'Создание и публикация новостей' },
  { key: 'videos', label: 'Видеоотчёты', hint: 'Ссылки на видео' },
  { key: 'moderation', label: 'Модерация', hint: 'Аватары, жалобы, запрещённые слова' },
  { key: 'content', label: 'Тексты сайта', hint: 'Редактируемые тексты страниц' },
  { key: 'booklets', label: 'Книжки', hint: 'Заявки на добровольческую книжку, номера, печать PDF' },
  // Выдаёт только главный администратор; сервер вместе с ним всегда открывает «Пользователи» (там живёт вкладка «Права»).
  { key: 'rights', label: 'Права', hint: 'Выдавать и менять права администраторам (кроме главных), назначать организаторов' },
] as const;

export type AdminSectionKey = (typeof ADMIN_SECTIONS)[number]['key'];

export const ALL_SECTION_KEYS: AdminSectionKey[] = ADMIN_SECTIONS.map(s => s.key);

/**
 * Можно ли администратору открыть раздел. `sections === null` (или поле не пришло) — системный администратор,
 * ограничений нет; список — администратор контента, ему доступно только отмеченное.
 */
export const canUseSection = (sections: readonly string[] | null | undefined, key: AdminSectionKey): boolean =>
  sections == null || sections.includes(key);

/**
 * Готовые наборы прав для администратора с ограниченными правами. Это только удобный выбор в интерфейсе: на сервере
 * хранится список разделов, поэтому любой набор можно потом подправить галочками.
 */
export const ADMIN_ROLE_PRESETS: readonly { key: string; label: string; hint: string; sections: readonly AdminSectionKey[] }[] = [
  { key: 'content', label: 'Контент-администратор', hint: 'Мероприятия, новости, видеоотчёты и тексты сайта', sections: ['dashboard', 'events', 'news', 'videos', 'content'] },
  { key: 'moderator', label: 'Модератор', hint: 'Модерация аватаров и жалоб, обращения, пользователи и блокировка', sections: ['dashboard', 'users', 'feedback', 'moderation'] },
  { key: 'coordinator', label: 'Координатор волонтёров', hint: 'Мероприятия, заявки волонтёров, организации и книжки', sections: ['dashboard', 'events', 'participations', 'organizations', 'booklets'] },
  { key: 'analyst', label: 'Аналитик', hint: 'Только просмотр: дашборд и аналитика', sections: ['dashboard', 'analytics'] },
];

/**
 * Права этого администратора может менять только главный: он сам главный (null) или владелец «Прав».
 * Поле не пришло (undefined) — права неизвестны, тоже не трогаем.
 */
export const isProtectedAdmin = (sections: readonly string[] | null | undefined): boolean =>
  sections == null || sections.includes('rights');

/** Набор разделов в порядке меню, без повторов и неизвестных ключей. */
export const orderedSections = (sections: readonly string[]): AdminSectionKey[] => ALL_SECTION_KEYS.filter(k => sections.includes(k));

/** Готовый набор, который совпадает с разделами в точности, или null — свой набор. */
export const presetOf = (sections: readonly string[] | null | undefined) => {
  if (sections == null) return null;
  const key = orderedSections(sections).join();
  return ADMIN_ROLE_PRESETS.find(p => orderedSections(p.sections).join() === key) ?? null;
};

/** Подпись роли администратора: «Главный администратор», название готового набора или «Админ: свои права». */
export const adminRoleLabel = (sections: readonly string[] | null | undefined): string =>
  sections == null ? 'Главный администратор' : presetOf(sections)?.label ?? 'Админ: свои права';
