import { NextRequest, NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/server';
import { isAuthenticated } from '@/lib/auth';
import { badRequest, dbError } from '@/lib/calendar-server';
import { addDays, isValidDate, isValidMonth } from '@/lib/clinic-calendar';

const MAX_CLOSURE_DAYS = 31;
const unauthorized = () => badRequest('ログインが必要です', 401);

// 締め切り日の設定（deadline が null なら解除）
export async function PUT(request: NextRequest) {
  if (!(await isAuthenticated())) return unauthorized();
  const { month, deadline } = (await request.json().catch(() => null)) ?? {};
  if (!isValidMonth(month) || (deadline !== null && !isValidDate(deadline))) {
    return badRequest('入力内容が正しくありません');
  }
  const table = createServiceClient().from('calendar_deadlines');
  const { error } = deadline
    ? await table.upsert(
        { month, deadline, updated_at: new Date().toISOString() },
        { onConflict: 'month' }
      )
    : await table.delete().eq('month', month);
  if (error) return dbError(error);
  return NextResponse.json({ ok: true });
}

// 臨時休診の登録（期間指定可。登録済みの日は上書き）
export async function POST(request: NextRequest) {
  if (!(await isAuthenticated())) return unauthorized();
  const { from, to, period, reason } = (await request.json().catch(() => null)) ?? {};
  if (!isValidDate(from) || !isValidDate(to) || !['full', 'am', 'pm'].includes(period)) {
    return badRequest('入力内容が正しくありません');
  }
  if (to < from) return badRequest('終了日は開始日以降にしてください');
  if (to >= addDays(from, MAX_CLOSURE_DAYS)) {
    return badRequest(`一度に登録できるのは${MAX_CLOSURE_DAYS}日までです`);
  }

  const rows = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    rows.push({
      closed_date: d,
      period,
      reason: typeof reason === 'string' && reason.trim() ? reason.trim() : null,
    });
  }
  const { error } = await createServiceClient()
    .from('clinic_closures')
    .upsert(rows, { onConflict: 'closed_date' });
  if (error) return dbError(error);
  return NextResponse.json({ ok: true }, { status: 201 });
}

// 臨時休診の解除
export async function DELETE(request: NextRequest) {
  if (!(await isAuthenticated())) return unauthorized();
  const date = request.nextUrl.searchParams.get('date');
  if (!isValidDate(date)) return badRequest('入力内容が正しくありません');
  const { error } = await createServiceClient()
    .from('clinic_closures')
    .delete()
    .eq('closed_date', date);
  if (error) return dbError(error);
  return NextResponse.json({ ok: true });
}
