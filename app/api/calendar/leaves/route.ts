import { NextRequest, NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/server';
import { badRequest, dbError, rejectIfLocked } from '@/lib/calendar-server';
import { getClosedHalves, HALF_LABELS, isValidDate } from '@/lib/clinic-calendar';
import { Half } from '@/types';

// 年休・代休の登録。entries は半日単位（1日休みは午前・午後の2件）
// body: { staff_id, date, kind: 'annual'|'comp', entries: [{ half, source_date? }] }
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const { staff_id, date, kind, entries } = body ?? {};
  if (
    typeof staff_id !== 'string' ||
    !isValidDate(date) ||
    (kind !== 'annual' && kind !== 'comp') ||
    !Array.isArray(entries) ||
    entries.length < 1 ||
    entries.length > 2 ||
    !entries.every((e) => e?.half === 'am' || e?.half === 'pm')
  ) {
    return badRequest('入力内容が正しくありません');
  }
  if (kind === 'comp' && !entries.every((e) => isValidDate(e.source_date))) {
    return badRequest('どの当番の代休かを選んでください');
  }

  const lockedResponse = await rejectIfLocked(date);
  if (lockedResponse) return lockedResponse;

  const supabase = createServiceClient();
  const [closures, duty] = await Promise.all([
    supabase.from('clinic_closures').select('closed_date, period, reason').eq('closed_date', date),
    supabase
      .from('colonoscopy_duties')
      .select('id')
      .eq('staff_id', staff_id)
      .eq('duty_date', date)
      .maybeSingle(),
  ]);
  if (closures.error) return dbError(closures.error);
  if (duty.error) return dbError(duty.error);

  const closed = getClosedHalves(date, closures.data);
  for (const { half } of entries as { half: Half }[]) {
    if (closed[half]) return badRequest(`${HALF_LABELS[half]}は休診のため入力できません`);
    if (half === 'pm' && duty.data) {
      return badRequest('この日の午後は大腸検査の当番に入っています', 409);
    }
  }

  const { error } = await supabase.from('staff_leaves').insert(
    entries.map((e) => ({
      staff_id,
      leave_date: date,
      half: e.half,
      kind,
      source_date: kind === 'comp' ? e.source_date : null,
    }))
  );
  if (error?.code === '23505') {
    return badRequest('すでに入力済みか、選んだ当番の代休が使用済みです', 409);
  }
  if (error?.code === '23503') return badRequest('選んだ日の当番に入っていません', 409);
  if (error) return dbError(error);
  return NextResponse.json({ ok: true }, { status: 201 });
}

// 指定職員・指定日の年休または代休を取り消す
export async function DELETE(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const staffId = params.get('staff_id');
  const date = params.get('date');
  const kind = params.get('kind');
  if (!staffId || !isValidDate(date) || (kind !== 'annual' && kind !== 'comp')) {
    return badRequest('入力内容が正しくありません');
  }

  const lockedResponse = await rejectIfLocked(date);
  if (lockedResponse) return lockedResponse;

  const { error } = await createServiceClient()
    .from('staff_leaves')
    .delete()
    .eq('staff_id', staffId)
    .eq('leave_date', date)
    .eq('kind', kind);
  if (error) return dbError(error);
  return NextResponse.json({ ok: true });
}
