import type { PublicTask } from '../../api/publicEvents';
import { formatDateTime, placeOf } from '../../utils/coordination';

/** Галочки задач, которые человек готов выполнять. Выполненные и заполненные задачи выбрать нельзя. */
export function TaskWishList({ tasks, selected, onChange }: { tasks: PublicTask[]; selected: string[]; onChange: (ids: string[]) => void }) {
  const open = tasks.filter(t => t.status !== 'Completed');
  if (open.length === 0) return null;
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter(x => x !== id) : [...selected, id]);
  return (
    <fieldset className="space-y-2">
      <legend className="vol-h3 mb-1">Какие задачи вы готовы выполнять?</legend>
      <p className="vol-meta">Необязательно. Когда вас примут участником, вы попадёте на отмеченные задачи, если там останутся места. Организатор видит ваш выбор.</p>
      <ul className="space-y-2">
        {open.map(t => {
          const full = t.freeSeats === 0;
          return (
            <li key={t.id}>
              <label className={`flex items-start gap-3 rounded-panel border border-vol-line p-3 ${full ? 'opacity-60' : 'cursor-pointer'}`}>
                <input type="checkbox" className="mt-1" disabled={full} checked={selected.includes(t.id)} onChange={() => toggle(t.id)} />
                <span className="min-w-0">
                  <span className="block font-semibold text-vol-fg">{t.title}</span>
                  <span className="vol-meta block">
                    {[t.direction, placeOf(t), t.dueAt && `срок ${formatDateTime(t.dueAt)}`, full ? 'мест нет' : t.freeSeats !== null && `свободно мест: ${t.freeSeats}`].filter(Boolean).join(' · ')}
                  </span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}
