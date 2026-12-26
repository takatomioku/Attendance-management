-- =============================================
-- 休みカレンダー（年休・代休・大腸検査当番）
-- 既存環境への追加用。Supabase の SQL Editor でこのファイルだけを実行してください
-- （schema.sql を再実行すると職員の初期データが重複するため）
-- =============================================

-- 年休・代休。半日を1行とし、1日休みは午前・午後の2行で表す
CREATE TABLE staff_leaves (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  staff_id UUID NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  leave_date DATE NOT NULL,
  half TEXT NOT NULL CHECK (half IN ('am', 'pm')),
  kind TEXT NOT NULL CHECK (kind IN ('annual', 'comp')),
  source_date DATE, -- 代休のもとになった大腸検査当番の日
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (staff_id, leave_date, half),
  UNIQUE (staff_id, source_date), -- 1回の当番で取れる代休は半日1回だけ（NULLは重複可）
  CHECK ((kind = 'comp') = (source_date IS NOT NULL))
);
CREATE INDEX idx_staff_leaves_date ON staff_leaves(leave_date);

-- 大腸検査の当番
CREATE TABLE colonoscopy_duties (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  staff_id UUID NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  duty_date DATE NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (staff_id, duty_date)
);
CREATE INDEX idx_colonoscopy_duties_date ON colonoscopy_duties(duty_date);

-- 代休は本人の当番に紐付く。代休が残っている当番は削除できない
ALTER TABLE staff_leaves
  ADD CONSTRAINT staff_leaves_source_duty_fkey
  FOREIGN KEY (staff_id, source_date) REFERENCES colonoscopy_duties(staff_id, duty_date);

-- 臨時休診（この日・時間帯は入力不可になる）
CREATE TABLE clinic_closures (
  closed_date DATE PRIMARY KEY,
  period TEXT NOT NULL DEFAULT 'full' CHECK (period IN ('full', 'am', 'pm')),
  reason TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 月ごとの入力締め切り日（当日まで入力可）
CREATE TABLE calendar_deadlines (
  month TEXT PRIMARY KEY CHECK (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  deadline DATE NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 公開ポリシーは付けない（APIルートが service_role で操作する）
ALTER TABLE staff_leaves ENABLE ROW LEVEL SECURITY;
ALTER TABLE colonoscopy_duties ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinic_closures ENABLE ROW LEVEL SECURITY;
ALTER TABLE calendar_deadlines ENABLE ROW LEVEL SECURITY;
