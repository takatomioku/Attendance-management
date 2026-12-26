# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## プロジェクト概要

医療クリニック向け勤怠管理Webアプリ。職員が休憩室のQRコードをスマホで読み取り打刻する。管理者はダッシュボードで勤怠を管理する。

## コマンド

```bash
npm run dev      # 開発サーバー起動（http://localhost:3000）
npm run build    # 本番ビルド
npm run lint     # ESLint
```

キャッシュ起因のエラーが出た場合:
```bash
rm -rf .next node_modules && npm install
```

## アーキテクチャ

### データフロー

**ブラウザ（クライアント）から Supabase へ直接アクセスしない。** アクセス経路は2種類：

```
① Server Components（app/page.tsx, app/admin/page.tsx など）
     └─ createServiceClient() で Supabase を直接操作
          └─ props として Client Components へ渡す

② Client Components のユーザー操作（打刻送信・レコード編集など）
     └─ fetch('/api/...') でAPIルートへ
          └─ createServiceClient() でSupabase操作（service_roleキー使用）
```

### APIルート一覧

| ルート | メソッド | 用途 |
|--------|---------|------|
| `/api/staff` | GET | 職員一覧取得 |
| `/api/attendance` | POST | 打刻送信 |
| `/api/attendance/status` | GET | 職員の最終打刻状態取得（単件、現在未使用） |
| `/api/admin/records` | GET / POST | 管理者用打刻記録の取得・追加 |
| `/api/admin/records/[id]` | PUT / DELETE | 個別レコードの編集・削除 |
| `/api/admin/export` | GET | Excelエクスポート（職員別シート、J列に連絡メモ、K列に備考、L列に有給、M〜O列に休みカレンダー。要ログイン） |
| `/api/admin/cleanup` | GET / DELETE | 古いデータの件数確認・一括削除 |
| `/api/admin/remarks` | GET / PUT | 管理者備考の取得（`?month=YYYY-MM`）・upsert/削除 |
| `/api/admin/ip-allowlist` | GET / POST / DELETE | 院内Wi-Fi打刻制限の設定取得・ON/OFF切替・許可IP追加/削除 |
| `/api/admin/ip-allowlist/auto` | POST | IP監視プログラムからの許可IP自動更新（Bearerトークン認証） |
| `/api/admin/staff` | PUT | 職員の最終在籍日（`retired_on`）の設定・解除（要ログイン） |
| `/api/memos` | GET / POST | 連絡メモの取得・投稿（`?month=YYYY-MM` でフィルタ） |
| `/api/calendar` | GET | 休みカレンダーの月データ一式（`?month=YYYY-MM`） |
| `/api/calendar/leaves` | POST / DELETE | 年休・代休の登録・取り消し |
| `/api/calendar/duties` | POST / DELETE | 大腸検査当番の登録・取り消し |
| `/api/admin/calendar` | PUT / POST / DELETE | 締め切り日の設定（PUT）、臨時の休みの登録・解除（要ログイン） |

### 管理者画面一覧

| パス | 内容 |
|------|------|
| `/admin` | ダッシュボード（当日の職員ステータス一覧） |
| `/admin/monthly` | 月次集計 |
| `/admin/calendar` | 休みカレンダー（締め切り日・臨時の休みの設定、締め切り後の修正） |
| `/admin/edit` | 打刻修正（レコードの追加・編集・削除） |
| `/admin/settings` | 設定（古いデータの一括削除・退職者の設定・院内Wi-Fi打刻制限） |

`app/admin/layout.tsx` が管理者共通レイアウト（ナビゲーション・ログアウトボタン）を提供。

### Supabaseクライアントの使い分け

| 関数 | ファイル | 用途 |
|------|---------|------|
| `createServiceClient()` | `lib/supabase/server.ts` | APIルート・Server Componentsでのデータ操作（RLSをバイパス） |
| `createSessionClient()` | `lib/supabase/server.ts` | ミドルウェアでの認証チェック |
| `createClient()` | `lib/supabase/client.ts` | ブラウザ側のSupabase Auth（ログイン/ログアウトのみ） |

**重要:** `createServiceClient()` は内部で `cache: 'no-store'` を指定したカスタム fetch を使う。Next.js 14 が Server Component 内の fetch を自動キャッシュするため、これを外すとダッシュボードが古いデータを返し続ける。

### 認証

- 管理者のみ Supabase Auth（email/password）でログイン
- `middleware.ts` が `/admin/*` を保護（`/admin/login` は除外）
- 職員の打刻画面（`/`）は認証なし

### 打刻画面のデータ取得とステータス管理

`app/page.tsx`（Server Component）がページ読み込み時に職員一覧と当日の全打刻記録を `Promise.all` で並列取得し、`initialStatuses: Record<string, ActionType | null>` として `PunchFlow` へ渡す。

`PunchFlow.tsx` はこれを `currentStatuses` ローカル状態に持ち、打刻成功のたびに該当職員のステータスを更新する。これによりページ再読み込みなしでも、連続打刻時に正しい次のアクションが表示される。`/api/attendance/status` はルートとして存在するが打刻画面からは呼ばれない。

### 未退勤の警告（incompleteDates）

`app/page.tsx` は当日記録とは別に、**過去7日**（`weekAgo <= work_date < today`）の打刻も取得する。`(staff_id, work_date)` ごとの最終アクションが `clock_out` でない日を「未退勤」とみなし、`incompleteDates: Record<string, string[]>`（職員ID→日付配列）として `PunchFlow` へ渡す。

`PunchFlow.tsx` の確認画面で、選択アクションが `clock_in` かつ該当職員に未退勤の日があるとき、退勤忘れの警告を表示する（打刻自体はブロックせず「確定する」で続行可能）。

### PunchFlow のステップ遷移

`components/PunchFlow.tsx` は打刻・連絡メモ・タイムカード確認の3系統を持つ：

```
【打刻】       select_name → select_action → confirm → success → (3秒後) select_name
【メモ】       select_name → memo_name → memo_input → memo_success → (3秒後) select_name
【タイムカード】 select_name → timecard_name → timecard_view（戻るで timecard_name へ）
```

- `currentStatuses`（ローカル状態）で職員ごとの最新アクションを管理
- 打刻成功時に `setCurrentStatuses` で該当職員のステータスを即時更新
- メモ送信は `POST /api/memos`
- タイムカード確認は `GET /api/admin/records?month=YYYY-MM` を職員IDでクライアントフィルタ

### 打刻のステートマシン

`lib/utils.ts` の `ACTION_FLOW` で定義。最後の打刻アクションから次に可能なアクションが決まる:

```
none → clock_in
clock_in → break_start | go_out | night_duty_start | clock_out
break_start → break_end
break_end → break_start | go_out | night_duty_start | clock_out
go_out → return
return → break_start | go_out | night_duty_start | clock_out
night_duty_start → night_duty_end
night_duty_end → break_start | go_out | night_duty_start | clock_out
clock_out → clock_in  （複数セッション対応）
```

### ダッシュボードのリアルタイム更新

`app/admin/page.tsx` は `export const dynamic = 'force-dynamic'` を設定したServer Component。ただしNext.js 14のクライアントサイドRouter Cacheにより、ナビゲーション時に30秒間古いデータが返る問題があるため：

- `next.config.js` で `experimental.staleTimes.dynamic = 0` を設定（Router Cache無効化）
- `components/admin/DashboardRefresher.tsx`（Client Component）がマウント時と30秒ごとに `router.refresh()` を呼ぶ

### 院内Wi-Fi打刻制限

職員が院内ネットワークからのみ打刻できるようにする仕組み。

- 判定の基準は**院内回線のグローバルIP**（プロバイダがWAN側に割り当てるIP）。LAN内のプライベートIP（192.168.x.x）はVercelからは見えない。
- リクエスト元IPは `lib/ip.ts` の `getClientIp()` が `x-forwarded-for` の先頭から取得（Vercelが設定）。
- 照合は `lib/ip.ts` の CIDR マッチで行い、**IPv4 / IPv6 両対応**（BigIntでビット演算）。`::ffff:1.2.3.4` のIPv4射影アドレスはIPv4に正規化。
- ゲート判定は `lib/ip-gate.ts` の `getIpGateState()`。打刻API（`/api/attendance` POST）と管理API（`/api/admin/ip-allowlist` GET）の両方で使う。
- **fail-open設計（締め出し防止）**: 制限OFF時、または許可リストが空（=未設定・マイグレーション未実行）の場合は常に許可。設定ミスで全員が打刻不能になる事故を防ぐ。テーブルが存在しない場合もエラーを握り潰して許可する。
- 許可IPの提案 `suggestCidr()`: IPv4は `/32`（同一回線の端末はNATで同じグローバルIPになる）、IPv6は `/64` プレフィックス（端末ごとにアドレスが変わるためネットワーク単位で許可）。
- 管理UIは `components/admin/IpAllowlistSettings.tsx`（`/admin/settings` に配置）。今サーバーに見えているIPの表示、ワンクリック登録、手動CIDR追加、ON/OFFトグルを提供。**動的IP対策**として、回線IPが変わったら院内端末でこの画面を開き「この端末のIPを追加」を押すだけで更新できる。
- ブロック時は打刻APIが `403 { code: 'ip_blocked' }` を返し、`PunchFlow.tsx` がそのメッセージ（管理者に伝えるIP付き）を画面に表示する。ブロックはサーバーログにも `console.warn` で記録。
- **認証**: `/api/admin/ip-allowlist` は `lib/auth.ts` の `isAuthenticated()`（`createSessionClient().auth.getUser()`）で各ハンドラをガードする。middleware は `/admin/:path*`（ページ）のみ保護し `/api/admin/*` は対象外のため、APIルート側で明示的に認証する。
- **IP変更時の自動更新**: 院内回線のIPは毎週日曜（AM4〜5時頃）に変わる。院長ノートPCで1時間ごとに動くIP監視プログラム（別リポジトリ `IP_inform_app` の `ip_monitor.py`）が変化を検知すると、`POST /api/admin/ip-allowlist/auto` に `{ newIp, oldIp, host, detectedAt }` を直接送る（失敗時は次回実行で再試行、結果はGmail通知に記載）。APIは管理者セッションではなく環境変数 `IP_AUTO_UPDATE_TOKEN` の Bearer トークンで認証する（未設定なら常に401）。新IPを `自動登録（IP監視）…` ラベルで追加し、旧IPは**同ラベルの行だけ**削除する（手動登録行は消さない）。
- **既知の限界**: IP制限は「自宅・外出先からの打刻防止」には有効だが万能ではない。(1) v6プラス等のIPoEでグローバルIPv4が他事業者と共有(CGN)される場合、同一IPの第三者を誤って許可しうる。(2) フレッツのIPv6委任プレフィックスが /56・/48 の環境では端末ごとに /64 が変わるため、必要に応じて手動で短いプレフィックスを登録する。物理QR運用との併用が前提。

### 休みカレンダー（年休・代休・大腸検査当番）

職員用 `/calendar`（打刻画面と同じくログインなし）と管理者用 `/admin/calendar` は同じ `components/calendar/LeaveCalendar.tsx` を使う。管理者用だけ `CalendarSettings` を表示する。

- **休診・祝日・検査日の判定**は `lib/clinic-calendar.ts` に集約（DBアクセスなし、画面とAPIの両方で使う）。休診は日曜・祝日・第2第4第5土曜・第1第3土曜の午後・第1第3第5水曜の午後と `clinic_closures`。大腸検査は第2・第4水曜の午後（午後が休診なら実施しない）。祝日は計算で求めており、法改正で祝日が変わったら `FIXED_HOLIDAYS` / `MONDAY_HOLIDAYS` を直す。
- **休みは半日1行**で `staff_leaves` に保存し、1日休みは午前・午後の2行。表示時に `groupLeaves()` でまとめる。
- **代休は本人の大腸検査当番に紐付く**（`source_date`）。当番1回につき半日1回。二重使用はユニーク制約、当番に入っていない人の代休と、代休が残る当番の削除は外部キー制約で防ぐ。先に当番を登録しないと代休は入力できない。
- **職種**は `staff.role`（`nurse` / `clerk` / `doctor`）、大腸検査に入るかは `staff.colonoscopy`。入力画面の名前は職種別に並べ、職種が未設定の職員は「その他」に出る。医師と未設定の職員は年休だけ入力できる。職員を追加したら Supabase の Table Editor で両方を設定する。
- 当番の定員は職種別（`COLONOSCOPY_CAPACITY`: 看護師3人・事務1人）で、超える登録は拒否する。
- **締め切り**は月ごと（`calendar_deadlines`）で当日まで入力可。過ぎると職員は登録も取り消しもできず、ログイン中の管理者だけ変更できる。判定は `lib/calendar-server.ts` の `getLockState()`。
- 休診日への入力は管理者でも不可。入力後に臨時の休みを設定した場合、入力は消さずに赤く表示し、管理者画面に一覧を出す。
- **印刷**は「印刷」ボタン（`window.print()`）と Tailwind の `print:` 指定で、A4横1枚に収める。用紙設定の `@page` は他の画面の印刷に影響しないよう `LeaveCalendar.tsx` 内の `<style>` に置く。
- Tailwind は `lib/` を走査しないため、色クラスは `components/calendar/chips.ts` に置く。

### 退職者の扱い

`staff.retired_on`（最終在籍日）を `/admin/settings` の `RetirementSettings` で設定すると、翌日から画面に出なくなる。判定は `lib/utils.ts` の `isEmployedOn(staff, date)`。

- 隠れる場所: 打刻画面（打刻・メモ・タイムカード）、ダッシュボード、休みカレンダーの名前の選択肢（退職日より後の日付のみ）、月次集計とExcel（退職の翌月から。ただし打刻が残っている月は出す）
- 打刻修正の選択肢には「（退職）」を付けて残す（過去の打刻を直せるように）
- **`staff` の行は削除しない**。打刻・メモ・備考・休みが `ON DELETE CASCADE` ですべて消える

### タイムゾーン

- DBには UTC で保存
- 表示・`work_date` の計算はすべて JST（UTC+9）に変換
- `lib/utils.ts` の `getJSTDateString()` / `formatTime()` / `formatLiveClock()` を使用
- タイムゾーンライブラリは使わず `+9h` のオフセット手動計算

### 勤務時間計算

`lib/utils.ts` の `calculateWorkHours(records)`:
- `clock_in → clock_out` の差分を合計
- `break_start → break_end` と `go_out → return` の時間を差し引く
- `night_duty_start` / `night_duty_end` は時間計算に影響しない（マーカーのみ）
- 戻り値: 時間単位（小数点1桁）
- 退勤レコードがない日は勤務時間0として集計される

### 月次クエリの日付範囲

`/api/admin/records?month=YYYY-MM` は `work_date >= YYYY-MM-01 AND work_date < 翌月-01` で取得する。`lte('work_date', \`${month}-31\`)` は4月など31日未満の月でPostgreSQLエラーになるため使わない。

### Excelエクスポート

`/api/admin/export?month=YYYY-MM` が `.xlsx` を返す（`xlsx` ライブラリ使用）:
- 職員ごとに1シート（シート名 = 職員名）
- A列: 日付、B〜I列: 出勤・退勤・休憩開始・休憩終了・外出・帰院・夜間当番開始・夜間当番終了、**J列: 連絡メモ**（同日の `staff_memos` を「、」で結合）、**K列: 備考**（`daily_remarks`）、**L列: 有給**
- L列は**有給管理アプリ（別Supabaseプロジェクト・Prisma）のDB**を `lib/leave.ts` の `fetchMonthlyLeaves()` が `pg` で直接読む（読み取りのみ）。承認済みの `ANNUAL`→「有給（1日）」、`HALF_DAY`→「有給（午前半休）/（午後半休）」、`HOURLY`→「時間休（N時間）」。複数日の申請は1日ずつ展開。シート末尾に「合計」行
- 職員の紐付けは**名前**（空白を除去して比較）。両アプリで漢字が違うと紐付かないので、職員名を変えるときは両方を揃える
- 日付は `to_char` で文字列化して取得する（pg の Date 変換はローカルTZの影響を受けるため）
- M〜O列は**休みカレンダー**の内容（年休・代休・大腸検査）。L列の有給（有給管理アプリの承認済み）とは出どころが別で、突き合わせはしていない。取得に失敗しても出力は続行し、ヘッダーに「（取得失敗）」が付く
- 有給DBの取得に失敗しても勤怠の出力は続行し、ヘッダーが「有給（取得失敗）」になる（サーバーログに `[export]`）

## UIデザイン方針

- スタイル: Material Design 3 ベース、ミニマル・クリニカル（医療系）
- カラー: ホワイト背景、アクセントにティールグリーン（#009688）をMD3 primaryとして使用
- フォント: 日本語は Noto Sans JP、英数字は DM Sans、**時計表示のみ DM Mono**（`font-dm-mono`）
- アニメーション: Framer Motion（`components/PunchFlow.tsx` / `app/admin/**`）、控えめなフェードスライド中心
- **絶対に使わないもの**: 汎用的な紫グラデーション、Inter / Arial

## UIコーディングルール

### カラー管理（CSS変数 — 直書き禁止）

`app/globals.css` に2層構造で定義：

```
MD3トークン（--md-sys-color-*）
  └─ 後方互換エイリアス（--color-primary など）
       └─ Tailwindクラス（bg-primary, text-primary など）
```

- **MD3カラーロール**を使うこと: `bg-md-surface`, `text-md-on-surface-variant`, `bg-md-primary-container` など
- 夜間当番用に `bg-md-night-container` / `text-md-on-night-container`（ネイビー系）を定義済み
- `bg-[#009688]` のような直書きは違反
- 状態レイヤーは `var(--md-state-primary-hover)` / `var(--md-state-primary-focus)` を使う

### MD3シェイプ・エレベーション

```
角丸: rounded-md-sm(8px) / md-md(12px) / md-lg(16px) / md-xl(28px) / md-full(pill)
影:   shadow-md-1 / shadow-md-2 / shadow-md-3
```

### ボタンの種類

| 種類 | 実装 | 用途 |
|------|------|------|
| Filled Button | `bg-primary text-white rounded-md-full` | 主要アクション |
| Filled Tonal | `bg-md-primary-container text-md-on-primary-container rounded-md-full` | 副次アクション |
| Outlined Card | `border border-md-outline-variant rounded-md-lg` | 選択肢リスト |

### Hydrationエラー防止

リアルタイム時計など「サーバーとクライアントで値が変わる要素」は `useState(null)` で初期化し、`useEffect` 内でセット。

### Client ComponentでのAPIレスポンス処理

APIがエラーを返した場合 `{ error: "..." }` が返り、それを配列として扱おうとすると `.filter()` 等でクラッシュする。`fetch` 後は必ず `Array.isArray()` でガードする:

```ts
const data = await res.json();
setState(Array.isArray(data) ? data : []);
```

## 環境変数（.env.local）

| 変数名 | 種別 | 用途 |
|--------|------|------|
| `NEXT_PUBLIC_SUPABASE_URL` | 公開可 | SupabaseプロジェクトURL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | 公開可 | 匿名キー（Auth用） |
| `SUPABASE_SERVICE_ROLE_KEY` | **秘密** | サービスロールキー（APIルートのみ） |
| `IP_AUTO_UPDATE_TOKEN` | **秘密** | IP自動更新API用の共有トークン（IP監視プログラムの `allowlist_api_token` と同じ値） |
| `LEAVE_DATABASE_URL` | **秘密** | 有給管理アプリのDB接続URL（有給アプリの `DATABASE_URL` と同じ値。Excelエクスポートの有給列で使用） |

`SUPABASE_SERVICE_ROLE_KEY` は絶対に `NEXT_PUBLIC_` をつけない。

## Supabaseスキーマ

`supabase/schema.sql` に定義（休みカレンダーの4テーブルのみ `supabase/leave_calendar.sql`。既存環境への `staff` の列追加は `supabase/staff_columns.sql`）。テーブル:
- `staff`: 職員マスタ（id, name, display_order, role, colonoscopy, retired_on）
- `attendance_records`: 打刻記録（staff_id, action, timestamp, work_date, note）
- `staff_memos`: 連絡メモ（staff_id, memo_date, content）— 職員が打刻画面から投稿
- `daily_remarks`: 管理者備考（staff_id, remark_date, content）— 管理者が月次画面からインライン編集。`(staff_id, remark_date)` にユニーク制約
- `app_settings`: アプリ設定のキーバリュー（key, value(JSONB)）— `ip_restriction_enabled` で打刻制限のON/OFFを保持
- `ip_allowlist`: 打刻を許可するIP/CIDR一覧（label, cidr）— IPv4・IPv6両対応
- `staff_leaves`: 年休・代休（staff_id, leave_date, half, kind, source_date）— 半日1行
- `colonoscopy_duties`: 大腸検査の当番（staff_id, duty_date）
- `clinic_closures`: 臨時の休み（closed_date, period, reason）
- `calendar_deadlines`: 月ごとの入力締め切り日（month, deadline）

`app_settings` / `ip_allowlist` と休みカレンダーの4テーブルは公開RLSポリシーを付けない（匿名からは読めない）。打刻API・管理APIは `createServiceClient()`（service_role）でRLSをバイパスして読む。

`action` の値: `clock_in` / `clock_out` / `break_start` / `break_end` / `go_out` / `return` / `night_duty_start` / `night_duty_end`

## デプロイ

- ホスティング: Vercel（GitHub `main` ブランチへのpushで自動デプロイ）
- リポジトリ: `takatomioku/Attendance-management`（Public）
- Supabase の **Authentication → URL Configuration** に Vercel の URL を設定しないと管理者ログイン不可

## バックアップ

`.github/workflows/db-backup.yml` が毎日 JST 3:00 に `public` スキーマを `pg_dump`（custom形式）し、GPG（AES256）で暗号化して Actions の Artifact に保存する（90日保持）。手動実行は Actions タブの「Run workflow」。

- **暗号化は必須**: リポジトリが Public のため、平文の Artifact は第三者にダウンロードされうる。
- Secrets: `SUPABASE_DB_URL`（Connect → **Session pooler** の接続文字列。Direct connection は IPv6 のみで Actions から繋がらない）、`BACKUP_PASSPHRASE`（紛失すると復元不可）。
- `auth` スキーマ（管理者アカウント）は対象外。復元時は管理者ユーザーを作り直す。
- Public リポジトリは60日間コミットがないと scheduled workflow が自動停止する。停止したら Actions タブで再有効化する。
- 失敗時は GitHub からメール通知が届く。

復元手順:
```bash
gpg --decrypt attendance-YYYYMMDD-HHMM.dump.gpg > backup.dump
# 既存テーブルを置き換えて復元（--clean は既存データを削除するので注意）
pg_restore --clean --if-exists --no-owner --no-privileges -d "$SUPABASE_DB_URL" backup.dump
```

## 注意事項

- Node.js v22 では `next.config.ts` が非対応のため `next.config.js` を使用する
- `package.json` の依存関係はバージョンを明示（`^` による自動更新防止）
- `.next/` と `node_modules/` は `.gitignore` で除外済み（大きいバイナリファイルがあるためGitHubの100MB制限に注意）

### TypeScript の落とし穴

**文字列のスプレッド展開は使わない。** `tsconfig.json` に `target` が未指定（ES3相当）のため、`[...someString]` はビルドエラーになる。代わりに `someString.split('')` を使う。

### JST→UTC の時刻変換パターン

`datetime-local` や `time` 入力の値をUTCに変換する際、タイムゾーン接尾辞なしの文字列をブラウザのローカル時間（JST）として解釈させると9時間が二重に引かれてしまう。**必ず `Z` を付けてUTCとして解釈させてから9時間引く：**

```ts
// datetime-local の値 "2026-04-04T13:00" を UTC ISO に変換
const utc = new Date(new Date(value + ':00Z').getTime() - 9 * 3600000).toISOString();

// time の値 "13:00" を UTC ISO に変換（日付は別途取得）
const utc = new Date(new Date(`${date}T${time}:00Z`).getTime() - 9 * 3600000).toISOString();
```
