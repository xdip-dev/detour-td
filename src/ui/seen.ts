const LESSONS = ['tutorial', 'upgrade', 'shop'] as const;
/** What the game explains once: the tutorial, then one tip for each other thing to find out. */
export type Lesson = typeof LESSONS[number];

const PREFIX = 'detour-td:seen:';

// Storage access throws when the browser blocks it, as in some embedded pages: what was seen
// is then remembered for the visit only.
const seenThisVisit = new Set<Lesson>();

export function seenLessons(): ReadonlySet<Lesson> {
  try {
    return new Set(LESSONS.filter(lesson => seenThisVisit.has(lesson) || window.localStorage.getItem(PREFIX + lesson) !== null));
  } catch {
    return new Set(seenThisVisit);
  }
}

export function markSeen(lesson: Lesson): void {
  seenThisVisit.add(lesson);
  try {
    window.localStorage.setItem(PREFIX + lesson, '1');
  } catch { /* storage blocked or full */ }
}

/** Back to a first visit. */
export function forgetSeen(): void {
  seenThisVisit.clear();
  try {
    for (const lesson of LESSONS) window.localStorage.removeItem(PREFIX + lesson);
  } catch { /* storage blocked */ }
}
