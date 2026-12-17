// ==============================================================
// ショートカットキー一覧(?キーで開く)
//   「パッと見て、パッと消せる」ことが役目。読むだけの画面なので、
//   Esc / ? / どこをクリックしても閉じる。操作を覚える必要がない。
// ==============================================================
import { useEffect } from "react";

interface Props {
  onClose: () => void;
}

/** [キー, 説明] の並び */
const TASK_KEYS: [string, string][] = [
  ["↑ / ↓", "行(タスク)を移動"],
  ["← / →", "列(項目)を移動"],
  ["h / j / k / l", "vim準拠でセル移動(h=左 / j=下 / k=上 / l=右)"],
  ["PageUp / PageDown", "5行ずつ移動"],
  ["Ctrl + ↑ / ↓", "前/次のカテゴリの先頭へ"],
  ["Home", "今の作業位置へ(一覧は先頭から表示)"],
  ["Shift + ↑ / ↓", "範囲選択"],
  ["Space", "選択(一括編集・連続時刻の対象)"],
  ["Enter", "セルを編集(列未選択なら詳細編集)。ダブルクリックでも編集"],
  ["Ctrl + Enter", "詳細編集を開く"],
  ["S / E", "開始 / 終了"],
  ["I", "中断(割り込み)"],
  ["W", "待ち ON/OFF"],
  ["C", "コピー(複製)。繰り返しは引き継がない"],
  ["Shift + C", "繰り返し設定ごとコピー(丸ごと複製)"],
  ["P", "次の日程へ延期(選択中は一括。繰り返しなしは翌営業日へ)"],
  ["Ctrl + H / L", "日付を前日 / 翌日へ(複数選択中は一括)"],
  ["Ctrl + K", "日付を今日へ(複数選択中は一括)"],
  ["Delete", "削除(複数選択中は一括)"],
];

const GLOBAL_KEYS: [string, string][] = [
  ["N", "タスク追加"],
  ["V", "クリップボードから取込"],
  ["M", "仕事 → 個人 → すべて を巡回"],
  ["F", "集中表示 ON/OFF(D・時刻なしE・待ちを隠す)"],
  ["Ctrl + S", "バックアップを書く(0件・急減のときは書かずに保留)"],
  ["Ctrl + Z / Y", "元に戻す / やり直す(トースト表示中のみ)"],
  ["?", "このヘルプ"],
  ["Esc", "ダイアログ・セル編集を閉じる(複数選択中は選択を解除)"],
];

// 詳細(編集)画面の中で効くキー(#166)
const FORM_KEYS: [string, string][] = [
  ["Ctrl + H / L", "日付を前日 / 翌日へ(空なら今日から)"],
  ["Ctrl + K", "日付を今日へ"],
  ["Ctrl + Enter / S", "保存"],
  ["Esc", "閉じる(未保存なら確認)"],
];

// GitHubリンク(Issue #44)。リポジトリ / コミット一覧 / 該当ビルドのコミット。
const REPO_URL = "https://github.com/gokw/worklist3";
const COMMITS_URL = `${REPO_URL}/commits/main/`;
const COMMIT_URL = `${REPO_URL}/commit/${__BUILD_HASH__}`;

// ビルド時に埋め込んだ最終更新日を、日本時間の YYYY-MM-DD に整形する(Issue #41)。
// ビルドはGitHub(UTC)で走るため、必ずJSTへ変換して日付ズレを防ぐ。
const LAST_UPDATED = (() => {
  try {
    const d = new Date(__BUILD_DATE__);
    const ymd = d.toLocaleDateString("ja-JP", {
      timeZone: "Asia/Tokyo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    return `${ymd} (${__BUILD_HASH__})`;
  } catch {
    return __BUILD_HASH__;
  }
})();

function KeyRow({ k, desc }: { k: string; desc: string }) {
  return (
    <div className="flex items-baseline gap-3 py-0.5">
      <kbd className="shrink-0 rounded border border-gray-300 bg-gray-50 px-1.5 py-0.5 font-mono text-[11px] text-gray-700">
        {k}
      </kbd>
      <span className="text-xs text-gray-600">{desc}</span>
    </div>
  );
}

export default function ShortcutHelpDialog({ onClose }: Props) {
  useEffect(() => {
    // 読むだけの画面なので、Esc でも ? でも閉じられるようにする
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "?") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, [onClose]);

  return (
    // どこをクリックしても閉じる(読むだけなので中身を触る用事がない)
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4"
      onMouseDown={onClose}
    >
      <div className="my-auto w-full max-w-2xl rounded-lg bg-white p-5 shadow-xl">
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="text-lg font-bold text-gray-800">ショートカットキー</h2>
          <span className="text-xs text-gray-400">Esc / ? / クリック で閉じる</span>
        </div>

        <div className="grid gap-x-8 gap-y-1 sm:grid-cols-2">
          <div>
            <p className="mb-1 text-[11px] font-semibold text-gray-400">
              タスクへの操作(↑↓でカーソルを合わせてから)
            </p>
            {TASK_KEYS.map(([k, d]) => (
              <KeyRow key={k} k={k} desc={d} />
            ))}
          </div>
          <div>
            <p className="mb-1 text-[11px] font-semibold text-gray-400">全体の操作</p>
            {GLOBAL_KEYS.map(([k, d]) => (
              <KeyRow key={k} k={k} desc={d} />
            ))}
            <p className="mb-1 mt-3 text-[11px] font-semibold text-gray-400">詳細(編集)画面</p>
            {FORM_KEYS.map(([k, d]) => (
              <KeyRow key={k} k={k} desc={d} />
            ))}
            <p className="mt-3 text-[11px] leading-relaxed text-gray-400">
              日付の前日/翌日の移動は「今日」ビューの ◀▶ から。
              <br />
              時刻の入力はすべて数字4桁(例 0930)。
            </p>
          </div>
        </div>

        {/* GitHubリンク(#44)と最終更新日(#41)。
            リンククリックでダイアログが閉じないよう mousedown の伝播を止める */}
        <div
          className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-2 text-[11px] text-gray-400"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <span className="flex items-center gap-3">
            <a
              href={REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="text-blue-500 hover:underline"
            >
              GitHub リポジトリ ↗
            </a>
            <a
              href={COMMITS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="text-blue-500 hover:underline"
            >
              コミット一覧 ↗
            </a>
          </span>
          <span>
            最終更新:{" "}
            <a
              href={COMMIT_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="text-blue-500 hover:underline"
              title="この画面のビルドのコミットを開く"
            >
              {LAST_UPDATED}
            </a>
          </span>
        </div>
      </div>
    </div>
  );
}
