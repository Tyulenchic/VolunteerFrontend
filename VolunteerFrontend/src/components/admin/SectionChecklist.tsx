import { ADMIN_SECTIONS, ADMIN_ROLE_PRESETS, orderedSections, presetOf } from '../../utils/adminSections';

interface Props {
  chosen: string[];
  onChange: (sections: string[]) => void;
}

/**
 * Галочки разделов админ-панели с готовыми наборами сверху (контент-менеджер, модератор, координатор, аналитик).
 * Набор только заполняет галочки: их можно поправить вручную.
 */
export function SectionChecklist({ chosen, onChange }: Props) {
  const preset = presetOf(chosen);
  const toggle = (key: string) => onChange(orderedSections(chosen.includes(key) ? chosen.filter(k => k !== key) : [...chosen, key]));

  return (
    <div className="space-y-3 pl-6">
      <div role="group" aria-label="Готовые наборы прав" className="flex flex-wrap gap-2">
        {ADMIN_ROLE_PRESETS.map(p => (
          <button
            key={p.key}
            type="button"
            title={p.hint}
            aria-pressed={preset?.key === p.key}
            onClick={() => onChange(orderedSections(p.sections))}
            className={`btn btn-sm ${preset?.key === p.key ? 'btn-primary' : 'btn-secondary'}`}
          >
            {p.label}
          </button>
        ))}
      </div>
      <p className="text-xs text-ink-400">{preset ? preset.hint : 'Свой набор: отметьте нужные разделы.'}</p>
      <ul className="grid sm:grid-cols-2 gap-x-4 gap-y-2" aria-label="Разделы, открытые администратору">
        {ADMIN_SECTIONS.map(s => (
          <li key={s.key}>
            <label className="flex items-start gap-2 text-sm text-ink-700">
              <input type="checkbox" checked={chosen.includes(s.key)} onChange={() => toggle(s.key)} className="mt-1" />
              <span>{s.label}<span className="block text-xs text-ink-400">{s.hint}</span></span>
            </label>
          </li>
        ))}
      </ul>
      {chosen.length === 0 && <p className="text-xs text-amber-700">Ни один раздел не отмечен: администратор увидит только уведомления.</p>}
    </div>
  );
}
