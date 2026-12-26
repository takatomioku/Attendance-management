export type ActionType =
  | 'clock_in'
  | 'clock_out'
  | 'break_start'
  | 'break_end'
  | 'go_out'
  | 'return'
  | 'night_duty_start'
  | 'night_duty_end';

export type AttendanceStatus =
  | 'not_started'
  | 'working'
  | 'on_break'
  | 'out'
  | 'finished';

export type StaffRole = 'doctor' | 'nurse' | 'clerk';

export interface Staff {
  id: string;
  name: string;
  display_order: number;
  /** 職種。未設定なら null */
  role: StaffRole | null;
  /** 大腸検査の当番に入るか */
  colonoscopy: boolean;
  /** 最終在籍日（YYYY-MM-DD）。在籍中は null */
  retired_on: string | null;
}

export interface AttendanceRecord {
  id: string;
  staff_id: string;
  action: ActionType;
  timestamp: string;
  work_date: string;
  note: string | null;
  created_at: string;
  staff?: Staff;
}

export interface StaffMemo {
  id: string;
  staff_id: string;
  memo_date: string;
  content: string;
  created_at: string;
}

export interface DailyRemark {
  id: string;
  staff_id: string;
  remark_date: string;
  content: string;
}

export interface DailyStaffStatus {
  staff: Staff;
  status: AttendanceStatus;
  lastAction: ActionType | null;
  lastTimestamp: string | null;
  workHours: number | null;
  records: AttendanceRecord[];
}

export type Half = 'am' | 'pm';
export type LeavePeriod = 'full' | Half;
export type LeaveKind = 'annual' | 'comp';

/** 年休・代休（半日で1件。1日休みは午前・午後の2件） */
export interface StaffLeave {
  id: string;
  staff_id: string;
  leave_date: string;
  half: Half;
  kind: LeaveKind;
  source_date: string | null;
}

export interface ColonoscopyDuty {
  staff_id: string;
  duty_date: string;
}

export interface ClinicClosure {
  closed_date: string;
  period: LeavePeriod;
  reason: string | null;
}

export interface CalendarData {
  leaves: StaffLeave[];
  /** 代休のもとになりうる当番（表示月の6ヶ月前〜翌月） */
  duties: ColonoscopyDuty[];
  /** 代休として使用済みの当番 */
  usedDuties: { staff_id: string; source_date: string }[];
  closures: ClinicClosure[];
  deadline: string | null;
  isAdmin: boolean;
  /** 締め切り後のため入力できない（管理者は常に false） */
  locked: boolean;
}
