import { useState } from 'react';
import type { ExportFormat } from '../../api/coordination';
import { LongWaitHint } from '../../components/LongWaitHint';
import { Button } from '../../components/ui/Button';

const FORMATS: { key: ExportFormat; label: string }[] = [
  { key: 'xlsx', label: 'Excel' }, { key: 'pdf', label: 'PDF' }, { key: 'docx', label: 'Word' }, { key: 'txt', label: 'Текст' },
];

export function ExportButtons({ onExport }: { onExport: (format: ExportFormat) => Promise<void> }) {
  const [busy, setBusy] = useState<ExportFormat | null>(null);
  const run = async (format: ExportFormat) => {
    setBusy(format);
    try { await onExport(format); } finally { setBusy(null); }
  };
  return (
    <div role="group" aria-label="Выгрузка в файл" className="flex flex-wrap gap-2">
      {FORMATS.map(f => (
        <Button key={f.key} size="sm" variant="secondary" loading={busy === f.key} disabled={busy !== null} onClick={() => run(f.key)}>
          <i className="fas fa-download" aria-hidden /> {f.label}
        </Button>
      ))}
      <LongWaitHint className="meta basis-full" />
    </div>
  );
}
