/** My Miniapps Time: summing the miniapps area's time by app and by part. Pure, no React. */

export type Period = 'today' | '7d' | '30d' | 'all';

export interface TimeData {
  v: 1;
  /** The period last looked at. */
  period: Period;
}

export const INITIAL: TimeData = { v: 1, period: '7d' };

export const PERIODS: { id: Period; label: string; days: number | null }[] = [
  { id: 'today', label: 'Today', days: 1 },
  { id: '7d', label: '7 days', days: 7 },
  { id: '30d', label: '30 days', days: 30 },
  { id: 'all', label: 'All time', days: null },
];

/** One place's time (the shape the toolkit gives). */
export interface PlaceTime {
  place: string;
  seconds: number;
  visits: number;
}

export interface Part {
  key: string;
  label: string;
  seconds: number;
  visits: number;
}

export interface AppTime {
  id: string;
  seconds: number;
  /** Times its screen was opened. */
  opens: number;
  parts: Part[];
}

/** Places that are not one app: the screen of icons, the Store, the wallpaper, Review. */
export const AROUND: Record<string, string> = {
  screen: 'Miniapps screen',
  store: 'Store',
  wallpaper: 'Wallpaper',
  review: 'Review',
};

/** What a place is: an app (and which part of it), or somewhere around the apps. */
export function parsePlace(place: string): { app: string; part: string; label: string } | null {
  const [kind, id, view] = place.split(':');
  if (!id) return null;
  if (kind === 'app')
    return view
      ? { app: id, part: `view:${view}`, label: viewLabel(view) }
      : { app: id, part: 'main', label: 'Its screen' };
  if (kind === 'store') return { app: id, part: 'store', label: 'Store page' };
  if (kind === 'review') return { app: id, part: 'review', label: 'In Review' };
  return null;
}

/** 'all-runs' -> 'All runs'. */
const viewLabel = (v: string) => {
  const words = v.replace(/-/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** Adds up places by app (largest first), and the time around the apps. */
export function summarize(places: PlaceTime[]): {
  apps: AppTime[];
  around: Part[];
  total: number;
} {
  const apps = new Map<string, AppTime>();
  const around = new Map<string, Part>();
  let total = 0;
  for (const p of places) {
    if (p.seconds <= 0 && p.visits <= 0) continue;
    total += p.seconds;
    const at = parsePlace(p.place);
    if (!at) {
      const label = AROUND[p.place] ?? p.place;
      const prev = around.get(p.place) ?? { key: p.place, label, seconds: 0, visits: 0 };
      around.set(p.place, {
        ...prev,
        seconds: prev.seconds + p.seconds,
        visits: prev.visits + p.visits,
      });
      continue;
    }
    const app = apps.get(at.app) ?? { id: at.app, seconds: 0, opens: 0, parts: [] };
    app.seconds += p.seconds;
    if (at.part === 'main') app.opens += p.visits;
    const part = app.parts.find((x) => x.key === at.part);
    if (part) {
      part.seconds += p.seconds;
      part.visits += p.visits;
    } else app.parts.push({ key: at.part, label: at.label, seconds: p.seconds, visits: p.visits });
    apps.set(at.app, app);
  }
  const bySeconds = (a: { seconds: number }, b: { seconds: number }) => b.seconds - a.seconds;
  return {
    apps: [...apps.values()].map((a) => ({ ...a, parts: a.parts.sort(bySeconds) })).sort(bySeconds),
    around: [...around.values()].sort(bySeconds),
    total,
  };
}

/** Every place's time over the days from `from` to `to` (YYYY-MM-DD), added together. */
export function placesBetween(
  days: { date: string; places: PlaceTime[] }[],
  from: string,
  to: string,
): PlaceTime[] {
  const sum = new Map<string, PlaceTime>();
  for (const d of days) {
    if (d.date < from || d.date > to) continue;
    for (const p of d.places) {
      const prev = sum.get(p.place) ?? { place: p.place, seconds: 0, visits: 0 };
      sum.set(p.place, {
        place: p.place,
        seconds: prev.seconds + p.seconds,
        visits: prev.visits + p.visits,
      });
    }
  }
  return [...sum.values()];
}

/** "1 h 12 min", "12 min", "< 1 min", "0 min". */
export function formatDuration(seconds: number): string {
  if (seconds <= 0) return '0 min';
  if (seconds < 60) return '< 1 min';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
}
