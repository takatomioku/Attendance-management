'use client';

import { useCallback, useEffect, useState } from 'react';
import { UserMinus } from 'lucide-react';
import { Staff } from '@/types';

const inputClass =
  'border border-md-outline-variant rounded-md-md px-3 py-2 text-sm text-md-on-surface bg-md-surface focus:outline-none focus:ring-2 focus:ring-primary';

const formatDate = (date: string) => date.split('-').map(Number).join('/');

/** 退職した職員を画面から隠す設定（最終在籍日の登録・解除） */
export function RetirementSettings() {
  const [staffList, setStaffList] = useState<Staff[]>([]);
  const [staffId, setStaffId] = useState('');
  const [lastDay, setLastDay] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const data = await (await fetch('/api/staff', { cache: 'no-store' })).json();
      if (!Array.isArray(data)) throw new Error();
      setStaffList(data);
    } catch {
      setError('職員一覧の読み込みに失敗しました');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const save = async (id: string, retiredOn: string | null) => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/admin/staff', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, retired_on: retiredOn }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setStaffId('');
      setLastDay('');
      await load();
    } catch (e: unknown) {
      setError((e instanceof Error && e.message) || '保存に失敗しました');
    } finally {
      setBusy(false);
    }
  };

  const retired = staffList.filter((s) => s.retired_on);

  return (
    <div className="bg-md-surface rounded-md-xl shadow-md-1 overflow-hidden max-w-2xl mt-6">
      <div className="px-6 py-4 border-b border-md-outline-variant">
        <h2 className="font-semibold text-md-on-surface text-sm tracking-wide flex items-center gap-2">
          <UserMinus className="w-4 h-4 text-primary" />
          退職する職員
        </h2>
        <p className="text-xs text-md-on-surface-variant mt-1">
          最終在籍日の翌日から、打刻画面や休みカレンダーに名前が出なくなります。過去の打刻や月次集計は残ります。
        </p>
      </div>

      <div className="px-6 py-6 space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="職員"
            value={staffId}
            onChange={(e) => setStaffId(e.target.value)}
            className={inputClass}
          >
            <option value="">職員を選択</option>
            {staffList
              .filter((s) => !s.retired_on)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </select>
          <input
            type="date"
            aria-label="最終在籍日"
            value={lastDay}
            onChange={(e) => setLastDay(e.target.value)}
            className={inputClass}
          />
          <span className="text-sm text-md-on-surface-variant">まで在籍</span>
          <button
            onClick={() => save(staffId, lastDay)}
            disabled={busy || !staffId || !lastDay}
            className="px-5 py-2 rounded-md-full bg-md-primary-container text-md-on-primary-container text-sm font-medium hover:shadow-md-1 transition-[box-shadow] duration-md-s4 disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            設定
          </button>
        </div>

        {retired.length > 0 && (
          <ul className="divide-y divide-md-outline-variant border-y border-md-outline-variant">
            {retired.map((s) => (
              <li key={s.id} className="flex items-center gap-3 py-2 text-sm">
                <span className="font-medium text-md-on-surface">{s.name}</span>
                <span className="flex-1 text-md-on-surface-variant">
                  {formatDate(s.retired_on!)}まで在籍
                </span>
                <button
                  onClick={() => save(s.id, null)}
                  disabled={busy}
                  aria-label={`${s.name}の退職設定を解除`}
                  className="px-3 py-1.5 rounded-md-full text-xs font-medium text-md-error hover:bg-md-error-container disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  解除
                </button>
              </li>
            ))}
          </ul>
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
    </div>
  );
}
