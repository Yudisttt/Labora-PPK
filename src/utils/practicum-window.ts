import type { Schedule } from '@/types';

export type PracticumWindowState =
  | { phase: 'before'; minutesUntilStart: number }
  | { phase: 'open'; minutesUntilEnd: number }
  | { phase: 'after' }
  | { phase: 'invalid' };

export type PracticumWindowPhase = PracticumWindowState['phase'];

export function getSessionButtonLabel(
  phase: PracticumWindowPhase,
  startTime: string,
  activeLabel: string,
): string {
  switch (phase) {
    case 'before':
      return `Buka pukul ${startTime}`;
    case 'after':
      return 'Waktu berakhir';
    case 'invalid':
      return 'Jadwal tidak valid';
    default:
      return activeLabel;
  }
}

function timeToMinutes(value: string): number | null {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    return null;
  }

  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

export function getPracticumWindowState(
  schedule: Pick<Schedule, 'date' | 'startTime' | 'endTime'>,
  now: Date = new Date(),
): PracticumWindowState {
  const start = timeToMinutes(schedule.startTime);
  const end = timeToMinutes(schedule.endTime);

  if (start === null || end === null || end <= start) {
    return { phase: 'invalid' };
  }

  const [year, month, day] = schedule.date.slice(0, 10).split('-').map(Number);

  if (!year || !month || !day) {
    return { phase: 'invalid' };
  }

  const startAt = new Date(year, month - 1, day, 0, start);
  const endAt = new Date(year, month - 1, day, 0, end);

  if (now < startAt) {
    return {
      phase: 'before',
      minutesUntilStart: Math.ceil((startAt.getTime() - now.getTime()) / 60000),
    };
  }

  if (now >= endAt) {
    return { phase: 'after' };
  }

  return {
    phase: 'open',
    minutesUntilEnd: Math.ceil((endAt.getTime() - now.getTime()) / 60000),
  };
}

export function describePracticumWindow(
  schedule: Pick<Schedule, 'date' | 'startTime' | 'endTime'>,
  now: Date = new Date(),
): string {
  const state = getPracticumWindowState(schedule, now);

  switch (state.phase) {
    case 'before':
      return `Belum dibuka. Mulai pukul ${schedule.startTime}.`;
    case 'open':
      return `Sedang berlangsung. Berakhir pukul ${schedule.endTime}.`;
    case 'after':
      return `Waktu praktikum sudah berakhir (${schedule.endTime}).`;
    default:
      return 'Jadwal praktikum tidak valid.';
  }
}

export type GraceWindowResult = {
  /** true bila presensi melewati batas toleransi. */
  isLate: boolean;
  /** Menit keterlambatan setelah dikurangi toleransi (0 jk tepat waktu). */
  minutesLate: number;
  /** Batas waktu tepat waktu: startTime + toleransi. */
  graceDeadline: string;
};

function minutesToTime(totalMinutes: number): string {
  const normalized = ((totalMinutes % 1440) + 1440) % 1440;
  const hours = Math.floor(normalized / 60);
  const minutes = normalized % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/**
 * Menentukan apakah sebuah waktu presensi melewati batas toleransi keterlambatan.
 *
 * Mengembalikan null bila waktu jadwal tidak valid.
 */
export function getGraceWindowState(
  schedule: Pick<Schedule, 'date' | 'startTime' | 'endTime'>,
  gracePeriodMinutes: number,
  checkedInAt: Date,
): GraceWindowResult | null {
  const start = timeToMinutes(schedule.startTime);

  if (start === null) {
    return null;
  }

  const grace = Number.isFinite(gracePeriodMinutes)
    ? Math.max(0, Math.trunc(gracePeriodMinutes))
    : 0;
  const graceDeadlineMinutes = start + grace;
  const graceDeadline = minutesToTime(graceDeadlineMinutes);

  const [year, month, day] = schedule.date.slice(0, 10).split('-').map(Number);
  if (!year || !month || !day) {
    return null;
  }

  const deadlineAt = new Date(year, month - 1, day, 0, graceDeadlineMinutes);
  const diffMinutes = Math.floor(
    (checkedInAt.getTime() - deadlineAt.getTime()) / 60000,
  );

  return {
    isLate: diffMinutes > 0,
    minutesLate: diffMinutes > 0 ? diffMinutes : 0,
    graceDeadline,
  };
}
