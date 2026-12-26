import { LeaveCalendar } from '@/components/calendar/LeaveCalendar';
import { getCalendarPageProps } from '@/lib/calendar-server';

export const dynamic = 'force-dynamic';

export default async function AdminCalendarPage() {
  const props = await getCalendarPageProps();
  return (
    <div>
      <div className="mb-6 print:hidden">
        <h1 className="text-2xl font-semibold text-md-on-surface tracking-tight">休みカレンダー</h1>
        <p className="text-sm text-md-on-surface-variant mt-1">
          年休・代休・大腸検査当番の管理。締め切り後も変更できます
        </p>
      </div>
      <LeaveCalendar {...props} showSettings />
    </div>
  );
}
