'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ChevronLeft, ChevronRight, Lock, Printer } from 'lucide-react';
import { CalendarData, Half, Staff } from '@/types';
import { cn } from '@/lib/utils';
import {
  addDays,
  COLONOSCOPY_CAPACITY,
  dayOfWeek,
  DOW_LABELS,
  DUTY_ROLES,
  formatMD,
  getClosedHalves,
  getHolidayName,
  groupLeaves,
  isColonoscopyDay,
  LeaveGroup,
  monthDates,
  ROLE_LABELS,
  shiftMonth,
} from '@/lib/clinic-calendar';
import { CONFLICT_CHIP_CLASS, DUTY_CHIP_CLASS, LEAVE_CHIP_CLASS } from './chips';
import { DayDialog } from './DayDialog';
import { CalendarSettings } from './CalendarSettings';

/** 更新APIを呼び、エラーメッセージ（成功なら null）を返す。呼び出し後は最新データを読み直す */
export type Mutate = (
  url: string,
  method: 'POST' | 'PUT' | 'DELETE',
  body?: Record<string, unknown>
) => Promise<string | null>;

const GRID_COLS =
  'grid grid-cols-[1.25rem_repeat(7,minmax(0,1fr))] sm:grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]';

/** 「山田 太郎」→「山田」。同じ姓の職員がいる場合はフルネームのまま */
function buildShortNames(staffList: Staff[]): Record<string, string> {
  const surname = (s: Staff) => s.name.trim().split(/[\s　]+/)[0];
  const result: Record<string, string> = {};
  for (const s of staffList) {
    const unique = staffList.filter((o) => surname(o) === surname(s)).length === 1;
    result[s.id] = unique ? surname(s) : s.name.trim();
  }
  return result;
}

/** 印刷はA4横1枚。カレンダーを表示している間だけ有効にするため globals.css ではなくここに置く */
const PRINT_PAGE_STYLE = '@page { size: A4 landscape; margin: 8mm; }';

const DUTY_TOTAL = COLONOSCOPY_CAPACITY.nurse + COLONOSCOPY_CAPACITY.clerk;

/** 当番の人数。足りなければ不足数を出す */
function dutyCountLabel(count: number): string {
  return count < DUTY_TOTAL ? `あと${DUTY_TOTAL - count}人` : `${count}人`;
}

/** 代休の表記。紙の表にならい、当月の当番は「13、27分」、他の月は「12/23分」 */
function sourceLabel(g: LeaveGroup): string {
  const days = g.sources.map((d) =>
    d.slice(0, 7) === g.date.slice(0, 7)
      ? String(Number(d.slice(8)))
      : `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`
  );
  return `（${days.join('、')}分）`;
}

export function LeaveCalendar({
  staffList,
  initialMonth,
  showSettings = false,
}: {
  staffList: Staff[];
  initialMonth: string;
  showSettings?: boolean;
}) {
  const [month, setMonth] = useState(initialMonth);
  const [loaded, setLoaded] = useState<{ month: string; data: CalendarData } | null>(null);
  const [error, setError] = useState('');
  const [openDate, setOpenDate] = useState<string | null>(null);
  // 同じ人が続けて何日も入力できるよう、選んだ職員は日付をまたいで保持する
  const [staffId, setStaffId] = useState<string | null>(null);
  const requestId = useRef(0);

  const reload = useCallback(async () => {
    const id = ++requestId.current;
    try {
      const res = await fetch(`/api/calendar?month=${month}`, { cache: 'no-store' });
      const json = await res.json();
      if (id !== requestId.current) return; // 月を切り替えた後に届いた古い応答は捨てる
      if (!res.ok) throw new Error(json.error);
      setLoaded({ month, data: json });
      setError('');
    } catch (e: unknown) {
      if (id !== requestId.current) return;
      setError((e instanceof Error && e.message) || '読み込みに失敗しました');
    }
  }, [month]);

  useEffect(() => {
    reload();
  }, [reload]);

  const mutate: Mutate = useCallback(
    async (url, method, body) => {
      let message: string | null = null;
      try {
        const res = await fetch(url, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: body ? JSON.stringify(body) : undefined,
        });
        const json = await res.json();
        if (!res.ok) message = json.error || '操作に失敗しました';
      } catch {
        message = '通信エラーが発生しました';
      }
      await reload();
      return message;
    },
    [reload]
  );

  const names = useMemo(() => buildShortNames(staffList), [staffList]);
  const roles = Object.fromEntries(staffList.map((s) => [s.id, s.role]));
  const data = loaded?.month === month ? loaded.data : null;
  const groups = useMemo(() => groupLeaves(data?.leaves ?? []), [data]);
  const closures = data?.closures ?? [];

  const dates = monthDates(month);
  const leadingDays = dayOfWeek(dates[0]);
  const gridStart = addDays(dates[0], -leadingDays);
  const weeks = Array.from({ length: Math.ceil((dates.length + leadingDays) / 7) }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => addDays(gridStart, w * 7 + d))
  );

  const dutiesOn = (date: string) => (data?.duties ?? []).filter((d) => d.duty_date === date);
  const colonoscopyDates = dates.filter(
    (d) => isColonoscopyDay(d, closures) || dutiesOn(d).length > 0
  );

  /** 入力後に休診が設定され、休診の時間帯と重なっている休み */
  const isConflict = (g: LeaveGroup) => {
    const closed = getClosedHalves(g.date, closures);
    return (['am', 'pm'] as Half[]).some(
      (h) => closed[h] && (g.period === 'full' || g.period === h)
    );
  };
  const conflicts = [
    ...groups.filter(isConflict).map((g) => `${formatMD(g.date)} ${names[g.staff_id]}`),
    ...colonoscopyDates
      .filter((d) => !isColonoscopyDay(d, closures))
      .map((d) => `${formatMD(d)} 大腸検査当番`),
  ];

  const renderChips = (date: string, kind: LeaveGroup['kind']) =>
    groups
      .filter((g) => g.date === date && g.kind === kind)
      .map((g) => (
        <span
          key={g.staff_id}
          className={cn(
            'block rounded-md-xs px-0.5 sm:px-1.5 py-0.5 print:py-0 text-[10px] sm:text-xs leading-tight text-center break-words',
            isConflict(g) ? CONFLICT_CHIP_CLASS : LEAVE_CHIP_CLASS[kind]
          )}
        >
          <span className="inline-block">
            {names[g.staff_id]}
            {g.period !== 'full' && g.period.toUpperCase()}
          </span>
          {kind === 'comp' && <span className="inline-block">{sourceLabel(g)}</span>}
        </span>
      ));

  const renderDay = (date: string) => {
    const dayNumber = Number(date.slice(8));
    if (date.slice(0, 7) !== month) {
      return (
        <div
          key={date}
          className="row-span-2 border-l border-md-outline-variant p-1 sm:p-2 text-xs sm:text-sm font-dm text-md-on-surface-variant"
        >
          <span className="opacity-50">{dayNumber}</span>
        </div>
      );
    }

    const dow = dayOfWeek(date);
    const holiday = getHolidayName(date);
    const closed = getClosedHalves(date, closures);
    const allClosed = !!closed.am && !!closed.pm;
    const duties = dutiesOn(date);
    const colonoscopy = isColonoscopyDay(date, closures);
    const hasEntries = duties.length > 0 || groups.some((g) => g.date === date);

    let closedLabel: string | null = null;
    if (allClosed) {
      // 日曜は列見出しで分かるため理由を出さない
      closedLabel = dow === 0 && !holiday ? null : closed.am;
    } else if (closed.am) {
      closedLabel = `午前${closed.am}`;
    } else if (closed.pm) {
      closedLabel = `午後${closed.pm}`;
    }

    return (
      <button
        key={date}
        type="button"
        onClick={() => setOpenDate(date)}
        disabled={!data || (allClosed && !hasEntries)}
        className={cn(
          'row-span-2 grid grid-rows-subgrid text-left border-l border-md-outline-variant min-w-0',
          'transition-colors duration-md-s4',
          'focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary',
          allClosed
            ? 'bg-md-surface-container-high'
            : 'bg-md-surface enabled:hover:bg-[var(--md-state-primary-hover)]'
        )}
      >
        <span className="block p-0.5 sm:p-1.5 print:p-1 space-y-0.5 min-w-0">
          <span className="flex flex-wrap items-baseline gap-x-1.5 px-0.5">
            <span
              className={cn(
                'font-dm font-semibold text-xs sm:text-sm text-md-on-surface',
                dow === 6 && 'text-md-on-night-container',
                (dow === 0 || holiday) && 'text-md-error'
              )}
            >
              {dayNumber}
            </span>
            {closedLabel && (
              <span className="text-[9px] sm:text-xs text-md-error leading-tight">
                {closedLabel}
              </span>
            )}
          </span>
          {(colonoscopy || duties.length > 0) && (
            <span
              className={cn(
                'block rounded-md-xs px-0.5 sm:px-1.5 py-0.5 print:py-0 text-[10px] sm:text-xs leading-tight text-center',
                colonoscopy ? DUTY_CHIP_CLASS : CONFLICT_CHIP_CLASS
              )}
            >
              <span className="hidden sm:inline">大腸</span>検査{' '}
              <span className="inline-block">{dutyCountLabel(duties.length)}</span>
            </span>
          )}
          {renderChips(date, 'annual')}
        </span>
        <span className="block p-0.5 sm:p-1.5 print:p-1 space-y-0.5 border-t border-dashed border-md-outline-variant min-w-0">
          {renderChips(date, 'comp')}
        </span>
      </button>
    );
  };

  const [year, mon] = month.split('-').map(Number);

  return (
    <div className="space-y-4 print:space-y-0 print:flex print:flex-col print:gap-2 print:min-h-[190mm] [print-color-adjust:exact] [-webkit-print-color-adjust:exact]">
      <style>{PRINT_PAGE_STYLE}</style>

      {/* 印刷用の見出し（紙の表に合わせる） */}
      <div className="hidden print:grid grid-cols-3 items-baseline text-md-on-surface">
        <p className="text-xl font-semibold font-dm">
          {year}年{mon}月
        </p>
        <p className="text-2xl font-bold text-center">休み希望</p>
        <p className="text-base font-semibold text-right text-md-error">
          {data?.deadline && `締め切り ${formatMD(data.deadline)}まで`}
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-1 sm:gap-3">
          <button
            onClick={() => setMonth(shiftMonth(month, -1))}
            aria-label="前の月"
            className="p-2 rounded-md-full hover:bg-[var(--md-state-primary-hover)] transition-colors duration-md-s4"
          >
            <ChevronLeft className="w-5 h-5 text-md-on-surface-variant" />
          </button>
          <h2 className="text-lg font-semibold text-md-on-surface font-dm min-w-[7rem] text-center">
            {year}年{mon}月
          </h2>
          <button
            onClick={() => setMonth(shiftMonth(month, 1))}
            aria-label="次の月"
            className="p-2 rounded-md-full hover:bg-[var(--md-state-primary-hover)] transition-colors duration-md-s4"
          >
            <ChevronRight className="w-5 h-5 text-md-on-surface-variant" />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data?.deadline && (
            <p
              className={cn(
                'flex items-center gap-1.5 px-4 py-2 rounded-md-full text-sm font-medium',
                data.locked
                  ? 'bg-md-surface-container-high text-md-on-surface'
                  : 'bg-md-error-container text-md-on-error-container'
              )}
            >
              {data.locked && <Lock className="w-4 h-4" />}
              締め切り {formatMD(data.deadline)}まで
            </p>
          )}
          <button
            onClick={() => window.print()}
            disabled={!data}
            className="flex items-center gap-1.5 px-4 py-2 rounded-md-full bg-md-primary-container text-md-on-primary-container text-sm font-medium hover:shadow-md-1 transition-[box-shadow] duration-md-s4 disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <Printer className="w-4 h-4" />
            印刷
          </button>
        </div>
      </div>

      {error && (
        <p className="flex items-center gap-2 px-4 py-3 rounded-md-lg bg-md-error-container text-md-on-error-container text-sm print:hidden">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          {error}
        </p>
      )}
      {data?.locked && (
        <p className="print:hidden px-4 py-3 rounded-md-lg bg-md-surface-container text-md-on-surface text-sm">
          この月の入力は締め切りました。変更は管理者に連絡してください。
        </p>
      )}
      {data?.isAdmin && !showSettings && (
        <p className="print:hidden px-4 py-3 rounded-md-lg bg-md-surface-container text-md-on-surface text-sm">
          管理者としてログイン中のため、締め切り後も変更できます。
        </p>
      )}

      {showSettings && data && (
        <div className="print:hidden">
          <CalendarSettings
            key={month}
            month={month}
            data={data}
            conflicts={conflicts}
            mutate={mutate}
            onMonthChange={setMonth}
          />
        </div>
      )}

      <div
        className={cn(
          'border border-md-outline-variant rounded-md-md overflow-hidden bg-md-surface transition-opacity duration-md-s4',
          'print:flex-1 print:flex print:flex-col print:rounded-none',
          !data && 'opacity-50'
        )}
        aria-busy={!data && !error}
      >
        <div className={cn(GRID_COLS, 'bg-md-surface-container text-xs text-center font-medium')}>
          <span />
          {DOW_LABELS.map((label, i) => (
            <span
              key={label}
              className={cn(
                'py-2 print:py-1 border-l border-md-outline-variant text-md-on-surface',
                i === 0 && 'text-md-error',
                i === 6 && 'text-md-on-night-container'
              )}
            >
              {label}
            </span>
          ))}
        </div>
        {weeks.map((week) => (
          <div
            key={week[0]}
            className={cn(
              GRID_COLS,
              'grid-rows-[minmax(4rem,auto)_minmax(2.5rem,auto)] border-t border-md-outline-variant',
              'print:flex-1 print:grid-rows-[auto_auto] print:break-inside-avoid'
            )}
          >
            {/* 行見出し。スマホでは幅がないため縦書きにする */}
            <div className="row-span-2 grid grid-rows-subgrid text-[10px] sm:text-xs text-md-on-surface-variant bg-md-surface-container">
              <span className="flex items-center justify-center [writing-mode:vertical-rl] sm:[writing-mode:horizontal-tb]">
                年休
              </span>
              <span className="flex items-center justify-center border-t border-dashed border-md-outline-variant [writing-mode:vertical-rl] sm:[writing-mode:horizontal-tb]">
                代休
              </span>
            </div>
            {week.map(renderDay)}
          </div>
        ))}
      </div>

      {data && colonoscopyDates.length > 0 && (
        <section className="print:break-inside-avoid">
          <h3 className="text-sm font-semibold text-md-on-surface mb-2 print:mb-1">大腸検査の当番</h3>
          <div className="grid gap-2 sm:grid-cols-2 print:grid-cols-2">
            {colonoscopyDates.map((date) => {
              const duties = dutiesOn(date);
              return (
                <button
                  key={date}
                  type="button"
                  onClick={() => setOpenDate(date)}
                  className="flex items-center justify-between gap-3 px-4 py-3 print:py-1 rounded-md-lg print:rounded-none border border-md-outline-variant bg-md-surface text-left hover:bg-[var(--md-state-primary-hover)] transition-colors duration-md-s4 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <span className="min-w-0 print:flex print:gap-4 print:items-baseline">
                    <span className="block text-xs text-md-on-surface-variant print:whitespace-nowrap">
                      {formatMD(date)}午後
                    </span>
                    {DUTY_ROLES.map((role) => (
                      <span key={role} className="flex gap-2 mt-1 print:mt-0 text-sm">
                        <span className="w-12 print:w-auto flex-shrink-0 text-md-on-surface-variant">
                          {ROLE_LABELS[role]}
                        </span>
                        <span className="font-medium text-md-on-surface">
                          {duties
                            .filter((d) => roles[d.staff_id] === role)
                            .map((d) => names[d.staff_id])
                            .join('　') || '未定'}
                        </span>
                      </span>
                    ))}
                  </span>
                  <span
                    className={cn(
                      'flex-shrink-0 px-3 py-1 print:py-0 rounded-md-full text-xs font-medium',
                      duties.length < DUTY_TOTAL
                        ? 'bg-md-warning-container text-md-on-warning-container'
                        : 'bg-md-primary-container text-md-on-primary-container'
                    )}
                  >
                    {dutyCountLabel(duties.length)}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {data && openDate && (
        <DayDialog
          key={openDate}
          date={openDate}
          data={data}
          groups={groups.filter((g) => g.date === openDate)}
          staffList={staffList}
          names={names}
          staffId={staffId}
          onStaffChange={setStaffId}
          mutate={mutate}
          onClose={() => setOpenDate(null)}
        />
      )}
    </div>
  );
}
