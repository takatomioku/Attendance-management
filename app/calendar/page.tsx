import { ChevronLeft } from 'lucide-react';
import { LeaveCalendar } from '@/components/calendar/LeaveCalendar';
import { getCalendarPageProps } from '@/lib/calendar-server';

export const dynamic = 'force-dynamic';

export default async function CalendarPage() {
  const props = await getCalendarPageProps();
  return (
    <main className="min-h-screen bg-md-surface print:min-h-0">
      <div className="max-w-5xl mx-auto px-2 sm:px-6 pt-4 pb-12 print:max-w-none print:p-0">
        <a
          href="/"
          className="print:hidden inline-flex items-center px-2 py-2 text-sm text-md-on-surface-variant hover:text-md-on-surface transition-colors duration-md-s4"
        >
          <ChevronLeft className="w-4 h-4" />
          打刻画面
        </a>
        <div className="px-2 mt-2 mb-4 print:hidden">
          <h1 className="text-2xl font-semibold text-md-on-surface tracking-tight">
            休みカレンダー
          </h1>
          <p className="text-sm text-md-on-surface-variant mt-1">
            日付を押して、年休・代休・大腸検査の当番を入力してください
          </p>
        </div>
        <LeaveCalendar {...props} />
      </div>
    </main>
  );
}
