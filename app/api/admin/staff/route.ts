import { NextRequest, NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/server';
import { isAuthenticated } from '@/lib/auth';
import { isValidDate } from '@/lib/clinic-calendar';

// 最終在籍日の設定（retired_on が null なら解除）
export async function PUT(request: NextRequest) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: 'ログインが必要です' }, { status: 401 });
  }
  const { id, retired_on } = (await request.json().catch(() => null)) ?? {};
  if (typeof id !== 'string' || (retired_on !== null && !isValidDate(retired_on))) {
    return NextResponse.json({ error: '入力内容が正しくありません' }, { status: 400 });
  }

  const { data, error } = await createServiceClient()
    .from('staff')
    .update({ retired_on })
    .eq('id', id)
    .select('id');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (data.length === 0) {
    return NextResponse.json({ error: '職員が見つかりません' }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
