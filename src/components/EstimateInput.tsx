// ==============================================================
// 見積時間(分)の入力欄(Issue #153)
//   - type="number" をやめてテキスト欄にする(上下ボタンを出さない)。
//   - スマートフォンでは数字キーボード(inputMode="numeric")。
//   - 半角数字だけ通す。全角数字は半角へ直す。最大4桁。中身は lib/estimate.ts。
//   - 日本語入力(IME)の変換中は手を出さず、確定してから整える。
// ==============================================================
import { forwardRef, useEffect, useState } from "react";
import type { InputHTMLAttributes } from "react";
import { formatEstimateInput, parseEstimateInput, sanitizeEstimateInput } from "../lib/estimate";

type Rest = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type">;

interface Props extends Rest {
  value: number;
  onChange: (min: number) => void;
}

const EstimateInput = forwardRef<HTMLInputElement, Props>(function EstimateInput(
  { value, onChange, placeholder = "0", ...rest },
  ref
) {
  const [text, setText] = useState(formatEstimateInput(value));

  // 外から値が変わったとき(別タスクを開いた等)だけ表示を合わせる
  useEffect(() => {
    if (parseEstimateInput(text) !== value) setText(formatEstimateInput(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const accept = (raw: string) => {
    const s = sanitizeEstimateInput(raw);
    setText(s);
    onChange(parseEstimateInput(s));
  };

  return (
    <input
      ref={ref}
      {...rest}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      placeholder={placeholder}
      value={text}
      onChange={(e) => {
        // 変換中はそのまま見せる(途中で書き換えると IME が壊れる)
        if ((e.nativeEvent as InputEvent).isComposing) setText(e.target.value);
        else accept(e.target.value);
      }}
      onCompositionEnd={(e) => accept(e.currentTarget.value)}
    />
  );
});

export default EstimateInput;
