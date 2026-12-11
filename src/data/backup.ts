/**
 * Full backup to / restore from a JSON file. (CSV export and backup reminders: stage 5.)
 */
import { toISODate } from '../core/dates';
import type { TrackerDB } from './db';

export const BACKUP_FORMAT = 'calorie-tracker-backup';
export const BACKUP_VERSION = 1;

const TABLES = ['foods', 'recipes', 'savedMeals', 'entries', 'days', 'weighIns', 'goals', 'settings'] as const;
type TableName = (typeof TABLES)[number];

export interface Backup {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  data: Record<TableName, unknown[]>;
}

export async function exportBackup(db: TrackerDB): Promise<Backup> {
  const data = {} as Record<TableName, unknown[]>;
  for (const t of TABLES) data[t] = await db.table(t).toArray();
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: new Date().toISOString(), data };
}

/** Checks a parsed file looks like one of our backups. Throws a readable error if not. */
export function validateBackup(obj: unknown): Backup {
  const b = obj as Partial<Backup>;
  if (!b || b.format !== BACKUP_FORMAT) throw new Error("This file isn't a Calorie Tracker backup.");
  if (typeof b.version !== 'number' || b.version > BACKUP_VERSION) {
    throw new Error('This backup is from a newer version of the app. Update the app first.');
  }
  for (const t of TABLES) if (!Array.isArray(b.data?.[t])) throw new Error(`Backup is missing "${t}".`);
  return b as Backup;
}

/** Replaces ALL data with the backup's contents, in one transaction (all or nothing). */
export async function restoreBackup(db: TrackerDB, backup: Backup): Promise<void> {
  await db.transaction('rw', TABLES.map((t) => db.table(t)), async () => {
    for (const t of TABLES) {
      await db.table(t).clear();
      await db.table(t).bulkPut(backup.data[t]);
    }
  });
}

const DAY_MS = 86_400_000;

/**
 * Whether to show the backup reminder: it's been `backupReminderDays` since the last
 * backup (or since you started, if you've never backed up) and it isn't snoozed.
 */
export function backupDue(
  s: { lastBackupAt?: number; backupReminderDays: number; backupSnoozedUntil?: number },
  now: number,
  /** When tracking started (ms). */
  startedAt: number | undefined,
): { due: boolean; daysSince?: number } {
  if (!s.backupReminderDays || startedAt === undefined) return { due: false };
  if (s.backupSnoozedUntil && now < s.backupSnoozedUntil) return { due: false };
  const since = s.lastBackupAt ?? startedAt;
  const days = Math.floor((now - since) / DAY_MS);
  return { due: days >= s.backupReminderDays, daysSince: s.lastBackupAt ? days : undefined };
}

/** Builds the backup file name for today, e.g. calorie-tracker-backup-2026-12-12.json */
export function backupFileName(now = new Date()): string {
  return `calorie-tracker-backup-${toISODate(now)}.json`;
}

/**
 * Offers the file to Android's share sheet (Google Drive, Gmail, WhatsApp...), if the
 * browser supports sharing files. Returns false if sharing isn't available or was cancelled.
 */
export async function shareFile(filename: string, text: string, mime = 'application/json'): Promise<boolean> {
  const file = new File([text], filename, { type: mime });
  if (!navigator.canShare?.({ files: [file] })) return false;
  try {
    await navigator.share({ files: [file], title: filename });
    return true;
  } catch {
    return false; // cancelled
  }
}

/** Triggers a download of `text` as a file (browser only). */
export function downloadFile(filename: string, text: string, mime = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
