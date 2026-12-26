// =============================================
// 休みカレンダーの休診日・祝日・大腸検査日の判定（DBアクセスなし）
// 日付はすべて YYYY-MM-DD 文字列で扱い、曜日計算はUTCで行う（実行環境のTZに依存させない）
// =============================================
import {
  ClinicClosure,
  Half,
  LeaveKind,
  LeavePeriod,
  Staff,
  StaffLeave,
  StaffRole,
} from '@/types';

export const STAFF_ROLES: StaffRole[] = ['nurse', 'clerk', 'doctor'];
export const ROLE_LABELS: Record<StaffRole, string> = {
  nurse: '看護師',
  clerk: '事務',
  doctor: '医師',
};

/** 大腸検査の当番に入る職種 */
export type DutyRole = Exclude<StaffRole, 'doctor'>;
export const DUTY_ROLES: DutyRole[] = ['nurse', 'clerk'];

/** 大腸検査の当番の職種別の定員 */
export const COLONOSCOPY_CAPACITY: Record<DutyRole, number> = { nurse: 3, clerk: 1 };

/** 大腸検査の当番での職種。当番に入らない職員（医師・職種未設定を含む）は null */
export function getDutyRole(staff: Pick<Staff, 'role' | 'colonoscopy'>): DutyRole | null {
  return staff.colonoscopy && staff.role && staff.role !== 'doctor' ? staff.role : null;
}

export const DOW_LABELS = ['日', '月', '火', '水', '木', '金', '土'];
export const HALF_LABELS: Record<Half, string> = { am: '午前', pm: '午後' };
export const PERIOD_LABELS: Record<LeavePeriod, string> = { full: '1日', am: '午前', pm: '午後' };
export const LEAVE_KIND_LABELS: Record<LeaveKind, string> = { annual: '年休', comp: '代休' };

export function isValidMonth(v: unknown): v is string {
  return typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
}

export function isValidDate(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
}

export function dayOfWeek(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/** 1/13（水） */
export function formatMD(date: string): string {
  const [, m, d] = date.split('-').map(Number);
  return `${m}/${d}（${DOW_LABELS[dayOfWeek(date)]}）`;
}

/** その月の全日付 */
export function monthDates(month: string): string[] {
  const dates: string[] = [];
  for (let d = `${month}-01`; d.slice(0, 7) === month; d = addDays(d, 1)) dates.push(d);
  return dates;
}

/** その月の第何週目の曜日か（第2水曜なら2） */
function nthOfMonth(date: string): number {
  return Math.ceil(Number(date.slice(8)) / 7);
}

const FIXED_HOLIDAYS: Record<string, string> = {
  '01-01': '元日',
  '02-11': '建国記念の日',
  '02-23': '天皇誕生日',
  '04-29': '昭和の日',
  '05-03': '憲法記念日',
  '05-04': 'みどりの日',
  '05-05': 'こどもの日',
  '08-11': '山の日',
  '11-03': '文化の日',
  '11-23': '勤労感謝の日',
};
// 月 → [第n月曜, 名称]
const MONDAY_HOLIDAYS: Record<string, [number, string]> = {
  '01': [2, '成人の日'],
  '07': [3, '海の日'],
  '09': [3, '敬老の日'],
  '10': [2, 'スポーツの日'],
};

/** 祝日法で直接定められた祝日（春分・秋分は 2099 年まで有効な近似式） */
function baseHoliday(date: string): string | null {
  const fixed = FIXED_HOLIDAYS[date.slice(5)];
  if (fixed) return fixed;

  const [y, m, d] = date.split('-').map(Number);
  const monday = MONDAY_HOLIDAYS[date.slice(5, 7)];
  if (monday && dayOfWeek(date) === 1 && nthOfMonth(date) === monday[0]) return monday[1];

  const offset = 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4);
  if (m === 3 && d === Math.floor(20.8431 + offset)) return '春分の日';
  if (m === 9 && d === Math.floor(23.2488 + offset)) return '秋分の日';
  return null;
}

/** 祝日名（振替休日・国民の休日を含む）。祝日でなければ null */
export function getHolidayName(date: string): string | null {
  const base = baseHoliday(date);
  if (base) return base;
  // 振替休日: 直前に連続する祝日のどれかが日曜
  for (let d = addDays(date, -1); baseHoliday(d); d = addDays(d, -1)) {
    if (dayOfWeek(d) === 0) return '振替休日';
  }
  // 国民の休日: 前日と翌日が祝日
  if (baseHoliday(addDays(date, -1)) && baseHoliday(addDays(date, 1))) return '国民の休日';
  return null;
}

/** 午前・午後それぞれの休診理由。診療している時間帯は null */
export function getClosedHalves(
  date: string,
  closures: ClinicClosure[]
): Record<Half, string | null> {
  const dow = dayOfWeek(date);
  const nth = nthOfMonth(date);

  const holiday = getHolidayName(date);
  if (holiday) return { am: holiday, pm: holiday };
  if (dow === 0) return { am: '日曜', pm: '日曜' };
  // 土曜は第1・第3の午前のみ診療
  if (dow === 6 && nth !== 1 && nth !== 3) return { am: '休診', pm: '休診' };

  const result: Record<Half, string | null> = {
    am: null,
    pm: dow === 6 || (dow === 3 && nth % 2 === 1) ? '休診' : null,
  };
  const closure = closures.find((c) => c.closed_date === date);
  if (closure) {
    const reason = closure.reason || '臨時休診';
    if (closure.period !== 'pm') result.am = reason;
    if (closure.period !== 'am') result.pm = reason;
  }
  return result;
}

/** 大腸検査日（第2・第4水曜の午後）。午後が休診なら実施しない */
export function isColonoscopyDay(date: string, closures: ClinicClosure[]): boolean {
  const nth = nthOfMonth(date);
  return (
    dayOfWeek(date) === 3 && (nth === 2 || nth === 4) && !getClosedHalves(date, closures).pm
  );
}

/** 同じ職員・同じ日・同じ種別の半日2件を1つにまとめた休み */
export interface LeaveGroup {
  staff_id: string;
  date: string;
  kind: LeaveKind;
  period: LeavePeriod;
  /** 代休のもとになった当番日 */
  sources: string[];
}

export function groupLeaves(leaves: StaffLeave[]): LeaveGroup[] {
  const groups = new Map<string, LeaveGroup>();
  for (const l of leaves) {
    const key = `${l.staff_id}|${l.leave_date}|${l.kind}`;
    const group = groups.get(key);
    if (group) {
      group.period = 'full';
      if (l.source_date) group.sources = [...group.sources, l.source_date].sort();
    } else {
      groups.set(key, {
        staff_id: l.staff_id,
        date: l.leave_date,
        kind: l.kind,
        period: l.half,
        sources: l.source_date ? [l.source_date] : [],
      });
    }
  }
  return Array.from(groups.values());
}

/** 月次集計・Excel用の表記。例: 1日 / 午前半休 / 午後（1/27分） */
export function formatLeaveDetail(g: LeaveGroup): string {
  if (g.kind === 'annual') return g.period === 'full' ? '1日' : `${HALF_LABELS[g.period]}半休`;
  const sources = g.sources.map((d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`);
  return `${PERIOD_LABELS[g.period]}（${sources.join('、')}分）`;
}
