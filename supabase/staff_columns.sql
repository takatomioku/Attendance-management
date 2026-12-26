-- =============================================
-- 職員マスタの追加列（既存環境への追加用。繰り返し実行しても問題ない）
-- role / colonoscopy は Table Editor、retired_on は管理画面の「設定」で入力する
-- =============================================

ALTER TABLE staff
  ADD COLUMN IF NOT EXISTS role TEXT,
  ADD COLUMN IF NOT EXISTS colonoscopy BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS retired_on DATE;

ALTER TABLE staff DROP CONSTRAINT IF EXISTS staff_role_check;
ALTER TABLE staff ADD CONSTRAINT staff_role_check CHECK (role IN ('doctor', 'nurse', 'clerk'));
