import { NextRequest, NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/server';
import { badRequest, dbError, rejectIfLocked } from '@/lib/calendar-server';
import {
  COLONOSCOPY_CAPACITY,
  getDutyRole,
  isColonoscopyDay,
  isValidDate,
  ROLE_LABELS,
} from '@/lib/clinic-calendar';
import { Staff } from '@/types';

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
  const [closures, leave, duties, staff] = await Promise.all([
    supabase.from('clinic_closures').select('closed_date, period, reason').eq('closed_date', date),
    supabase
      .from('staff_leaves')
      .select('id')
      .eq('staff_id', staff_id)
      .eq('leave_date', date)
      .eq('half', 'pm')
      .maybeSingle(),
    supabase.from('colonoscopy_duties').select('staff_id').eq('duty_date', date),
    supabase.from('staff').select('id, role, colonoscopy'),
  ]);
  if (closures.error) return dbError(closures.error);
  if (leave.error) return dbError(leave.error);
  if (duties.error) return dbError(duties.error);
  if (staff.error) return dbError(staff.error);

  const staffList = staff.data as Pick<Staff, 'id' | 'role' | 'colonoscopy'>[];
  const member = staffList.find((s) => s.id === staff_id);
  const role = member && getDutyRole(member);
  if (!role) return badRequest('大腸検査の当番に入る職員として登録されていません');
  if (!isColonoscopyDay(date, closures.data)) return badRequest('大腸検査の実施日ではありません');
  if (leave.data) return badRequest('この日の午後は休みが入力されています', 409);
  if (duties.data.some((d) => d.staff_id === staff_id)) {
    return badRequest('すでに当番に入っています', 409);
  }
  const sameRole = duties.data.filter(
    (d) => staffList.find((s) => s.id === d.staff_id)?.role === role
  );
  if (sameRole.length >= COLONOSCOPY_CAPACITY[role]) {
    return badRequest(`${ROLE_LABELS[role]}は${COLONOSCOPY_CAPACITY[role]}人そろっています`, 409);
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
