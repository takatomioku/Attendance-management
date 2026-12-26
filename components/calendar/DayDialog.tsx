'use client';

import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { AlertCircle, X } from 'lucide-react';
import { CalendarData, Half, LeaveKind, LeavePeriod, Staff } from '@/types';
import { cn, isEmployedOn } from '@/lib/utils';
import {
  COLONOSCOPY_CAPACITY,
  DutyRole,
  formatLeaveDetail,
  formatMD,
  getClosedHalves,
  getDutyRole,
  HALF_LABELS,
  isColonoscopyDay,
  LEAVE_KIND_LABELS,
  LeaveGroup,
  PERIOD_LABELS,
  ROLE_LABELS,
  STAFF_ROLES,
} from '@/lib/clinic-calendar';
import { DUTY_CHIP_CLASS, LEAVE_CHIP_CLASS } from './chips';
import type { Mutate } from './LeaveCalendar';

type EntryType = LeaveKind | 'duty';

const PERIODS: LeavePeriod[] = ['full', 'am', 'pm'];

const optionClass = (selected: boolean) =>
  cn(
    'py-2.5 px-2 rounded-md-md border text-sm font-medium transition-colors duration-md-s4',
    'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary',
    'disabled:opacity-40 disabled:cursor-not-allowed',
    selected
      ? 'border-primary bg-md-primary-container text-md-on-primary-container'
      : 'border-md-outline-variant text-md-on-surface enabled:hover:bg-[var(--md-state-primary-hover)]'
  );

/** 1日分の入力内容の確認・登録・取り消し */
export function DayDialog({
  date,
  data,
  groups,
  staffList,
  names,
  staffId: chosenStaffId,
  onStaffChange,
  mutate,
  onClose,
}: {
  date: string;
  data: CalendarData;
  groups: LeaveGroup[];
  staffList: Staff[];
  names: Record<string, string>;
  staffId: string | null;
  onStaffChange: (id: string) => void;
  mutate: Mutate;
  onClose: () => void;
}) {
  const [type, setType] = useState<EntryType>('annual');
  const [chosenPeriod, setChosenPeriod] = useState<LeavePeriod>('full');
  const [chosenSources, setChosenSources] = useState<Record<Half, string>>({ am: '', pm: '' });
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const closed = getClosedHalves(date, data.closures);
  const colonoscopy = isColonoscopyDay(date, data.closures);
  const duties = data.duties.filter((d) => d.duty_date === date);
  const canAdd = !data.locked && (!closed.am || !closed.pm);

  // ---- 名前の選択肢（職種別）。代休と大腸検査は当番に入る職員だけ ----
  const selectable = staffList.filter(
    (s) =>
      isEmployedOn(s, date) &&
      (type === 'annual' ||
        getDutyRole(s) ||
        (type === 'comp' && data.duties.some((d) => d.staff_id === s.id)))
  );
  const staffGroups = [...STAFF_ROLES, null]
    .map((role) => ({ role, members: selectable.filter((s) => (s.role ?? null) === role) }))
    .filter((g) => g.members.length > 0);
  const dutyShortage = (role: DutyRole) =>
    COLONOSCOPY_CAPACITY[role] -
    duties.filter((d) => staffList.find((s) => s.id === d.staff_id)?.role === role).length;

  // 前の日付や種類で選んだ職員が選択肢にいなければ未選択として扱う
  const selected = selectable.find((s) => s.id === chosenStaffId);
  const staffId = selected?.id ?? null;
  const dutyRole = selected ? getDutyRole(selected) : null;
  const dutyFull = !!dutyRole && dutyShortage(dutyRole) <= 0;

  // ---- 選択中の職員がこの日に入力できる時間帯 ----
  const onDuty = duties.some((d) => d.staff_id === staffId);
  const myGroups = groups.filter((g) => g.staff_id === staffId);
  const isFree = (half: Half) =>
    !closed[half] &&
    !myGroups.some((g) => g.period === 'full' || g.period === half) &&
    !(half === 'pm' && onDuty);

  // ---- 代休に使える当番（本人の当番のうち未使用のもの） ----
  const sources = data.duties
    .filter(
      (d) =>
        d.staff_id === staffId &&
        !data.usedDuties.some((u) => u.staff_id === staffId && u.source_date === d.duty_date)
    )
    .map((d) => d.duty_date);

  const isPeriodEnabled = (p: LeavePeriod) =>
    p === 'full'
      ? isFree('am') && isFree('pm') && (type !== 'comp' || sources.length >= 2)
      : isFree(p) && (type !== 'comp' || sources.length >= 1);
  // 選択中の時間帯が選べない日は、選べるものに自動で切り替える
  const period = isPeriodEnabled(chosenPeriod) ? chosenPeriod : PERIODS.find(isPeriodEnabled);
  const halves: Half[] = !period ? [] : period === 'full' ? ['am', 'pm'] : [period];

  // 未選択の分は古い当番から順に割り当てる
  const picked: Partial<Record<Half, string>> = {};
  halves.forEach((half, i) => {
    const usable = sources.filter((s) => i === 0 || s !== picked[halves[0]]);
    picked[half] = usable.includes(chosenSources[half]) ? chosenSources[half] : usable[0];
  });

  const canSubmit = !!staffId && !busy && (type === 'duty' ? isFree('pm') && !dutyFull : !!period);

  let hint = '';
  if (staffId && type === 'duty') {
    if (onDuty) hint = 'すでに当番に入っています。';
    else if (dutyRole && dutyFull) {
      hint = `${ROLE_LABELS[dutyRole]}はそろっています。交代するときは先に取り消してください。`;
    }
    else if (!isFree('pm')) hint = 'この日の午後は休みが入力されています。';
  } else if (staffId) {
    if (!isFree('am') && !isFree('pm')) {
      hint = 'この日に入力できる時間帯がありません。';
    } else if (type === 'comp' && sources.length === 0) {
      hint = '代休に使える当番がありません。先に大腸検査の当番を登録してください。';
    } else if (type === 'comp' && sources.length === 1 && isFree('am') && isFree('pm')) {
      hint = '使える当番が1回分のため、半日のみ選べます。';
    }
  }

  const run = async (...args: Parameters<Mutate>) => {
    setBusy(true);
    setError('');
    const message = await mutate(...args);
    setBusy(false);
    setConfirmKey(null);
    if (message) setError(message);
    return !message;
  };

  const handleSubmit = async () => {
    if (type === 'duty') {
      // 当番は続けて複数人を登録するため閉じない
      await run('/api/calendar/duties', 'POST', { staff_id: staffId, date });
      return;
    }
    const ok = await run('/api/calendar/leaves', 'POST', {
      staff_id: staffId,
      date,
      kind: type,
      entries: halves.map((half) => ({
        half,
        source_date: type === 'comp' ? picked[half] : undefined,
      })),
    });
    if (ok) onClose();
  };

  const entries = [
    ...groups.map((g) => ({
      key: `${g.kind}-${g.staff_id}`,
      staffId: g.staff_id,
      label: LEAVE_KIND_LABELS[g.kind],
      chip: LEAVE_CHIP_CLASS[g.kind],
      detail: formatLeaveDetail(g),
      url: `/api/calendar/leaves?staff_id=${g.staff_id}&date=${date}&kind=${g.kind}`,
    })),
    ...duties.map((d) => ({
      key: `duty-${d.staff_id}`,
      staffId: d.staff_id,
      label: '大腸検査',
      chip: DUTY_CHIP_CLASS,
      detail: '午後',
      url: `/api/calendar/duties?staff_id=${d.staff_id}&date=${date}`,
    })),
  ];

  const closedText = (['am', 'pm'] as Half[])
    .filter((h) => closed[h])
    .map((h) => `${HALF_LABELS[h]}：${closed[h]}`)
    .join('　');

  const types: EntryType[] = colonoscopy ? ['annual', 'comp', 'duty'] : ['annual', 'comp'];

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content
          aria-describedby={undefined}
          className={cn(
            'fixed z-50 bg-md-surface shadow-md-3 overflow-y-auto focus:outline-none',
            'inset-x-0 bottom-0 max-h-[90vh] rounded-t-md-xl',
            'sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2',
            'sm:w-full sm:max-w-md sm:rounded-md-xl'
          )}
        >
          <div className="px-5 pt-5 pb-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <Dialog.Title className="text-xl font-semibold text-md-on-surface">
                  {formatMD(date)}
                </Dialog.Title>
                {closedText && <p className="text-sm text-md-error mt-0.5">{closedText}</p>}
              </div>
              <Dialog.Close
                aria-label="閉じる"
                className="p-2 -m-1 rounded-md-full text-md-on-surface-variant hover:bg-[var(--md-state-primary-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <X className="w-5 h-5" />
              </Dialog.Close>
            </div>

            {entries.length > 0 && (
              <ul className="divide-y divide-md-outline-variant border-y border-md-outline-variant">
                {entries.map((e) => (
                  <li key={e.key} className="flex items-center gap-2 py-2 text-sm min-h-[2.75rem]">
                    <span
                      className={cn('px-2 py-0.5 rounded-md-xs text-xs whitespace-nowrap', e.chip)}
                    >
                      {e.label}
                    </span>
                    <span className="font-medium text-md-on-surface whitespace-nowrap">
                      {names[e.staffId]}
                    </span>
                    <span className="text-md-on-surface-variant text-xs flex-1 min-w-0">
                      {e.detail}
                    </span>
                    {!data.locked && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          confirmKey === e.key ? run(e.url, 'DELETE') : setConfirmKey(e.key)
                        }
                        className={cn(
                          'px-3 py-1.5 rounded-md-full text-xs font-medium whitespace-nowrap disabled:opacity-40',
                          'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                          confirmKey === e.key
                            ? 'bg-md-error text-white'
                            : 'text-md-error hover:bg-md-error-container'
                        )}
                      >
                        {confirmKey === e.key ? '取り消しを確定' : '取り消す'}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}

            {canAdd && (
              <>
                <fieldset>
                  <legend className="text-sm font-medium text-md-on-surface mb-2">種類</legend>
                  <div className={cn('grid gap-2', colonoscopy ? 'grid-cols-3' : 'grid-cols-2')}>
                    {types.map((t) => (
                      <button
                        key={t}
                        type="button"
                        aria-pressed={type === t}
                        onClick={() => {
                          setType(t);
                          setError('');
                        }}
                        className={optionClass(type === t)}
                      >
                        {t === 'duty' ? '大腸検査' : LEAVE_KIND_LABELS[t]}
                      </button>
                    ))}
                  </div>
                </fieldset>

                {staffGroups.map(({ role, members }) => (
                  <fieldset key={role ?? 'other'}>
                    <legend className="text-sm font-medium text-md-on-surface mb-2">
                      {role ? ROLE_LABELS[role] : 'その他'}
                      {type === 'duty' && role && role !== 'doctor' && (
                        <span className="ml-2 text-xs font-normal text-md-on-surface-variant">
                          {dutyShortage(role) > 0
                            ? `${COLONOSCOPY_CAPACITY[role]}人中、あと${dutyShortage(role)}人`
                            : `${COLONOSCOPY_CAPACITY[role]}人そろっています`}
                        </span>
                      )}
                    </legend>
                    <div className="grid grid-cols-4 gap-2">
                      {members.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          aria-pressed={staffId === s.id}
                          onClick={() => {
                            onStaffChange(s.id);
                            setError('');
                          }}
                          className={optionClass(staffId === s.id)}
                        >
                          {names[s.id]}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                ))}
                {type !== 'annual' && (
                  <p className="text-xs text-md-on-surface-variant">
                    大腸検査の当番に入る職員だけを表示しています。
                  </p>
                )}

                {type !== 'duty' && (
                  <fieldset>
                    <legend className="text-sm font-medium text-md-on-surface mb-2">期間</legend>
                    <div className="grid grid-cols-3 gap-2">
                      {PERIODS.map((p) => (
                        <button
                          key={p}
                          type="button"
                          disabled={!staffId || !isPeriodEnabled(p)}
                          aria-pressed={!!staffId && period === p}
                          onClick={() => setChosenPeriod(p)}
                          className={optionClass(!!staffId && period === p)}
                        >
                          {PERIOD_LABELS[p]}
                          {type === 'comp' && p === 'full' && (
                            <span className="text-xs font-normal">（2回分）</span>
                          )}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                )}

                {type === 'comp' && staffId && halves.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-sm font-medium text-md-on-surface">どの当番の代休ですか</p>
                    {halves.map((half, i) => (
                      <label key={half} className="flex items-center gap-3 text-sm">
                        <span className="w-10 text-md-on-surface-variant">{HALF_LABELS[half]}</span>
                        <select
                          value={picked[half]}
                          onChange={(e) =>
                            setChosenSources((prev) => ({ ...prev, [half]: e.target.value }))
                          }
                          className="flex-1 border border-md-outline-variant rounded-md-md px-3 py-2.5 text-sm text-md-on-surface bg-md-surface focus:outline-none focus:ring-2 focus:ring-primary"
                        >
                          {sources
                            .filter((s) => i === 0 || s !== picked[halves[0]])
                            .map((s) => (
                              <option key={s} value={s}>
                                {formatMD(s)}の大腸検査
                              </option>
                            ))}
                        </select>
                      </label>
                    ))}
                  </div>
                )}

                {hint && <p className="text-sm text-md-on-surface-variant">{hint}</p>}
              </>
            )}

            {error && (
              <p
                role="alert"
                className="flex items-center gap-2 px-4 py-3 rounded-md-md bg-md-error-container text-md-on-error-container text-sm"
              >
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                {error}
              </p>
            )}

            {canAdd && (
              <button
                type="button"
                onClick={handleSubmit}
                disabled={!canSubmit}
                className="w-full py-3.5 rounded-md-full bg-primary text-white font-medium enabled:hover:shadow-md-2 enabled:active:bg-primary-dark transition-[box-shadow,background-color] duration-md-s4 disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              >
                {busy ? '処理中…' : !staffId ? '名前を選んでください' : '登録する'}
              </button>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
