// ==============================================================
// 4桁時刻入力フィールド(共有部品)
//   コロンを打たずに数字4桁(例 0930)で入力する。
//   内部の値は HH:MM で持ち、表示は4桁(コロンなし)。
//   打つたびに判定し、正しい時刻・空になった時点で値を確定する(#168)。
//   以前はフォーカスが外れたときだけ確定していたため、欄にいるまま
//   Ctrl+Enter で保存すると入力が捨てられていた。
//   不正な値(0000〜2359以外・桁不足)は確定せず、赤枠で知らせる
//   (フォーカスが外れたとき、または親が showError で求めたとき)。
// ==============================================================
import { useEffect, useState } from "react";
import { needsResync, readTimeText, sanitizeTimeText, timeToDigits } from "../lib/timeField";

interface Props {
  /** 現在の値(HH:MM)。未設定は undefined */
  value?: string;
  onChange: (v: string | undefined) => void;
  /** 欄の文字が不正(確定できない)かどうかを親へ知らせる。保存を止めるのに使う */
  onValidityChange?: (valid: boolean) => void;
  /** 親が赤枠を出させたいとき(保存しようとして不正だった)に true */
  showError?: boolean;
  className?: string;
  placeholder?: string;
}

export default function TimeField({
  value,
  onChange,
  onValidityChange,
  showError,
  className,
  placeholder = "0930",
}: Props) {
  const [text, setText] = useState(timeToDigits(value));
  const [blurred, setBlurred] = useState(false);

  // 外部から値が変わったら表示も同期(開始/終了ボタン等で書き換わるケース)。
  // 今の文字が同じ値を表しているなら触らない(打っている途中を書き換えない)
  useEffect(() => {
    if (needsResync(text, value)) setText(timeToDigits(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const invalid = readTimeText(text).kind === "invalid";
  // 消えるときは「不正なし」に戻す(親に不正が残り続けないように)
  useEffect(() => () => onValidityChange?.(true), [onValidityChange]);

  const accept = (raw: string) => {
    const s = sanitizeTimeText(raw);
    setText(s);
    setBlurred(false);
    const r = readTimeText(s);
    // 正否は入力のその場で親へ伝える。描画後(useEffect)に伝えると、
    // 打った直後に Ctrl+Enter したとき古い判定で保存が止まる(#168)
    onValidityChange?.(r.kind !== "invalid");
    if (r.kind === "empty") onChange(undefined);
    else if (r.kind === "valid") onChange(r.value);
    // 不正: 確定しない(値は前のまま)。赤枠はフォーカスが外れたとき/親の求めで出す
  };

  const error = invalid && (blurred || !!showError);

  return (
    <input
      inputMode="numeric"
      maxLength={4}
      className={`${className ?? ""} ${error ? "border-red-500 bg-red-50" : ""}`}
      value={text}
      placeholder={placeholder}
      aria-invalid={error || undefined}
      onChange={(e) => accept(e.target.value)}
      onBlur={() => setBlurred(true)}
    />
  );
}
