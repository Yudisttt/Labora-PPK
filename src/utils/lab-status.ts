import type { LabGroup, LabMember, Schedule, Session, SessionStatus } from '@/types';

export type LabActivityState =
  | 'berlangsung'
  | 'menunggu'
  | 'selesai'
  | 'terjadwal'
  | 'tanpa-jadwal';

/** Lokasi & waktu pelaksanaan praktikum*/
export type LabActivitySlot = {
  ruang: string;
  date: string;
  startTime: string;
  endTime: string;
};

export type LabActivity = {
  state: LabActivityState;
  label: string;
  detail: string;
  schedule: Schedule | null;
  sessionStatus: SessionStatus | null;
  slot: LabActivitySlot | null;
};

function toSlot(schedule: Schedule | null): LabActivitySlot | null {
  if (!schedule) return null;

  return {
    ruang: schedule.ruang,
    date: schedule.date,
    startTime: schedule.startTime,
    endTime: schedule.endTime,
  };
}

function normalize(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

function todayKey(now: Date): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function timeToMinutes(value: string): number {
  const [hours, minutes] = value.split(':').map(Number);
  return (hours || 0) * 60 + (minutes || 0);
}

/**
 * Mencocokkan jadwal dengan sebuah lab kelas.
 */
export function findSchedulesForLab(
  group: LabGroup,
  schedules: Schedule[],
): Schedule[] {
  const course = normalize(group.course);
  const className = normalize(group.className);
  const groupLabel = normalize(`${group.name} (${group.className})`);
  const groupName = normalize(group.name);

  return schedules.filter((schedule) => {
    if (schedule.status === 'cancelled') return false;
    if (schedule.labGroupId) {
      return schedule.labGroupId === group.id;
    }
    if (normalize(schedule.praktikum) !== course) return false;

    const scheduleKelas = normalize(schedule.kelas);
    return (
      scheduleKelas === groupLabel ||
      scheduleKelas === className ||
      scheduleKelas === groupName
    );
  });
}

/**
 * Status kegiatan praktikum sebuah lab.
 * Urutan prioritas: sesi sedang dibuka → sedang dalam jam praktikum →
 * sesi sudah ditutup → kegiatan terjadwal berikutnya → tanpa jadwal
 */
export function getLabActivity(
  group: LabGroup,
  schedules: Schedule[],
  sessions: Session[],
  now: Date = new Date(),
): LabActivity {
  const related = findSchedulesForLab(group, schedules);

  if (related.length === 0) {
    return {
      state: 'tanpa-jadwal',
      label: 'Tanpa Jadwal',
      detail: 'Belum ada jadwal praktikum untuk lab ini.',
      schedule: null,
      sessionStatus: null,
      slot: null,
    };
  }

  const sessionFor = (schedule: Schedule) =>
    sessions.find((session) => session.scheduleId === schedule.id) ?? null;

  const openSchedule = related.find(
    (schedule) => sessionFor(schedule)?.status === 'open',
  );

  if (openSchedule) {
    return {
      state: 'berlangsung',
      label: 'Berlangsung',
      detail: `Sesi dibuka · ${openSchedule.startTime}–${openSchedule.endTime} WIB`,
      schedule: openSchedule,
      sessionStatus: 'open',
      slot: toSlot(openSchedule),
    };
  }

  const today = todayKey(now);
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  const inWindow = related.find((schedule) => {
    if (schedule.date !== today) return false;
    const start = timeToMinutes(schedule.startTime);
    const end = timeToMinutes(schedule.endTime);
    return currentMinutes >= start && currentMinutes <= end;
  });

  if (inWindow) {
    return {
      state: 'menunggu',
      label: 'Menunggu Dibuka',
      detail: `Jadwal hari ini ${inWindow.startTime}–${inWindow.endTime} WIB, sesi belum dibuka`,
      schedule: inWindow,
      sessionStatus: sessionFor(inWindow)?.status ?? 'scheduled',
      slot: toSlot(inWindow),
    };
  }

  const closedToday = related.find(
    (schedule) =>
      schedule.date === today && sessionFor(schedule)?.status === 'closed',
  );

  if (closedToday) {
    return {
      state: 'selesai',
      label: 'Selesai',
      detail: `Sesi hari ini sudah ditutup · ${closedToday.startTime}–${closedToday.endTime} WIB`,
      schedule: closedToday,
      sessionStatus: 'closed',
      slot: toSlot(closedToday),
    };
  }

  const nextSchedule = [...related]
    .filter((schedule) => `${schedule.date} ${schedule.startTime}` >= `${today} 00:00`)
    .sort((a, b) =>
      `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`),
    )[0];

  if (nextSchedule) {
    return {
      state: 'terjadwal',
      label: 'Terjadwal',
      detail: `Berikutnya ${nextSchedule.date} · ${nextSchedule.startTime}–${nextSchedule.endTime} WIB`,
      schedule: nextSchedule,
      sessionStatus: sessionFor(nextSchedule)?.status ?? 'scheduled',
      slot: toSlot(nextSchedule),
    };
  }

  const lastSchedule = related[related.length - 1] ?? null;

  return {
    state: 'selesai',
    label: 'Selesai',
    detail: 'Seluruh jadwal lab ini sudah lewat.',
    schedule: lastSchedule,
    sessionStatus: 'closed',
    slot: toSlot(lastSchedule),
  };
}

export const LAB_ACTIVITY_ORDER: Record<LabActivityState, number> = {
  berlangsung: 0,
  menunggu: 1,
  terjadwal: 2,
  selesai: 3,
  'tanpa-jadwal': 4,
};

/** Rentang waktu untuk filter dashboard (SRS-40). */
export type PeriodKey = 'hari' | 'minggu' | 'bulan' | 'semua';

export type PeriodRange = {
  key: PeriodKey;
  /** Tanggal awal inklusif, format YYYY-MM-DD. */
  start: string;
  /** Tanggal akhir inklusif, format YYYY-MM-DD. */
  end: string;
  label: string;
};

export const PERIOD_OPTIONS: { key: PeriodKey; label: string }[] = [
  { key: 'hari', label: 'Hari Ini' },
  { key: 'minggu', label: 'Minggu Ini' },
  { key: 'bulan', label: 'Bulan Ini' },
  { key: 'semua', label: 'Semua' },
];

function shiftDays(now: Date, days: number): Date {
  const copy = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  copy.setDate(copy.getDate() + days);
  return copy;
}

/**
 * Menghitung rentang tanggal untuk filter Hari/Minggu/Bulan
 */
export function resolvePeriodRange(
  key: PeriodKey,
  now: Date = new Date(),
): PeriodRange {
  if (key === 'semua') {
    return { key, start: '0000-01-01', end: '9999-12-31', label: 'Semua' };
  }

  if (key === 'hari') {
    const today = todayKey(now);
    return { key, start: today, end: today, label: 'Hari Ini' };
  }

  if (key === 'minggu') {
    const weekday = now.getDay(); // 0 = Minggu
    const offsetToMonday = weekday === 0 ? -6 : 1 - weekday;
    const start = shiftDays(now, offsetToMonday);
    const end = shiftDays(start, 6);

    return {
      key,
      start: todayKey(start),
      end: todayKey(end),
      label: 'Minggu Ini',
    };
  }

  const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
  const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0);

  return {
    key,
    start: todayKey(firstDay),
    end: todayKey(lastDay),
    label: 'Bulan Ini',
  };
}

/** true bila tanggal jadwal berada di dalam rentang periode. */
export function isWithinPeriod(date: string, range: PeriodRange): boolean {
  if (range.key === 'semua') return true;

  const day = date.slice(0, 10);
  return day >= range.start && day <= range.end;
}

/** Satu baris jadwal pada ringkasan berlangsung/mendatang*/
export type UpcomingScheduleItem = {
  id: string;
  labGroupId: string;
  labName: string;
  course: string;
  className: string;
  ruang: string;
  date: string;
  startTime: string;
  endTime: string;
  sessionStatus: SessionStatus;
  /** true bila lab ini sudah punya sesi yang dibuka. */
  isLive: boolean;
};

function isSameDay(dateA: string, dateB: string): boolean {
  return dateA.slice(0, 10) === dateB.slice(0, 10);
}

/**
 * Jadwal yang sedang berlangsung dan yang akan datang untuk seluruh lab kelas
 * yang dikelola. "Berlangsung" berarti sesinya sudah dibuka atau jam
 * praktikum sedang berjalan, "akan datang" adalah jadwal setelah hari ini.
 */
export function getScheduleOverview(
  labGroups: LabGroup[],
  schedules: Schedule[],
  sessions: Session[],
  now: Date = new Date(),
  range?: PeriodRange,
): { ongoing: UpcomingScheduleItem[]; upcoming: UpcomingScheduleItem[] } {
  const today = todayKey(now);
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const sessionFor = (scheduleId: string) =>
    sessions.find((session) => session.scheduleId === scheduleId) ?? null;

  const rows: UpcomingScheduleItem[] = [];

  labGroups.forEach((group) => {
    findSchedulesForLab(group, schedules).forEach((schedule) => {
      const session = sessionFor(schedule.id);
      const status: SessionStatus = session?.status ?? 'scheduled';

      rows.push({
        id: schedule.id,
        labGroupId: group.id,
        labName: group.name,
        course: group.course,
        className: group.className,
        ruang: schedule.ruang,
        date: schedule.date,
        startTime: schedule.startTime,
        endTime: schedule.endTime,
        sessionStatus: status,
        isLive: status === 'open',
      });
    });
  });

  const ongoing = rows
    .filter((row) => {
      if (row.sessionStatus === 'open') return true;
      if (!isSameDay(row.date, today)) return false;
      const start = timeToMinutes(row.startTime);
      const end = timeToMinutes(row.endTime);
      return currentMinutes >= start && currentMinutes <= end;
    })
    .sort((a, b) =>
      `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`),
    );

  const ongoingIds = new Set(ongoing.map((row) => row.id));

  const upcoming = rows
    .filter(
      (row) =>
        row.date >= today &&
        !ongoingIds.has(row.id) &&
        row.sessionStatus !== 'closed',
    )
    .filter((row) => (range ? isWithinPeriod(row.date, range) : true))
    .filter((row) => (range ? row.date <= range.end : true))
    .sort((a, b) =>
      `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`),
    );

  return { ongoing, upcoming };
}

/** Selisih hari dari hari ini, untuk label "besok" / "3 hari lagi". */
export function describeDayOffset(date: string, now: Date = new Date()): string {
  const target = new Date(`${date.slice(0, 10)}T00:00:00`);
  const today = new Date(`${todayKey(now)}T00:00:00`);

  if (Number.isNaN(target.getTime())) return '';

  const diffDays = Math.round(
    (target.getTime() - today.getTime()) / (24 * 60 * 60 * 1000),
  );

  if (diffDays === 0) return 'Hari ini';
  if (diffDays === 1) return 'Besok';
  if (diffDays > 1) return `${diffDays} hari lagi`;
  if (diffDays === -1) return 'Kemarin';
  return `${Math.abs(diffDays)} hari lalu`;
}

/** Satu pertemuan yang sudah selesai, untuk riwayat kegiatan (SRS-38). */
export type LabHistoryItem = {
  id: string;
  labGroupId: string;
  labName: string;
  course: string;
  className: string;
  ruang: string;
  date: string;
  startTime: string;
  endTime: string;
  sessionStatus: SessionStatus;
  openedAt: string | null;
  closedAt: string | null;
  /** Lama sesi presensi dibuka, dihitung dari openedAt → closedAt. */
  durationMinutes: number | null;
};

function minutesBetween(start: string | null, end: string | null): number | null {
  if (!start || !end) return null;

  const startTime = new Date(start).getTime();
  const endTime = new Date(end).getTime();

  if (Number.isNaN(startTime) || Number.isNaN(endTime) || endTime < startTime) {
    return null;
  }

  return Math.round((endTime - startTime) / 60000);
}

/**
 * Riwayat kegiatan praktikum: pertemuan yang tanggalnya sudah lewat atau sesinya
 * sudah ditutup, terbaru di atas.
 */
export function getLabHistory(
  labGroups: LabGroup[],
  schedules: Schedule[],
  sessions: Session[],
  now: Date = new Date(),
  range?: PeriodRange,
): LabHistoryItem[] {
  const today = todayKey(now);
  const sessionFor = (scheduleId: string) =>
    sessions.find((session) => session.scheduleId === scheduleId) ?? null;

  const rows: LabHistoryItem[] = [];

  labGroups.forEach((group) => {
    findSchedulesForLab(group, schedules).forEach((schedule) => {
      const session = sessionFor(schedule.id);
      const status: SessionStatus = session?.status ?? 'scheduled';
      const isPast = schedule.date < today;

      if (!isPast && status !== 'closed') return;
      if (range && !isWithinPeriod(schedule.date, range)) return;

      rows.push({
        id: schedule.id,
        labGroupId: group.id,
        labName: group.name,
        course: group.course,
        className: group.className,
        ruang: schedule.ruang,
        date: schedule.date,
        startTime: schedule.startTime,
        endTime: schedule.endTime,
        sessionStatus: status,
        openedAt: session?.openedAt ?? null,
        closedAt: session?.closedAt ?? null,
        durationMinutes: minutesBetween(
          session?.openedAt ?? null,
          session?.closedAt ?? null,
        ),
      });
    });
  });

  return rows.sort((a, b) =>
    `${b.date} ${b.startTime}`.localeCompare(`${a.date} ${a.startTime}`),
  );
}

/** Jumlah praktikan unik pada satu lab.*/
export function countLabMembers(
  labGroupId: string,
  members: LabMember[],
): { praktikan: number; asprak: number } {
  const relevant = members.filter((member) => member.labGroupId === labGroupId);

  return {
    praktikan: new Set(
      relevant
        .filter((member) => member.role === 'praktikan')
        .map((member) => member.userId),
    ).size,
    asprak: new Set(
      relevant
        .filter((member) => member.role === 'asprak')
        .map((member) => member.userId),
    ).size,
  };
}
