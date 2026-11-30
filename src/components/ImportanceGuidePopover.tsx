// ==============================================================
// 重要度(S〜E)の運用ガイド — 表の「重要度」見出しのマウスオーバーで出す吹き出し(Issue #144)
//   ・画面を賑やかにしないため、ボタンは足さない。見出しに乗せたときだけ出す。
//   ・PC の表(TaskTable)専用。スマホの一覧には出さない(使わないため)。
//   ・通り過ぎただけで出ないよう、少し止めてから出す。吹き出しの中へマウスを
//     移しても消えないよう、閉じるのも少し待つ。
//   ・表は枠内でスクロールする(overflow-auto)ので、そのまま置くと枠で切れる。
//     body へポータルで描き、位置だけ見出しに合わせる。
//   ・フォーカスは奪わない。出ている間もショートカットキーは普段どおり効く。
//   文言は lib/importanceGuide.ts に集めてある。ここは並べるだけ。
// ==============================================================
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ALL_IMPORTANCES } from "../types";
import {
  GUIDE_NOTES,
  GUIDE_PRINCIPLE,
  GUIDE_PRINCIPLE_NOTE,
  GUIDE_ROLES,
  GUIDE_ROLES_NOTE,
  GUIDE_ROLE_EXAMPLES,
  IMPORTANCE_GUIDE,
  QUADRANTS,
} from "../lib/importanceGuide";
import { importanceBadgeClass } from "./rowStyle";

/** 乗せてから出るまで(ms)。表の上を通り過ぎただけでは出さない */
const OPEN_DELAY = 300;
/** 外れてから消えるまで(ms)。見出し→吹き出しへマウスを移す間に消えないように */
const CLOSE_DELAY = 150;
const MAX_WIDTH = 640;
const MARGIN = 8;

interface Pos {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

function Badge({ imp }: { imp: (typeof ALL_IMPORTANCES)[number] }) {
  return (
    <span
      className={`inline-block w-5 shrink-0 rounded text-center text-[11px] font-bold leading-5 ${importanceBadgeClass(imp)}`}
    >
      {imp}
    </span>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <h3 className="mb-1 mt-3 text-xs font-bold text-gray-700 first:mt-0">{children}</h3>;
}

function GuideBody() {
  return (
    <>
      {/* ① ランク一覧 */}
      <SectionTitle>重要度(S〜E)の使い分け</SectionTitle>
      <table className="w-full border-collapse text-[11px] leading-snug">
        <thead>
          <tr className="text-left text-gray-400">
            <th className="w-7 pb-0.5 font-semibold"></th>
            <th className="w-28 pb-0.5 font-semibold">名称</th>
            <th className="pb-0.5 font-semibold">定義</th>
            <th className="w-40 pb-0.5 font-semibold">実行時間の扱い</th>
          </tr>
        </thead>
        <tbody>
          {ALL_IMPORTANCES.map((imp) => {
            const g = IMPORTANCE_GUIDE[imp];
            return (
              <tr key={imp} className="border-t border-gray-100 align-top">
                <td className="py-1">
                  <Badge imp={imp} />
                </td>
                <td className="py-1 pr-2 font-semibold text-gray-700">{g.name}</td>
                <td className="py-1 pr-2 text-gray-600">{g.definition}</td>
                <td className="py-1 text-gray-600">{g.time}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* ② 基本原則 */}
      <div className="mt-3 rounded border border-orange-200 bg-orange-50 px-2 py-1.5">
        <p className="text-xs font-bold text-orange-800">原則: {GUIDE_PRINCIPLE}</p>
        <p className="mt-0.5 text-[11px] leading-snug text-orange-900/80">{GUIDE_PRINCIPLE_NOTE}</p>
      </div>

      {/* ③ アイゼンハワー・マトリクス */}
      <SectionTitle>重要度 × 緊急度(4象限)</SectionTitle>
      <div className="grid grid-cols-[4.5rem_1fr_1fr] gap-1 text-[11px]">
        <div />
        <div className="text-center font-semibold text-gray-400">緊急</div>
        <div className="text-center font-semibold text-gray-400">緊急でない</div>
        {[0, 1].map((row) => (
          <Row key={row} row={row} />
        ))}
      </div>

      {/* ④ 注意事項 */}
      <SectionTitle>C / D / E の位置付けと注意</SectionTitle>
      <ul className="list-disc space-y-0.5 pl-4 text-[11px] leading-snug text-gray-600">
        {GUIDE_NOTES.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>

      {/* ⑤ 役割分担 */}
      <SectionTitle>PJ 管理との役割分担</SectionTitle>
      <dl className="space-y-0.5 text-[11px] leading-snug">
        {GUIDE_ROLES.map(([who, what]) => (
          <div key={who} className="flex gap-2">
            <dt className="w-24 shrink-0 font-semibold text-gray-700">{who}</dt>
            <dd className="text-gray-600">{what}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-1 text-[11px] leading-snug text-gray-600">{GUIDE_ROLES_NOTE}</p>
      <ul className="mt-1 space-y-0.5 text-[11px] text-gray-600">
        {GUIDE_ROLE_EXAMPLES.map(([imp, text]) => (
          <li key={text} className="flex items-center gap-1.5">
            <Badge imp={imp} />
            {text}
          </li>
        ))}
      </ul>
    </>
  );
}

/** 4象限の1段(row=0: 重要 / row=1: 重要でない) */
function Row({ row }: { row: number }) {
  const cells = [QUADRANTS[row * 2], QUADRANTS[row * 2 + 1]];
  return (
    <>
      <div className="flex items-center pr-1 font-semibold text-gray-400">
        {row === 0 ? "重要" : "重要でない"}
      </div>
      {cells.map((q) => (
        <div
          key={q.label}
          className={`rounded border px-2 py-1.5 ${
            q.emphasis ? "border-orange-300 bg-orange-50" : "border-gray-200 bg-gray-50"
          }`}
        >
          <div className="text-gray-600">{q.label}</div>
          <div className="mt-0.5 text-[10px] text-gray-400">{q.hint}</div>
        </div>
      ))}
    </>
  );
}

export default function ImportanceGuidePopover({ children }: { children: ReactNode }) {
  const triggerRef = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const [pos, setPos] = useState<Pos | null>(null);
  const tipId = useId();

  const clear = () => {
    if (timer.current !== undefined) window.clearTimeout(timer.current);
    timer.current = undefined;
  };

  const scheduleOpen = () => {
    clear();
    if (pos) return; // 出ている間は閉じ待ちを取り消すだけ
    timer.current = window.setTimeout(() => {
      const el = triggerRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const width = Math.min(MAX_WIDTH, window.innerWidth - MARGIN * 2);
      const left = Math.max(MARGIN, Math.min(r.left, window.innerWidth - width - MARGIN));
      const top = r.bottom + 4;
      setPos({ top, left, width, maxHeight: Math.max(160, window.innerHeight - top - MARGIN) });
    }, OPEN_DELAY);
  };

  const scheduleClose = () => {
    clear();
    timer.current = window.setTimeout(() => setPos(null), CLOSE_DELAY);
  };

  // 窓の大きさが変わったら位置がずれるので閉じる。アンマウント時はタイマーを止める
  useEffect(() => {
    if (!pos) return;
    const h = () => setPos(null);
    window.addEventListener("resize", h);
    return () => window.removeEventListener("resize", h);
  }, [pos]);
  useEffect(() => clear, []);

  return (
    <>
      <span
        ref={triggerRef}
        className="block cursor-help"
        onMouseEnter={scheduleOpen}
        onMouseLeave={scheduleClose}
        aria-describedby={pos ? tipId : undefined}
      >
        {children}
      </span>
      {pos &&
        createPortal(
          <div
            id={tipId}
            role="tooltip"
            className="fixed z-50 overflow-y-auto rounded-lg border border-gray-300 bg-white p-3 text-left font-normal text-gray-700 shadow-xl"
            style={{ top: pos.top, left: pos.left, width: pos.width, maxHeight: pos.maxHeight }}
            onMouseEnter={scheduleOpen}
            onMouseLeave={scheduleClose}
          >
            <GuideBody />
          </div>,
          document.body
        )}
    </>
  );
}
