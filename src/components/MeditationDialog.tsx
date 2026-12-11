// ==============================================================
// 瞑想ダイアログ(Issue #160)
//   開始画面 → 瞑想中 → 終了画面。中断していたら復帰画面から始まる。
//
//   ・瞑想中は黒い全画面に経過時間だけ。画面は消さない(Screen Wake Lock)
//   ・画面のどこかをタップで終了(開始直後3秒は受け付けない)。終えた時点で記録を保存する
//   ・目標時間に振動(音オンなら音も)。見えていない間に過ぎた分は、戻っても鳴らさない
//   ・Android の戻る(ボタン・ジェスチャ)で瞑想が消えないよう、履歴を1つ積んで横取りする
//   ・場所は常に記録。スタートと同時に裏で取りにいき、終えるまでに取れていれば付ける。
//     終了画面を開いている間に取れたら記録に追記する
//
//   判定と記録の組み立ては lib/meditation.ts(純粋関数)。ここはブラウザAPIと画面だけ。
// ==============================================================
import { useCallback, useEffect, useRef, useState } from "react";
import type { Task } from "../types";
import { type GeoPoint, getCurrentPoint } from "../lib/geo";
import {
  GEO_PENDING_REASON,
  MAX_MIN,
  SESSION_KEY,
  SETTINGS_KEY,
  TARGET_PRESETS,
  type MeditationSession,
  type MeditationSettings,
  applyTitleSuffix,
  baseTitleOf,
  buildMeditationTask,
  canEndByTap,
  clampTarget,
  elapsedMs,
  formatClock,
  formatDurationJa,
  hhmmOf,
  isOverdue,
  parseSession,
  parseSettings,
  targetReached,
  withPoint,
} from "../lib/meditation";

/** 目標時間を過ぎてからこの時間内に気付いたときだけ鳴らす(見えていない間に過ぎた分は鳴らさない) */
const ALERT_WINDOW_MS = 3000;
/** 振動の型(ブッ・ブッ・ブーッ)。1回だと目を閉じていて気付きにくい */
const VIBRATE_PATTERN = [200, 150, 200, 150, 600];

// ---------- ブラウザAPI(無い・失敗しても記録は続ける) ----------

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeStorage(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* 保存できなくても瞑想は続ける */
  }
}

/** 鐘に近い音を Web Audio で作って鳴らす(音のファイルは持たない) */
function playBell(ctx: AudioContext | null): void {
  if (!ctx) return;
  try {
    void ctx.resume();
    const t0 = ctx.currentTime;
    for (const [freq, gain] of [
      [528, 0.35],
      [1056, 0.12],
      [1584, 0.05],
    ] as const) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(gain, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 4);
      osc.connect(g).connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 4.1);
    }
  } catch {
    /* 鳴らなくても何もしない */
  }
}

function vibrate(): void {
  try {
    navigator.vibrate?.(VIBRATE_PATTERN);
  } catch {
    /* 非対応 */
  }
}

/** 音を後から鳴らせるよう、スタートのタップの中で AudioContext を作っておく */
function createAudio(): AudioContext | null {
  try {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    return Ctor ? new Ctor() : null;
  } catch {
    return null;
  }
}

type WakeLockSentinelLike = { release: () => Promise<void>; released?: boolean };

// ---------- 画面 ----------

type Phase = "start" | "resume" | "running" | "confirmQuit" | "done";

/** 位置の取得結果。pending は取得中 */
type GeoState = { status: "pending" } | { status: "ok"; point: GeoPoint } | { status: "error"; reason: string };

interface Props {
  /** 書き込めない理由(null なら書ける)。書けない間はスタートさせない */
  readOnlyReason: string | null;
  /** 記録を保存する。書けないときは保留(未保存の記録)にして false を返す */
  onRecord: (task: Task) => boolean;
  /** 保存済み(または保留中)の記録を更新する */
  onUpdateRecord: (task: Task) => void;
  /** 保存済み(または保留中)の記録を消す */
  onDeleteRecord: (id: string) => void;
  onClose: () => void;
}

export default function MeditationDialog({
  readOnlyReason,
  onRecord,
  onUpdateRecord,
  onDeleteRecord,
  onClose,
}: Props) {
  const [settings, setSettings] = useState<MeditationSettings>(() => parseSettings(readStorage(SETTINGS_KEY)));
  const [targetText, setTargetText] = useState(() => {
    const t = parseSettings(readStorage(SETTINGS_KEY)).targetMin;
    return t > 0 ? String(t) : "";
  });
  const [session, setSession] = useState<MeditationSession | null>(() => parseSession(readStorage(SESSION_KEY)));
  const [phase, setPhase] = useState<Phase>(() => (parseSession(readStorage(SESSION_KEY)) ? "resume" : "start"));
  const [now, setNow] = useState(() => Date.now());
  const [geo, setGeo] = useState<GeoState>({ status: "pending" });
  const [wakeLockOk, setWakeLockOk] = useState(true);
  // 終了画面
  const [record, setRecord] = useState<Task | null>(null);
  const [recordSaved, setRecordSaved] = useState(true);
  const [suffix, setSuffix] = useState("");

  const audioRef = useRef<AudioContext | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const alertedRef = useRef(false);
  const recordRef = useRef<Task | null>(null);
  recordRef.current = record;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const titleRef = useRef<HTMLInputElement>(null);

  // ---------- 位置(常に記録) ----------
  const acquireGeo = useCallback(() => {
    setGeo({ status: "pending" });
    getCurrentPoint(20000)
      .then((point) => setGeo({ status: "ok", point }))
      .catch((e: unknown) =>
        setGeo({ status: "error", reason: e instanceof Error ? e.message : "位置を取得できませんでした" })
      );
  }, []);

  // 終了画面を開いている間に位置が取れたら、記録に追記する
  useEffect(() => {
    const r = recordRef.current;
    if (phase !== "done" || !r || geo.status === "pending") return;
    if (!r.memos[1]?.includes(GEO_PENDING_REASON)) return; // もう付いている
    const updated = geo.status === "ok" ? withPoint(r, geo.point) : withPoint(r, null, geo.reason);
    setRecord(updated);
    onUpdateRecord(updated);
  }, [geo, phase, onUpdateRecord]);

  // ---------- 時計(表示用。判定は常に開始時刻との差) ----------
  useEffect(() => {
    if (phase !== "running" && phase !== "resume" && phase !== "confirmQuit") return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [phase]);

  // 目標時間の合図。過ぎてから ALERT_WINDOW_MS 以内に、画面が見えているときだけ
  useEffect(() => {
    if (phase !== "running" || !session || alertedRef.current) return;
    if (!targetReached(session, now)) return;
    alertedRef.current = true;
    const late = elapsedMs(session, now) - session.targetMin * 60_000;
    if (late > ALERT_WINDOW_MS || document.visibilityState !== "visible") return;
    vibrate();
    if (session.sound) playBell(audioRef.current);
  }, [phase, session, now]);

  // ---------- 画面を消さない(Wake Lock)。隠れると外れるので戻ったら取り直す ----------
  const requestWakeLock = useCallback(async () => {
    const wl = (navigator as unknown as { wakeLock?: { request: (t: "screen") => Promise<WakeLockSentinelLike> } })
      .wakeLock;
    if (!wl) {
      setWakeLockOk(false);
      return;
    }
    try {
      wakeLockRef.current = await wl.request("screen");
      setWakeLockOk(true);
    } catch {
      setWakeLockOk(false);
    }
  }, []);
  const releaseWakeLock = useCallback(() => {
    const s = wakeLockRef.current;
    wakeLockRef.current = null;
    if (s && !s.released) void s.release().catch(() => {});
  }, []);

  useEffect(() => {
    const active = phase === "running" || phase === "confirmQuit";
    if (!active) {
      releaseWakeLock();
      return;
    }
    void requestWakeLock();
    const onVis = () => {
      if (document.visibilityState === "visible") {
        setNow(Date.now());
        void requestWakeLock();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [phase, requestWakeLock, releaseWakeLock]);

  useEffect(() => () => releaseWakeLock(), [releaseWakeLock]);

  // ---------- 戻るボタンの横取り ----------
  const closedByPop = useRef(false);
  useEffect(() => {
    history.pushState({ meditation: true }, "");
    const onPop = () => {
      if (phaseRef.current === "running" || phaseRef.current === "confirmQuit") {
        // 瞑想中は閉じずに確認を出す。履歴を積み直して、もう一度戻るを受けられるようにする
        history.pushState({ meditation: true }, "");
        setPhase("confirmQuit");
        return;
      }
      closedByPop.current = true;
      closeRef.current();
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      // 自分で閉じたときは、積んだ履歴を戻しておく
      if (!closedByPop.current && history.state?.meditation) history.back();
    };
  }, []);

  // ---------- 操作 ----------

  /** 閉じる(終了画面なら入力を保存してから) */
  const close = useCallback(() => {
    const r = recordRef.current;
    if (phaseRef.current === "done" && r) {
      const title = applyTitleSuffix(baseTitleOf(r.title), titleRef.current?.value ?? "");
      if (title !== r.title) onUpdateRecord({ ...r, title, updatedAt: new Date().toISOString() });
    }
    audioRef.current?.close().catch(() => {});
    onClose();
  }, [onClose, onUpdateRecord]);
  const closeRef = useRef(close);
  closeRef.current = close;

  const begin = (s: MeditationSession) => {
    writeStorage(SESSION_KEY, JSON.stringify(s));
    alertedRef.current = targetReached(s, Date.now()); // 復帰したとき、もう過ぎていれば鳴らさない
    setSession(s);
    setNow(Date.now());
    setPhase("running");
  };

  const start = () => {
    if (readOnlyReason) return;
    const next: MeditationSettings = { targetMin: clampTarget(Number(targetText || "0")), sound: settings.sound };
    setSettings(next);
    writeStorage(SETTINGS_KEY, JSON.stringify(next));
    if (next.sound) audioRef.current = createAudio(); // タップの中で作る(後から鳴らせるように)
    acquireGeo();
    begin({ startedAt: Date.now(), ...next });
  };

  /** 終えて記録する */
  const finish = (endAt: number) => {
    if (!session) return;
    const point = geo.status === "ok" ? geo.point : null;
    const geoReason = geo.status === "error" ? geo.reason : geo.status === "pending" ? GEO_PENDING_REASON : undefined;
    const task = buildMeditationTask({ session, endAt, point, geoReason });
    const saved = onRecord(task);
    writeStorage(SESSION_KEY, null);
    setRecord(task);
    setRecordSaved(saved);
    setSuffix("");
    setPhase("done");
  };

  const discard = () => {
    writeStorage(SESSION_KEY, null);
    setSession(null);
    close();
  };

  /** 誤タップで終わったとき: 記録を消して同じ開始時刻で続ける */
  const backToMeditation = () => {
    if (record) onDeleteRecord(record.id);
    setRecord(null);
    if (session) begin(session);
  };

  const deleteRecord = () => {
    if (!record || !confirm("この瞑想の記録を削除しますか？")) return;
    onDeleteRecord(record.id);
    setRecord(null);
    recordRef.current = null;
    onClose();
  };

  const saveTitle = () => {
    close(); // 入力の保存は close が行う
  };

  // 瞑想中のキーボード: Enter/Space で終了、Esc で確認
  useEffect(() => {
    if (phase !== "running") return;
    const h = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        if (session && canEndByTap(session, Date.now())) finish(Date.now());
      } else if (e.key === "Escape") {
        e.preventDefault();
        setPhase("confirmQuit");
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  // 開始・復帰・終了画面の Esc は閉じる
  useEffect(() => {
    if (phase !== "start" && phase !== "done" && phase !== "resume") return;
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [phase, close]);

  // 終了画面を開いたら入力欄へ
  useEffect(() => {
    if (phase === "done") titleRef.current?.focus();
  }, [phase]);

  // ---------- 描画 ----------

  const btn = "rounded-lg px-4 py-2 text-sm font-semibold";
  const card = "w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl";

  if (phase === "running" || phase === "confirmQuit") {
    const s = session!;
    const el = elapsedMs(s, now);
    const reached = targetReached(s, now);
    const overdue = isOverdue(s, now);
    const guard = !canEndByTap(s, now);
    return (
      <div
        className="fixed inset-0 z-[80] flex select-none flex-col items-center justify-center bg-black text-gray-300"
        data-testid="meditation-running"
        onClick={() => {
          if (phase === "running" && canEndByTap(s, Date.now())) finish(Date.now());
        }}
      >
        <div className="font-mono text-7xl font-light tabular-nums tracking-wider text-gray-200">
          {formatClock(el)}
        </div>
        <div className="mt-4 text-sm text-gray-500">
          {s.targetMin > 0 ? (reached ? `目標 ${s.targetMin}:00 達成` : `目標 ${s.targetMin}:00`) : "目標なし"}
        </div>
        <div className="absolute bottom-10 px-6 text-center text-xs text-gray-600">
          {overdue
            ? `${MAX_MIN}分を過ぎました。タップで終了(${MAX_MIN}分として記録)`
            : guard
              ? "はじめます"
              : "終わったら画面をタップ"}
          {!wakeLockOk && <div className="mt-1 text-amber-700">画面が消える可能性があります</div>}
        </div>

        {phase === "confirmQuit" && (
          <div
            className="absolute inset-0 flex items-center justify-center bg-black/70 p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className={card}>
              <p className="mb-4 text-sm text-gray-700">瞑想を終了しますか？(経過 {formatDurationJa(el)})</p>
              <div className="flex flex-col gap-2">
                <button className={`${btn} bg-indigo-600 text-white`} onClick={() => finish(Date.now())}>
                  記録して終了
                </button>
                <button className={`${btn} border border-gray-300 text-gray-700`} onClick={discard}>
                  記録せずにやめる
                </button>
                <button className={`${btn} text-gray-500`} onClick={() => setPhase("running")}>
                  続ける
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4">
      {phase === "start" && (
        <div className={card} data-testid="meditation-start">
          <h2 className="mb-4 text-lg font-semibold text-gray-800">🧘 瞑想</h2>
          <label className="mb-1 block text-xs font-semibold text-gray-500">目標時間(分・0〜{MAX_MIN}。0 = 目標なし)</label>
          <div className="mb-2 flex items-center gap-2">
            <input
              className="w-20 rounded border border-gray-300 px-2 py-1 text-right text-lg"
              inputMode="numeric"
              autoComplete="off"
              placeholder="0"
              value={targetText}
              onChange={(e) => {
                const digits = e.target.value.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[^0-9]/g, "").slice(0, 2);
                setTargetText(digits === "" ? "" : String(clampTarget(Number(digits))));
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") start();
              }}
            />
            <span className="text-sm text-gray-500">分</span>
          </div>
          {/* 折り返さず、行の幅を均等に分け合う(端末の文字サイズを大きくしても1行のまま) */}
          <div className="mb-4 flex gap-1">
            {TARGET_PRESETS.map((m) => (
              <button
                key={m}
                type="button"
                className={`min-w-0 flex-1 whitespace-nowrap rounded-full border px-0 py-1 text-sm ${
                  clampTarget(Number(targetText || "0")) === m
                    ? "border-indigo-500 bg-indigo-50 text-indigo-700"
                    : "border-gray-300 text-gray-600"
                }`}
                onClick={() => setTargetText(m > 0 ? String(m) : "")}
              >
                {m === 0 ? "なし" : m}
              </button>
            ))}
          </div>
          <label className="mb-1 flex items-center gap-2 text-sm text-gray-700">
            <input
              type="checkbox"
              checked={settings.sound}
              onChange={(e) => setSettings((s) => ({ ...s, sound: e.target.checked }))}
            />
            終了アラーム(音)も鳴らす
          </label>
          <p className="mb-3 ml-6 text-[11px] text-gray-400">目標時間には振動します。音はマナーモードでも鳴ります</p>
          <button
            type="button"
            className="mb-4 text-xs text-indigo-600 underline"
            onClick={() => {
              vibrate();
              if (settings.sound) {
                audioRef.current ??= createAudio();
                playBell(audioRef.current);
              }
            }}
          >
            振動{settings.sound ? "・音" : ""}を試す
          </button>
          <p className="mb-3 text-[11px] text-gray-400">場所も記録します(取れないときは場所なしで記録)</p>
          {readOnlyReason && <p className="mb-3 rounded bg-amber-50 p-2 text-xs text-amber-800">{readOnlyReason}</p>}
          <div className="flex justify-end gap-2">
            <button className={`${btn} text-gray-500`} onClick={close}>
              閉じる
            </button>
            <button
              className={`${btn} bg-indigo-600 text-white disabled:opacity-40`}
              disabled={!!readOnlyReason}
              onClick={start}
            >
              スタート
            </button>
          </div>
        </div>
      )}

      {phase === "resume" && session && (
        <div className={card} data-testid="meditation-resume">
          <h2 className="mb-2 text-lg font-semibold text-gray-800">🧘 瞑想中です</h2>
          <p className="mb-4 text-sm text-gray-600">
            {hhmmOf(session.startedAt)} 開始・経過 {formatDurationJa(elapsedMs(session, now))}
            {isOverdue(session, now) && (
              <span className="mt-1 block text-xs text-amber-700">
                {MAX_MIN}分を過ぎています。終わらせ忘れとして {MAX_MIN}分で記録します
              </span>
            )}
          </p>
          <div className="flex flex-col gap-2">
            {isOverdue(session, now) ? (
              <button
                className={`${btn} bg-indigo-600 text-white`}
                onClick={() => {
                  acquireGeo();
                  finish(Date.now());
                }}
              >
                {MAX_MIN}分で記録
              </button>
            ) : (
              <>
                <button
                  className={`${btn} bg-indigo-600 text-white`}
                  onClick={() => {
                    if (session.sound) audioRef.current = createAudio();
                    acquireGeo();
                    begin(session);
                  }}
                >
                  続ける
                </button>
                <button
                  className={`${btn} border border-gray-300 text-gray-700`}
                  onClick={() => {
                    acquireGeo();
                    finish(Date.now());
                  }}
                >
                  いま終了して記録
                </button>
              </>
            )}
            <button className={`${btn} text-gray-500`} onClick={discard}>
              記録せずに破棄
            </button>
          </div>
        </div>
      )}

      {phase === "done" && record && (
        <div className={card} data-testid="meditation-done">
          <h2 className="mb-1 text-lg font-semibold text-gray-800">🧘 記録しました</h2>
          <p className="mb-1 text-sm text-gray-600">
            {record.memos[0]?.replace(/^瞑想 /, "")}・{record.actStart}〜{record.actEnd}
          </p>
          {!recordSaved && (
            <p className="mb-2 rounded bg-amber-50 p-2 text-xs text-amber-800">
              いまは書き込めないため、この端末に取っておきました。書き込めるようになったら自動で保存します
            </p>
          )}
          <label className="mb-1 mt-3 block text-xs font-semibold text-gray-500">タイトル</label>
          <div className="mb-4 flex items-center gap-1">
            <span className="shrink-0 text-sm text-gray-600">{baseTitleOf(record.title)}：</span>
            <input
              ref={titleRef}
              className="min-w-0 flex-1 rounded border border-gray-300 px-2 py-1 text-sm"
              placeholder="ひとこと(任意)"
              value={suffix}
              onChange={(e) => setSuffix(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) saveTitle();
              }}
            />
          </div>
          <div className="flex justify-end gap-2">
            <button className={`${btn} text-gray-500`} onClick={close}>
              閉じる
            </button>
            <button className={`${btn} bg-indigo-600 text-white`} onClick={saveTitle}>
              保存
            </button>
          </div>
          <div className="mt-4 flex justify-between border-t pt-3 text-xs">
            <button className="text-indigo-600 underline" onClick={backToMeditation}>
              瞑想に戻る(誤タップのとき)
            </button>
            <button className="text-red-600 underline" onClick={deleteRecord}>
              記録を削除
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
