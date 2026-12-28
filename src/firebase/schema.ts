/**
 * Validation constants synchronized with firebase-blueprint.json and firestore.rules.
 */
export const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
export const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const LIMITS = {
  idMax: 128,
  emailMax: 254,
  displayNameMax: 120,
  photoUrlMax: 500,
  projectNameMax: 140,
  projectDescMax: 2000,
  projectOutcomeMax: 500,
  notesMax: 10000,
  milestoneNameMax: 160,
  milestoneDescMax: 2000,
  milestoneCriteriaMax: 1000,
  taskTitleMax: 240,
  taskDescMax: 2000,
  inboxContentMax: 4000,
  eventTypeMax: 80,
  summaryMax: 500,
  prefKeyMax: 80,
  prefValueMax: 200,
  activityMapMaxKeys: 20,
  sortOrderMin: -1000,
  sortOrderMax: 100000,
} as const;

export function truncateString(value: string, maxLen: number): string {
  return value.length > maxLen ? value.slice(0, maxLen) : value;
}

export function sanitizeNullableString(value: string | null, maxLen: number): string | null {
  if (value === null || value === undefined) return null;
  return truncateString(String(value), maxLen);
}

export function sanitizeNullableId(value: string | null): string | null {
  if (!value || value.length > LIMITS.idMax || !ID_PATTERN.test(value)) return null;
  return value;
}

export function sanitizeNullableDateOnly(value: string | null): string | null {
  if (!value || !DATE_ONLY_PATTERN.test(value)) return null;
  return value;
}

export function sanitizeInt(value: number, fallback: number = 0): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.round(value));
}

export function sanitizeNullableInt(value: number | null): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  return Math.round(value);
}

export function clampSortOrder(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(LIMITS.sortOrderMin, Math.min(LIMITS.sortOrderMax, Math.round(value)));
}

/**
 * Converts a JSON string (from local ActivityRecord.before_json/after_json) into a compact
 * native Firestore map (avoiding JSON.stringify storage in Firestore).
 */
export function parseActivityJsonToMap(raw: string | null): Record<string, string | number | boolean | null> | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const out: Record<string, string | number | boolean | null> = {};
    let count = 0;
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (count >= LIMITS.activityMapMaxKeys) break;
      if (k.length === 0 || k.length > 64) continue;
      if (v === null) {
        out[k] = null;
      } else if (typeof v === 'string') {
        out[k] = truncateString(v, 300);
      } else if (typeof v === 'number' && Number.isFinite(v)) {
        out[k] = v;
      } else if (typeof v === 'boolean') {
        out[k] = v;
      } else {
        continue;
      }
      count++;
    }
    return count > 0 ? out : null;
  } catch {
    return null;
  }
}

export function serializeActivityMapToJson(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  try {
    return JSON.stringify(raw);
  } catch {
    return null;
  }
}
