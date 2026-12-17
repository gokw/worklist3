// ==============================================================
// タスク追加・編集フォーム(モーダル)
// 繰り返し設定はExcel版の記号入力を廃止し、フォームUIで指定する
// ==============================================================
import { useEffect, useMemo, useRef, useState } from "react";
import type { RepeatConfig, Task, TaskScope } from "../types";
import { ALL_IMPORTANCES, REPEAT_UNIT_LABELS, SCOPE_LABELS, WEEKDAY_LABELS } from "../types";
import TimeField from "./TimeField";
import EstimateInput from "./EstimateInput";
import CategoryInput from "./CategoryInput";
import { todayStr } from "../lib/date";
import { dateHint, dateKeyAction, shiftDate } from "../lib/formDate";
import { isSaveKey } from "../lib/quickBackup";

interface Props {
  task: Task;
  isNew: boolean;
  categories: string[];
  /** タイトルに似た過去タスクのカテゴリ候補(最大3件・おすすめ順。Issue #2 / #155) */
  suggestCategories: (title: string) => string[];
  onSave: (task: Task) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

const inputCls =
  "w-full rounded border border-gray-300 px-2 py-1 text-sm focus:border-blue-500 focus:outline-none";
const labelCls = "block text-xs font-semibold text-gray-500 mb-0.5";

export default function TaskForm({
  task,
  isNew,
  categories,
  suggestCategories,
  onSave,
  onDelete,
  onClose,
}: Props) {
  const [draft, setDraft] = useState<Task>({ ...task, memos: [...task.memos], links: [...task.links] });
  const [repeatOn, setRepeatOn] = useState(!!task.repeat);
  const [repeat, setRepeat] = useState<RepeatConfig>(
    task.repeat ?? { mode: "schedule", unit: "day", interval: 1, copyPlanStart: false }
  );
  // カテゴリをユーザーが自分で触ったか(触るまではタイトルから自動推測する)
  const [categoryTouched, setCategoryTouched] = useState(!isNew || task.category !== "");

  // 未保存の変更があるか判定するためのスナップショット(初回描画時の状態のみを保持)
  const snapshotOf = (d: Task, on: boolean, r: RepeatConfig) =>
    JSON.stringify({ ...d, repeatOn: on, repeat: on ? r : undefined });
  const initialSnapshot = useRef(snapshotOf(draft, repeatOn, repeat));
  const hasUnsavedChanges = () => snapshotOf(draft, repeatOn, repeat) !== initialSnapshot.current;

  // タイトルに似た過去タスクのカテゴリ(全期間から。#155)
  const suggestions = useMemo(
    () => suggestCategories(draft.title),
    [draft.title, suggestCategories]
  );
  // 新規タスクで未タッチのうちは、1位を自動セット(Issue #2)
  useEffect(() => {
    if (isNew && !categoryTouched) {
      const s = suggestions[0] ?? "";
      setDraft((d) => (d.category === s ? d : { ...d, category: s }));
    }
  }, [suggestions, isNew, categoryTouched]);

  // Escで閉じる(未保存の変更があれば確認してから)
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (hasUnsavedChanges() && !confirm("保存していない変更があります。閉じてよいですか？")) return;
      onClose();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose, draft, repeatOn, repeat]);

  // 日付キー(#166): 一覧と同じ Ctrl+H=前日 / K=今日 / L=翌日。
  // フォーカスがどこにあっても効くよう window で受け、ブラウザ既定(履歴・検索・アドレスバー)より優先する
  // Ctrl(⌘)+S はタスクの保存(Ctrl+Enter と同じ。#170)。最新の submit を呼ぶため ref 経由
  const submitRef = useRef<() => void>(() => {});
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (isSaveKey(e)) {
        e.preventDefault();
        submitRef.current();
        return;
      }
      const action = dateKeyAction(e);
      if (!action) return;
      e.preventDefault();
      setDraft((d) => ({ ...d, date: shiftDate(d.date, action, todayStr()) }));
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const set = <K extends keyof Task>(key: K, value: Task[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  const setMemo = (i: number, v: string) =>
    setDraft((d) => {
      const memos = [...d.memos];
      memos[i] = v;
      return { ...d, memos };
    });

  const setLink = (i: number, v: string) =>
    setDraft((d) => {
      const links = [...d.links];
      links[i] = v;
      return { ...d, links };
    });

  // 時刻欄に不正な文字(2500 や桁不足)が残っているか(#168)。残っていたら保存しない
  type TimeKey = "planStart" | "actStart" | "actEnd";
  // 描画を待たずに保存側から読めるよう ref で持つ(打った直後の Ctrl+Enter でも正しく判定する)
  const invalidTimes = useRef<Partial<Record<TimeKey, boolean>>>({});
  const [showTimeErrors, setShowTimeErrors] = useState(false);
  const timeValidity = useMemo(() => {
    const make = (k: TimeKey) => (valid: boolean) => {
      invalidTimes.current = { ...invalidTimes.current, [k]: !valid };
    };
    return { planStart: make("planStart"), actStart: make("actStart"), actEnd: make("actEnd") };
  }, []);

  const submit = () => {
    if (draft.title.trim() === "") {
      alert("タスク名を入力してください");
      return;
    }
    if (Object.values(invalidTimes.current).some(Boolean)) {
      setShowTimeErrors(true);
      alert("時刻は数字4桁(例 0930)で入力してください。赤枠の欄を直してください");
      return;
    }
    onSave({
      ...draft,
      title: draft.title.trim(),
      repeat: repeatOn ? repeat : undefined,
      links: draft.links.map((l) => l.trim()).filter((l) => l !== ""),
      updatedAt: new Date().toISOString(),
    });
  };

  submitRef.current = submit;

  const toggleWeekday = (w: number) => {
    const cur = repeat.weekdays ?? [];
    setRepeat({
      ...repeat,
      weekdays: cur.includes(w) ? cur.filter((x) => x !== w) : [...cur, w].sort(),
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 overflow-y-auto"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-2xl rounded-lg bg-white p-5 shadow-xl mt-6"
        // フォーム内のどこにフォーカスがあっても Ctrl/⌘+Enter で一発保存
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            submit();
          }
        }}
      >
        <h2 className="mb-3 text-lg font-bold text-gray-800">
          {isNew ? "タスクを追加" : "タスクを編集"}
        </h2>

        {/* 日付(いつやるか)＋待ち: どちらも「いつやるか」の話なので横に並べる。
            通常は選択中の日付のままなので触らないことが多い。
            タブ順ではタスク名の前に置くが、実際に打ち始めたいのはタスク名なので
            オートフォーカスはタスク名側に付ける(下記)。 */}
        <div className="mb-3 flex items-start gap-3">
          <div className="w-[10rem] shrink-0">
            <label className={labelCls}>日付(いつやるか)</label>
            <input
              type="date"
              className={inputCls}
              value={draft.date ?? ""}
              onChange={(e) => set("date", e.target.value || undefined)}
            />
            <p
              className="mt-0.5 text-[11px] text-gray-400"
              title="Ctrl+H=前日 / Ctrl+K=今日 / Ctrl+L=翌日"
            >
              {dateHint(draft.date, todayStr()) ?? "空=毎日の一覧に表示"}
            </p>
          </div>
          <div>
            <label className={labelCls}>待ち</label>
            <label className="flex h-[34px] cursor-pointer items-center gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                className="h-4 w-4"
                checked={draft.waiting}
                onChange={(e) => set("waiting", e.target.checked)}
              />
              待ち(他の人待ち等)
            </label>
            <p className="mt-0.5 text-[11px] text-gray-400">重要度に関係なく最後尾へ</p>
          </div>
        </div>

        {/* タスク名: 開いたら最初にここへカーソルが入る */}
        <div className="mb-3">
          <label className={labelCls}>タスク名 *</label>
          <input
            autoFocus
            className={inputCls}
            value={draft.title}
            onChange={(e) => set("title", e.target.value)}
            placeholder="やること・やりたいことを自由に書き出す"
          />
          <p className="mt-0.5 text-[11px] text-gray-400">
            <kbd>Ctrl</kbd>+<kbd>Enter</kbd>(<kbd>Ctrl</kbd>+<kbd>S</kbd>)で保存 / <kbd>Esc</kbd> で閉じる
          </p>
        </div>

        {/* 重要度・見積(文字・数字だけでバンバン打ち込める並び) */}
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div>
            <label className={labelCls}>重要度</label>
            <select
              className={inputCls}
              value={draft.importance}
              onChange={(e) => set("importance", e.target.value as Task["importance"])}
            >
              {ALL_IMPORTANCES.map((imp) => (
                <option key={imp} value={imp}>
                  {imp}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>見積時間(分)</label>
            <EstimateInput
              className={inputCls}
              value={draft.estimateMin}
              onChange={(min) => set("estimateMin", min)}
            />
          </div>
        </div>

        {/* 開始予定・カテゴリ・期限 */}
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div>
            <label className={labelCls}>開始予定時刻</label>
            <TimeField
              className={inputCls}
              value={draft.planStart}
              onChange={(v) => set("planStart", v)}
              onValidityChange={timeValidity.planStart}
              showError={showTimeErrors}
            />
            <p className="mt-0.5 text-[11px] text-gray-400">数字4桁(例 0930)</p>
          </div>
          <div className="col-span-2">
            <label className={labelCls}>カテゴリ(分類・集計用)</label>
            <CategoryInput
              value={draft.category}
              categories={categories}
              onChange={(v) => set("category", v)}
              onTouch={() => setCategoryTouched(true)}
              className={inputCls}
              placeholder="運用業務 / 稟議チェック 等"
            />
            {isNew && !categoryTouched && draft.category && (
              <p className="mt-0.5 text-[11px] text-gray-400">
                タイトルから推測: {draft.category}(変更できます)
              </p>
            )}
            {/* 似た過去タスクのカテゴリ候補。押すとそのカテゴリにする(#155) */}
            {suggestions.some((c) => c !== draft.category) && (
              <div className="mt-1 flex flex-wrap items-center gap-1">
                <span className="text-[11px] text-gray-400">候補:</span>
                {suggestions.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`rounded-full border px-2 py-0.5 text-[11px] ${
                      c === draft.category
                        ? "border-blue-400 bg-blue-50 text-blue-700"
                        : "border-gray-300 bg-white text-gray-600 hover:bg-gray-50"
                    }`}
                    onClick={() => {
                      setCategoryTouched(true);
                      set("category", c);
                    }}
                  >
                    {c}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div>
            <label className={labelCls}>期限(いつまでに)</label>
            <input
              type="date"
              className={inputCls}
              value={draft.deadline ?? ""}
              onChange={(e) => set("deadline", e.target.value || undefined)}
            />
          </div>
        </div>

        {/* 繰り返し設定 */}
        <div className="mb-3 rounded border border-gray-200 bg-gray-50 p-3">
          <label className="flex items-center gap-2 text-sm font-semibold text-gray-700">
            <input
              type="checkbox"
              checked={repeatOn}
              onChange={(e) => setRepeatOn(e.target.checked)}
            />
            繰り返しタスクにする
          </label>
          {repeatOn && (
            <div className="mt-2 space-y-2 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  className="rounded border border-gray-300 px-2 py-1"
                  value={repeat.mode}
                  onChange={(e) =>
                    setRepeat({ ...repeat, mode: e.target.value as RepeatConfig["mode"] })
                  }
                >
                  <option value="schedule">定期(予定日基準)</option>
                  <option value="afterComplete">完了から起算</option>
                </select>
                <input
                  type="number"
                  // 日単位のみ0を許可(メール確認など1日に何度も行うタスク用)。週/月/年は最低1。
                  min={repeat.unit === "day" ? 0 : 1}
                  className="w-16 rounded border border-gray-300 px-2 py-1"
                  value={repeat.interval}
                  onChange={(e) => {
                    const floor = repeat.unit === "day" ? 0 : 1;
                    setRepeat({ ...repeat, interval: Math.max(floor, Number(e.target.value)) });
                  }}
                />
                <select
                  className="rounded border border-gray-300 px-2 py-1"
                  value={repeat.unit}
                  onChange={(e) => {
                    const unit = e.target.value as RepeatConfig["unit"];
                    // 日以外に切り替えたら0は無効なので最低1に引き上げる
                    const interval = unit === "day" ? repeat.interval : Math.max(1, repeat.interval);
                    // 単位ごとに意味が変わるので固定日の指定はリセットする
                    setRepeat({ ...repeat, unit, interval, dayOfMonth: undefined, month: undefined });
                  }}
                >
                  {(Object.keys(REPEAT_UNIT_LABELS) as RepeatConfig["unit"][]).map((u) => (
                    <option key={u} value={u}>
                      {REPEAT_UNIT_LABELS[u]}
                    </option>
                  ))}
                </select>
                <span className="text-gray-500">
                  {repeat.mode === "schedule" ? "ごと" : "後に次を生成"}
                </span>
              </div>
              {repeat.unit === "day" && repeat.interval === 0 && (
                <p className="text-xs text-gray-500">
                  0日ごと = 完了するたびに同じ日でまた作られます(例: メール確認など1日に何度も行うタスク)
                </p>
              )}
              {repeat.unit === "week" && (
                <div className="flex items-center gap-1">
                  <span className="mr-1 text-xs text-gray-500">曜日指定:</span>
                  {WEEKDAY_LABELS.map((label, w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => toggleWeekday(w)}
                      className={`h-7 w-7 rounded-full text-xs font-semibold ${
                        repeat.weekdays?.includes(w)
                          ? "bg-blue-600 text-white"
                          : "bg-white border border-gray-300 text-gray-500"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
              {/* 毎月X日(固定日)。空なら基準日の日を維持。予定日基準は名目日のまま/完了起算は前営業日へ(#30,#66) */}
              {repeat.unit === "month" && (
                <div className="flex flex-wrap items-center gap-1 text-xs text-gray-600">
                  <span className="mr-1">毎月</span>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    placeholder="例 25"
                    className="w-16 rounded border border-gray-300 px-2 py-1"
                    value={repeat.dayOfMonth ?? ""}
                    onChange={(e) =>
                      setRepeat({
                        ...repeat,
                        dayOfMonth:
                          e.target.value === ""
                            ? undefined
                            : Math.min(31, Math.max(1, Number(e.target.value))),
                      })
                    }
                  />
                  <span>日</span>
                  <span className="ml-1 text-gray-400">
                    {repeat.dayOfMonth != null
                      ? repeat.mode === "schedule"
                        ? "毎月その日(土日祝でもその日のまま)"
                        : "土日祝は前営業日へ"
                      : "空=基準日の日を維持"}
                  </span>
                </div>
              )}
              {/* 毎年X月X日(固定日)。月・日の両方を入れると有効。予定日基準は名目日のまま/完了起算は前営業日へ(#30,#66) */}
              {repeat.unit === "year" && (
                <div className="flex flex-wrap items-center gap-1 text-xs text-gray-600">
                  <span className="mr-1">毎年</span>
                  <input
                    type="number"
                    min={1}
                    max={12}
                    placeholder="月"
                    className="w-14 rounded border border-gray-300 px-2 py-1"
                    value={repeat.month ?? ""}
                    onChange={(e) =>
                      setRepeat({
                        ...repeat,
                        month:
                          e.target.value === ""
                            ? undefined
                            : Math.min(12, Math.max(1, Number(e.target.value))),
                      })
                    }
                  />
                  <span>月</span>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    placeholder="日"
                    className="w-14 rounded border border-gray-300 px-2 py-1"
                    value={repeat.dayOfMonth ?? ""}
                    onChange={(e) =>
                      setRepeat({
                        ...repeat,
                        dayOfMonth:
                          e.target.value === ""
                            ? undefined
                            : Math.min(31, Math.max(1, Number(e.target.value))),
                      })
                    }
                  />
                  <span>日</span>
                  <span className="ml-1 text-gray-400">
                    {repeat.month != null && repeat.dayOfMonth != null
                      ? repeat.mode === "schedule"
                        ? "毎年その日(土日祝でもその日のまま)"
                        : "土日祝は前営業日へ"
                      : "月・日を両方入れると有効"}
                  </span>
                </div>
              )}
              <label className="flex items-center gap-2 text-xs text-gray-600">
                <input
                  type="checkbox"
                  checked={repeat.copyPlanStart}
                  onChange={(e) => setRepeat({ ...repeat, copyPlanStart: e.target.checked })}
                />
                次回タスクに開始予定時刻を引き継ぐ
              </label>
            </div>
          )}
        </div>

        {/* リンク(最大5件) */}
        <div className="mb-3">
          <label className={labelCls}>リンク(最大5件)</label>
          <div className="space-y-1">
            {[...Array(Math.min(Math.max(draft.links.length + 1, 1), 5))].map((_, i) => (
              <input
                key={i}
                className={inputCls}
                type="url"
                placeholder="https://..."
                value={draft.links[i] ?? ""}
                onChange={(e) => setLink(i, e.target.value)}
              />
            ))}
          </div>
        </div>

        {/* メモ(3つ) */}
        <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i}>
              <label className={labelCls}>メモ{i + 1}</label>
              <textarea
                className={`${inputCls} h-16 resize-none`}
                value={draft.memos[i] ?? ""}
                onChange={(e) => setMemo(i, e.target.value)}
              />
            </div>
          ))}
        </div>

        {/* 仕事/個人(既定で正しいことが多いので入力の流れの最後段に置く) */}
        <div className="mb-4">
          <label className={labelCls}>仕事 / 個人</label>
          <div className="flex gap-1">
            {(["work", "personal"] as TaskScope[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => set("scope", s)}
                className={`rounded px-4 py-1.5 text-sm font-semibold ${
                  draft.scope === s
                    ? s === "work"
                      ? "bg-blue-600 text-white"
                      : "bg-emerald-600 text-white"
                    : "border border-gray-300 bg-white text-gray-500 hover:bg-gray-100"
                }`}
              >
                {s === "work" ? "💼 " : "🏠 "}
                {SCOPE_LABELS[s]}
              </button>
            ))}
          </div>
        </div>

        {/* 実績(記録): 普段は一覧のS/Eボタンで自動入力されるので、フォームでは最後の手直し用 */}
        <fieldset className="mb-4 rounded-lg border border-gray-200 p-3">
          <legend className="px-1 text-xs font-semibold text-gray-500">実績(記録)</legend>
          <div className="grid grid-cols-2 gap-4 sm:max-w-sm">
            <div>
              <label className={labelCls}>開始実績</label>
              <TimeField
                className={inputCls}
                value={draft.actStart}
                onChange={(v) => set("actStart", v)}
                onValidityChange={timeValidity.actStart}
                showError={showTimeErrors}
              />
            </div>
            <div>
              <label className={labelCls}>終了実績</label>
              <TimeField
                className={inputCls}
                value={draft.actEnd}
                onChange={(v) => set("actEnd", v)}
                onValidityChange={timeValidity.actEnd}
                showError={showTimeErrors}
              />
            </div>
          </div>
          <p className="mt-2 text-[11px] text-gray-400">
            通常は一覧の S(開始)/ E(終了)ボタンで自動入力されます。ここでは手直しできます。
          </p>
        </fieldset>

        {/* ボタン */}
        <div className="flex items-center justify-between">
          <div>
            {!isNew && (
              <button
                className="rounded px-3 py-1.5 text-sm text-red-600 hover:bg-red-50"
                onClick={() => {
                  if (confirm("このタスクを削除しますか？")) onDelete(draft.id);
                }}
              >
                削除
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <button
              className="rounded border border-gray-300 px-4 py-1.5 text-sm hover:bg-gray-50"
              onClick={onClose}
            >
              キャンセル
            </button>
            <button
              className="rounded bg-blue-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-blue-700"
              onClick={submit}
              title="Ctrl+Enter / Ctrl+S でも保存できます(日付は Ctrl+H=前日 / Ctrl+K=今日 / Ctrl+L=翌日)"
            >
              保存 (Ctrl+Enter)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
