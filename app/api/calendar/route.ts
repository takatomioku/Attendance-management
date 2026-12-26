import { NextRequest, NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/server';
import { badRequest, dbError, getLockState } from '@/lib/calendar-server';
import { isValidMonth, shiftMonth } from '@/lib/clinic-calendar';

export const dynamic = 'force-dynamic';

// 指定月のカレンダー表示に必要なデータをまとめて返す
export async function GET(request: NextRequest) {
  const month = request.nextUrl.searchParams.get('month');
  if (!isValidMonth(month)) return badRequest('month は YYYY-MM で指定してください');

  const supabase = createServiceClient();
  const from = `${month}-01`;
  const to = `${shiftMonth(month, 1)}-01`;
  // 代休は前後の月の当番からも取れるため、当番は広めに取得する
  const dutyFrom = `${shiftMonth(month, -6)}-01`;
  const dutyTo = `${shiftMonth(month, 2)}-01`;

  const [leaves, duties, used, closures, lock] = await Promise.all([
    supabase
      .from('staff_leaves')
      .select('id, staff_id, leave_date, half, kind, source_date')
      .gte('leave_date', from)
      .lt('leave_date', to)
      .order('created_at'),
    supabase
      .from('colonoscopy_duties')
      .select('staff_id, duty_date')
      .gte('duty_date', dutyFrom)
      .lt('duty_date', dutyTo)
      .order('duty_date')
      .order('created_at'),
    supabase
      .from('staff_leaves')
      .select('staff_id, source_date')
      .gte('source_date', dutyFrom)
      .lt('source_date', dutyTo),
    supabase
      .from('clinic_closures')
      .select('closed_date, period, reason')
      .gte('closed_date', from)
      .lt('closed_date', to)
      .order('closed_date'),
    getLockState(month),
  ]);

  const error = leaves.error || duties.error || used.error || closures.error || lock.error;
  if (error) return dbError(error);

  return NextResponse.json({
    leaves: leaves.data,
    duties: duties.data,
    usedDuties: used.data,
    closures: closures.data,
    deadline: lock.deadline,
    isAdmin: lock.isAdmin,
    locked: lock.locked,
  });
}
