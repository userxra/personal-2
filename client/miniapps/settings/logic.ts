/** Seconds as "2 h 5 min", "12 min" or "< 1 min". */
export function formatDuration(seconds: number): string {
  if (seconds <= 0) return '0 min';
  if (seconds < 60) return '< 1 min';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
}

/** Whether a recorded place belongs to an app's own screen (`app:<id>`, `app:<id>:<view>`). */
export const isAppPlace = (place: string, id: string) =>
  place === `app:${id}` || place.startsWith(`app:${id}:`);
