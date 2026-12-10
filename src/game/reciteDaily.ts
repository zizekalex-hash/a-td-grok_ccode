import type { SkillKey } from "./recite.ts";

const STORAGE_KEY = "azshara-drill-daily-xp-v1";
const DAYS_KEPT = 6;

export interface DailySkillXpDay {
  date: string;
  recitation: number;
  recall: number;
}

export interface DailySkillXpSnapshot extends DailySkillXpDay {
  history: DailySkillXpDay[];
}

const EMPTY: DailySkillXpSnapshot = { date: "", recitation: 0, recall: 0, history: [] };
let snapshot: DailySkillXpSnapshot | null = null;
const listeners = new Set<() => void>();

/** Makes today's local calendar date as YYYY-MM-DD. */
function todayKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/** Checks a saved date and rejects impossible calendar days. */
function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year!, month! - 1, day!);
  return date.getFullYear() === year && date.getMonth() === month! - 1 && date.getDate() === day;
}

/** Keeps only finite, non-negative XP values from saved data. */
function cleanXp(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : 0;
}

/** Moves a local date by whole calendar days, including across daylight changes. */
function offsetDate(day: string, offset: number): string {
  const [year, month, date] = day.split("-").map(Number);
  const moved = new Date(year!, month! - 1, date!);
  moved.setDate(moved.getDate() + offset);
  return `${moved.getFullYear()}-${String(moved.getMonth() + 1).padStart(2, "0")}-${String(moved.getDate()).padStart(2, "0")}`;
}

/** Removes invalid or duplicate history days and keeps the newest six. */
function cleanHistory(days: DailySkillXpDay[], currentDate: string): DailySkillXpDay[] {
  const seen = new Set<string>();
  const clean: DailySkillXpDay[] = [];
  for (const day of days) {
    if (!validDate(day.date) || day.date >= currentDate || seen.has(day.date)) continue;
    seen.add(day.date);
    clean.push(day);
  }
  return clean.sort((a, b) => b.date.localeCompare(a.date)).slice(0, DAYS_KEPT);
}

/** Reads the daily XP file and falls back safely when it is missing or damaged. */
function readSaved(today: string): DailySkillXpSnapshot {
  const empty = { date: today, recitation: 0, recall: 0, history: [] };
  try {
    if (typeof localStorage === "undefined") return empty;
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return empty;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return empty;
    const data = value as Record<string, unknown>;
    if (!validDate(data.date)) return empty;
    const history = Array.isArray(data.history)
      ? data.history.slice(0, 30).flatMap((entry): DailySkillXpDay[] => {
          if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
          const item = entry as Record<string, unknown>;
          return validDate(item.date)
            ? [
                {
                  date: item.date,
                  recitation: cleanXp(item.recitation),
                  recall: cleanXp(item.recall),
                },
              ]
            : [];
        })
      : [];
    return {
      date: data.date,
      recitation: cleanXp(data.recitation),
      recall: cleanXp(data.recall),
      history: cleanHistory(history, data.date),
    };
  } catch {
    return empty;
  }
}

/** Saves the daily XP snapshot without interrupting practice in private mode. */
function writeSaved(value: DailySkillXpSnapshot) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    /* private mode or storage full */
  }
}

/** Starts a fresh day and carries the completed days into the short history. */
function rollDay(previous: DailySkillXpSnapshot, today: string): DailySkillXpSnapshot {
  const days: DailySkillXpDay[] = [];
  for (let ago = 1; ago <= DAYS_KEPT; ago++) {
    const date = offsetDate(today, -ago);
    if (date === previous.date) {
      days.push({ date, recitation: previous.recitation, recall: previous.recall });
    } else if (previous.date < date) {
      days.push({ date, recitation: 0, recall: 0 });
    }
  }
  const next = {
    date: today,
    recitation: 0,
    recall: 0,
    history: cleanHistory([...days, ...previous.history], today),
  };
  writeSaved(next);
  return next;
}

/** Loads the saved tracker and rolls it over when the local date changes. */
function currentSnapshot(): DailySkillXpSnapshot {
  const today = todayKey();
  if (!snapshot) snapshot = readSaved(today);
  if (snapshot.date !== today) snapshot = rollDay(snapshot, today);
  return snapshot;
}

/** Returns the stable daily XP snapshot for React's external-store hook. */
export function dailySkillXpSnapshot(): DailySkillXpSnapshot {
  return currentSnapshot();
}

/** Returns the stable empty snapshot used while the page is server-rendered. */
export function emptyDailySkillXpSnapshot(): DailySkillXpSnapshot {
  return EMPTY;
}

/** Adds practice XP to the local day's total and notifies the drill UI. */
export function recordDailySkillXp(key: SkillKey, xp: number) {
  if (!Number.isFinite(xp) || xp <= 0) return;
  const current = currentSnapshot();
  snapshot = { ...current, [key]: current[key] + xp };
  writeSaved(snapshot);
  for (const listener of listeners) listener();
}

/** Refreshes the local day when the app returns from sleep or the background. */
export function refreshDailySkillXp() {
  const previous = snapshot;
  const current = currentSnapshot();
  if (previous && previous !== current) for (const listener of listeners) listener();
}

/** Subscribes to daily XP changes for the drill screens. */
export function subscribeDailySkillXp(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
