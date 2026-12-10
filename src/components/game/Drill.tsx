import { useEffect, useState, useSyncExternalStore } from "react";
import { Lock, LockOpen, X } from "lucide-react";
import { CONFIG } from "@/game/config";
import { flashToast, grantSkillXp, resetSkillXp } from "@/game/engine";
import { sectorWords } from "@/game/reader";
import {
  coreDamageMultiplier,
  coreLevel,
  levelForXp,
  recallScore,
  recallXp,
  SKILLS,
  xpForLevel,
  type SkillKey,
} from "@/game/recite";
import {
  dailySkillXpSnapshot,
  emptyDailySkillXpSnapshot,
  refreshDailySkillXp,
  subscribeDailySkillXp,
} from "@/game/reciteDaily";
import { useGame } from "@/game/store";
import { RepsTab } from "@/components/game/RepsTab";
import { RepsHistory } from "@/components/game/RepsHistory";
import { ReadTab } from "@/components/game/ReadTab";
import { RehearseTab } from "@/components/game/RehearseTab";
import { LegionTab } from "@/components/game/LegionTab";
import { PostureChip, PosturesTab } from "@/components/game/PosturesTab";
import { Confirm } from "@/components/game/Confirm";
import { ThemeButton } from "@/components/game/ThemePicker";
import { MonitorButton, SoundMonitor } from "@/components/game/SoundMonitor";
import { rehearseState, rehearseUpdate, subscribeRehearse } from "@/game/rehearseRun";

type DrillTab = "rehearse" | "recall" | "read" | "reps" | "history" | "legion" | "postures";
const DRILL_TABS: [DrillTab, string][] = [
  ["rehearse", "Rehearse"],
  ["recall", "Recall"],
  ["read", "Read"],
  ["reps", "Reps"],
  ["history", "History"],
  ["legion", "Legion"],
  ["postures", "Postures"],
];
const TAB_KEY = "azshara-drill-tab";

/** The tab last used, so the drill opens where you left it. */
function lastTab(): DrillTab {
  try {
    const t = localStorage.getItem(TAB_KEY);
    return t === "recall" ||
      t === "read" ||
      t === "reps" ||
      t === "history" ||
      t === "legion" ||
      t === "postures"
      ? t
      : "rehearse";
  } catch {
    return "rehearse";
  }
}

/** Recitation levels the wake core, which hits harder in core defense. */
function CoreLine() {
  const level = useGame((s) => coreLevel(s.skills));
  const bonus = Math.round((coreDamageMultiplier(level, CONFIG.core.damagePerLevel, CONFIG.core.maxDamageBonus) - 1) * 100);
  return (
    <p className="mt-3 text-sm leading-relaxed text-muted">
      Recitation levels the wake core. Core level <span className="text-gold">{level}</span>
      {bonus > 0 ? `: your shots hit ${bonus}% harder in core defense.` : ": every Recitation level adds shot damage in core defense."}
    </p>
  );
}

function SkillBar({ skill }: { skill: SkillKey }) {
  const [confirmReset, setConfirmReset] = useState(false);
  const xp = useGame((s) => s.skills[skill]);
  const level = levelForXp(xp);
  const floor = xpForLevel(level);
  const next = level >= 99 ? floor : xpForLevel(level + 1);
  const pct = next > floor ? Math.min(100, ((xp - floor) / (next - floor)) * 100) : 100;
  const name = SKILLS.find((s) => s.key === skill)?.name ?? skill;
  const intoLevel = Math.max(0, Math.floor(xp - floor));
  const toNext = Math.max(0, next - Math.floor(xp));
  return (
    <div className="mt-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-baseline gap-2">
          <p className="font-display text-xs tracking-[0.12em] text-fg uppercase">{name}</p>
          <p className="font-display text-xs text-gold">Level {level}</p>
        </div>
        {xp > 0 && (
          <button
            type="button"
            className="btn btn-tab !px-2 !py-1 text-[0.65rem]"
            onClick={() => setConfirmReset(true)}
            aria-label={`Reset ${name} XP`}
          >
            Reset XP
          </button>
        )}
      </div>
      <p className="mt-0.5 text-[0.68rem] text-muted">
        {level >= 99
          ? `${Math.floor(xp).toLocaleString()} total XP · level cap reached`
          : `${intoLevel.toLocaleString()} / ${(next - floor).toLocaleString()} XP this level · ${toNext.toLocaleString()} to next · ${Math.floor(xp).toLocaleString()} total`}
      </p>
      <div className="meter mt-1" role="meter" aria-label={`${name}, level ${level} progress`} aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
        <span style={{ width: `${pct}%` }} />
      </div>
      {confirmReset && (
        <Confirm
          text={
            skill === "recitation"
              ? `Reset ${Math.floor(xp).toLocaleString()} Recitation XP? Its level and Wake Core damage will return to level 1. Today's daily XP log will keep its total. This cannot be undone.`
              : `Reset ${Math.floor(xp).toLocaleString()} Recall XP? Its level will return to level 1. Today's daily XP log will keep its total. This cannot be undone.`
          }
          yes="Reset XP"
          no="Keep it"
          onYes={() => {
            resetSkillXp(skill);
            setConfirmReset(false);
            flashToast(`${name} XP reset`);
          }}
          onNo={() => setConfirmReset(false)}
        />
      )}
    </div>
  );
}

/** Formats a saved local date for the XP log. */
function dailyDateLabel(date: string): string {
  if (!date) return "Today";
  const [year, month, day] = date.split("-").map(Number);
  const local = new Date(year!, month! - 1, day!, 12);
  return local.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(year !== new Date().getFullYear() ? { year: "numeric" as const } : {}),
  });
}

/** Shows today's XP total beside the lifetime level bars. */
function DailyXpSummary() {
  const daily = useSyncExternalStore(
    subscribeDailySkillXp,
    dailySkillXpSnapshot,
    emptyDailySkillXpSnapshot,
  );
  const total = Math.floor(daily.recitation + daily.recall);
  return (
    <p className="mt-1 flex flex-wrap justify-between gap-x-2 text-[0.65rem] text-muted">
      <span>Today · {dailyDateLabel(daily.date)}</span>
      <span className="text-gold">+{total.toLocaleString()} XP · daily log in History</span>
    </p>
  );
}

/** Lists XP earned today and on the six previous local days. */
function DailyXpHistory() {
  const daily = useSyncExternalStore(
    subscribeDailySkillXp,
    dailySkillXpSnapshot,
    emptyDailySkillXpSnapshot,
  );
  return (
    <section className="mb-4 rounded-md border border-cyan/25 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-display text-xs tracking-[0.12em] text-cyan uppercase">Daily XP log</h3>
        <p className="text-xs text-muted">Today · {dailyDateLabel(daily.date)}</p>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {(["recitation", "recall"] as const).map((skill) => (
          <div key={skill} className="rounded border border-cyan/15 p-2">
            <p className="text-[0.65rem] text-muted">
              {SKILLS.find((item) => item.key === skill)?.name}
            </p>
            <p className="font-display text-sm text-gold">
              +{Math.floor(daily[skill]).toLocaleString()} XP
            </p>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[0.65rem] tracking-wider text-muted uppercase">Recent days</p>
      {daily.history.length ? (
        <ul className="mt-1 divide-y divide-cyan/10">
          {daily.history.map((day) => (
            <li
              key={day.date}
              className="grid gap-0.5 py-1 min-[400px]:grid-cols-[5.5rem_1fr] min-[400px]:items-baseline"
            >
              <time className="text-xs text-fg" dateTime={day.date}>
                {dailyDateLabel(day.date)}
              </time>
              <span className="text-[0.65rem] text-muted">
                Recitation +{Math.floor(day.recitation).toLocaleString()} · Recall +
                {Math.floor(day.recall).toLocaleString()} XP
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-xs text-muted">
          Completed days will appear here after the next local midnight.
        </p>
      )}
      <p className="mt-2 text-[0.65rem] text-muted">
        Daily totals start fresh at local midnight. Lifetime XP and levels stay until you reset a skill.
      </p>
    </section>
  );
}

/** Type the sector from memory. The closer the attempt, the more XP. */
function Recall({ words, text }: { words: string[]; text: string }) {
  const [typed, setTyped] = useState("");
  const [result, setResult] = useState<string>("");
  const n = words.length;

  const check = () => {
    if (!n) return;
    const score = recallScore(typed, text);
    const xp = recallXp(n, score);
    const before = levelForXp(useGame.getState().skills.recall);
    grantSkillXp("recall", xp);
    const after = levelForXp(useGame.getState().skills.recall);
    setResult(`${Math.round(score * 100)}% recalled · +${xp} XP`);
    if (after > before) flashToast(`Recall level ${after}`);
  };

  return (
    <div>
      <label htmlFor="recall-input" className="text-xs tracking-wider text-muted uppercase">
        Type the sector from memory
      </label>
      <textarea id="recall-input" className="mt-1" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Write it out, words in order." />
      <button type="button" className="btn mt-2 w-full" onClick={check} disabled={!typed.trim()}>
        Check my recall
      </button>
      {result && (
        <p className="mt-2 text-sm text-gold" role="status">
          {result}
        </p>
      )}
    </div>
  );
}

export function DrillPanel() {
  const lines = useGame((s) => s.lines);
  const setPanel = () => useGame.setState({ panel: "none" });
  const [index, setIndex] = useState(0);
  const [tab, setTabState] = useState<DrillTab>(lastTab);
  const setTab = (t: DrillTab) => {
    setTabState(t);
    try {
      localStorage.setItem(TAB_KEY, t);
    } catch {
      /* private mode */
    }
  };
  // Rehearse opens a text in the Read tab's reader (and the reader comes back): the tab asked for.
  useEffect(() => {
    const go = (e: Event) => {
      const t = (e as CustomEvent<DrillTab>).detail;
      if (t === "read" || t === "rehearse") setTab(t);
    };
    window.addEventListener("azshara-drill-tab", go);
    return () => window.removeEventListener("azshara-drill-tab", go);
  });
  // A new local day begins when the app returns after sleep or the background.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") refreshDailySkillXp();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  // Rehearse locked: only the phrase screen lit, the rest dimmed (as in a cinema).
  const rehearse = useSyncExternalStore(subscribeRehearse, rehearseState, rehearseState);
  const locked = rehearse.settings.locked;
  const cinema = tab === "rehearse" && locked;
  const count = lines.length;
  const safeIndex = count ? ((index % count) + count) % count : 0;
  const words = sectorWords(lines, safeIndex);
  const text = lines[safeIndex] ?? "";

  return (
    <div className="absolute inset-0 z-30 flex flex-col bg-bg/90 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <SoundMonitor />
      <div className="glass flex min-h-0 flex-1 flex-col" data-cinema-host={cinema}>
        <header className="flex items-center justify-between gap-2 border-b border-cyan/30 px-3 py-1.5">
          <h2 className="cinema-dim font-display text-sm tracking-[0.16em] text-cyan">RECITATION</h2>
          <div className="flex items-center gap-1.5">
            <MonitorButton />
            {tab === "rehearse" && (
              <button
                type="button"
                className="btn stepper"
                data-on={locked}
                aria-pressed={locked}
                onClick={() =>
                  rehearseUpdate((s) => ({ ...s, settings: { ...s.settings, locked: !s.settings.locked } }))
                }
                aria-label={
                  locked
                    ? "Locked: only the tap works, the rest dimmed (tap to unlock)"
                    : "Unlocked: settings work, taps don't count (tap to lock)"
                }
              >
                {locked ? <Lock className="size-4" aria-hidden /> : <LockOpen className="size-4" aria-hidden />}
              </button>
            )}
            <span className="cinema-dim flex items-center gap-1.5">
              <ThemeButton />
              <button type="button" className="btn stepper" onClick={setPanel} aria-label="Close drill">
                <X className="size-4" aria-hidden />
              </button>
            </span>
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
          <div className="cinema-dim">
            <SkillBar skill="recitation" />
            {/* Reps only gives Recitation XP: the rest stays out of the way of your phrases. */}
            {(tab === "rehearse" || tab === "recall") && (
              <>
                <SkillBar skill="recall" />
                <CoreLine />
              </>
            )}
            <DailyXpSummary />

            {/* A posture being timed: its time on every tab. */}
            {tab !== "postures" && <PostureChip open={() => setTab("postures")} />}
          </div>

          {/* The tabs: each as wide as its word at least, in rows that fill the width (never a word past its button). */}
          <div
            className="cinema-dim mt-3 flex flex-wrap gap-1.5"
            role="tablist"
            aria-label="The drill's tabs"
          >
            {DRILL_TABS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                className="btn grow px-2 text-[0.62rem] tracking-[0.05em] whitespace-nowrap"
                data-on={tab === id}
                aria-selected={tab === id}
                onClick={() => setTab(id)}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === "rehearse" ? (
            <div className="mt-4">
              <RehearseTab />
            </div>
          ) : tab === "legion" ? (
            <div className="mt-4">
              <LegionTab />
            </div>
          ) : tab === "postures" ? (
            <div className="mt-4">
              <PosturesTab />
            </div>
          ) : tab === "reps" || tab === "history" || tab === "read" ? (
            <div className="mt-4">
              {tab === "reps" ? (
                <RepsTab />
              ) : tab === "read" ? (
                <ReadTab />
              ) : (
                <>
                  <DailyXpHistory />
                  <RepsHistory />
                </>
              )}
            </div>
          ) : (
            <>
              <div className="mt-4 flex items-center justify-between gap-2">
                <button type="button" className="btn" onClick={() => setIndex(safeIndex - 1)} disabled={count < 2}>
                  Previous
                </button>
                <p className="text-xs tracking-wider text-muted">
                  Sector {count ? safeIndex + 1 : 0} of {count}
                </p>
                <button type="button" className="btn" onClick={() => setIndex(safeIndex + 1)} disabled={count < 2}>
                  Next
                </button>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-fg">{text}</p>

              <div className="mt-4">
                <p className="text-sm leading-relaxed text-muted">{SKILLS[1]?.copy}</p>
                <Recall key={safeIndex} words={words} text={text} />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
