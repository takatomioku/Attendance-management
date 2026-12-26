import { NextRequest, NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/server';
import { badRequest, dbError, rejectIfLocked } from '@/lib/calendar-server';
import { COLONOSCOPY_STAFF, isColonoscopyDay, isValidDate } from '@/lib/clinic-calendar';

// 大腸検査当番の登録
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const { staff_id, date } = body ?? {};
  if (typeof staff_id !== 'string' || !isValidDate(date)) {
    return badRequest('入力内容が正しくありません');
  }

  const lockedResponse = await rejectIfLocked(date);
  if (lockedResponse) return lockedResponse;

  const supabase = createServiceClient();
  const [closures, leave, duties] = await Promise.all([
    supabase.from('clinic_closures').select('closed_date, period, reason').eq('closed_date', date),
    supabase
      .from('staff_leaves')
      .select('id')
      .eq('staff_id', staff_id)
      .eq('leave_date', date)
      .eq('half', 'pm')
      .maybeSingle(),
    supabase.from('colonoscopy_duties').select('staff_id').eq('duty_date', date),
  ]);
  if (closures.error) return dbError(closures.error);
  if (leave.error) return dbError(leave.error);
  if (duties.error) return dbError(duties.error);
  if (!isColonoscopyDay(date, closures.data)) return badRequest('大腸検査の実施日ではありません');
  if (leave.data) return badRequest('この日の午後は休みが入力されています', 409);
  if (duties.data.some((d) => d.staff_id === staff_id)) {
    return badRequest('すでに当番に入っています', 409);
  }
  if (duties.data.length >= COLONOSCOPY_STAFF) {
    return badRequest(`当番は${COLONOSCOPY_STAFF}人そろっています`, 409);
  }

  const { error } = await supabase.from('colonoscopy_duties').insert({ staff_id, duty_date: date });
  if (error?.code === '23505') return badRequest('すでに当番に入っています', 409);
  if (error) return dbError(error);
  return NextResponse.json({ ok: true }, { status: 201 });
}

// 大腸検査当番の取り消し（代休に使用済みなら外部キー制約で拒否される）
export async function DELETE(request: NextRequest) {
  const staffId = request.nextUrl.searchParams.get('staff_id');
  const date = request.nextUrl.searchParams.get('date');
  if (!staffId || !isValidDate(date)) return badRequest('入力内容が正しくありません');

  const lockedResponse = await rejectIfLocked(date);
  if (lockedResponse) return lockedResponse;

  const { error } = await createServiceClient()
    .from('colonoscopy_duties')
    .delete()
    .eq('staff_id', staffId)
    .eq('duty_date', date);
  if (error?.code === '23503') {
    return badRequest('この当番の代休が入力されています。先に代休を取り消してください', 409);
  }
  if (error) return dbError(error);
  return NextResponse.json({ ok: true });
}
