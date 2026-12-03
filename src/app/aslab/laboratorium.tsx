import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import {
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';

import { AslabTokens } from '@/components/aslab-ui';
import { DashboardCapsule } from '@/components/dashboard-ui';
import { PaginatedCards } from '@/components/paginated-cards';
import { StyledSearchBar } from '@/components/styled-search-bar';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { FSM_UNDIP_LOCATION } from '@/constants/locations';
import { Fonts, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useUserLocation } from '@/hooks/use-user-location';
import {
  DEFAULT_COURSE_MEETING_COUNT,
  MAX_COURSE_MEETING_COUNT,
  MIN_COURSE_MEETING_COUNT,
  deleteCourse,
  saveCourse,
  subscribeCourses,
} from '@/services/courses';
import {
  createWeeklyScheduleSeries,
  replaceLabGroupScheduleSeries,
} from '@/services/practicum-data';
import { formatDate } from '@/utils/format';
import {
  PRACTICUM_TIME_SLOTS,
  hasPracticumTimeConflict,
  type PracticumTimeSlot,
} from '@/utils/practicum-time-slots';
import {
  acceptBulkRow,
  clearBulkImport,
  createBulkImport,
  deleteBulkRow,
  denyBulkRow,
  subscribeBulkImportRows,
  updateBulkRow,
} from '@/services/bulk-imports';
import {
  createLabGroupsBulk,
  DEFAULT_GRACE_PERIOD_MINUTES,
  MAX_GRACE_PERIOD_MINUTES,
  MIN_GRACE_PERIOD_MINUTES,
  deleteLabGroup,
  saveLabGroup,
  subscribeLabGroups,
} from '@/services/lab-groups';
import {
  addLabMembersToLab,
  moveLabMember,
  removeLabMember,
  resolveLabMemberCandidates,
  subscribeLabMemberMoves,
  subscribeLabMembers,
} from '@/services/lab-members';
import {
  deleteLaboratory,
  ensureLaboratorySeed,
  resolveLaboratoryForRoom,
  saveLaboratory,
  subscribeLaboratories,
} from '@/services/laboratories';
import { useApp } from '@/state/app-context';
import type {
  BulkImportRow,
  Course,
  LabGroup,
  LabMember,
  LabMemberMove,
  LabMemberRole,
  Laboratory,
} from '@/types';
import {
  LAB_MEMBER_TEMPLATE,
  buildTemplateCsv,
  parseSpreadsheet,
  templateFileName,
  type TemplateKind,
} from '@/utils/spreadsheet';
import { downloadTemplate } from '@/utils/download-template';

type TabMode = 'labKelas' | 'ruang';

const RADIUS_PRESETS = ['25', '50', '75', '100'];
const MIN_RADIUS_METERS = 5;
const MAX_RADIUS_METERS = 1000;
const CLASS_NAME_PRESETS = ['A', 'B', 'C', 'D'];

type LabRow = {
  key: string;
  name: string;
};

function createLabRow(name = ''): LabRow {
  return {
    key: `row-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name,
  };
}

function normalizeName(value: string) {
  return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

function normalizeLabName(value: string) {
  let core = normalizeName(value);
  const prefix = /^(laboratorium|ruang praktikum|ruang|lab)\s+/;
  while (prefix.test(core)) {
    core = core.replace(prefix, '');
  }
  return core;
}

function formatCoordinate(value: number) {
  return value.toFixed(6);
}

function todayDateKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export default function AslabLaboratoriumScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const { schedules, users, currentUser } = useApp();
  const { userLocation } = useUserLocation();

  const [tabOverride, setTabOverride] = useState<{
    param: string | undefined;
    mode: TabMode;
  } | null>(null);
  const activeTab: TabMode =
    tabOverride && tabOverride.param === tab
      ? tabOverride.mode
      : tab === 'ruang'
        ? 'ruang'
        : 'labKelas';
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [courses, setCourses] = useState<Course[]>([]);
  const [labGroups, setLabGroups] = useState<LabGroup[]>([]);
  const [labMembers, setLabMembers] = useState<LabMember[]>([]);
  const [laboratories, setLaboratories] = useState<Laboratory[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // --- Lab kelas ---
  const [labDetail, setLabDetail] = useState<LabGroup | null>(null);
  const [labDeleteTarget, setLabDeleteTarget] = useState<LabGroup | null>(null);
  const [labFormOpen, setLabFormOpen] = useState(false);
  const [editingLabGroup, setEditingLabGroup] = useState<LabGroup | null>(null);
  const [labFormCourse, setLabFormCourse] = useState('');
  const [labFormClass, setLabFormClass] = useState('');
  const [labFormGrace, setLabFormGrace] = useState(
    String(DEFAULT_GRACE_PERIOD_MINUTES),
  );
  const [labRows, setLabRows] = useState<LabRow[]>(() => [createLabRow()]);
  const [labFormWithSchedule, setLabFormWithSchedule] = useState(false);
  const [schedRoom, setSchedRoom] = useState('');
  const [schedDate, setSchedDate] = useState('');
  const [schedStartTime, setSchedStartTime] = useState('');
  const [schedEndTime, setSchedEndTime] = useState('');
  const [scheduleModalLab, setScheduleModalLab] = useState<LabGroup | null>(null);
  const [scheduleModalEditing, setScheduleModalEditing] = useState(false);
  const [scheduleModalError, setScheduleModalError] = useState<string | null>(null);
  const [scheduleModalSaving, setScheduleModalSaving] = useState(false);
  const [labFormError, setLabFormError] = useState<string | null>(null);
  const [labSaving, setLabSaving] = useState(false);
  const [labDeleting, setLabDeleting] = useState(false);

  // --- Anggota lab kelas (SRS-26) ---
  const [memberFormLab, setMemberFormLab] = useState<LabGroup | null>(null);
  const [memberKind, setMemberKind] = useState<LabMemberRole>('praktikan');
  const [memberMode, setMemberMode] = useState<'single' | 'bulk'>('single');
  const [memberSearch, setMemberSearch] = useState('');
  const [memberManualNim, setMemberManualNim] = useState('');
  const [memberManualName, setMemberManualName] = useState('');
  const [memberPaste, setMemberPaste] = useState('');
  const [memberError, setMemberError] = useState<string | null>(null);
  const [memberNotice, setMemberNotice] = useState<string | null>(null);
  const [memberSaving, setMemberSaving] = useState(false);
  const [memberDeleteTarget, setMemberDeleteTarget] = useState<LabMember | null>(null);
  const [memberMoveTarget, setMemberMoveTarget] = useState<LabMember | null>(null);
  const [memberMoveDestination, setMemberMoveDestination] = useState<LabGroup | null>(
    null,
  );
  const [memberMoveBusy, setMemberMoveBusy] = useState(false);
  const [memberMoves, setMemberMoves] = useState<LabMemberMove[]>([]);

  // --- Hasil bulk insert (SRS-31/32) ---
  const [bulkImportId, setBulkImportId] = useState<string | null>(null);
  const [bulkRows, setBulkRows] = useState<BulkImportRow[]>([]);
  const [bulkBusyRowId, setBulkBusyRowId] = useState<string | null>(null);
  const [bulkEditingRow, setBulkEditingRow] = useState<BulkImportRow | null>(null);
  const [bulkEditNim, setBulkEditNim] = useState('');
  const [bulkEditName, setBulkEditName] = useState('');
  const [bulkEditError, setBulkEditError] = useState<string | null>(null);
  const [bulkNotice, setBulkNotice] = useState<string | null>(null);

  // --- Katalog mata kuliah ---
  const [coursePickerOpen, setCoursePickerOpen] = useState(false);
  const [courseManagerOpen, setCourseManagerOpen] = useState(false);
  const [courseName, setCourseName] = useState('');
  const [courseMeetingCount, setCourseMeetingCount] = useState(
    String(DEFAULT_COURSE_MEETING_COUNT),
  );
  const [editingCourseId, setEditingCourseId] = useState<string | null>(null);
  const [courseError, setCourseError] = useState<string | null>(null);
  const [courseSaving, setCourseSaving] = useState(false);
  const [courseDeleteTarget, setCourseDeleteTarget] = useState<Course | null>(null);

  // --- Ruang laboratorium ---
  const [roomDetail, setRoomDetail] = useState<Laboratory | null>(null);
  const [roomDeleteTarget, setRoomDeleteTarget] = useState<Laboratory | null>(null);
  const [roomFormOpen, setRoomFormOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<Laboratory | null>(null);
  const [roomName, setRoomName] = useState('');
  const [roomDescription, setRoomDescription] = useState('');
  const [roomLatitude, setRoomLatitude] = useState('');
  const [roomLongitude, setRoomLongitude] = useState('');
  const [roomRadius, setRoomRadius] = useState('30');
  const [roomError, setRoomError] = useState<string | null>(null);
  const [roomSaving, setRoomSaving] = useState(false);
  const [roomDeleting, setRoomDeleting] = useState(false);

  useEffect(() => {
    let active = true;

    // Menyebut nama koleksi agar "Missing or insufficient permissions" bisa
    // langsung ditelusuri ke aturan Firestore yang menolak.
    const handleLoadError = (collectionName: string, error: Error) => {
      if (!active) return;
      const code = 'code' in error ? String(error.code) : '';
      setLoadError(
        code === 'permission-denied'
          ? `Akses "${collectionName}" ditolak Firestore. Pastikan firestore.rules versi terbaru sudah dipublikasikan.`
          : `Gagal memuat "${collectionName}": ${error.message}`,
      );
    };

    ensureLaboratorySeed()
      .catch((error: unknown) => {
        console.warn(
          'Gagal menyiapkan data laboratorium awal:',
          error instanceof Error ? error.message : error,
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const unsubscribers = [
      subscribeCourses(
        (value) => {
          if (!active) return;
          setCourses(value);
          setLoadError(null);
        },
        (error) => handleLoadError('courses', error),
      ),
      subscribeLabGroups(
        (value) => {
          if (!active) return;
          setLabGroups(value);
          setLoadError(null);
        },
        (error) => handleLoadError('labGroups', error),
      ),
      subscribeLabMembers(
        (value) => {
          if (!active) return;
          setLabMembers(value);
          setLoadError(null);
        },
        (error) => handleLoadError('labMembers', error),
      ),
      subscribeLabMemberMoves(
        (value) => {
          if (!active) return;
          setMemberMoves(value);
        },
        (error) => handleLoadError('labMemberMoves', error),
      ),
      subscribeLaboratories(
        (value) => {
          if (!active) return;
          setLaboratories(value);
          setLoadError(null);
        },
        (error) => handleLoadError('laboratories', error),
      ),
    ];

    return () => {
      active = false;
      unsubscribers.forEach((unsubscribe) => unsubscribe());
    };
  }, []);

  function showToast(message: string) {
    setToastMessage(message);
    setTimeout(() => setToastMessage(null), 3200);
  }

  const scheduleCountByRoomId = useMemo(() => {
    const counts = new Map<string, number>();
    laboratories.forEach((room) => {
      const total = schedules.filter(
        (schedule) => resolveLaboratoryForRoom([room], schedule.ruang)?.id === room.id,
      ).length;
      counts.set(room.id, total);
    });
    return counts;
  }, [laboratories, schedules]);

  const courseFilter = normalizeName(searchQuery);

  const filteredLabGroups = useMemo(
    () =>
      labGroups.filter(
        (group) =>
          !courseFilter ||
          normalizeName(group.course).includes(courseFilter) ||
          normalizeName(group.className).includes(courseFilter) ||
          normalizeName(group.name).includes(courseFilter),
      ),
    [labGroups, courseFilter],
  );

  /** Dikelompokkan mata kuliah → kelas → daftar lab. */
  const groupedLabGroups = useMemo(() => {
    const byCourse = new Map<
      string,
      { course: string; classes: Map<string, { className: string; labs: LabGroup[] }> }
    >();

    filteredLabGroups.forEach((group) => {
      const courseKey = normalizeName(group.course);
      const classKey = normalizeName(group.className);
      const courseEntry = byCourse.get(courseKey) ?? {
        course: group.course,
        classes: new Map<string, { className: string; labs: LabGroup[] }>(),
      };
      const classEntry = courseEntry.classes.get(classKey) ?? {
        className: group.className,
        labs: [],
      };

      classEntry.labs.push(group);
      courseEntry.classes.set(classKey, classEntry);
      byCourse.set(courseKey, courseEntry);
    });

    return [...byCourse.values()]
      .map((entry) => ({
        course: entry.course,
        classes: [...entry.classes.values()]
          .map((item) => ({
            className: item.className,
            labs: [...item.labs].sort((a, b) => a.name.localeCompare(b.name)),
          }))
          .sort((a, b) => a.className.localeCompare(b.className)),
      }))
      .sort((a, b) => a.course.localeCompare(b.course));
  }, [filteredLabGroups]);

  const filteredRooms = useMemo(
    () =>
      laboratories.filter(
        (room) =>
          !courseFilter ||
          normalizeLabName(room.name).includes(courseFilter) ||
          (room.description ?? '').toLocaleLowerCase().includes(courseFilter),
      ),
    [laboratories, courseFilter],
  );

  const membersByLabGroupId = useMemo(() => {
    const groups = new Map<string, LabMember[]>();

    labMembers.forEach((member) => {
      const list = groups.get(member.labGroupId) ?? [];
      list.push(member);
      groups.set(member.labGroupId, list);
    });

    groups.forEach((list) => list.sort((a, b) => a.name.localeCompare(b.name)));
    return groups;
  }, [labMembers]);

  /** Akun yang belum menjadi anggota lab tujuan ini, sesuai peran yang dipilih. */
  const memberCandidates = useMemo(() => {
    if (!memberFormLab) return [];

    const query = normalizeName(memberSearch);
    const targetRole = memberKind === 'asprak' ? 'asisten' : 'praktikan';
    const existingIds = new Set(
      (membersByLabGroupId.get(memberFormLab.id) ?? [])
        .filter((member) => member.role === memberKind)
        .map((member) => member.userId),
    );

    return users
      .filter((user) => user.role === targetRole)
      .filter((user) => !existingIds.has(user.id))
      .filter(
        (user) =>
          !query ||
          normalizeName(user.name).includes(query) ||
          user.identityNumber.toLocaleLowerCase().includes(query),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [memberFormLab, memberKind, memberSearch, membersByLabGroupId, users]);

  /** Lab lain pada mata kuliah yang sama — tujuan pemindahan */
  const moveTargets = useMemo(() => {
    if (!memberMoveTarget) return [];

    return labGroups
      .filter(
        (group) =>
          group.id !== memberMoveTarget.labGroupId &&
          normalizeName(group.course) === normalizeName(memberMoveTarget.course),
      )
      .sort((a, b) =>
        `${a.className} ${a.name}`.localeCompare(`${b.className} ${b.name}`),
      );
  }, [labGroups, memberMoveTarget]);

  /** Lab asal anggota yang sedang dipindahkan */
  const memberMoveOrigin = useMemo(
    () =>
      memberMoveTarget
        ? labGroups.find((group) => group.id === memberMoveTarget.labGroupId) ?? null
        : null,
    [labGroups, memberMoveTarget],
  );

  /** Riwayat pemindahan */
  const movesForLab = useMemo(() => {
    if (!labDetail) return [];

    return memberMoves.filter(
      (move) =>
        move.fromLabGroupId === labDetail.id || move.toLabGroupId === labDetail.id,
    );
  }, [labDetail, memberMoves]);

  // Baris hasil bulk insert
  useEffect(() => {
    if (!bulkImportId) return;

    return subscribeBulkImportRows(
      bulkImportId,
      (rows) => setBulkRows(rows),
      (error) => showToast(error.message),
    );
  }, [bulkImportId]);

  // ============================ Lab kelas ============================

  function resetScheduleFields() {
    setSchedRoom(laboratories[0]?.name ?? '');
    setSchedDate(todayDateKey());
    setSchedStartTime('');
    setSchedEndTime('');
  }

  function isSchedSlotDisabled(
    slot: PracticumTimeSlot,
    excludeLabGroupId?: string,
  ) {
    if (!schedRoom.trim() || !schedDate.trim()) return true;
    const comparisonSchedules = excludeLabGroupId
      ? schedules.filter((item) => item.labGroupId !== excludeLabGroupId)
      : schedules;
    return hasPracticumTimeConflict(schedRoom, schedDate, slot, comparisonSchedules);
  }

  function validateFirstMeetingSchedule(
    courseNameInput: string,
    excludeLabGroupId?: string,
  ): {
    slot: PracticumTimeSlot;
    room: string;
    date: string;
    meetingCount: number;
  } {
    const room = schedRoom.trim();
    const date = schedDate.trim();
    if (!room) {
      throw new Error('Pilih ruang laboratorium untuk pertemuan pertama.');
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new Error('Format tanggal pertemuan pertama harus YYYY-MM-DD.');
    }
    if (date < todayDateKey()) {
      throw new Error('Tanggal pertemuan pertama tidak boleh di masa lalu.');
    }
    const selectedSlot = PRACTICUM_TIME_SLOTS.find(
      (slot) => slot.startTime === schedStartTime && slot.endTime === schedEndTime,
    );
    if (!selectedSlot) {
      throw new Error('Pilih salah satu slot waktu praktikum.');
    }
    const comparisonSchedules = excludeLabGroupId
      ? schedules.filter((item) => item.labGroupId !== excludeLabGroupId)
      : schedules;
    if (hasPracticumTimeConflict(room, date, selectedSlot, comparisonSchedules)) {
      throw new Error('Slot ini bentrok dengan jadwal lain di ruang tersebut.');
    }

    const matchedCourse = courses.find((item) => item.name === courseNameInput);
    const count = matchedCourse?.meetingCount ?? DEFAULT_COURSE_MEETING_COUNT;

    for (let index = 1; index < count; index += 1) {
      const occurrence = new Date(`${date}T12:00:00Z`);
      occurrence.setUTCDate(occurrence.getUTCDate() + index * 7);
      const occurrenceDate = occurrence.toISOString().slice(0, 10);
      if (hasPracticumTimeConflict(room, occurrenceDate, selectedSlot, comparisonSchedules)) {
        throw new Error(
          `Ada bentrok ruang atau waktu pada ${formatDate(occurrenceDate)}.`,
        );
      }
    }

    return { slot: selectedSlot, room, date, meetingCount: count };
  }

  function openLabForm(group?: LabGroup) {
    setLabDetail(null);
    setEditingLabGroup(group ?? null);
    setLabFormCourse(group?.course ?? courses[0]?.name ?? '');
    setLabFormClass(group?.className ?? '');
    setLabFormGrace(
      String(group?.gracePeriodMinutes ?? DEFAULT_GRACE_PERIOD_MINUTES),
    );
    setLabRows([createLabRow(group?.name ?? '')]);
    setLabFormWithSchedule(false);
    resetScheduleFields();
    setLabFormError(null);
    setLabFormOpen(true);
  }

  function addLabRow() {
    setLabRows((rows) => [...rows, createLabRow()]);
  }

  function removeLabRow(key: string) {
    setLabRows((rows) => (rows.length === 1 ? rows : rows.filter((row) => row.key !== key)));
  }

  function updateLabRow(key: string, name: string) {
    setLabRows((rows) => rows.map((row) => (row.key === key ? { ...row, name } : row)));
  }

  async function handleLabSave() {
    const course = labFormCourse.trim();
    const className = labFormClass.trim();
    const gracePeriodMinutes = Number(labFormGrace);
    const filledRows = labRows.filter((row) => row.name.trim());

    if (!course) {
      setLabFormError('Pilih mata kuliah terlebih dahulu.');
      return;
    }

    if (!className) {
      setLabFormError('Kelas harus diisi (misal A).');
      return;
    }

    if (
      !Number.isFinite(gracePeriodMinutes) ||
      !Number.isInteger(gracePeriodMinutes) ||
      gracePeriodMinutes < MIN_GRACE_PERIOD_MINUTES ||
      gracePeriodMinutes > MAX_GRACE_PERIOD_MINUTES
    ) {
      setLabFormError(
        `Toleransi keterlambatan harus bilangan bulat ${MIN_GRACE_PERIOD_MINUTES}–${MAX_GRACE_PERIOD_MINUTES} menit.`,
      );
      return;
    }

    if (filledRows.length === 0) {
      setLabFormError('Isi minimal satu nama laboratorium.');
      return;
    }

    if (!editingLabGroup && labFormWithSchedule && filledRows.length > 1) {
      setLabFormError(
        'Jadwal pertemuan pertama hanya bisa diisi saat menambah 1 lab sekaligus (atau atur satu per satu lewat detail lab).',
      );
      return;
    }

    let firstMeeting: ReturnType<typeof validateFirstMeetingSchedule> | null = null;
    if (!editingLabGroup && labFormWithSchedule) {
      try {
        firstMeeting = validateFirstMeetingSchedule(course);
      } catch (validationError) {
        setLabFormError(
          validationError instanceof Error
            ? validationError.message
            : 'Jadwal pertemuan pertama belum valid.',
        );
        return;
      }
    }

    setLabSaving(true);
    try {
      if (editingLabGroup) {
        await saveLabGroup(
          {
            course,
            className,
            name: filledRows[0].name.trim(),
            description: editingLabGroup.description,
            gracePeriodMinutes,
          },
          editingLabGroup.id,
        );
        showToast(`Lab ${filledRows[0].name.trim()} berhasil diperbarui.`);
      } else {
        const createdIds = await createLabGroupsBulk(
          filledRows.map((row) => ({
            course,
            className,
            name: row.name.trim(),
            gracePeriodMinutes,
          })),
        );
        if (firstMeeting && createdIds[0]) {
          await createWeeklyScheduleSeries(
            {
              classId: '',
              labGroupId: createdIds[0],
              praktikum: course,
              kelas: `${className} · ${filledRows[0].name.trim()}`,
              ruang: firstMeeting.room,
              date: firstMeeting.date,
              startTime: firstMeeting.slot.startTime,
              endTime: firstMeeting.slot.endTime,
              assistantId: currentUser?.id ?? '',
            },
            firstMeeting.meetingCount,
          );
          showToast(
            `Lab ${filledRows[0].name.trim()} ditambahkan dengan ${firstMeeting.meetingCount} pertemuan mingguan.`,
          );
        } else {
          showToast(
            `${filledRows.length} lab ditambahkan untuk ${course} kelas ${className}.`,
          );
        }
      }
      setLabFormOpen(false);
    } catch (error) {
      setLabFormError(
        error instanceof Error ? error.message : 'Gagal menyimpan lab kelas.',
      );
    } finally {
      setLabSaving(false);
    }
  }

  function openScheduleModalForLab(group: LabGroup) {
    setLabDetail(null);
    const existing = schedules
      .filter(
        (item) =>
          item.labGroupId === group.id &&
          item.status !== 'rescheduled' &&
          item.status !== 'cancelled',
      )
      .sort((a, b) => a.date.localeCompare(b.date));
    if (existing.length > 0) {
      const first = existing[0];
      setSchedRoom(first.ruang);
      setSchedDate(first.date.slice(0, 10));
      setSchedStartTime(first.startTime);
      setSchedEndTime(first.endTime);
      setScheduleModalEditing(true);
    } else {
      resetScheduleFields();
      setScheduleModalEditing(false);
    }
    setScheduleModalError(null);
    setScheduleModalLab(group);
  }

  async function handleSaveLabSchedule() {
    if (!scheduleModalLab) return;

    let firstMeeting: ReturnType<typeof validateFirstMeetingSchedule>;
    try {
      firstMeeting = validateFirstMeetingSchedule(
        scheduleModalLab.course,
        scheduleModalEditing ? scheduleModalLab.id : undefined,
      );
    } catch (validationError) {
      setScheduleModalError(
        validationError instanceof Error
          ? validationError.message
          : 'Jadwal pertemuan pertama belum valid.',
      );
      return;
    }

    setScheduleModalSaving(true);
    setScheduleModalError(null);
    try {
      const payload = {
        classId: '',
        labGroupId: scheduleModalLab.id,
        praktikum: scheduleModalLab.course,
        kelas: `${scheduleModalLab.className} · ${scheduleModalLab.name}`,
        ruang: firstMeeting.room,
        date: firstMeeting.date,
        startTime: firstMeeting.slot.startTime,
        endTime: firstMeeting.slot.endTime,
        assistantId: currentUser?.id ?? '',
      };

      if (scheduleModalEditing) {
        await replaceLabGroupScheduleSeries(
          scheduleModalLab.id,
          payload,
          firstMeeting.meetingCount,
        );
        showToast(
          `Jadwal ${scheduleModalLab.name} diperbarui (${firstMeeting.meetingCount} pertemuan).`,
        );
      } else {
        await createWeeklyScheduleSeries(payload, firstMeeting.meetingCount);
        showToast(
          `${firstMeeting.meetingCount} pertemuan berhasil dibuat untuk ${scheduleModalLab.name}.`,
        );
      }
      setScheduleModalLab(null);
    } catch (error) {
      setScheduleModalError(
        error instanceof Error ? error.message : 'Gagal menyimpan jadwal pertemuan.',
      );
    } finally {
      setScheduleModalSaving(false);
    }
  }

  function renderFirstMeetingFields(
    courseNameInput: string,
    excludeLabGroupId?: string,
  ) {
    const matchedCourse = courses.find((item) => item.name === courseNameInput);
    const meetingTotal = matchedCourse?.meetingCount ?? DEFAULT_COURSE_MEETING_COUNT;

    return (
      <View style={styles.formGroup}>
        <ThemedText type="small" themeColor="textSecondary" style={styles.fieldNote}>
          Otomatis membuat {meetingTotal} pertemuan mingguan sesuai jumlah pertemuan mata kuliah{' '}
          {courseNameInput || 'terpilih'}.
        </ThemedText>

        <ThemedText type="smallBold">Ruang Laboratorium</ThemedText>
        {laboratories.length === 0 ? (
          <ThemedText type="small" themeColor="textSecondary">
            Belum ada ruang laboratorium. Tambahkan di tab Ruang Lab terlebih dahulu.
          </ThemedText>
        ) : (
          <View style={styles.presetRow}>
            {laboratories.map((lab) => {
              const active = schedRoom === lab.name;
              return (
                <Pressable
                  key={lab.id}
                  accessibilityRole="button"
                  onPress={() => {
                    setSchedRoom(lab.name);
                    setSchedStartTime('');
                    setSchedEndTime('');
                  }}
                  style={[
                    styles.presetChip,
                    {
                      backgroundColor: active ? theme.primary : theme.glassInput,
                      borderColor: active ? theme.primary : theme.glassBorder,
                    },
                  ]}>
                  <ThemedText
                    type="smallBold"
                    style={{
                      fontSize: 11,
                      color: active ? theme.primaryText : theme.text,
                    }}>
                    {lab.name}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>
        )}

        <ThemedText type="smallBold">Tanggal Pertemuan Pertama (YYYY-MM-DD)</ThemedText>
        <TextInput
          value={schedDate}
          onChangeText={(value) => {
            setSchedDate(value);
            setSchedStartTime('');
            setSchedEndTime('');
          }}
          placeholder="Contoh: 2026-12-10"
          placeholderTextColor="#7F735B"
          style={[
            styles.formInput,
            { backgroundColor: theme.glassInput, color: theme.text },
          ]}
        />

        <ThemedText type="smallBold">Slot Waktu Praktikum</ThemedText>
        <View style={styles.presetRow}>
          {PRACTICUM_TIME_SLOTS.map((slot) => {
            const active =
              schedStartTime === slot.startTime && schedEndTime === slot.endTime;
            const disabled = isSchedSlotDisabled(slot, excludeLabGroupId);
            const slotKey = `${slot.startTime}-${slot.endTime}`;
            return (
              <Pressable
                key={slotKey}
                accessibilityRole="button"
                disabled={disabled}
                onPress={() => {
                  setSchedStartTime(slot.startTime);
                  setSchedEndTime(slot.endTime);
                }}
                style={[
                  styles.presetChip,
                  {
                    backgroundColor: active ? theme.primary : theme.glassInput,
                    borderColor: active ? theme.primary : theme.glassBorder,
                    opacity: disabled ? 0.45 : 1,
                  },
                ]}>
                <ThemedText
                  type="smallBold"
                  style={{
                    fontSize: 11,
                    color: active ? theme.primaryText : theme.text,
                  }}>
                  {slot.startTime}–{slot.endTime}
                  {disabled && schedRoom.trim() && schedDate.trim() ? ' (Bentrok)' : ''}
                </ThemedText>
              </Pressable>
            );
          })}
        </View>
      </View>
    );
  }

  async function handleLabDelete() {
    if (!labDeleteTarget) return;

    setLabDeleting(true);
    try {
      await deleteLabGroup(labDeleteTarget.id);
      showToast(`Lab ${labDeleteTarget.name} dihapus.`);
      setLabDeleteTarget(null);
    } catch (error) {
      setLabDeleteTarget(null);
      showToast(
        error instanceof Error ? error.message : 'Gagal menghapus lab kelas.',
      );
    } finally {
      setLabDeleting(false);
    }
  }

  // ============================ Anggota lab kelas ============================

  function openMemberForm(lab: LabGroup, kind: LabMemberRole = 'praktikan') {
    setMemberFormLab(lab);
    setMemberKind(kind);
    setMemberMode('single');
    setMemberSearch('');
    setMemberManualNim('');
    setMemberManualName('');
    setMemberPaste('');
    setMemberError(null);
    setMemberNotice(null);
    setBulkImportId(null);
    setBulkRows([]);
    setBulkNotice(null);
  }

  function closeMemberForm() {
    setMemberFormLab(null);
    setBulkNotice(null);
    setMemberPaste('');
    setMemberSearch('');
    setMemberManualNim('');
    setMemberManualName('');
    setMemberError(null);
    setMemberNotice(null);
  }

  function describeMemberResult(result: {
    added: number;
    skipped: number;
    errors: string[];
  }) {
    const label = memberKind === 'asprak' ? 'asprak' : 'praktikan';
    const parts = [`${result.added} ${label} ditambahkan`];
    if (result.skipped > 0) parts.push(`${result.skipped} dilewati`);
    if (result.errors.length > 0) parts.push(`${result.errors.length} gagal`);

    setMemberNotice(parts.join(', ') + '.');
    if (result.errors.length > 0) {
      setMemberError(result.errors.slice(0, 5).join('\n'));
    }

    if (result.added > 0) {
      showToast(
        `${result.added} ${label} masuk ke lab ${memberFormLab?.name ?? ''}.`,
      );
    }
  }

  async function handleAddSingleMember(userId: string) {
    if (!memberFormLab) return;

    const user = users.find((item) => item.id === userId);
    if (!user) return;

    setMemberSaving(true);
    setMemberError(null);
    setMemberNotice(null);
    try {
      const result = await addLabMembersToLab(
        memberFormLab.id,
        memberFormLab.course,
        [
          {
            userId: user.id,
            name: user.name,
            identityNumber: user.identityNumber,
          },
        ],
        memberKind,
        currentUser?.id,
      );
      describeMemberResult(result);
    } catch (error) {
      setMemberError(
        error instanceof Error ? error.message : 'Gagal menambahkan praktikan.',
      );
    } finally {
      setMemberSaving(false);
    }
  }

  async function handleDownloadTemplate(kind: TemplateKind) {
    try {
      const result = await downloadTemplate(
        templateFileName(kind),
        buildTemplateCsv(kind),
      );

      if (result === 'unavailable') {
        showToast(
          'Fitur berbagi file tidak tersedia di perangkat ini. Gunakan tombol Isi Contoh Format lalu salin manual.',
        );
        return;
      }

      showToast(
        result === 'downloaded'
          ? 'Template berhasil diunduh.'
          : 'Pilih aplikasi untuk menyimpan template.',
      );
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : 'Gagal menyiapkan template.',
      );
    }
  }

  async function handleAddManualMember() {
    if (!memberFormLab) return;

    const nim = memberManualNim.trim();
    const name = memberManualName.trim();

    if (!nim) {
      setMemberError('NIM praktikan wajib diisi.');
      setMemberNotice(null);
      return;
    }

    setMemberSaving(true);
    setMemberError(null);
    setMemberNotice(null);
    try {
      const { resolved, errors } = await resolveLabMemberCandidates(
        [{ name, identityNumber: nim }],
        memberKind,
      );

      if (resolved.length === 0) {
        setMemberError(errors.join('\n'));
        return;
      }

      const result = await addLabMembersToLab(
        memberFormLab.id,
        memberFormLab.course,
        resolved,
        memberKind,
        currentUser?.id,
      );

      describeMemberResult({
        added: result.added,
        skipped: result.skipped,
        errors: [...errors, ...result.errors],
      });

      if (result.added > 0) {
        setMemberManualNim('');
        setMemberManualName('');
      }
    } catch (error) {
      setMemberError(
        error instanceof Error ? error.message : 'Gagal menambahkan praktikan.',
      );
    } finally {
      setMemberSaving(false);
    }
  }

  async function handleAddBulkMembers() {
    if (!memberFormLab) return;

    const parsed = parseSpreadsheet(memberPaste);
    if (parsed.error) {
      setMemberError(parsed.error);
      setMemberNotice(null);
      return;
    }

    setMemberSaving(true);
    setMemberError(null);
    setMemberNotice(null);
    try {
      const { importId } = await createBulkImport(
        memberFormLab,
        memberKind,
        parsed.rows,
        currentUser?.id,
      );

      setBulkImportId(importId);
      setMemberPaste('');
      setMemberNotice(
        `${parsed.rows.length} baris masuk daftar. Tinjau tiap baris lalu terima atau tolak.`,
      );
    } catch (error) {
      setMemberError(
        error instanceof Error ? error.message : 'Gagal menyiapkan daftar baris.',
      );
    } finally {
      setMemberSaving(false);
    }
  }

  function showBulkNotice(message: string) {
    setBulkNotice(message);
    setTimeout(() => setBulkNotice(null), 3200);
  }

  async function handleAcceptRow(row: BulkImportRow) {
    if (!memberFormLab) return;

    setBulkBusyRowId(row.id);
    try {
      const result = await acceptBulkRow(row, memberFormLab, memberKind, currentUser?.id);
      if (!result.ok) {
        showBulkNotice(result.message);
        return;
      }
      showBulkNotice(`${row.name || row.identityNumber} masuk ke lab.`);
    } catch (error) {
      showBulkNotice(
        error instanceof Error ? error.message : 'Gagal menerima baris.',
      );
    } finally {
      setBulkBusyRowId(null);
    }
  }

  async function handleDenyRow(row: BulkImportRow) {
    setBulkBusyRowId(row.id);
    try {
      await denyBulkRow(row, currentUser?.id);
      showBulkNotice(`${row.name || row.identityNumber} ditolak.`);
    } catch (error) {
      showBulkNotice(error instanceof Error ? error.message : 'Gagal menolak baris.');
    } finally {
      setBulkBusyRowId(null);
    }
  }

  async function handleDeleteRow(row: BulkImportRow) {
    setBulkBusyRowId(row.id);
    try {
      await deleteBulkRow(row);
    } catch (error) {
      showBulkNotice(error instanceof Error ? error.message : 'Gagal menghapus baris.');
    } finally {
      setBulkBusyRowId(null);
    }
  }

  async function handleAcceptAllValid() {
    if (!memberFormLab) return;

    // Baris "Belum Lengkap" tetap boleh diterima selama NIM terisi; NIM dipakai
    // sebagai identitas anggota saat akun praktikan belum ada.
    const valid = bulkRows.filter(
      (row) =>
        row.status !== 'accepted' &&
        row.status !== 'denied' &&
        row.identityNumber.trim().length > 0,
    );

    if (valid.length === 0) {
      showToast('Tidak ada baris valid yang bisa diterima.');
      return;
    }

    for (const row of valid) {
      // Berurutan agar pesan konflik (satu lab per mata kuliah) tetap terbaca.
      await handleAcceptRow(row);
    }
  }

  function openBulkEdit(row: BulkImportRow) {
    setBulkEditingRow(row);
    setBulkEditNim(row.identityNumber);
    setBulkEditName(row.name);
    setBulkEditError(null);
  }

  async function handleBulkEditSave() {
    if (!bulkEditingRow) return;

    const nim = bulkEditNim.trim();
    if (!nim) {
      setBulkEditError('NIM wajib diisi.');
      return;
    }

    try {
      const result = await updateBulkRow(
        bulkEditingRow,
        { name: bulkEditName.trim(), identityNumber: nim },
        memberKind,
      );

      if (!result.ok) {
        setBulkEditError(result.message);
        return;
      }

      setBulkEditingRow(null);
      showToast('Baris diperbarui.');
    } catch (error) {
      setBulkEditError(
        error instanceof Error ? error.message : 'Gagal memperbarui baris.',
      );
    }
  }

  async function handleClearBulk() {
    if (!bulkImportId) return;

    try {
      await clearBulkImport(bulkImportId);
      setBulkImportId(null);
      setBulkRows([]);
      showToast('Daftar hasil dibersihkan.');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Gagal membersihkan daftar.');
    }
  }

  async function handleConfirmMove() {
    if (!memberMoveTarget || !memberMoveDestination || !memberMoveOrigin) return;

    setMemberMoveBusy(true);
    try {
      await moveLabMember(
        memberMoveTarget,
        memberMoveOrigin,
        memberMoveDestination,
        currentUser?.id,
      );
      showToast(
        `${memberMoveTarget.name} dipindahkan dari ${memberMoveOrigin.name} ke ${memberMoveDestination.name}. Jadwal praktikum tidak berubah.`,
      );
      setMemberMoveTarget(null);
      setMemberMoveDestination(null);
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : 'Gagal memindahkan anggota.',
      );
      setMemberMoveDestination(null);
    } finally {
      setMemberMoveBusy(false);
    }
  }

  function openMoveForm(member: LabMember) {
    setMemberMoveDestination(null);
    setMemberMoveTarget(member);
  }

  function closeMoveForm() {
    if (memberMoveBusy) return;
    setMemberMoveTarget(null);
    setMemberMoveDestination(null);
  }

  async function handleRemoveMember() {
    if (!memberDeleteTarget) return;

    try {
      await removeLabMember(memberDeleteTarget.labGroupId, memberDeleteTarget.userId);
      showToast(`${memberDeleteTarget.name} dikeluarkan dari lab.`);
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : 'Gagal mengeluarkan praktikan.',
      );
    } finally {
      setMemberDeleteTarget(null);
    }
  }

  // ============================ Katalog mata kuliah ============================

  function openCourseManager() {
    setCoursePickerOpen(false);
    setCourseName('');
    setCourseMeetingCount(String(DEFAULT_COURSE_MEETING_COUNT));
    setEditingCourseId(null);
    setCourseError(null);
    setCourseManagerOpen(true);
  }

  function startEditCourse(course: Course) {
    setEditingCourseId(course.id);
    setCourseName(course.name);
    setCourseMeetingCount(
      String(course.meetingCount ?? DEFAULT_COURSE_MEETING_COUNT),
    );
    setCourseError(null);
  }

  async function handleCourseSave() {
    const parsedMeetingCount = Number(courseMeetingCount);
    if (
      !Number.isFinite(parsedMeetingCount) ||
      !Number.isInteger(parsedMeetingCount) ||
      parsedMeetingCount < MIN_COURSE_MEETING_COUNT ||
      parsedMeetingCount > MAX_COURSE_MEETING_COUNT
    ) {
      setCourseError(
        `Jumlah pertemuan harus bilangan bulat antara ${MIN_COURSE_MEETING_COUNT} dan ${MAX_COURSE_MEETING_COUNT}.`,
      );
      return;
    }

    setCourseSaving(true);
    try {
      const savedId = await saveCourse(
        courseName,
        editingCourseId ?? undefined,
        parsedMeetingCount,
      );
      setCourseName('');
      setCourseMeetingCount(String(DEFAULT_COURSE_MEETING_COUNT));
      setEditingCourseId(null);
      setCourseError(null);
      showToast('Mata kuliah berhasil disimpan.');
      if (!labFormCourse) {
        const created = courses.find((item) => item.id === savedId);
        if (created) setLabFormCourse(created.name);
      }
    } catch (error) {
      setCourseError(
        error instanceof Error ? error.message : 'Gagal menyimpan mata kuliah.',
      );
    } finally {
      setCourseSaving(false);
    }
  }

  async function handleCourseDelete() {
    if (!courseDeleteTarget) return;

    try {
      await deleteCourse(courseDeleteTarget.id);
      if (labFormCourse === courseDeleteTarget.name) {
        setLabFormCourse('');
      }
      showToast(`Mata kuliah ${courseDeleteTarget.name} dihapus.`);
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : 'Gagal menghapus mata kuliah.',
      );
    } finally {
      setCourseDeleteTarget(null);
    }
  }

  // ============================ Ruang laboratorium ============================

  function openRoomForm(room?: Laboratory) {
    setRoomDetail(null);
    setEditingRoom(room ?? null);
    setRoomName(room?.name ?? '');
    setRoomDescription(room?.description ?? '');
    setRoomLatitude(
      String(room?.latitude ?? userLocation?.latitude ?? FSM_UNDIP_LOCATION.latitude),
    );
    setRoomLongitude(
      String(room?.longitude ?? userLocation?.longitude ?? FSM_UNDIP_LOCATION.longitude),
    );
    setRoomRadius(String(room?.radius ?? 30));
    setRoomError(null);
    setRoomFormOpen(true);
  }

  function handleUseCurrentLocation() {
    if (!userLocation) {
      setRoomError('Lokasi GPS perangkat belum tersedia. Aktifkan izin lokasi.');
      return;
    }

    setRoomLatitude(String(userLocation.latitude));
    setRoomLongitude(String(userLocation.longitude));
    setRoomError(null);
  }

  async function handleRoomSave() {
    const name = roomName.trim();
    const latitude = Number(roomLatitude);
    const longitude = Number(roomLongitude);
    const radius = Number(roomRadius);

    if (!name) {
      setRoomError('Nama ruang laboratorium tidak boleh kosong.');
      return;
    }

    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
      setRoomError('Latitude harus berupa angka antara -90 dan 90.');
      return;
    }

    if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      setRoomError('Longitude harus berupa angka antara -180 dan 180.');
      return;
    }

    if (!Number.isFinite(radius) || radius <= 0) {
      setRoomError('Radius presensi harus lebih besar dari 0 meter.');
      return;
    }

    if (radius < MIN_RADIUS_METERS || radius > MAX_RADIUS_METERS) {
      setRoomError(
        `Radius presensi harus antara ${MIN_RADIUS_METERS} dan ${MAX_RADIUS_METERS} meter.`,
      );
      return;
    }

    setRoomSaving(true);
    try {
      await saveLaboratory(
        {
          name,
          latitude,
          longitude,
          radius,
          description: roomDescription.trim(),
        },
        editingRoom?.id,
      );
      setRoomFormOpen(false);
      showToast(
        editingRoom
          ? `Perubahan ${name} berhasil disimpan.`
          : `Ruang laboratorium ${name} berhasil ditambahkan.`,
      );
    } catch (error) {
      setRoomError(
        error instanceof Error ? error.message : 'Gagal menyimpan ruang laboratorium.',
      );
    } finally {
      setRoomSaving(false);
    }
  }

  async function handleRoomDelete() {
    if (!roomDeleteTarget) return;

    setRoomDeleting(true);
    try {
      await deleteLaboratory(roomDeleteTarget.id);
      showToast(`Ruang laboratorium ${roomDeleteTarget.name} dihapus.`);
      setRoomDeleteTarget(null);
    } catch (error) {
      setRoomDeleteTarget(null);
      showToast(
        error instanceof Error ? error.message : 'Gagal menghapus ruang laboratorium.',
      );
    } finally {
      setRoomDeleting(false);
    }
  }

  const roomDeleteUsage = roomDeleteTarget
    ? scheduleCountByRoomId.get(roomDeleteTarget.id) ?? 0
    : 0;
  const roomDeleteBlocked = roomDeleteUsage > 0;

  return (
    <View style={styles.screen}>
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingBottom: insets.bottom + 116 },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <DashboardCapsule
            variant="page"
            title="Manajemen Laboratorium"
            subtitle="Kelola lab kelas, anggota & ruang presensi"
            showGreeting={false}
            stats={[]}
            backAction={{
              label: 'Kembali ke Dashboard',
              onPress: () =>
                router.canGoBack() ? router.back() : router.replace('/aslab/dashboard'),
            }}
          />

          {toastMessage ? (
            <View style={styles.toast}>
              <Ionicons name="checkmark-circle" size={16} color="#1F3D18" />
              <ThemedText
                type="smallBold"
                style={{ color: '#1F3D18', flex: 1 }}>
                {toastMessage}
              </ThemedText>
            </View>
          ) : null}

          <View style={styles.tabBar}>
            {(
              [
                { key: 'labKelas', label: 'Lab Kelas', icon: 'business-outline' },
                { key: 'ruang', label: 'Ruang Lab', icon: 'location-outline' },
              ] as {
                key: TabMode;
                label: string;
                icon: keyof typeof Ionicons.glyphMap;
              }[]
            ).map((item) => {
              const active = activeTab === item.key;
              return (
                <Pressable
                  key={item.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => setTabOverride({ param: tab, mode: item.key })}
                  style={[
                    styles.tabButton,
                    active && styles.tabButtonActive,
                  ]}>
                  <Ionicons
                    name={item.icon}
                    size={15}
                    color={active ? '#FFFFFF' : AslabTokens.inkMuted}
                  />
                  <ThemedText
                    style={[
                      styles.tabButtonText,
                      active && styles.tabButtonTextActive,
                    ]}>
                    {item.label}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>

          <StyledSearchBar
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder={
              activeTab === 'labKelas'
                ? 'Cari mata kuliah, kelas, atau lab'
                : 'Cari ruang laboratorium'
            }
          />

          {activeTab === 'labKelas' ? (
            <>
              <View style={styles.headingBlock}>
                <ThemedText style={styles.heading}>Laboratorium per Kelas</ThemedText>
              </View>

              <View style={styles.toolbarRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={openCourseManager}
                  style={({ pressed }) => [
                    styles.secondaryButton,
                    pressed && styles.pressed,
                  ]}>
                  <Ionicons name="book-outline" size={15} color={AslabTokens.primary} />
                  <ThemedText style={styles.secondaryButtonText}>
                    Mata Kuliah
                  </ThemedText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => openLabForm()}
                  style={({ pressed }) => [
                    styles.addButton,
                    pressed && styles.pressed,
                  ]}>
                  <Ionicons name="add" size={16} color="#FFFFFF" />
                  <ThemedText style={styles.addButtonText}>
                    Tambah Lab Kelas
                  </ThemedText>
                </Pressable>
              </View>

              {loading ? (
                <View style={styles.emptyBox}>
                  <ThemedText type="small" style={{ color: AslabTokens.inkMuted }}>
                    Memuat data laboratorium...
                  </ThemedText>
                </View>
              ) : loadError ? (
                <View
                  style={[
                    styles.emptyBox,
                    { borderWidth: 1, borderColor: theme.danger, backgroundColor: theme.dangerSoft },
                  ]}>
                  <ThemedText type="small" style={{ color: theme.danger }}>
                    {loadError}
                  </ThemedText>
                </View>
              ) : groupedLabGroups.length === 0 ? (
                <View style={styles.emptyBox}>
                  <ThemedText style={styles.emptyTitle}>Belum ada lab kelas</ThemedText>
                  <ThemedText style={styles.emptyText}>
                    {searchQuery
                      ? 'Tidak ada lab yang cocok dengan pencarian.'
                      : 'Tambahkan mata kuliah lalu buat lab kelas seperti A1, A2, B1.'}
                  </ThemedText>
                </View>
              ) : (
                <PaginatedCards
                  key={courseFilter}
                  items={groupedLabGroups}
                  keyExtractor={(courseEntry) => courseEntry.course}
                  pageSize={10}
                  style={styles.list}
                  renderItem={(courseEntry) => (
                    <View style={styles.courseBlock}>
                      <View style={styles.courseHeaderBar}>
                        <ThemedText style={styles.courseTitle}>
                          {courseEntry.course}
                        </ThemedText>
                        <View style={styles.courseClassCountPill}>
                          <ThemedText style={styles.courseClassCountText}>
                            {courseEntry.classes.length} kelas
                          </ThemedText>
                        </View>
                      </View>

                      {courseEntry.classes.map((classEntry) => (
                        <View
                          key={`${courseEntry.course}-${classEntry.className}`}
                          style={styles.classCard}>
                          <View style={styles.classHeader}>
                            <View style={styles.classTitleRow}>
                              <View style={styles.classBadgeIcon}>
                                <Ionicons
                                  name="albums-outline"
                                  size={14}
                                  color={AslabTokens.primary}
                                />
                              </View>
                              <ThemedText style={styles.classTitle}>
                                Kelas {classEntry.className}
                              </ThemedText>
                            </View>
                            <ThemedText style={styles.classCountText}>
                              {classEntry.labs.length} lab
                            </ThemedText>
                          </View>

                          <View style={styles.labPillRow}>
                            {classEntry.labs.map((group) => {
                              const memberTotal = (
                                membersByLabGroupId.get(group.id) ?? []
                              ).length;
                              return (
                                <Pressable
                                  key={group.id}
                                  accessibilityRole="button"
                                  accessibilityLabel={`Detail lab ${group.name}`}
                                  onPress={() => setLabDetail(group)}
                                  style={({ pressed }) => [
                                    styles.labPill,
                                    pressed && styles.pressed,
                                  ]}>
                                  <ThemedText style={styles.labPillText}>
                                    {group.name}
                                  </ThemedText>
                                  <ThemedText style={styles.labPillMeta}>
                                    {memberTotal} org ·{' '}
                                    {group.gracePeriodMinutes ??
                                      DEFAULT_GRACE_PERIOD_MINUTES}{' '}
                                    mnt
                                  </ThemedText>
                                </Pressable>
                              );
                            })}
                          </View>
                        </View>
                      ))}
                    </View>
                  )}
                />
              )}
            </>
          ) : (
            <>
              <View style={styles.headingBlock}>
                <ThemedText style={styles.heading}>Lokasi & Radius Presensi</ThemedText>
              </View>

              <View style={styles.toolbarRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push('/aslab/peta')}
                  style={({ pressed }) => [
                    styles.secondaryButton,
                    pressed && styles.pressed,
                  ]}>
                  <Ionicons name="map-outline" size={15} color={AslabTokens.primary} />
                  <ThemedText style={styles.secondaryButtonText}>
                    Buka Peta
                  </ThemedText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => openRoomForm()}
                  style={({ pressed }) => [
                    styles.addButton,
                    pressed && styles.pressed,
                  ]}>
                  <Ionicons name="add" size={16} color="#FFFFFF" />
                  <ThemedText style={styles.addButtonText}>
                    Tambah Ruang
                  </ThemedText>
                </Pressable>
              </View>

              {filteredRooms.length === 0 ? (
                <View style={styles.emptyBox}>
                  <ThemedText style={styles.emptyText}>
                    {searchQuery
                      ? 'Tidak ada ruang yang cocok dengan pencarian.'
                      : 'Belum ada ruang laboratorium.'}
                  </ThemedText>
                </View>
              ) : (
                <PaginatedCards
                  key={courseFilter}
                  items={filteredRooms}
                  keyExtractor={(room) => room.id}
                  pageSize={10}
                  style={styles.list}
                  renderItem={(room) => (
                    <View style={styles.roomCard}>
                      <View style={styles.roomTopRow}>
                        <View style={styles.roomIconBox}>
                          <Ionicons
                            name="location"
                            size={19}
                            color={AslabTokens.primary}
                          />
                        </View>
                        <View style={styles.flex}>
                          <ThemedText style={styles.labName} numberOfLines={1}>
                            {room.name}
                          </ThemedText>
                          <ThemedText style={styles.roomDesc} numberOfLines={1}>
                            {room.description || 'Keterangan lokasi belum diisi'}
                          </ThemedText>
                        </View>
                        <View style={styles.radiusPill}>
                          <ThemedText style={styles.radiusPillText}>
                            {room.radius} m
                          </ThemedText>
                        </View>
                      </View>

                      <View style={styles.labCardMeta}>
                        <View style={styles.labCardMetaItem}>
                          <ThemedText style={styles.metaLabel}>Koordinat</ThemedText>
                          <ThemedText style={styles.metaValue}>
                            {formatCoordinate(room.latitude)},{' '}
                            {formatCoordinate(room.longitude)}
                          </ThemedText>
                        </View>
                        <View style={styles.labCardMetaItem}>
                          <ThemedText style={styles.metaLabel}>Dipakai jadwal</ThemedText>
                          <ThemedText style={styles.metaValue}>
                            {scheduleCountByRoomId.get(room.id) ?? 0} jadwal
                          </ThemedText>
                        </View>
                      </View>

                      <View style={styles.cardActions}>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => setRoomDetail(room)}
                          style={({ pressed }) => [
                            styles.detailAction,
                            pressed && styles.pressed,
                          ]}>
                          <ThemedText style={styles.detailActionText}>Detail</ThemedText>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Ubah ${room.name}`}
                          onPress={() => openRoomForm(room)}
                          style={({ pressed }) => [
                            styles.editAction,
                            pressed && styles.pressed,
                          ]}>
                          <Ionicons name="create-outline" size={14} color="#FFFFFF" />
                          <ThemedText style={styles.editActionText}>Ubah</ThemedText>
                        </Pressable>
                      </View>
                    </View>
                  )}
                />
              )}
            </>
          )}
        </ScrollView>

        {/* ==================== Modal: detail lab kelas ==================== */}
        <Modal
          visible={!!labDetail}
          transparent
          animationType="slide"
          onRequestClose={() => setLabDetail(null)}>
          <View style={styles.modalBackdrop}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setLabDetail(null)} />
            {labDetail ? (
              <ThemedView
                style={[
                  styles.sheet,
                  {
                    backgroundColor: '#FAF7F2',
                    borderColor: theme.glassBorder,
                    paddingBottom: insets.bottom + Spacing.four,
                  },
                ]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Tutup detail lab"
                  hitSlop={8}
                  onPress={() => setLabDetail(null)}
                  style={styles.handlePressable}>
                  <View style={[styles.handle, { backgroundColor: theme.border }]} />
                </Pressable>

                <View style={styles.sheetHeader}>
                  <View style={styles.flex}>
                    <ThemedText type="smallBold" style={styles.sheetTitle}>
                      {labDetail.name}
                    </ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {labDetail.course} · Kelas {labDetail.className}
                    </ThemedText>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Tutup"
                    onPress={() => setLabDetail(null)}
                    style={({ pressed }) => [
                      styles.closeChip,
                      { backgroundColor: theme.glassInput, borderColor: theme.glassBorder },
                      pressed && styles.pressed,
                    ]}>
                    <ThemedText type="smallBold" style={{ color: theme.primary }}>
                      Tutup
                    </ThemedText>
                  </Pressable>
                </View>

                <ScrollView
                  style={styles.sheetBody}
                  contentContainerStyle={styles.sheetBodyContent}
                  showsVerticalScrollIndicator
                  nestedScrollEnabled
                  keyboardShouldPersistTaps="handled">
                <View
                  style={[
                    styles.infoCard,
                    { borderColor: theme.glassBorder, backgroundColor: '#FFFFFF' },
                  ]}>
                  <DetailRow label="Mata Kuliah" value={labDetail.course} />
                  <DetailRow label="Kelas" value={labDetail.className} />
                  <DetailRow label="Nama Lab" value={labDetail.name} />
                  <DetailRow
                    label="Presensi"
                    value="Mengikuti radius ruang laboratorium pada jadwal"
                  />
                  <DetailRow
                    label="Toleransi Keterlambatan"
                    value={`${
                      labDetail.gracePeriodMinutes ?? DEFAULT_GRACE_PERIOD_MINUTES
                    } menit`}
                  />
                  <DetailRow
                    label="Terakhir Diubah"
                    value={
                      labDetail.updatedAt
                        ? new Date(labDetail.updatedAt).toLocaleString('id-ID')
                        : '-'
                    }
                    last
                  />
                </View>

                <View style={styles.memberSection}>
                  {(() => {
                    const labSchedules = schedules
                      .filter(
                        (item) =>
                          item.labGroupId === labDetail.id &&
                          item.status !== 'rescheduled' &&
                          item.status !== 'cancelled',
                      )
                      .sort((a, b) => a.date.localeCompare(b.date));
                    const hasSchedule = labSchedules.length > 0;
                    const first = labSchedules[0];
                    return (
                      <>
                        <View style={styles.memberSectionHeader}>
                          <ThemedText type="smallBold">Jadwal Pertemuan</ThemedText>
                          <Pressable
                            accessibilityRole="button"
                            onPress={() => openScheduleModalForLab(labDetail)}
                            style={({ pressed }) => [
                              styles.memberAddButton,
                              { backgroundColor: theme.primary, borderColor: theme.primary },
                              pressed && styles.pressed,
                            ]}>
                            <Ionicons
                              name={hasSchedule ? 'create-outline' : 'calendar-outline'}
                              size={13}
                              color={theme.primaryText}
                            />
                            <ThemedText
                              type="smallBold"
                              style={{ color: theme.primaryText, fontSize: 11 }}>
                              {hasSchedule ? 'Ubah Jadwal' : 'Buat Jadwal Pertama'}
                            </ThemedText>
                          </Pressable>
                        </View>
                        {!hasSchedule ? (
                          <ThemedText type="small" themeColor="textSecondary">
                            Belum ada jadwal pertemuan. Tekan &quot;Buat Jadwal Pertama&quot; untuk membuat jadwal rutin mingguan.
                          </ThemedText>
                        ) : (
                          <ThemedText type="small" themeColor="textSecondary">
                            {labSchedules.length} pertemuan aktif · Mulai {formatDate(first.date)} ({first.startTime}–{first.endTime}) di {first.ruang}
                          </ThemedText>
                        )}
                      </>
                    );
                  })()}
                </View>

                {/* Anggota lab kelas: praktikan (SRS-26) dan asprak (SRS-27) */}
                {(
                  [
                    { role: 'praktikan' as const, title: 'Praktikan' },
                    { role: 'asprak' as const, title: 'Asprak' },
                  ]
                ).map((section) => {
                  const members = (membersByLabGroupId.get(labDetail.id) ?? []).filter(
                    (member) => member.role === section.role,
                  );

                  return (
                    <View key={section.role} style={styles.memberSection}>
                      <View style={styles.memberSectionHeader}>
                        <ThemedText type="smallBold">
                          {section.title} ({members.length})
                        </ThemedText>
                        <View style={styles.memberActionRow}>
                          <Pressable
                            accessibilityRole="button"
                            onPress={() => {
                              const lab = labDetail;
                              setLabDetail(null);
                              openMemberForm(lab, section.role);
                            }}
                            style={({ pressed }) => [
                              styles.memberAddButton,
                              {
                                backgroundColor: theme.glassInput,
                                borderColor: theme.primary,
                              },
                              pressed && styles.pressed,
                            ]}>
                            <Ionicons name="add" size={13} color={theme.primary} />
                            <ThemedText
                              type="smallBold"
                              style={{ color: theme.primary, fontSize: 11 }}>
                              Manual
                            </ThemedText>
                          </Pressable>

                          <Pressable
                            accessibilityRole="button"
                            onPress={() => {
                              const lab = labDetail;
                              setLabDetail(null);
                              openMemberForm(lab, section.role);
                              setMemberMode('bulk');
                            }}
                            style={({ pressed }) => [
                              styles.memberAddButton,
                              {
                                backgroundColor: theme.primary,
                                borderColor: theme.primary,
                              },
                              pressed && styles.pressed,
                            ]}>
                            <Ionicons
                              name="grid-outline"
                              size={13}
                              color={theme.primaryText}
                            />
                            <ThemedText
                              type="smallBold"
                              style={{ color: theme.primaryText, fontSize: 11 }}>
                              Excel
                            </ThemedText>
                          </Pressable>
                        </View>
                      </View>

                      {members.length === 0 ? (
                        <ThemedText
                          type="small"
                          themeColor="textSecondary"
                          style={styles.fieldNote}>
                          Belum ada {section.title.toLowerCase()} di lab ini.
                        </ThemedText>
                      ) : (
                        <ScrollView
                          style={styles.memberList}
                          contentContainerStyle={styles.memberListContent}
                          nestedScrollEnabled
                          showsVerticalScrollIndicator>
                          {members.map((member, index) => (
                            <View key={member.id} style={styles.memberRow}>
                              <ThemedText
                                type="small"
                                themeColor="textSecondary"
                                style={styles.rowNumber}>
                                {index + 1}.
                              </ThemedText>
                              <View style={styles.flex}>
                                <ThemedText type="smallBold">{member.name}</ThemedText>
                                <ThemedText type="small" themeColor="textSecondary">
                                  {member.identityNumber}
                                </ThemedText>
                              </View>
                              <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={`Pindahkan ${member.name} ke lab lain`}
                                onPress={() => openMoveForm(member)}
                                style={({ pressed }) => [
                                  styles.memberRowAction,
                                  {
                                    borderColor: theme.primary,
                                    backgroundColor: theme.glassInput,
                                  },
                                  pressed && styles.pressed,
                                ]}>
                                <Ionicons
                                  name="swap-horizontal-outline"
                                  size={12}
                                  color={theme.primary}
                                />
                                <ThemedText
                                  type="smallBold"
                                  style={{ color: theme.primary, fontSize: 10 }}>
                                  Pindah
                                </ThemedText>
                              </Pressable>
                              <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={`Keluarkan ${member.name}`}
                                onPress={() => setMemberDeleteTarget(member)}
                                style={({ pressed }) => [
                                  styles.memberRowAction,
                                  {
                                    borderColor: theme.danger,
                                    backgroundColor: theme.glassInput,
                                  },
                                  pressed && styles.pressed,
                                ]}>
                                <Ionicons
                                  name="close-circle-outline"
                                  size={12}
                                  color={theme.danger}
                                />
                                <ThemedText
                                  type="smallBold"
                                  style={{ color: theme.danger, fontSize: 10 }}>
                                  Keluar
                                </ThemedText>
                              </Pressable>
                            </View>
                          ))}
                        </ScrollView>
                      )}
                    </View>
                  );
                })}

                {/* Riwayat pemindahan anggota (SRS-28) */}
                <View style={styles.memberSection}>
                  <View style={styles.memberSectionHeader}>
                    <ThemedText type="smallBold">
                      Riwayat Pindah ({movesForLab.length})
                    </ThemedText>
                  </View>

                  {movesForLab.length === 0 ? (
                    <ThemedText
                      type="small"
                      themeColor="textSecondary"
                      style={styles.fieldNote}>
                      Belum ada anggota yang dipindahkan dari atau ke lab ini.
                    </ThemedText>
                  ) : (
                    <ScrollView
                      style={styles.memberList}
                      contentContainerStyle={styles.memberListContent}
                      nestedScrollEnabled
                      showsVerticalScrollIndicator>
                      {movesForLab.map((move) => {
                        const isIncoming = move.toLabGroupId === labDetail.id;
                        const roleLabel = move.role === 'asprak' ? 'Asprak' : 'Praktikan';

                        return (
                          <View key={move.id} style={styles.moveRow}>
                            <View style={styles.flex}>
                              <ThemedText type="smallBold">
                                {move.name} ({move.identityNumber})
                              </ThemedText>
                              <ThemedText type="small" themeColor="textSecondary">
                                {isIncoming
                                  ? `Masuk dari ${move.fromClassName} · ${move.fromLabName}`
                                  : `Pindah ke ${move.toClassName} · ${move.toLabName}`}
                              </ThemedText>
                              <ThemedText type="small" themeColor="textSecondary">
                                {new Date(move.movedAt).toLocaleString('id-ID')}
                              </ThemedText>
                            </View>
                            <View
                              style={[
                                styles.moveBadge,
                                {
                                  backgroundColor: isIncoming
                                    ? theme.glassGreenLight
                                    : theme.backgroundSelected,
                                },
                              ]}>
                              <ThemedText
                                type="smallBold"
                                style={{ fontSize: 10, color: theme.text }}>
                                {isIncoming ? 'MASUK' : 'KELUAR'} · {roleLabel}
                              </ThemedText>
                            </View>
                          </View>
                        );
                      })}
                    </ScrollView>
                  )}
                </View>
                </ScrollView>

                <View style={styles.sheetActions}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      const group = labDetail;
                      setLabDetail(null);
                      setLabDeleteTarget(group);
                    }}
                    style={({ pressed }) => [
                      styles.deleteButton,
                      { borderColor: theme.danger },
                      pressed && styles.pressed,
                    ]}>
                    <Ionicons name="trash-outline" size={15} color={theme.danger} />
                    <ThemedText type="smallBold" style={{ color: theme.danger }}>
                      Hapus
                    </ThemedText>
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    onPress={() => openLabForm(labDetail)}
                    style={({ pressed }) => [
                      styles.primaryButton,
                      { backgroundColor: theme.primary },
                      pressed && styles.pressed,
                    ]}>
                    <ThemedText type="smallBold" style={{ color: theme.primaryText }}>
                      Ubah Data
                    </ThemedText>
                  </Pressable>
                </View>
              </ThemedView>
            ) : null}
          </View>
        </Modal>

        {/* ==================== Modal: form lab kelas ==================== */}
        <Modal
          visible={labFormOpen}
          transparent
          animationType="slide"
          onRequestClose={() => setLabFormOpen(false)}>
          <View style={styles.modalBackdrop}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setLabFormOpen(false)}
            />
            <ThemedView
              style={[
                styles.sheet,
                {
                  backgroundColor: '#FAF7F2',
                  borderColor: theme.glassBorder,
                  paddingBottom: insets.bottom + Spacing.four,
                },
              ]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Tutup form lab"
                hitSlop={8}
                onPress={() => setLabFormOpen(false)}
                style={styles.handlePressable}>
                <View style={[styles.handle, { backgroundColor: theme.border }]} />
              </Pressable>

              <View style={styles.sheetHeader}>
                <ThemedText type="smallBold" style={styles.sheetTitle}>
                  {editingLabGroup ? 'Ubah Lab Kelas' : 'Tambah Lab Kelas'}
                </ThemedText>
              </View>

              <ScrollView
                style={styles.sheetScroll}
                contentContainerStyle={styles.formBody}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator>
                <View style={styles.formGroup}>
                  <ThemedText type="smallBold">Mata Kuliah</ThemedText>
                  <Pressable
                    accessibilityRole="button"
                    disabled={!!editingLabGroup}
                    onPress={() => setCoursePickerOpen(true)}
                    style={({ pressed }) => [
                      styles.dropdownField,
                      {
                        backgroundColor: theme.glassInput,
                        borderColor: theme.glassBorder,
                        opacity: editingLabGroup ? 0.6 : 1,
                      },
                      pressed && !editingLabGroup && styles.pressed,
                    ]}>
                    <ThemedText
                      type="small"
                      style={{ color: labFormCourse ? theme.text : '#7F735B' }}>
                      {labFormCourse || courses.length === 0
                        ? labFormCourse || 'Belum ada mata kuliah'
                        : 'Pilih mata kuliah'}
                    </ThemedText>
                    <Ionicons name="chevron-down" size={16} color={theme.primary} />
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={openCourseManager}
                    style={styles.inlineLink}>
                    <ThemedText
                      type="smallBold"
                      style={{ color: theme.primary, fontSize: 11 }}>
                      Kelola mata kuliah
                    </ThemedText>
                  </Pressable>
                </View>

                <View style={styles.formGroup}>
                  <ThemedText type="smallBold">Kelas</ThemedText>
                  <TextInput
                    value={labFormClass}
                    editable={!editingLabGroup}
                    onChangeText={setLabFormClass}
                    placeholder="Contoh: A"
                    placeholderTextColor="#7F735B"
                    autoCapitalize="characters"
                    style={[
                      styles.formInput,
                      {
                        backgroundColor: theme.glassInput,
                        color: theme.text,
                        opacity: editingLabGroup ? 0.6 : 1,
                      },
                    ]}
                  />
                  <View style={styles.presetRow}>
                    {CLASS_NAME_PRESETS.map((preset) => {
                      const active = labFormClass === preset;
                      return (
                        <Pressable
                          key={preset}
                          accessibilityRole="button"
                          disabled={!!editingLabGroup}
                          onPress={() => setLabFormClass(preset)}
                          style={[
                            styles.presetChip,
                            {
                              backgroundColor: active ? theme.primary : theme.glassInput,
                              borderColor: active ? theme.primary : theme.glassBorder,
                            },
                          ]}>
                          <ThemedText
                            type="smallBold"
                            style={{
                              fontSize: 11,
                              color: active ? theme.primaryText : theme.text,
                            }}>
                            {preset}
                          </ThemedText>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View style={styles.formGroup}>
                  <ThemedText type="smallBold">
                    Toleransi Keterlambatan (Menit)
                  </ThemedText>
                  <TextInput
                    value={labFormGrace}
                    onChangeText={setLabFormGrace}
                    placeholder="15"
                    placeholderTextColor="#7F735B"
                    keyboardType="numeric"
                    style={[
                      styles.formInput,
                      { backgroundColor: theme.glassInput, color: theme.text },
                    ]}
                  />
                  <View style={styles.presetRow}>
                    {['0', '10', '15', '30'].map((preset) => {
                      const active = labFormGrace === preset;
                      return (
                        <Pressable
                          key={preset}
                          accessibilityRole="button"
                          onPress={() => setLabFormGrace(preset)}
                          style={[
                            styles.presetChip,
                            {
                              backgroundColor: active ? theme.primary : theme.glassInput,
                              borderColor: active ? theme.primary : theme.glassBorder,
                            },
                          ]}>
                          <ThemedText
                            type="smallBold"
                            style={{
                              fontSize: 11,
                              color: active ? theme.primaryText : theme.text,
                            }}>
                            {preset} mnt
                          </ThemedText>
                        </Pressable>
                      );
                    })}
                  </View>
                  <ThemedText
                    type="small"
                    themeColor="textSecondary"
                    style={styles.fieldNote}>
                    Praktikan yang presensi melewati {labFormGrace || '0'} menit
                    setelah jam mulai dihitung terlambat.
                  </ThemedText>
                </View>

                <View style={styles.formGroup}>
                  <ThemedText type="smallBold">
                    Nama Lab {editingLabGroup ? '' : `(${labRows.length})`}
                  </ThemedText>
                  <View style={styles.rowList}>
                    {labRows.map((row, index) => (
                      <View key={row.key} style={styles.rowItem}>
                        {editingLabGroup ? null : (
                          <ThemedText type="smallBold" style={styles.rowNumber}>
                            {index + 1}.
                          </ThemedText>
                        )}
                        <TextInput
                          value={row.name}
                          onChangeText={(value) => updateLabRow(row.key, value)}
                          placeholder="Contoh: A1"
                          placeholderTextColor="#7F735B"
                          style={[
                            styles.formInput,
                            styles.flex,
                            { backgroundColor: theme.glassInput, color: theme.text },
                          ]}
                        />
                        {editingLabGroup || labRows.length === 1 ? null : (
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Hapus baris ${index + 1}`}
                            onPress={() => removeLabRow(row.key)}
                            style={styles.rowRemove}>
                            <Ionicons name="close" size={16} color={theme.danger} />
                          </Pressable>
                        )}
                      </View>
                    ))}
                  </View>

                  {editingLabGroup ? null : (
                    <View style={styles.templateRow}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={addLabRow}
                        style={({ pressed }) => [
                          styles.addRowButton,
                          styles.templateButton,
                          {
                            backgroundColor: theme.glassInput,
                            borderColor: theme.glassBorder,
                          },
                          pressed && styles.pressed,
                        ]}>
                        <Ionicons name="add" size={14} color={theme.primary} />
                        <ThemedText
                          type="smallBold"
                          style={{ color: theme.primary, fontSize: 11 }}>
                          Tambah Baris
                        </ThemedText>
                      </Pressable>

                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Unduh template lab kelas"
                        onPress={() => handleDownloadTemplate('labGroup')}
                        style={({ pressed }) => [
                          styles.addRowButton,
                          styles.templateButton,
                          {
                            backgroundColor: theme.primary,
                            borderColor: theme.primary,
                          },
                          pressed && styles.pressed,
                        ]}>
                        <Ionicons
                          name="download-outline"
                          size={14}
                          color={theme.primaryText}
                        />
                        <ThemedText
                          type="smallBold"
                          style={{ color: theme.primaryText, fontSize: 11 }}>
                          Unduh Template
                        </ThemedText>
                      </Pressable>
                    </View>
                  )}
                </View>

                {editingLabGroup ? null : (
                  <View style={styles.formGroup}>
                    <Pressable
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: labFormWithSchedule }}
                      onPress={() => setLabFormWithSchedule((prev) => !prev)}
                      style={[
                        styles.dropdownField,
                        {
                          backgroundColor: labFormWithSchedule
                            ? theme.glassGreenLight
                            : theme.glassInput,
                          borderColor: labFormWithSchedule
                            ? theme.primary
                            : theme.glassBorder,
                        },
                      ]}>
                      <ThemedText type="smallBold">
                        Sekalian atur jadwal pertemuan pertama
                      </ThemedText>
                      <Ionicons
                        name={labFormWithSchedule ? 'checkbox' : 'square-outline'}
                        size={18}
                        color={theme.primary}
                      />
                    </Pressable>
                    {labFormWithSchedule ? renderFirstMeetingFields(labFormCourse) : null}
                  </View>
                )}

                {labFormError ? (
                  <View
                    style={[
                      styles.errorBox,
                      { backgroundColor: theme.dangerSoft, borderColor: theme.danger },
                    ]}>
                    <ThemedText type="small" style={{ color: theme.danger }}>
                      {labFormError}
                    </ThemedText>
                  </View>
                ) : null}
              </ScrollView>

              <View style={styles.sheetActions}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setLabFormOpen(false)}
                  style={({ pressed }) => [
                    styles.cancelButton,
                    { backgroundColor: theme.glassInput, borderColor: theme.glassBorder },
                    pressed && styles.pressed,
                  ]}>
                  <ThemedText type="smallBold">Batal</ThemedText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  disabled={labSaving}
                  onPress={handleLabSave}
                  style={({ pressed }) => [
                    styles.primaryButton,
                    { backgroundColor: theme.primary },
                    (pressed || labSaving) && styles.pressed,
                  ]}>
                  <ThemedText type="smallBold" style={{ color: theme.primaryText }}>
                    {labSaving ? 'Menyimpan...' : 'Simpan'}
                  </ThemedText>
                </Pressable>
              </View>
            </ThemedView>
          </View>
        </Modal>

        {/* ==================== Modal: pilih mata kuliah ==================== */}
        <Modal
          visible={coursePickerOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setCoursePickerOpen(false)}>
          <View style={styles.pickerBackdrop}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setCoursePickerOpen(false)}
            />
            <ThemedView
              style={[
                styles.pickerCard,
                { backgroundColor: '#FAF7F2', borderColor: theme.glassBorder },
              ]}>
              <ThemedText type="smallBold" style={styles.sheetTitle}>
                Pilih Mata Kuliah
              </ThemedText>

              {courses.length === 0 ? (
                <ThemedText type="small" themeColor="textSecondary">
                  Belum ada mata kuliah. Tambahkan lewat tombol Kelola Mata Kuliah.
                </ThemedText>
              ) : (
                <ScrollView
                  style={styles.pickerScroll}
                  contentContainerStyle={styles.pickerList}
                  showsVerticalScrollIndicator>
                  {courses.map((course) => {
                    const active = course.name === labFormCourse;
                    return (
                      <Pressable
                        key={course.id}
                        accessibilityRole="button"
                        onPress={() => {
                          setLabFormCourse(course.name);
                          setCoursePickerOpen(false);
                          setLabFormError(null);
                        }}
                        style={[
                          styles.pickerOption,
                          {
                            backgroundColor: active ? theme.primary : theme.glassInput,
                            borderColor: active ? theme.primary : theme.glassBorder,
                          },
                        ]}>
                        <ThemedText
                          type="smallBold"
                          style={{ color: active ? theme.primaryText : theme.text }}>
                          {course.name}
                        </ThemedText>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              )}

              <View style={styles.sheetActions}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setCoursePickerOpen(false);
                    openCourseManager();
                  }}
                  style={({ pressed }) => [
                    styles.cancelButton,
                    {
                      backgroundColor: theme.glassInput,
                      borderColor: theme.glassBorder,
                    },
                    pressed && styles.pressed,
                  ]}>
                  <ThemedText type="smallBold">Kelola Mata Kuliah</ThemedText>
                </Pressable>
              </View>
            </ThemedView>
          </View>
        </Modal>

        {/* ==================== Modal: kelola mata kuliah ==================== */}
        <Modal
          visible={courseManagerOpen}
          transparent
          animationType="slide"
          onRequestClose={() => setCourseManagerOpen(false)}>
          <View style={styles.modalBackdrop}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setCourseManagerOpen(false)}
            />
            <ThemedView
              style={[
                styles.sheet,
                {
                  backgroundColor: '#FAF7F2',
                  borderColor: theme.glassBorder,
                  paddingBottom: insets.bottom + Spacing.four,
                },
              ]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Tutup kelola mata kuliah"
                hitSlop={8}
                onPress={() => setCourseManagerOpen(false)}
                style={styles.handlePressable}>
                <View style={[styles.handle, { backgroundColor: theme.border }]} />
              </Pressable>

              <View style={styles.sheetHeader}>
                <ThemedText type="smallBold" style={styles.sheetTitle}>
                  Kelola Mata Kuliah
                </ThemedText>
              </View>

              <ScrollView
                style={styles.sheetScroll}
                contentContainerStyle={styles.formBody}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator>
                <View style={styles.formGroup}>
                  <ThemedText type="smallBold">
                    {editingCourseId ? 'Ubah Nama Mata Kuliah' : 'Tambah Mata Kuliah'}
                  </ThemedText>
                  <TextInput
                    value={courseName}
                    onChangeText={setCourseName}
                    placeholder="Contoh: DASPRO"
                    placeholderTextColor="#7F735B"
                    autoCapitalize="characters"
                    style={[
                      styles.formInput,
                      { backgroundColor: theme.glassInput, color: theme.text },
                    ]}
                  />
                  <ThemedText type="smallBold">Jumlah Pertemuan Praktikum</ThemedText>
                  <TextInput
                    value={courseMeetingCount}
                    onChangeText={setCourseMeetingCount}
                    placeholder="Contoh: 12"
                    placeholderTextColor="#7F735B"
                    keyboardType="numeric"
                    style={[
                      styles.formInput,
                      { backgroundColor: theme.glassInput, color: theme.text },
                    ]}
                  />
                  <View style={styles.rowActions}>
                    {editingCourseId ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => {
                          setEditingCourseId(null);
                          setCourseName('');
                          setCourseMeetingCount(String(DEFAULT_COURSE_MEETING_COUNT));
                          setCourseError(null);
                        }}
                        style={({ pressed }) => [
                          styles.cancelButton,
                          {
                            backgroundColor: theme.glassInput,
                            borderColor: theme.glassBorder,
                          },
                          pressed && styles.pressed,
                        ]}>
                        <ThemedText type="smallBold">Batal Ubah</ThemedText>
                      </Pressable>
                    ) : null}
                    <Pressable
                      accessibilityRole="button"
                      disabled={courseSaving}
                      onPress={handleCourseSave}
                      style={({ pressed }) => [
                        styles.primaryButton,
                        { backgroundColor: theme.primary },
                        (pressed || courseSaving) && styles.pressed,
                      ]}>
                      <ThemedText type="smallBold" style={{ color: theme.primaryText }}>
                        {courseSaving ? 'Menyimpan...' : 'Simpan'}
                      </ThemedText>
                    </Pressable>
                  </View>
                </View>

                {courseError ? (
                  <View
                    style={[
                      styles.errorBox,
                      { backgroundColor: theme.dangerSoft, borderColor: theme.danger },
                    ]}>
                    <ThemedText type="small" style={{ color: theme.danger }}>
                      {courseError}
                    </ThemedText>
                  </View>
                ) : null}

                <View style={styles.formGroup}>
                  <ThemedText type="smallBold">
                    Daftar Mata Kuliah ({courses.length})
                  </ThemedText>
                  {courses.length === 0 ? (
                    <ThemedText type="small" themeColor="textSecondary">
                      Belum ada mata kuliah.
                    </ThemedText>
                  ) : (
                    <View style={styles.rowList}>
                      {courses.map((course) => (
                        <View
                          key={course.id}
                          style={[
                            styles.courseRow,
                            {
                              backgroundColor: theme.glassInput,
                              borderColor: theme.glassBorder,
                            },
                          ]}>
                          <View style={styles.flex}>
                            <ThemedText type="smallBold">{course.name}</ThemedText>
                            <ThemedText type="small" themeColor="textSecondary">
                              {course.meetingCount ?? DEFAULT_COURSE_MEETING_COUNT} pertemuan
                            </ThemedText>
                          </View>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Ubah ${course.name}`}
                            onPress={() => startEditCourse(course)}
                            style={styles.rowIconButton}>
                            <Ionicons
                              name="create-outline"
                              size={16}
                              color={theme.primary}
                            />
                          </Pressable>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Hapus ${course.name}`}
                            onPress={() => setCourseDeleteTarget(course)}
                            style={styles.rowIconButton}>
                            <Ionicons
                              name="trash-outline"
                              size={16}
                              color={theme.danger}
                            />
                          </Pressable>
                        </View>
                      ))}
                    </View>
                  )}
                </View>
              </ScrollView>
            </ThemedView>
          </View>
        </Modal>

        {/* ==================== Modal: form ruang ==================== */}
        <Modal
          visible={roomFormOpen}
          transparent
          animationType="slide"
          onRequestClose={() => setRoomFormOpen(false)}>
          <View style={styles.modalBackdrop}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setRoomFormOpen(false)}
            />
            <ThemedView
              style={[
                styles.sheet,
                {
                  backgroundColor: '#FAF7F2',
                  borderColor: theme.glassBorder,
                  paddingBottom: insets.bottom + Spacing.four,
                },
              ]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Tutup form ruang"
                hitSlop={8}
                onPress={() => setRoomFormOpen(false)}
                style={styles.handlePressable}>
                <View style={[styles.handle, { backgroundColor: theme.border }]} />
              </Pressable>

              <View style={styles.sheetHeader}>
                <ThemedText type="smallBold" style={styles.sheetTitle}>
                  {editingRoom ? 'Ubah Ruang Laboratorium' : 'Tambah Ruang Laboratorium'}
                </ThemedText>
              </View>

              <ScrollView
                style={styles.sheetScroll}
                contentContainerStyle={styles.formBody}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator>
                <View style={styles.formGroup}>
                  <ThemedText type="smallBold">Nama Ruang</ThemedText>
                  <TextInput
                    value={roomName}
                    onChangeText={setRoomName}
                    placeholder="Contoh: Laboratorium B"
                    placeholderTextColor="#7F735B"
                    style={[
                      styles.formInput,
                      { backgroundColor: theme.glassInput, color: theme.text },
                    ]}
                  />
                </View>

                <View style={styles.formGroup}>
                  <ThemedText type="smallBold">Keterangan / Lokasi Gedung</ThemedText>
                  <TextInput
                    value={roomDescription}
                    onChangeText={setRoomDescription}
                    placeholder="Contoh: Gedung E FSM UNDIP"
                    placeholderTextColor="#7F735B"
                    style={[
                      styles.formInput,
                      { backgroundColor: theme.glassInput, color: theme.text },
                    ]}
                  />
                </View>

                <View style={styles.formGroup}>
                  <View style={styles.formLabelRow}>
                    <ThemedText type="smallBold">Koordinat Titik Lokasi</ThemedText>
                    <Pressable
                      accessibilityRole="button"
                      onPress={handleUseCurrentLocation}
                      style={({ pressed }) => [
                        styles.gpsButton,
                        {
                          backgroundColor: theme.glassInput,
                          borderColor: theme.glassBorder,
                        },
                        pressed && styles.pressed,
                      ]}>
                      <Ionicons name="locate" size={13} color={theme.primary} />
                      <ThemedText
                        type="smallBold"
                        style={{ color: theme.primary, fontSize: 11 }}>
                        Gunakan GPS Saya
                      </ThemedText>
                    </Pressable>
                  </View>

                  <View style={styles.coordinateRow}>
                    <View style={styles.flex}>
                      <ThemedText
                        type="small"
                        themeColor="textSecondary"
                        style={styles.fieldHint}>
                        Latitude
                      </ThemedText>
                      <TextInput
                        value={roomLatitude}
                        onChangeText={setRoomLatitude}
                        placeholder="-7.0486749"
                        placeholderTextColor="#7F735B"
                        keyboardType="numeric"
                        style={[
                          styles.formInput,
                          { backgroundColor: theme.glassInput, color: theme.text },
                        ]}
                      />
                    </View>
                    <View style={styles.flex}>
                      <ThemedText
                        type="small"
                        themeColor="textSecondary"
                        style={styles.fieldHint}>
                        Longitude
                      </ThemedText>
                      <TextInput
                        value={roomLongitude}
                        onChangeText={setRoomLongitude}
                        placeholder="110.4410376"
                        placeholderTextColor="#7F735B"
                        keyboardType="numeric"
                        style={[
                          styles.formInput,
                          { backgroundColor: theme.glassInput, color: theme.text },
                        ]}
                      />
                    </View>
                  </View>
                </View>

                <View style={styles.formGroup}>
                  <ThemedText type="smallBold">Radius Presensi (Meter)</ThemedText>
                  <TextInput
                    value={roomRadius}
                    onChangeText={setRoomRadius}
                    placeholder="30"
                    placeholderTextColor="#7F735B"
                    keyboardType="numeric"
                    style={[
                      styles.formInput,
                      { backgroundColor: theme.glassInput, color: theme.text },
                    ]}
                  />
                  <View style={styles.presetRow}>
                    {RADIUS_PRESETS.map((preset) => {
                      const active = roomRadius === preset;
                      return (
                        <Pressable
                          key={preset}
                          accessibilityRole="button"
                          onPress={() => setRoomRadius(preset)}
                          style={[
                            styles.presetChip,
                            {
                              backgroundColor: active ? theme.primary : theme.glassInput,
                              borderColor: active ? theme.primary : theme.glassBorder,
                            },
                          ]}>
                          <ThemedText
                            type="smallBold"
                            style={{
                              fontSize: 11,
                              color: active ? theme.primaryText : theme.text,
                            }}>
                            {preset} m
                          </ThemedText>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                {roomError ? (
                  <View
                    style={[
                      styles.errorBox,
                      { backgroundColor: theme.dangerSoft, borderColor: theme.danger },
                    ]}>
                    <ThemedText type="small" style={{ color: theme.danger }}>
                      {roomError}
                    </ThemedText>
                  </View>
                ) : null}
              </ScrollView>

              <View style={styles.sheetActions}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setRoomFormOpen(false)}
                  style={({ pressed }) => [
                    styles.cancelButton,
                    { backgroundColor: theme.glassInput, borderColor: theme.glassBorder },
                    pressed && styles.pressed,
                  ]}>
                  <ThemedText type="smallBold">Batal</ThemedText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  disabled={roomSaving}
                  onPress={handleRoomSave}
                  style={({ pressed }) => [
                    styles.primaryButton,
                    { backgroundColor: theme.primary },
                    (pressed || roomSaving) && styles.pressed,
                  ]}>
                  <ThemedText type="smallBold" style={{ color: theme.primaryText }}>
                    {roomSaving ? 'Menyimpan...' : 'Simpan'}
                  </ThemedText>
                </Pressable>
              </View>
            </ThemedView>
          </View>
        </Modal>

        {/* ==================== Modal: detail ruang ==================== */}
        <Modal
          visible={!!roomDetail}
          transparent
          animationType="slide"
          onRequestClose={() => setRoomDetail(null)}>
          <View style={styles.modalBackdrop}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setRoomDetail(null)} />
            {roomDetail ? (
              <ThemedView
                style={[
                  styles.sheet,
                  {
                    backgroundColor: '#FAF7F2',
                    borderColor: theme.glassBorder,
                    paddingBottom: insets.bottom + Spacing.four,
                  },
                ]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Tutup detail ruang"
                  hitSlop={8}
                  onPress={() => setRoomDetail(null)}
                  style={styles.handlePressable}>
                  <View style={[styles.handle, { backgroundColor: theme.border }]} />
                </Pressable>

                <View style={styles.sheetHeader}>
                  <View style={styles.flex}>
                    <ThemedText type="smallBold" style={styles.sheetTitle}>
                      {roomDetail.name}
                    </ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {roomDetail.description || 'Keterangan lokasi belum diisi'}
                    </ThemedText>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Tutup"
                    onPress={() => setRoomDetail(null)}
                    style={({ pressed }) => [
                      styles.closeChip,
                      { backgroundColor: theme.glassInput, borderColor: theme.glassBorder },
                      pressed && styles.pressed,
                    ]}>
                    <ThemedText type="smallBold" style={{ color: theme.primary }}>
                      Tutup
                    </ThemedText>
                  </Pressable>
                </View>

                <ScrollView
                  style={styles.sheetScroll}
                  contentContainerStyle={styles.sheetScrollContent}
                  showsVerticalScrollIndicator>
                  <View
                    style={[
                      styles.infoCard,
                      { borderColor: theme.glassBorder, backgroundColor: '#FFFFFF' },
                    ]}>
                    <DetailRow label="Nama Ruang" value={roomDetail.name} />
                    <DetailRow label="Keterangan" value={roomDetail.description || '-'} />
                    <DetailRow
                      label="Latitude"
                      value={formatCoordinate(roomDetail.latitude)}
                    />
                    <DetailRow
                      label="Longitude"
                      value={formatCoordinate(roomDetail.longitude)}
                    />
                    <DetailRow label="Radius Presensi" value={`${roomDetail.radius} meter`} />
                    <DetailRow
                      label="Dipakai Jadwal"
                      value={`${scheduleCountByRoomId.get(roomDetail.id) ?? 0} jadwal`}
                    />
                    <DetailRow
                      label="Terakhir Diubah"
                      value={
                        roomDetail.updatedAt
                          ? new Date(roomDetail.updatedAt).toLocaleString('id-ID')
                          : '-'
                      }
                      last
                    />
                  </View>
                </ScrollView>

                <View style={styles.sheetActions}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      const room = roomDetail;
                      setRoomDetail(null);
                      setRoomDeleteTarget(room);
                    }}
                    style={({ pressed }) => [
                      styles.deleteButton,
                      { borderColor: theme.danger },
                      pressed && styles.pressed,
                    ]}>
                    <Ionicons name="trash-outline" size={15} color={theme.danger} />
                    <ThemedText type="smallBold" style={{ color: theme.danger }}>
                      Hapus
                    </ThemedText>
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    onPress={() => openRoomForm(roomDetail)}
                    style={({ pressed }) => [
                      styles.primaryButton,
                      { backgroundColor: theme.primary },
                      pressed && styles.pressed,
                    ]}>
                    <ThemedText type="smallBold" style={{ color: theme.primaryText }}>
                      Ubah Data
                    </ThemedText>
                  </Pressable>
                </View>
              </ThemedView>
            ) : null}
          </View>
        </Modal>

        {/* ==================== Modal: tambah anggota lab ==================== */}
        <Modal
          visible={!!memberFormLab}
          transparent
          animationType="slide"
          onRequestClose={closeMemberForm}>
          <View style={styles.modalBackdrop}>
            <Pressable style={StyleSheet.absoluteFill} onPress={closeMemberForm} />

            <ThemedView
              style={[
                styles.sheet,
                {
                  backgroundColor: '#FAF7F2',
                  borderColor: theme.glassBorder,
                  paddingBottom: insets.bottom + Spacing.four,
                },
              ]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Tutup form anggota"
                hitSlop={8}
                onPress={closeMemberForm}
                style={styles.handlePressable}>
                <View style={[styles.handle, { backgroundColor: theme.border }]} />
              </Pressable>

              <View style={styles.sheetHeader}>
                <View style={styles.flex}>
                  <ThemedText type="smallBold" style={styles.sheetTitle}>
                    Tambah {memberKind === 'asprak' ? 'Asprak' : 'Praktikan'}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {memberFormLab?.course} · Kelas {memberFormLab?.className} ·{' '}
                    {memberFormLab?.name}
                  </ThemedText>
                </View>
              </View>

              <View style={styles.modeSwitch}>
                {(
                  [
                    { key: 'single', label: 'Manual' },
                    { key: 'bulk', label: 'Excel' },
                  ] as { key: 'single' | 'bulk'; label: string }[]
                ).map((option) => {
                  const active = memberMode === option.key;
                  return (
                    <Pressable
                      key={option.key}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      onPress={() => {
                        setMemberMode(option.key);
                        setMemberError(null);
                        setMemberNotice(null);
                      }}
                      style={[
                        styles.tabButton,
                        active && styles.tabButtonActive,
                      ]}>
                      <ThemedText
                        style={[
                          styles.tabButtonText,
                          active && styles.tabButtonTextActive,
                        ]}>
                        {option.label}
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </View>

              {memberMode === 'single' ? (
                <ScrollView
                  style={styles.sheetScroll}
                  contentContainerStyle={styles.formBody}
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator>
                  <View style={styles.formGroup}>
                    <ThemedText type="smallBold">NIM {memberKind === 'asprak' ? 'Asprak' : 'Praktikan'}</ThemedText>
                    <TextInput
                      value={memberManualNim}
                      onChangeText={setMemberManualNim}
                      placeholder="Contoh: 24060122140001"
                      placeholderTextColor="#7F735B"
                      autoCapitalize="characters"
                      style={[
                        styles.formInput,
                        { backgroundColor: theme.glassInput, color: theme.text },
                      ]}
                    />
                  </View>

                  <View style={styles.formGroup}>
                    <ThemedText type="smallBold">Nama (opsional)</ThemedText>
                    <TextInput
                      value={memberManualName}
                      onChangeText={setMemberManualName}
                      placeholder="Kosongkan bila tidak yakin"
                      placeholderTextColor="#7F735B"
                      autoCapitalize="words"
                      style={[
                        styles.formInput,
                        { backgroundColor: theme.glassInput, color: theme.text },
                      ]}
                    />
                    <ThemedText
                      type="small"
                      themeColor="textSecondary"
                      style={styles.fieldNote}>
                      NIM harus sudah punya akun {memberKind}. Bila nama diisi,
                      harus sama dengan nama pada akun.
                    </ThemedText>
                  </View>

                  <View style={styles.formGroup}>
                    <ThemedText type="smallBold">
                      Atau pilih dari akun {memberKind}
                    </ThemedText>
                    <StyledSearchBar
                      value={memberSearch}
                      onChangeText={setMemberSearch}
                      placeholder="Cari nama atau NIM"
                    />

                    <ScrollView
                      style={styles.memberCandidateList}
                      contentContainerStyle={styles.memberListContent}
                      showsVerticalScrollIndicator
                      keyboardShouldPersistTaps="handled">
                      {memberCandidates.length === 0 ? (
                        <ThemedText type="small" themeColor="textSecondary">
                          {users.filter((user) => user.role === 'praktikan').length === 0
                            ? 'Belum ada akun praktikan yang bisa dipilih.'
                            : 'Tidak ada praktikan yang cocok atau semuanya sudah menjadi anggota.'}
                        </ThemedText>
                      ) : (
                        memberCandidates.map((user) => (
                          <Pressable
                            key={user.id}
                            accessibilityRole="button"
                            accessibilityLabel={`Tambahkan ${user.name}`}
                            disabled={memberSaving}
                            onPress={() => handleAddSingleMember(user.id)}
                            style={({ pressed }) => [
                              styles.memberCandidateRow,
                              {
                                backgroundColor: theme.glassInput,
                                borderColor: theme.glassBorder,
                              },
                              (pressed || memberSaving) && styles.pressed,
                            ]}>
                            <View style={styles.flex}>
                              <ThemedText type="smallBold">{user.name}</ThemedText>
                              <ThemedText type="small" themeColor="textSecondary">
                                {user.identityNumber}
                              </ThemedText>
                            </View>
                            <Ionicons
                              name="add-circle-outline"
                              size={18}
                              color={theme.primary}
                            />
                          </Pressable>
                        ))
                      )}
                    </ScrollView>
                  </View>
                </ScrollView>
              ) : (
                <ScrollView
                  style={styles.sheetScroll}
                  contentContainerStyle={styles.formBody}
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator>
                  <View style={styles.formGroup}>
                    <ThemedText type="smallBold">Tempel dari Excel</ThemedText>
                    <TextInput
                      value={memberPaste}
                      onChangeText={setMemberPaste}
                      placeholder={'nim\tnama\n24060122140001\tBudi Santoso'}
                      placeholderTextColor="#7F735B"
                      multiline
                      style={[
                        styles.pasteInput,
                        { backgroundColor: theme.glassInput, color: theme.text },
                      ]}
                    />
                    <ThemedText
                      type="small"
                      themeColor="textSecondary"
                      style={styles.fieldNote}>
                      Salin dua kolom (NIM lalu nama) dari Excel, tempel di sini.
                      Baris header otomatis dilewati. NIM harus sudah punya akun
                      praktikan.
                    </ThemedText>
                  </View>

                  <View style={styles.templateRow}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        setMemberPaste(LAB_MEMBER_TEMPLATE);
                        setMemberError(null);
                      }}
                      style={({ pressed }) => [
                        styles.addRowButton,
                        styles.templateButton,
                        {
                          backgroundColor: theme.glassInput,
                          borderColor: theme.glassBorder,
                        },
                        pressed && styles.pressed,
                      ]}>
                      <Ionicons name="copy-outline" size={14} color={theme.primary} />
                      <ThemedText
                        type="smallBold"
                        style={{ color: theme.primary, fontSize: 11 }}>
                        Isi Contoh
                      </ThemedText>
                    </Pressable>

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Unduh template CSV"
                      onPress={() => handleDownloadTemplate('labMember')}
                      style={({ pressed }) => [
                        styles.addRowButton,
                        styles.templateButton,
                        {
                          backgroundColor: theme.primary,
                          borderColor: theme.primary,
                        },
                        pressed && styles.pressed,
                      ]}>
                      <Ionicons
                        name="download-outline"
                        size={14}
                        color={theme.primaryText}
                      />
                      <ThemedText
                        type="smallBold"
                        style={{ color: theme.primaryText, fontSize: 11 }}>
                        Unduh Template
                      </ThemedText>
                    </Pressable>
                  </View>
                </ScrollView>
              )}

              {memberNotice ? (
                <View
                  style={[
                    styles.noticeBox,
                    { backgroundColor: theme.successSoft, borderColor: theme.success },
                  ]}>
                  <ThemedText type="smallBold" style={{ color: theme.success }}>
                    {memberNotice}
                  </ThemedText>
                </View>
              ) : null}

              {/* Umpan balik aksi baris, dirender di dalam modal agar terlihat */}
              {bulkNotice ? (
                <View style={styles.bulkNotice}>
                  <Ionicons name="checkmark-circle" size={14} color="#1F3D18" />
                  <ThemedText
                    type="smallBold"
                    style={{ color: '#1F3D18', flex: 1, fontSize: 11 }}>
                    {bulkNotice}
                  </ThemedText>
                </View>
              ) : null}

              {/* Hasil bulk insert per baris (SRS-31 & SRS-32) */}
              {bulkRows.length > 0 ? (
                <View
                  style={[
                    styles.bulkPanel,
                    { borderColor: theme.glassBorder, backgroundColor: theme.glassCard },
                  ]}>
                  <View style={styles.bulkPanelHeader}>
                    <ThemedText type="smallBold">
                      Hasil Import ({bulkRows.length} baris)
                    </ThemedText>
                    <Pressable
                      accessibilityRole="button"
                      onPress={handleClearBulk}
                      style={styles.bulkClear}>
                      <ThemedText
                        type="smallBold"
                        style={{ color: theme.danger, fontSize: 10 }}>
                        Bersihkan
                      </ThemedText>
                    </Pressable>
                  </View>

                  <View style={styles.bulkSummaryRow}>
                    {(
                      [
                        { key: 'pending', label: 'Menunggu', color: theme.textSecondary },
                        { key: 'accepted', label: 'Diterima', color: theme.primary },
                        { key: 'denied', label: 'Ditolak', color: theme.danger },
                        { key: 'incomplete', label: 'Belum Lengkap', color: theme.warning },
                      ] as const
                    ).map((chip) => {
                      const count = bulkRows.filter(
                        (row) => row.status === chip.key,
                      ).length;
                      return (
                        <ThemedText
                          key={chip.key}
                          type="smallBold"
                          style={{ fontSize: 10, color: chip.color }}>
                          {count} {chip.label}
                        </ThemedText>
                      );
                    })}
                  </View>

                  <ScrollView
                    style={styles.bulkList}
                    contentContainerStyle={styles.bulkListContent}
                    showsVerticalScrollIndicator
                    nestedScrollEnabled
                    keyboardShouldPersistTaps="handled">
                    {bulkRows.map((row) => {
                      const busy = bulkBusyRowId === row.id;
                      const tone =
                        row.status === 'accepted'
                          ? theme.primary
                          : row.status === 'denied'
                            ? theme.danger
                            : row.status === 'incomplete'
                              ? theme.warning
                              : theme.textSecondary;
                      const label =
                        row.status === 'accepted'
                          ? 'Diterima'
                          : row.status === 'denied'
                            ? 'Ditolak'
                            : row.status === 'incomplete'
                              ? 'Belum Lengkap'
                              : 'Menunggu';

                      return (
                        <View
                          key={row.id}
                          style={[
                            styles.bulkRow,
                            { borderColor: theme.glassBorder, backgroundColor: theme.glassInput },
                          ]}>
                          <View style={styles.bulkRowTop}>
                            <ThemedText
                              type="small"
                              themeColor="textSecondary"
                              style={styles.bulkRowNo}>
                              {row.lineNumber}.
                            </ThemedText>
                            <View style={styles.flex}>
                              <ThemedText type="smallBold" numberOfLines={1}>
                                {row.name || 'Tanpa nama'}
                              </ThemedText>
                              <ThemedText type="small" themeColor="textSecondary">
                                {row.identityNumber || 'NIM kosong'}
                              </ThemedText>
                            </View>
                            <View
                              style={[
                                styles.bulkStatusPill,
                                { backgroundColor: theme.glassCard, borderColor: tone },
                              ]}>
                              <ThemedText
                                type="smallBold"
                                style={{ fontSize: 9, color: tone }}>
                                {label}
                              </ThemedText>
                            </View>
                          </View>

                          {row.errors.length > 0 ? (
                            <ThemedText
                              type="small"
                              style={{ color: theme.danger, fontSize: 10 }}>
                              {row.errors[0]}
                            </ThemedText>
                          ) : null}

                          <View style={styles.bulkRowActions}>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={`Lengkapi baris ${row.lineNumber}`}
                              onPress={() => openBulkEdit(row)}
                              style={({ pressed }) => [
                                styles.bulkAction,
                                { borderColor: theme.glassBorder },
                                pressed && styles.pressed,
                              ]}>
                              <ThemedText
                                type="smallBold"
                                style={{ fontSize: 10, color: theme.text }}>
                                Lengkapi
                              </ThemedText>
                            </Pressable>

                            {row.status !== 'accepted' ? (
                              <Pressable
                                accessibilityRole="button"
                                disabled={busy}
                                accessibilityLabel={`Terima baris ${row.lineNumber}`}
                                onPress={() => handleAcceptRow(row)}
                                style={({ pressed }) => [
                                  styles.bulkAction,
                                  { borderColor: theme.primary, backgroundColor: theme.primary },
                                  (pressed || busy) && styles.pressed,
                                ]}>
                                <ThemedText
                                  type="smallBold"
                                  style={{ fontSize: 10, color: theme.primaryText }}>
                                  Terima
                                </ThemedText>
                              </Pressable>
                            ) : null}

                            {row.status !== 'denied' ? (
                              <Pressable
                                accessibilityRole="button"
                                disabled={busy}
                                accessibilityLabel={`Tolak baris ${row.lineNumber}`}
                                onPress={() => handleDenyRow(row)}
                                style={({ pressed }) => [
                                  styles.bulkAction,
                                  { borderColor: theme.danger },
                                  (pressed || busy) && styles.pressed,
                                ]}>
                                <ThemedText
                                  type="smallBold"
                                  style={{ fontSize: 10, color: theme.danger }}>
                                  Tolak
                                </ThemedText>
                              </Pressable>
                            ) : null}

                            <Pressable
                              accessibilityRole="button"
                              disabled={busy}
                              accessibilityLabel={`Hapus baris ${row.lineNumber}`}
                              onPress={() => handleDeleteRow(row)}
                              style={styles.rowRemove}>
                              <Ionicons
                                name="trash-outline"
                                size={14}
                                color={theme.danger}
                              />
                            </Pressable>
                          </View>
                        </View>
                      );
                    })}
                  </ScrollView>

                  <Pressable
                    accessibilityRole="button"
                    onPress={handleAcceptAllValid}
                    style={({ pressed }) => [
                      styles.bulkAcceptAll,
                      { backgroundColor: theme.primary },
                      pressed && styles.pressed,
                    ]}>
                    <Ionicons
                      name="checkmark-done"
                      size={14}
                      color={theme.primaryText}
                    />
                    <ThemedText
                      type="smallBold"
                      style={{ color: theme.primaryText, fontSize: 11 }}>
                      Terima Semua yang Valid
                    </ThemedText>
                  </Pressable>

                  {memberError ? (
                    <View
                      style={[
                        styles.errorBox,
                        { backgroundColor: theme.dangerSoft, borderColor: theme.danger },
                      ]}>
                      <ThemedText type="small" style={{ color: theme.danger }}>
                        {memberError}
                      </ThemedText>
                    </View>
                  ) : null}
                </View>
              ) : null}

              {bulkRows.length === 0 && memberError ? (
                <ScrollView style={styles.memberErrorScroll} showsVerticalScrollIndicator>
                  <View
                    style={[
                      styles.errorBox,
                      { backgroundColor: theme.dangerSoft, borderColor: theme.danger },
                    ]}>
                    <ThemedText type="small" style={{ color: theme.danger }}>
                      {memberError}
                    </ThemedText>
                  </View>
                </ScrollView>
              ) : null}

              <View style={styles.sheetActions}>
                <Pressable
                  accessibilityRole="button"
                  onPress={closeMemberForm}
                  style={({ pressed }) => [
                    styles.cancelButton,
                    {
                      backgroundColor: theme.glassInput,
                      borderColor: theme.glassBorder,
                    },
                    pressed && styles.pressed,
                  ]}>
                  <ThemedText type="smallBold">Tutup</ThemedText>
                </Pressable>

                {memberMode === 'bulk' ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={memberSaving}
                    onPress={handleAddBulkMembers}
                    style={({ pressed }) => [
                      styles.primaryButton,
                      { backgroundColor: theme.primary },
                      (pressed || memberSaving) && styles.pressed,
                    ]}>
                    <ThemedText
                      type="smallBold"
                      style={{ color: theme.primaryText }}>
                      {memberSaving ? 'Menyimpan...' : 'Simpan Semua'}
                    </ThemedText>
                  </Pressable>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    disabled={memberSaving || !memberManualNim.trim()}
                    onPress={handleAddManualMember}
                    style={({ pressed }) => [
                      styles.primaryButton,
                      {
                        backgroundColor: memberManualNim.trim()
                          ? theme.primary
                          : theme.backgroundSelected,
                      },
                      (pressed || memberSaving) && styles.pressed,
                    ]}>
                    <ThemedText
                      type="smallBold"
                      style={{
                        color: memberManualNim.trim()
                          ? theme.primaryText
                          : theme.textSecondary,
                      }}>
                      {memberSaving ? 'Menyimpan...' : `Tambah ${memberKind === 'asprak' ? 'Asprak' : 'Praktikan'}`}
                    </ThemedText>
                  </Pressable>
                )}
              </View>
            </ThemedView>
          </View>
        </Modal>

        {/* ==================== Modal: pindahkan anggota ==================== */}
        <Modal
          visible={!!memberMoveTarget}
          transparent
          animationType="fade"
          onRequestClose={closeMoveForm}>
          <View style={styles.pickerBackdrop}>
            <Pressable style={StyleSheet.absoluteFill} onPress={closeMoveForm} />

            <ThemedView
              style={[
                styles.pickerCard,
                { backgroundColor: '#FAF7F2', borderColor: theme.glassBorder },
              ]}>
              {memberMoveDestination ? (
                <>
                  <ThemedText type="smallBold" style={styles.sheetTitle}>
                    Konfirmasi Pemindahan
                  </ThemedText>

                  <View
                    style={[
                      styles.moveSummary,
                      { borderColor: theme.glassBorder, backgroundColor: theme.glassInput },
                    ]}>
                    <View style={styles.moveSummaryRow}>
                      <ThemedText type="small" themeColor="textSecondary">
                        Praktikan
                      </ThemedText>
                      <ThemedText type="smallBold">
                        {memberMoveTarget?.name} ({memberMoveTarget?.identityNumber})
                      </ThemedText>
                    </View>
                    <View style={styles.moveSummaryRow}>
                      <ThemedText type="small" themeColor="textSecondary">
                        Mata Kuliah
                      </ThemedText>
                      <ThemedText type="smallBold">{memberMoveTarget?.course}</ThemedText>
                    </View>
                    <View style={styles.moveSummaryRow}>
                      <ThemedText type="small" themeColor="textSecondary">
                        Dari
                      </ThemedText>
                      <ThemedText type="smallBold">
                        Kelas {memberMoveOrigin?.className} · {memberMoveOrigin?.name}
                      </ThemedText>
                    </View>
                    <View style={styles.moveSummaryRow}>
                      <ThemedText type="small" themeColor="textSecondary">
                        Ke
                      </ThemedText>
                      <ThemedText type="smallBold">
                        Kelas {memberMoveDestination.className} ·{' '}
                        {memberMoveDestination.name}
                      </ThemedText>
                    </View>
                  </View>

                  <ThemedText type="small" themeColor="textSecondary">
                    Jadwal praktikum, sesi, dan presensi tidak ikut berubah. Anggota
                    hanya berpindah daftar lab.
                  </ThemedText>

                  <View style={styles.sheetActions}>
                    <Pressable
                      accessibilityRole="button"
                      disabled={memberMoveBusy}
                      onPress={() => setMemberMoveDestination(null)}
                      style={({ pressed }) => [
                        styles.cancelButton,
                        {
                          backgroundColor: theme.glassInput,
                          borderColor: theme.glassBorder,
                        },
                        pressed && styles.pressed,
                      ]}>
                      <ThemedText type="smallBold">Ganti Tujuan</ThemedText>
                    </Pressable>

                    <Pressable
                      accessibilityRole="button"
                      disabled={memberMoveBusy}
                      onPress={handleConfirmMove}
                      style={({ pressed }) => [
                        styles.primaryButton,
                        { backgroundColor: theme.primary },
                        (pressed || memberMoveBusy) && styles.pressed,
                      ]}>
                      <ThemedText
                        type="smallBold"
                        style={{ color: theme.primaryText }}>
                        {memberMoveBusy ? 'Memindahkan...' : 'Ya, Pindahkan'}
                      </ThemedText>
                    </Pressable>
                  </View>
                </>
              ) : (
                <>
                  <ThemedText type="smallBold" style={styles.sheetTitle}>
                    Pindahkan Anggota
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {memberMoveTarget?.name} ({memberMoveTarget?.identityNumber})
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    Dari Kelas {memberMoveOrigin?.className} · {memberMoveOrigin?.name}.
                    Pilih lab tujuan pada mata kuliah {memberMoveTarget?.course}.
                  </ThemedText>

                  {moveTargets.length === 0 ? (
                    <ThemedText type="small" themeColor="textSecondary">
                      Belum ada lab lain pada mata kuliah ini. Tambahkan lab lebih dulu.
                    </ThemedText>
                  ) : (
                    <ScrollView
                      style={styles.pickerScroll}
                      contentContainerStyle={styles.pickerList}
                      showsVerticalScrollIndicator>
                      {moveTargets.map((group) => (
                        <Pressable
                          key={group.id}
                          accessibilityRole="button"
                          accessibilityLabel={`Pilih tujuan ${group.className} ${group.name}`}
                          onPress={() => setMemberMoveDestination(group)}
                          style={({ pressed }) => [
                            styles.pickerOption,
                            {
                              backgroundColor: theme.glassInput,
                              borderColor: theme.glassBorder,
                            },
                            pressed && styles.pressed,
                          ]}>
                          <View style={styles.flex}>
                            <ThemedText type="smallBold">
                              Kelas {group.className} · {group.name}
                            </ThemedText>
                            {group.description ? (
                              <ThemedText type="small" themeColor="textSecondary">
                                {group.description}
                              </ThemedText>
                            ) : null}
                          </View>
                          <Ionicons
                            name="chevron-forward"
                            size={16}
                            color={theme.primary}
                          />
                        </Pressable>
                      ))}
                    </ScrollView>
                  )}

                  <View style={styles.sheetActions}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={closeMoveForm}
                      style={({ pressed }) => [
                        styles.cancelButton,
                        {
                          backgroundColor: theme.glassInput,
                          borderColor: theme.glassBorder,
                        },
                        pressed && styles.pressed,
                      ]}>
                      <ThemedText type="smallBold">Batal</ThemedText>
                    </Pressable>
                  </View>
                </>
              )}
            </ThemedView>
          </View>
        </Modal>

        {/* ==================== Modal: lengkapi baris hasil import ==================== */}
        <Modal
          visible={!!bulkEditingRow}
          transparent
          animationType="fade"
          onRequestClose={() => setBulkEditingRow(null)}>
          <View style={styles.pickerBackdrop}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setBulkEditingRow(null)}
            />

            <ThemedView
              style={[
                styles.pickerCard,
                { backgroundColor: '#FAF7F2', borderColor: theme.glassBorder },
              ]}>
              <ThemedText type="smallBold" style={styles.sheetTitle}>
                Lengkapi Data Baris {bulkEditingRow?.lineNumber}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Perbaiki NIM atau nama agar baris ini bisa diterima.
              </ThemedText>

              <View style={styles.formGroup}>
                <ThemedText type="smallBold">NIM</ThemedText>
                <TextInput
                  value={bulkEditNim}
                  onChangeText={setBulkEditNim}
                  placeholder="Contoh: 24060122140001"
                  placeholderTextColor="#7F735B"
                  autoCapitalize="characters"
                  style={[
                    styles.formInput,
                    { backgroundColor: theme.glassInput, color: theme.text },
                  ]}
                />
              </View>

              <View style={styles.formGroup}>
                <ThemedText type="smallBold">Nama (opsional)</ThemedText>
                <TextInput
                  value={bulkEditName}
                  onChangeText={setBulkEditName}
                  placeholder="Kosongkan bila tidak yakin"
                  placeholderTextColor="#7F735B"
                  style={[
                    styles.formInput,
                    { backgroundColor: theme.glassInput, color: theme.text },
                  ]}
                />
              </View>

              {bulkEditError ? (
                <View
                  style={[
                    styles.errorBox,
                    { backgroundColor: theme.dangerSoft, borderColor: theme.danger },
                  ]}>
                  <ThemedText type="small" style={{ color: theme.danger }}>
                    {bulkEditError}
                  </ThemedText>
                </View>
              ) : null}

              <View style={styles.sheetActions}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setBulkEditingRow(null)}
                  style={({ pressed }) => [
                    styles.cancelButton,
                    { backgroundColor: theme.glassInput, borderColor: theme.glassBorder },
                    pressed && styles.pressed,
                  ]}>
                  <ThemedText type="smallBold">Batal</ThemedText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  onPress={handleBulkEditSave}
                  style={({ pressed }) => [
                    styles.primaryButton,
                    { backgroundColor: theme.primary },
                    pressed && styles.pressed,
                  ]}>
                  <ThemedText type="smallBold" style={{ color: theme.primaryText }}>
                    Simpan Baris
                  </ThemedText>
                </Pressable>
              </View>
            </ThemedView>
          </View>
        </Modal>

        {/* ==================== Modal: buat jadwal pertemuan pertama ==================== */}
        <Modal
          visible={!!scheduleModalLab}
          transparent
          animationType="slide"
          onRequestClose={() => setScheduleModalLab(null)}>
          <View style={styles.modalBackdrop}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setScheduleModalLab(null)}
            />
            {scheduleModalLab ? (
              <ThemedView
                style={[
                  styles.sheet,
                  {
                    backgroundColor: '#FAF7F2',
                    borderColor: theme.glassBorder,
                    paddingBottom: insets.bottom + Spacing.four,
                  },
                ]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Tutup form jadwal"
                  hitSlop={8}
                  onPress={() => setScheduleModalLab(null)}
                  style={styles.handlePressable}>
                  <View style={[styles.handle, { backgroundColor: theme.border }]} />
                </Pressable>

                <View style={styles.sheetHeader}>
                  <View style={styles.flex}>
                    <ThemedText type="smallBold" style={styles.sheetTitle}>
                      {scheduleModalEditing
                        ? 'Ubah Jadwal Pertemuan'
                        : 'Jadwal Pertemuan Pertama'}
                    </ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {scheduleModalLab.course} · Kelas {scheduleModalLab.className} ·{' '}
                      {scheduleModalLab.name}
                    </ThemedText>
                  </View>
                </View>

                <ScrollView
                  style={styles.sheetScroll}
                  contentContainerStyle={styles.formBody}
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator>
                  {renderFirstMeetingFields(
                    scheduleModalLab.course,
                    scheduleModalEditing ? scheduleModalLab.id : undefined,
                  )}

                  {scheduleModalError ? (
                    <View
                      style={[
                        styles.errorBox,
                        { backgroundColor: theme.dangerSoft, borderColor: theme.danger },
                      ]}>
                      <ThemedText type="small" style={{ color: theme.danger }}>
                        {scheduleModalError}
                      </ThemedText>
                    </View>
                  ) : null}
                </ScrollView>

                <View style={styles.sheetActions}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setScheduleModalLab(null)}
                    style={({ pressed }) => [
                      styles.cancelButton,
                      {
                        backgroundColor: theme.glassInput,
                        borderColor: theme.glassBorder,
                      },
                      pressed && styles.pressed,
                    ]}>
                    <ThemedText type="smallBold">Batal</ThemedText>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={scheduleModalSaving}
                    onPress={handleSaveLabSchedule}
                    style={({ pressed }) => [
                      styles.primaryButton,
                      { backgroundColor: theme.primary },
                      (pressed || scheduleModalSaving) && styles.pressed,
                    ]}>
                    <ThemedText type="smallBold" style={{ color: theme.primaryText }}>
                      {scheduleModalSaving
                        ? 'Menyimpan...'
                        : scheduleModalEditing
                          ? 'Simpan Perubahan'
                          : 'Buat Jadwal'}
                    </ThemedText>
                  </Pressable>
                </View>
              </ThemedView>
            ) : null}
          </View>
        </Modal>

        {/* ==================== Modal: konfirmasi hapus ==================== */}
        <Modal
          visible={
            !!labDeleteTarget ||
            !!roomDeleteTarget ||
            !!courseDeleteTarget ||
            !!memberDeleteTarget
          }
          transparent
          animationType="fade"
          onRequestClose={() => {
            setLabDeleteTarget(null);
            setRoomDeleteTarget(null);
            setCourseDeleteTarget(null);
            setMemberDeleteTarget(null);
          }}>
          <View style={styles.confirmBackdrop}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => {
                setLabDeleteTarget(null);
                setRoomDeleteTarget(null);
                setCourseDeleteTarget(null);
                setMemberDeleteTarget(null);
              }}
            />

            <ThemedView
              style={[
                styles.confirmCard,
                { backgroundColor: '#FAF7F2', borderColor: theme.glassBorder },
              ]}>
              <ScrollView
                style={styles.confirmScroll}
                contentContainerStyle={styles.confirmScrollContent}
                showsVerticalScrollIndicator>
                <ThemedText type="subtitle" style={styles.confirmTitle}>
                {memberDeleteTarget
                  ? `Keluarkan ${memberDeleteTarget.role === 'asprak' ? 'Asprak' : 'Praktikan'}?`
                  : courseDeleteTarget
                    ? 'Hapus Mata Kuliah?'
                    : roomDeleteTarget && roomDeleteBlocked
                      ? 'Tidak Dapat Dihapus'
                      : 'Hapus Data?'}
              </ThemedText>

              <ThemedText type="small" themeColor="textSecondary">
                {memberDeleteTarget
                  ? `${memberDeleteTarget.name} (${memberDeleteTarget.identityNumber}) akan dikeluarkan dari lab ini. Data presensi tidak terpengaruh.`
                  : courseDeleteTarget
                    ? `Mata kuliah "${courseDeleteTarget.name}" akan dihapus dari pilihan. Lab kelas yang sudah dibuat tidak ikut terhapus.`
                    : roomDeleteTarget
                      ? roomDeleteBlocked
                        ? `"${roomDeleteTarget.name}" masih dipakai ${roomDeleteUsage} jadwal praktikum. Pindahkan atau hapus jadwal tersebut lebih dulu agar presensi tidak kehilangan lokasi.`
                        : `Ruang "${roomDeleteTarget.name}" akan dihapus permanen. Tindakan ini tidak dapat dibatalkan.`
                      : labDeleteTarget
                        ? `Lab "${labDeleteTarget.name}" pada ${labDeleteTarget.course} kelas ${labDeleteTarget.className} akan dihapus permanen.`
                        : ''}
              </ThemedText>

              <View style={styles.confirmActions}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setLabDeleteTarget(null);
                    setRoomDeleteTarget(null);
                    setCourseDeleteTarget(null);
                    setMemberDeleteTarget(null);
                  }}
                  style={({ pressed }) => [
                    styles.cancelButton,
                    { backgroundColor: theme.glassInput, borderColor: theme.glassBorder },
                    pressed && styles.pressed,
                  ]}>
                  <ThemedText type="smallBold">
                    {roomDeleteTarget && roomDeleteBlocked ? 'Mengerti' : 'Batal'}
                  </ThemedText>
                </Pressable>

                {roomDeleteTarget && roomDeleteBlocked ? null : (
                  <Pressable
                    accessibilityRole="button"
                    disabled={labDeleting || roomDeleting}
                    onPress={() => {
                      if (memberDeleteTarget) void handleRemoveMember();
                      else if (courseDeleteTarget) void handleCourseDelete();
                      else if (labDeleteTarget) void handleLabDelete();
                      else if (roomDeleteTarget) void handleRoomDelete();
                    }}
                    style={({ pressed }) => [
                      styles.confirmDeleteButton,
                      { backgroundColor: theme.danger },
                      (pressed || labDeleting || roomDeleting) && styles.pressed,
                    ]}>
                    <ThemedText type="smallBold" style={{ color: '#FFFFFF' }}>
                      {labDeleting || roomDeleting ? 'Menghapus...' : 'Ya, Hapus'}
                    </ThemedText>
                  </Pressable>
                )}
              </View>
              </ScrollView>
            </ThemedView>
          </View>
        </Modal>
      </SafeAreaView>
    </View>
  );
}

function DetailRow({
  label,
  value,
  last = false,
}: {
  label: string;
  value: string;
  last?: boolean;
}) {
  return (
    <View style={[styles.detailRow, !last && styles.detailRowBorder]}>
      <ThemedText type="small" themeColor="textSecondary">
        {label}
      </ThemedText>
      <ThemedText type="smallBold" style={styles.detailValue}>
        {value}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: AslabTokens.canvas,
  },
  safeArea: {
    flex: 1,
  },
  content: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    gap: Spacing.three,
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    backgroundColor: '#C9EFA8',
    borderWidth: 1.5,
    borderColor: '#7FBF5A',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 16,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: AslabTokens.surfaceMuted,
    borderRadius: 999,
    padding: 4,
    gap: 4,
  },
  tabButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 999,
  },
  tabButtonActive: {
    backgroundColor: AslabTokens.primary,
    shadowColor: '#242B18',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 6,
    elevation: 2,
  },
  tabButtonText: {
    fontFamily: Fonts.semiBold,
    fontSize: 12,
    color: AslabTokens.inkMuted,
  },
  tabButtonTextActive: {
    fontFamily: Fonts.bold,
    color: '#FFFFFF',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    backgroundColor: AslabTokens.surface,
    borderRadius: 999,
    paddingHorizontal: Spacing.three + 2,
    paddingVertical: Platform.OS === 'ios' ? Spacing.two + 2 : 6,
    shadowColor: '#242B18',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    fontFamily: Fonts.regular,
    color: AslabTokens.ink,
    paddingVertical: 4,
  },
  searchClear: {
    paddingHorizontal: Spacing.one,
    paddingVertical: Spacing.half,
  },
  headingBlock: {
    gap: 2,
  },
  heading: {
    fontFamily: Fonts.bold,
    fontSize: 18,
    lineHeight: 24,
    color: AslabTokens.ink,
  },
  toolbarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  addButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one,
    backgroundColor: AslabTokens.primary,
    paddingHorizontal: Spacing.three,
    paddingVertical: 11,
    borderRadius: 999,
    shadowColor: AslabTokens.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
    elevation: 3,
  },
  addButtonText: {
    fontFamily: Fonts.bold,
    fontSize: 12,
    color: '#FFFFFF',
  },
  secondaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one + 2,
    backgroundColor: AslabTokens.surface,
    paddingHorizontal: Spacing.three + 2,
    paddingVertical: 11,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: AslabTokens.borderSubtle,
  },
  secondaryButtonText: {
    fontFamily: Fonts.bold,
    fontSize: 12,
    color: AslabTokens.primary,
  },
  list: {
    gap: Spacing.three,
  },
  courseBlock: {
    gap: Spacing.two,
  },
  courseHeaderBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  courseTitle: {
    fontFamily: Fonts.bold,
    fontSize: 15,
    color: AslabTokens.ink,
  },
  courseClassCountPill: {
    backgroundColor: AslabTokens.surfaceSoft,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
  },
  courseClassCountText: {
    fontFamily: Fonts.semiBold,
    fontSize: 11,
    color: AslabTokens.primary,
  },
  classCard: {
    padding: Spacing.three,
    borderRadius: 20,
    backgroundColor: AslabTokens.surface,
    gap: Spacing.two + 2,
    shadowColor: '#242B18',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },
  classHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  classTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  classBadgeIcon: {
    width: 28,
    height: 28,
    borderRadius: 10,
    backgroundColor: AslabTokens.surfaceSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  classTitle: {
    fontFamily: Fonts.bold,
    fontSize: 14,
    color: AslabTokens.ink,
  },
  classCountText: {
    fontFamily: Fonts.medium,
    fontSize: 12,
    color: AslabTokens.inkMuted,
  },
  labPillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  labPill: {
    minWidth: 72,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 14,
    backgroundColor: AslabTokens.surfaceSoft,
  },
  labPillText: {
    fontFamily: Fonts.bold,
    fontSize: 13,
    color: AslabTokens.primary,
  },
  labPillMeta: {
    fontFamily: Fonts.medium,
    fontSize: 10,
    color: AslabTokens.inkMuted,
  },
  roomCard: {
    padding: Spacing.three,
    borderRadius: 22,
    backgroundColor: AslabTokens.surface,
    gap: Spacing.two + 4,
    shadowColor: '#242B18',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },
  roomTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 2,
  },
  roomIconBox: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: AslabTokens.surfaceSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  labName: {
    fontFamily: Fonts.bold,
    fontSize: 15,
    lineHeight: 20,
    color: AslabTokens.ink,
  },
  roomDesc: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    color: AslabTokens.inkMuted,
  },
  radiusPill: {
    backgroundColor: AslabTokens.surfaceSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  radiusPillText: {
    fontFamily: Fonts.bold,
    fontSize: 11,
    color: AslabTokens.primary,
  },
  labCardMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.three,
    backgroundColor: AslabTokens.canvas,
    paddingVertical: 9,
    paddingHorizontal: Spacing.three,
    borderRadius: 14,
  },
  labCardMetaItem: {
    gap: 1,
    flexGrow: 1,
    flexBasis: 130,
  },
  metaLabel: {
    fontFamily: Fonts.regular,
    fontSize: 10,
    color: AslabTokens.inkMuted,
  },
  metaValue: {
    fontFamily: Fonts.semiBold,
    fontSize: 12,
    color: AslabTokens.ink,
  },
  cardActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  detailAction: {
    paddingVertical: 8,
    paddingHorizontal: Spacing.three + 2,
    borderRadius: 999,
    backgroundColor: AslabTokens.surfaceMuted,
  },
  detailActionText: {
    fontFamily: Fonts.bold,
    fontSize: 12,
    color: AslabTokens.ink,
  },
  editAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 8,
    paddingHorizontal: Spacing.three + 4,
    borderRadius: 999,
    backgroundColor: AslabTokens.primary,
  },
  editActionText: {
    fontFamily: Fonts.bold,
    fontSize: 12,
    color: '#FFFFFF',
  },
  emptyBox: {
    backgroundColor: AslabTokens.surface,
    padding: Spacing.four,
    borderRadius: 20,
    gap: Spacing.one,
    alignItems: 'center',
  },
  emptyTitle: {
    fontFamily: Fonts.bold,
    fontSize: 15,
    color: AslabTokens.ink,
  },
  emptyText: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 18,
    color: AslabTokens.inkMuted,
    textAlign: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(18, 22, 12, 0.48)',
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '85%',
    flexShrink: 1,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingTop: Spacing.three,
    paddingHorizontal: Spacing.four,
    gap: Spacing.two,
  },
  handlePressable: {
    width: 64,
    height: 32,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
  },
  handle: {
    width: 44,
    height: 4,
    borderRadius: 3,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
  },
  sheetTitle: {
    fontSize: 17,
    lineHeight: 23,
  },
  closeChip: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: 999,
    borderWidth: 1,
  },
  sheetScroll: {
    flexShrink: 1,
  },
  sheetBody: {
    flexGrow: 0,
    flexShrink: 1,
  },
  sheetBodyContent: {
    gap: Spacing.two,
    paddingBottom: Spacing.two,
  },
  sheetScrollContent: {
    gap: Spacing.two,
    paddingVertical: Spacing.two,
  },
  infoCard: {
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: Spacing.three,
  },
  detailRow: {
    paddingVertical: Spacing.two,
    gap: 2,
  },
  detailRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(200, 185, 149, 0.45)',
  },
  detailValue: {
    fontSize: 13,
  },
  sheetActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Spacing.two,
    paddingTop: Spacing.two,
  },
  deleteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    paddingVertical: 10,
    paddingHorizontal: Spacing.three,
    borderRadius: 999,
    borderWidth: 1,
  },
  primaryButton: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    paddingHorizontal: Spacing.four,
    borderRadius: 999,
  },
  cancelButton: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    paddingHorizontal: Spacing.four,
    borderRadius: 999,
    borderWidth: 1,
  },
  confirmDeleteButton: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    paddingHorizontal: Spacing.four,
    borderRadius: 999,
  },
  formBody: {
    gap: Spacing.three,
    paddingVertical: Spacing.two,
  },
  formGroup: {
    gap: Spacing.one,
  },
  formLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  formInput: {
    borderWidth: 1,
    borderColor: AslabTokens.borderSubtle,
    borderRadius: 14,
    paddingHorizontal: Spacing.three,
    paddingVertical: Platform.OS === 'ios' ? Spacing.two + 2 : Spacing.one + 4,
    fontSize: 14,
    fontFamily: Fonts.regular,
  },
  dropdownField: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 2,
  },
  inlineLink: {
    alignSelf: 'flex-start',
    paddingVertical: Spacing.half,
  },
  fieldHint: {
    fontSize: 11,
    marginBottom: 2,
  },
  fieldNote: {
    fontSize: 11,
    lineHeight: 16,
  },
  gpsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    paddingHorizontal: Spacing.two + 2,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  coordinateRow: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  presetChip: {
    paddingHorizontal: Spacing.three,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  rowList: {
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  rowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  rowNumber: {
    width: 18,
    fontSize: 12,
  },
  rowRemove: {
    padding: Spacing.one,
  },
  rowActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  rowIconButton: {
    padding: Spacing.one,
  },
  memberRowAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: Spacing.two + 2,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  moveRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(200, 185, 149, 0.45)',
  },
  moveBadge: {
    paddingHorizontal: Spacing.two,
    paddingVertical: 2,
    borderRadius: 999,
  },
  moveSummary: {
    borderWidth: 1,
    borderRadius: 16,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  moveSummaryRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.three,
  },
  memberSection: {
    gap: Spacing.two,
    borderWidth: 1,
    borderColor: AslabTokens.borderSubtle,
    borderRadius: 18,
    padding: Spacing.three,
    backgroundColor: '#FFFFFF',
  },
  memberSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  memberActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
  memberAddButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: Spacing.two + 2,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  memberList: {
    maxHeight: 220,
  },
  memberCandidateList: {
    maxHeight: 200,
  },
  memberListContent: {
    gap: Spacing.one,
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.one,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(200, 185, 149, 0.45)',
  },
  memberCandidateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: 14,
    borderWidth: 1,
  },
  modeSwitch: {
    flexDirection: 'row',
    backgroundColor: AslabTokens.surfaceMuted,
    borderRadius: 999,
    padding: 4,
    gap: 4,
  },
  pasteInput: {
    minHeight: 120,
    borderWidth: 1,
    borderColor: AslabTokens.borderSubtle,
    borderRadius: 14,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 13,
    fontFamily: Fonts.mono,
    textAlignVertical: 'top',
  },
  noticeBox: {
    padding: Spacing.three,
    borderRadius: 12,
    borderWidth: 1,
  },
  bulkPanel: {
    borderWidth: 1.5,
    borderRadius: 16,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  bulkNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one + 2,
    backgroundColor: '#C9EFA8',
    borderWidth: 1.5,
    borderColor: '#7FBF5A',
    borderRadius: 12,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  bulkPanelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  bulkClear: {
    paddingHorizontal: Spacing.two,
    paddingVertical: 2,
  },
  bulkSummaryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  bulkList: {
    maxHeight: 300,
  },
  bulkListContent: {
    gap: Spacing.two,
  },
  bulkRow: {
    borderWidth: 1,
    borderRadius: 12,
    padding: Spacing.two + 2,
    gap: Spacing.one,
  },
  bulkRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  bulkRowNo: {
    width: 20,
    fontSize: 10,
  },
  bulkStatusPill: {
    paddingHorizontal: Spacing.two,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  bulkRowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  bulkAction: {
    paddingHorizontal: Spacing.two + 2,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
  },
  bulkAcceptAll: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one,
    paddingVertical: Spacing.two,
    borderRadius: 12,
  },
  memberErrorScroll: {
    maxHeight: 120,
  },
  courseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: 14,
    borderWidth: 1,
  },
  addRowButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one,
    paddingVertical: Spacing.two,
    borderRadius: 999,
    borderWidth: 1,
    borderStyle: 'dashed',
    marginTop: Spacing.one,
  },
  templateRow: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  templateButton: {
    flex: 1,
    borderStyle: 'solid',
    borderWidth: 1,
  },
  errorBox: {
    padding: Spacing.three,
    borderRadius: 14,
    borderWidth: 1,
  },
  pickerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(18, 22, 12, 0.52)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.four,
  },
  pickerCard: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '80%',
    flexShrink: 1,
    borderRadius: 24,
    borderWidth: 1,
    padding: Spacing.four,
    gap: Spacing.two,
  },
  pickerScroll: {
    flexShrink: 1,
  },
  pickerList: {
    gap: Spacing.two,
    paddingVertical: Spacing.one,
  },
  pickerOption: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 2,
    borderRadius: 14,
    borderWidth: 1,
  },
  confirmBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(18, 22, 12, 0.52)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.four,
  },
  confirmCard: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '80%',
    flexShrink: 1,
    borderRadius: 24,
    borderWidth: 1,
    padding: Spacing.four,
    gap: Spacing.three,
  },
  confirmTitle: {
    fontSize: 19,
    lineHeight: 24,
  },
  confirmScroll: {
    flexShrink: 1,
  },
  confirmScrollContent: {
    gap: Spacing.three,
  },
  confirmActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Spacing.two,
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  pressed: {
    opacity: 0.78,
  },
});
