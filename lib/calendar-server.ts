// 休みカレンダーのサーバー側共通処理（締め切り判定・エラー変換・ページの初期データ）
import { NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/server';
import { isAuthenticated } from '@/lib/auth';
import { getJSTDateString } from '@/lib/utils';
import { Staff } from '@/types';

type DbError = { code?: string; message: string };

export function badRequest(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

export function dbError(error: DbError) {
  console.error('[calendar]', error.code, error.message);
  // テーブル未作成（マイグレーション未実行）
  if (error.code === '42P01' || error.code === 'PGRST205') {
    return badRequest(
      'カレンダー用のテーブルがありません。supabase/leave_calendar.sql を実行してください',
      500
    );
  }
  return badRequest('データベースの処理に失敗しました', 500);
}

/** 締め切り日（当日まで入力可）を過ぎていて、管理者でもない場合に locked */
export async function getLockState(month: string) {
  const [{ data, error }, isAdmin] = await Promise.all([
    createServiceClient()
      .from('calendar_deadlines')
      .select('deadline')
      .eq('month', month)
      .maybeSingle(),
    isAuthenticated(),
  ]);
  const deadline: string | null = data?.deadline ?? null;
  const locked = !isAdmin && deadline !== null && getJSTDateString() > deadline;
  return { deadline, isAdmin, locked, error };
}

/** 書き込み前の締め切りチェック。入力不可ならエラーレスポンスを返す */
export async function rejectIfLocked(date: string) {
  const { locked, error } = await getLockState(date.slice(0, 7));
  if (error) return dbError(error);
  if (locked) return badRequest('締め切りを過ぎています。変更は管理者に連絡してください', 403);
  return null;
}

/** カレンダーページの初期データ。受付中の月があればその月、なければ当月を開く */
export async function getCalendarPageProps(): Promise<{ staffList: Staff[]; initialMonth: string }> {
  const supabase = createServiceClient();
  const today = getJSTDateString();
  const currentMonth = today.slice(0, 7);
  const [{ data: staffList }, { data: open }] = await Promise.all([
    supabase.from('staff').select('*').order('display_order', { ascending: true }),
    supabase
      .from('calendar_deadlines')
      .select('month')
      .gte('deadline', today)
      .gte('month', currentMonth)
      .order('month')
      .limit(1)
      .maybeSingle(),
  ]);
  return { staffList: (staffList as Staff[]) ?? [], initialMonth: open?.month ?? currentMonth };
}
