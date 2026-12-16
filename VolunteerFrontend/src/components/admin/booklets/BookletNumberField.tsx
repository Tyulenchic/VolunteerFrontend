import { useEffect, useState } from 'react';
import { bookletAdminApi } from '../../../api/booklet';

/** Столько цифр в номере: V-00414, V-01234 (больше — только если число не помещается). */
const DIGITS = 5;

/** «1001» → «V-01001»; пустая строка и ноль — без номера. */
export function numberLabel(digits: string): string | null {
  const n = Number(digits);
  return digits !== '' && Number.isInteger(n) && n > 0 ? `V-${String(n).padStart(DIGITS, '0')}` : null;
}

/** Из того, что вписали или вставили, остаются только цифры (не больше восьми): «V-01001», «v 1001», «№1001» → «01001». */
export function onlyDigits(text: string): string {
  return text.replace(/\D+/g, '').slice(0, 8);
}

export type NumberCheckState =
  | { status: 'empty' }
  | { status: 'checking' }
  | { status: 'invalid' }
  | { status: 'free'; label: string }
  | { status: 'taken'; label: string; holderName: string; holderLabel: string; nextFreeLabel: string }
  /** Проверка не удалась (нет связи): выдать можно, окончательно номер проверит сервер. */
  | { status: 'unknown' };

/**
 * Спрашивает сервер, свободен ли номер, пока администратор вписывает его (с паузой, чтобы не засыпать запросами).
 * exceptBooklet — книжка, которую правят: её собственный номер «занятым» не считается.
 */
export function useBookletNumberCheck(digits: string, exceptBooklet?: string): NumberCheckState {
  const label = numberLabel(digits);
  const [state, setState] = useState<{ for: string; value: NumberCheckState } | null>(null);

  useEffect(() => {
    if (!label) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      bookletAdminApi.checkNumber(label, exceptBooklet)
        .then(r => {
          if (!alive) return;
          const value: NumberCheckState = !r.valid ? { status: 'invalid' }
            : r.free ? { status: 'free', label: r.label ?? label }
            : { status: 'taken', label: r.label ?? label, holderName: r.holder?.name ?? '', holderLabel: r.holder?.label ?? '', nextFreeLabel: r.nextFreeLabel };
          setState({ for: label, value });
        })
        .catch(() => { if (alive) setState({ for: label, value: { status: 'unknown' } }); });
    }, 300);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [label, exceptBooklet]);

  if (digits === '') return { status: 'empty' };
  if (!label) return { status: 'invalid' };
  return state?.for === label ? state.value : { status: 'checking' };
}

/**
 * Поле номера книжки: «V-» уже стоит, вписываются только цифры (буквы, пробелы и тире отбрасываются), справа видно, как
 * номер будет записан. Под полем — результат проверки: свободен или занят чужой книжкой (тогда можно вписать любой
 * другой свободный номер или взять предложенный).
 */
export function BookletNumberField({ value, onChange, check, label = 'Номер книжки', hint }: {
  value: string;
  onChange: (digits: string) => void;
  check: NumberCheckState;
  label?: string;
  hint?: string;
}) {
  const written = numberLabel(value);
  const takeNext = check.status === 'taken' ? () => onChange(onlyDigits(check.nextFreeLabel)) : undefined;
  return (
    <div className="text-ink-500">
      <label htmlFor="booklet-number-digits">{label}</label>
      <div className="mt-1 flex items-stretch overflow-hidden rounded-lg border border-line-strong focus-within:ring-2 focus-within:ring-brand-500/40">
        <span className="grid place-items-center bg-surface-3 px-3 text-sm font-semibold text-ink-700" aria-hidden>V-</span>
        <input id="booklet-number-digits" inputMode="numeric" autoComplete="off" value={value} maxLength={8}
          onChange={e => onChange(onlyDigits(e.target.value))} placeholder="01234"
          aria-describedby="booklet-number-state" aria-invalid={check.status === 'taken' || check.status === 'invalid' ? true : undefined}
          className="min-w-0 flex-1 border-0 bg-transparent px-3 py-2 text-sm outline-none focus:ring-0" />
        {written && <span className="grid place-items-center px-3 text-xs text-ink-400">{written}</span>}
      </div>
      <p id="booklet-number-state" className="mt-1 min-h-[1.25rem] text-xs" role="status" aria-live="polite">
        {check.status === 'empty' && !hint && <span className="text-ink-400">Только цифры, например 1234 → V-01234. Если не вписать, сервер подставит номер аккаунта.</span>}
        {check.status === 'checking' && <span className="text-ink-400">Проверяем номер…</span>}
        {check.status === 'invalid' && <span className="text-danger-700">Номер должен быть числом больше нуля.</span>}
        {check.status === 'free' && <span className="text-success-700"><i className="fas fa-check mr-1" aria-hidden />Номер {check.label} свободен.</span>}
        {check.status === 'unknown' && <span className="text-ink-400">Не удалось проверить номер, это сделает сервер при выдаче.</span>}
        {check.status === 'taken' && (
          <span className="text-warning-700">
            <i className="fas fa-triangle-exclamation mr-1" aria-hidden />Номер {check.label} уже занят: книжка {check.holderName || check.holderLabel}.
            {' '}Впишите другой свободный номер
            {takeNext && <> или <button type="button" onClick={takeNext} className="font-semibold underline">возьмите {check.nextFreeLabel}</button></>}.
          </span>
        )}
      </p>
      {hint && <p className="text-xs text-ink-400">{hint}</p>}
    </div>
  );
}
