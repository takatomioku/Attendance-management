'use client';

import { useState } from 'react';
import { AlertCircle, Trash2 } from 'lucide-react';
import { CalendarData, LeavePeriod } from '@/types';
import { formatMD, PERIOD_LABELS } from '@/lib/clinic-calendar';
import type { Mutate } from './LeaveCalendar';

const inputClass =
  'border border-md-outline-variant rounded-md-md px-3 py-2 text-sm text-md-on-surface bg-md-surface focus:outline-none focus:ring-2 focus:ring-primary';
const tonalButtonClass =
  'px-5 py-2 rounded-md-full bg-md-primary-container text-md-on-primary-container text-sm font-medium hover:shadow-md-1 transition-[box-shadow] duration-md-s4 disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';

/** 管理者用：締め切り日と臨時の休みの設定 */
export function CalendarSettings({
  month,
  data,
  conflicts,
  mutate,
  onMonthChange,
}: {
  month: string;
  data: CalendarData;
  conflicts: string[];
  mutate: Mutate;
  onMonthChange: (month: string) => void;
}) {
  const [deadline, setDeadline] = useState(data.deadline ?? '');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [period, setPeriod] = useState<LeavePeriod>('full');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (...args: Parameters<Mutate>) => {
    setBusy(true);
    setError('');
    const message = await mutate(...args);
    setBusy(false);
    if (message) setError(message);
    return !message;
  };

  const saveDeadline = (value: string | null) =>
    run('/api/admin/calendar', 'PUT', { month, deadline: value });

  const addClosure = async () => {
    const ok = await run('/api/admin/calendar', 'POST', { from, to: to || from, period, reason });
    if (!ok) return;
    setFrom('');
    setTo('');
    setReason('');
    // 別の月の休みを登録したときは、結果が見えるようにその月へ移動する
    if (from.slice(0, 7) !== month) onMonthChange(from.slice(0, 7));
  };

  const isSaved = !!deadline && deadline === data.deadline;

  return (
    <div className="bg-md-surface rounded-md-xl shadow-md-1 px-5 py-5 space-y-5">
      <div className="grid gap-5 md:grid-cols-[auto_1fr] md:gap-10">
        <section>
          <h3 className="text-sm font-semibold text-md-on-surface">
            {Number(month.slice(5))}月分の締め切り日
          </h3>
          <p className="text-xs text-md-on-surface-variant mt-1 mb-3">
            この日まで入力できます。未設定なら締め切りなし。
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              aria-label="締め切り日"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
              className={inputClass}
            />
            <button
              onClick={() => saveDeadline(deadline)}
              disabled={busy || !deadline || isSaved}
              className={tonalButtonClass}
            >
              {isSaved ? '保存済み' : '保存'}
            </button>
            {data.deadline && (
              <button
                onClick={async () => {
                  if (await saveDeadline(null)) setDeadline('');
                }}
                disabled={busy}
                className="px-3 py-2 rounded-md-full text-sm text-md-error hover:bg-md-error-container disabled:opacity-40"
              >
                解除
              </button>
            )}
          </div>
        </section>

        <section>
          <h3 className="text-sm font-semibold text-md-on-surface">臨時の休み</h3>
          <p className="text-xs text-md-on-surface-variant mt-1 mb-3">
            登録した日は入力できなくなります。1日だけなら終了日は空欄のままにしてください。
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              aria-label="開始日"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className={inputClass}
            />
            <span className="text-sm text-md-on-surface-variant">〜</span>
            <input
              type="date"
              aria-label="終了日"
              value={to}
              min={from || undefined}
              onChange={(e) => setTo(e.target.value)}
              className={inputClass}
            />
            <select
              aria-label="休みの時間帯"
              value={period}
              onChange={(e) => setPeriod(e.target.value as LeavePeriod)}
              className={inputClass}
            >
              {(['full', 'am', 'pm'] as LeavePeriod[]).map((p) => (
                <option key={p} value={p}>
                  {PERIOD_LABELS[p]}
                </option>
              ))}
            </select>
            <input
              type="text"
              aria-label="理由"
              value={reason}
              maxLength={20}
              placeholder="理由（例: 年始休み）"
              onChange={(e) => setReason(e.target.value)}
              className={`${inputClass} w-44`}
            />
            <button onClick={addClosure} disabled={busy || !from} className={tonalButtonClass}>
              追加
            </button>
          </div>

          {data.closures.length > 0 && (
            <ul className="flex flex-wrap gap-2 mt-3">
              {data.closures.map((c) => (
                <li
                  key={c.closed_date}
                  className="flex items-center gap-1 pl-3 pr-1 py-1 rounded-md-sm border border-md-outline-variant text-sm text-md-on-surface"
                >
                  {formatMD(c.closed_date)}
                  {c.period !== 'full' && PERIOD_LABELS[c.period]} {c.reason}
                  <button
                    onClick={() => run(`/api/admin/calendar?date=${c.closed_date}`, 'DELETE')}
                    disabled={busy}
                    aria-label={`${formatMD(c.closed_date)}の休みを解除`}
                    className="p-1.5 rounded-md-full text-md-on-surface-variant hover:bg-md-error-container hover:text-md-error disabled:opacity-40"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {conflicts.length > 0 && (
        <div className="flex items-start gap-2 px-4 py-3 rounded-md-lg bg-md-error-container text-md-on-error-container text-sm">
          <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <p>
            休診と重なっている入力があります。本人に確認して取り消してください：
            {conflicts.join('、')}
          </p>
        </div>
      )}
      {error && (
        <p
          role="alert"
          className="px-4 py-3 rounded-md-lg bg-md-error-container text-md-on-error-container text-sm"
        >
          {error}
        </p>
      )}
    </div>
  );
}
