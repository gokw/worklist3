// ==============================================================
// 失敗の理由を、画面に出せる短い文にする(#140)
//   backup.ts と保存先(backupTargets/*)の両方から使うため独立させている
//   (backup.ts は保存先を import するので、逆向きに import すると循環する)。
// ==============================================================

/**
 * 投げられたものから、画面に出せる短い理由を作る(取れなければ空文字)。
 *
 * DOMException は name のほうに種類が入る(message はブラウザによって空のこともある)
 * ので、ただの "Error" 以外なら name も添える。
 */
export function failureDetail(e: unknown): string {
  if (typeof e === "string") return e.trim();
  if (typeof e !== "object" || e === null) return "";
  const name = typeof (e as { name?: unknown }).name === "string" ? (e as { name: string }).name : "";
  const msg =
    typeof (e as { message?: unknown }).message === "string"
      ? (e as { message: string }).message.trim()
      : "";
  const typed = name && name !== "Error" ? name : "";
  if (typed && msg) return `${typed}: ${msg}`;
  return typed || msg;
}

/**
 * どの段階で落ちたかを理由の前に付けた例外。
 * #140 で「圧縮で落ちているのか、書き込みで落ちているのか」が画面から
 * 区別できなかったため、保存先の中の細かい段階まで表示に残す。
 * 元の例外は cause に持つ(コンソールで種類を確かめられるように)。
 */
export class StagedError extends Error {
  constructor(stage: string, cause: unknown) {
    const detail = failureDetail(cause);
    super(detail ? `${stage}: ${detail}` : stage, { cause });
  }
}

/** 段階名を付けて実行する。落ちたら StagedError にして投げ直す */
export async function staged<T>(stage: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    throw new StagedError(stage, e);
  }
}
