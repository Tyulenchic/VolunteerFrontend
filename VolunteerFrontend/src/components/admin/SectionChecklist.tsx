import { ADMIN_SECTIONS, ADMIN_ROLE_PRESETS, orderedSections, presetOf } from '../../utils/adminSections';

interface Props {
  chosen: string[];
  onChange: (sections: string[]) => void;
  /** Показывать галочку «Права»: её выдаёт только главный администратор. */
  allowRights?: boolean;
}

/**
 * Галочки разделов админ-панели с готовыми наборами сверху (контент-менеджер, модератор, координатор, аналитик).
 * Набор только заполняет галочки: их можно поправить вручную.
 */
export function SectionChecklist({ chosen, onChange, allowRights = false }: Props) {
  const preset = presetOf(chosen);
  const withRights = chosen.includes('rights');
  // «Права» без «Пользователей» не работают (вкладка на их странице): сервер добавит их сам, показываем это сразу.
  const toggle = (key: string) => onChange(orderedSections(
    chosen.includes(key) ? chosen.filter(k => k !== key) : key === 'rights' ? [...chosen, 'rights', 'users'] : [...chosen, key],
  ));
  // Готовый набор ставит ровно свои разделы: «Права» к нему не прибавляются (их отмечают отдельно, на виду).
  const applyPreset = (sections: readonly string[]) => onChange(orderedSections(sections));
  const shown = ADMIN_SECTIONS.filter(s => s.key !== 'rights' || allowRights);

  return (
    <div className="space-y-3 pl-6">
      <div role="group" aria-label="Готовые наборы прав" className="flex flex-wrap gap-2">
        {ADMIN_ROLE_PRESETS.map(p => (
          <button
            key={p.key}
            type="button"
            title={p.hint}
            aria-pressed={preset?.key === p.key}
            onClick={() => applyPreset(p.sections)}
            className={`btn btn-sm ${preset?.key === p.key ? 'btn-primary' : 'btn-secondary'}`}
          >
            {p.label}
          </button>
        ))}
      </div>
      <p className="text-xs text-ink-400">{preset ? preset.hint : 'Свой набор: отметьте нужные разделы.'}</p>
      <ul className="grid sm:grid-cols-2 gap-x-4 gap-y-2" aria-label="Разделы, открытые администратору">
        {shown.map(s => {
          const locked = s.key === 'users' && withRights;
          return (
          <li key={s.key}>
            <label className="flex items-start gap-2 text-sm text-ink-700">
              <input type="checkbox" checked={chosen.includes(s.key)} onChange={() => toggle(s.key)} disabled={locked} className="mt-1" />
              <span className="min-w-0 break-words">{s.label}<span className="block text-xs text-ink-400">{locked ? 'Нужен для раздела «Права»' : s.hint}</span></span>
            </label>
          </li>
          );
        })}
      </ul>
      {chosen.length === 0 && <p className="text-xs text-amber-700">Ни один раздел не отмечен: администратор увидит только уведомления.</p>}
    </div>
  );
}
