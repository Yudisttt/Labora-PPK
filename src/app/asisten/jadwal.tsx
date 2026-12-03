import { createSession } from '@/services/sessions';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { router } from 'expo-router';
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

import { BackButton } from '@/components/back-button';
import { DashboardCapsule } from '@/components/dashboard-ui';
import { PaginatedCards } from '@/components/paginated-cards';
import { SessionStatusBadge } from '@/components/session-status-badge';
import { StyledSearchBar } from '@/components/styled-search-bar';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Fonts, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { listenParticipants, type ClassParticipant } from '@/services/practicum-data';
import { useApp } from '@/state/app-context';
import type {
  AttendanceRecord,
  Schedule,
  Session,
  SessionStatus,
  User,
} from '@/types';
import {
  formatDate,
  formatDateTimeWithSeconds,
  formatTimeWithSeconds,
} from '@/utils/format';
import {
  getPracticumWindowState,
  getSessionButtonLabel,
} from '@/utils/practicum-window';

type TabMode = 'jadwal' | 'rekap';
type StatusFilter = 'all' | SessionStatus;

type ConfirmActionState = {
  type: 'open' | 'close' | 'reopen';
  session: Session;
  schedule: Schedule;
} | null;

export default function AsistenJadwalScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const {
    currentUser,
    users,
    schedules,
    attendance,
    myLabGroups,
    myLabMemberships,
    labMembers,
    openSession,
    closeSession,
    getUser,
    getSchedule,
    getSessionsForSchedule,
  } = useApp();
  const [classParticipants, setClassParticipants] = useState<ClassParticipant[]>([]);

  useEffect(() => listenParticipants(setClassParticipants, () => {}), []);

  // Navigation & Filter States
  const [activeTab, setActiveTab] = useState<TabMode>('jadwal');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterModalVisible, setFilterModalVisible] = useState(false);
  const assistantId = currentUser?.id;
  const [participants, setParticipants] = useState<ClassParticipant[]>([]);
  useEffect(() => listenParticipants(
    setParticipants,
    () => showToast('Daftar anggota kelas gagal dimuat. Muat ulang halaman lalu coba lagi.'),
  ), []);
  const assignedLabGroups = useMemo(() => {
    const assignedIds = new Set(
      myLabMemberships
        .filter((member) => member.role === 'asprak')
        .map((member) => member.labGroupId),
    );
    return myLabGroups.filter((group) => assignedIds.has(group.id));
  }, [myLabGroups, myLabMemberships]);
  const assignedSchedules = useMemo(() => {
    const assignedIds = new Set(assignedLabGroups.map((group) => group.id));
    return schedules.filter(
      (schedule) =>
        schedule.assistantId === assistantId ||
        (typeof schedule.labGroupId === 'string' && assignedIds.has(schedule.labGroupId)),
    );
  }, [assignedLabGroups, assistantId, schedules]);


  // Modal Detail States
  const [selectedSchedule, setSelectedSchedule] = useState<Schedule | null>(
    null,
  );

  // Global Rekap Tab States
  const [rekapSelectedScheduleId, setRekapSelectedScheduleId] =
    useState<string>('all');
  const [rekapSearchPraktikan, setRekapSearchPraktikan] = useState('');
  const [rekapSearchQuery, setRekapSearchQuery] = useState('');
  const [rekapFilterOpen, setRekapFilterOpen] = useState(false);
  const [expandedRekapScheduleId, setExpandedRekapScheduleId] =
    useState<string | null>(null);

  // Confirmation & Feedback States
  const [confirmAction, setConfirmAction] = useState<ConfirmActionState>(null);
  const [feedbackToast, setFeedbackToast] = useState<string | null>(null);
  const [reportModalText, setReportModalText] = useState<string | null>(null);
  // Quick Stats
  const openSessionsCount = assignedSchedules.filter(
    (schedule) => getSessionsForSchedule(schedule.id)[0]?.status === 'open',
  ).length;
  const closedSessionsCount = assignedSchedules.filter(
    (schedule) => getSessionsForSchedule(schedule.id)[0]?.status === 'closed',
  ).length;
  const scheduledSessionsCount =
    assignedSchedules.length - openSessionsCount - closedSessionsCount;
  function showToast(message: string) {
    setFeedbackToast(message);
    setTimeout(() => {
      setFeedbackToast(null);
    }, 3500);
  }

  function getSessionActionError(error: unknown, action: string) {
    const code =
      error instanceof Error && 'code' in error
        ? String(error.code)
        : '';

    if (code === 'permission-denied' || code === 'firestore/permission-denied') {
      return 'Firebase menolak akses. Publikasikan aturan dari firestore.rules di Firebase Console, lalu coba lagi.';
    }

    if (code === 'not-found') {
      return 'Dokumen sesi belum ada. Tekan “Buat Sesi” terlebih dahulu.';
    }

    return error instanceof Error
      ? `${action}: ${error.message}`
      : `${action}. Periksa koneksi lalu coba lagi.`;
  }

  // Filter schedules based on status and search query, then sort so today's / nearest sessions appear first
  const filteredSchedules = useMemo(() => {
    const now = new Date();
    const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    return schedules
      .filter((schedule) => {
        const session = getSessionsForSchedule(schedule.id)[0];

        if (
          statusFilter !== 'all' &&
          (session?.status ?? 'scheduled') !== statusFilter
        ) {
          return false;
        }

        if (searchQuery.trim()) {
          const query = searchQuery.toLowerCase();
          const matchesPraktikum = schedule.praktikum
            .toLowerCase()
            .includes(query);
          const matchesKelas = schedule.kelas.toLowerCase().includes(query);
          const matchesRuang = schedule.ruang.toLowerCase().includes(query);
          if (!matchesPraktikum && !matchesKelas && !matchesRuang) {
            return false;
          }
        }

        return true;
      })
      .sort((a, b) => {
        const sessionA = getSessionsForSchedule(a.id)[0];
        const sessionB = getSessionsForSchedule(b.id)[0];
        const openA = sessionA?.status === 'open' ? 0 : 1;
        const openB = sessionB?.status === 'open' ? 0 : 1;
        if (openA !== openB) return openA - openB;

        const dateA = a.date.slice(0, 10);
        const dateB = b.date.slice(0, 10);
        const isPastA = dateA < todayKey ? 1 : 0;
        const isPastB = dateB < todayKey ? 1 : 0;
        if (isPastA !== isPastB) return isPastA - isPastB;

        if (isPastA === 0) {
          return dateA.localeCompare(dateB) || a.startTime.localeCompare(b.startTime);
        }
        return dateB.localeCompare(dateA) || b.startTime.localeCompare(a.startTime);
      });
  }, [
    assignedSchedules,
    getSessionsForSchedule,
    searchQuery,
    statusFilter,
  ]);

  // Session action handlers
  function handleOpenSession(session: Session, schedule: Schedule) {
    // Tutup modal detail agar hanya satu modal yang tampil
    setSelectedSchedule(null);
    setConfirmAction({
      type: session.status === 'closed' ? 'reopen' : 'open',
      session,
      schedule,
    });
  }

  function handleCloseSession(session: Session, schedule: Schedule) {
    // Tutup modal detail 
    setSelectedSchedule(null);
    setConfirmAction({
      type: 'close',
      session,
      schedule,
    });
  }

  async function handleCreateSession(scheduleId: string) {
    try {
      await createSession(scheduleId);
      showToast(
        'Sesi berhasil dibuat. Tekan "Buka Sesi Presensi" untuk memulai presensi.',
      );
    } catch (error) {
      showToast(getSessionActionError(error, 'Gagal membuat sesi'));
    }
  }

  async function executeConfirmedAction() {
    if (!confirmAction) return;

    const { type, session, schedule } = confirmAction;

    try {
      if (type === 'open' || type === 'reopen') {
        await openSession(session.id);
        showToast(
          type === 'open'
            ? `Sesi ${schedule.praktikum} (${schedule.kelas}) berhasil dibuka! Praktikan kini dapat melakukan presensi.`
            : `Sesi ${schedule.praktikum} (${schedule.kelas}) berhasil dibuka kembali.`,
        );
      } else if (type === 'close') {
        await closeSession(session.id);
        showToast(
          `Sesi ${schedule.praktikum} (${schedule.kelas}) berhasil ditutup. Praktikan tidak dapat lagi presensi.`,
        );
      }
    } catch (error) {
      showToast(getSessionActionError(error, 'Gagal memperbarui sesi'));
    } finally {
      setConfirmAction(null);
    }
  }


  // Kelompokkan presensi per sesi 
  const attendanceBySessionId = useMemo(() => {
    const grouped = new Map<string, AttendanceRecord[]>();

    attendance.forEach((record) => {
      const existing = grouped.get(record.sessionId);

      if (existing) {
        existing.push(record);
      } else {
        grouped.set(record.sessionId, [record]);
      }
    });

    return grouped;
  }, [attendance]);

  function resolveLabGroupIdForSchedule(schedule: Schedule | undefined): string | undefined {
    if (!schedule) return undefined;
    if (schedule.labGroupId) return schedule.labGroupId;
    const normalizedCourse = schedule.praktikum.trim().toLocaleLowerCase();
    const normalizedKelas = schedule.kelas.trim().toLocaleLowerCase();
    return assignedLabGroups.find((group) => {
      if (group.course.trim().toLocaleLowerCase() !== normalizedCourse) return false;
      const targetName = `${group.name} (${group.className})`.trim().toLocaleLowerCase();
      return (
        normalizedKelas === targetName ||
        normalizedKelas === group.className.trim().toLocaleLowerCase() ||
        normalizedKelas === group.name.trim().toLocaleLowerCase()
      );
    })?.id;
  }

  function getSchedulePraktikan(schedule: Schedule | undefined): User[] {
    if (!schedule) return [];

    const labGroupId = resolveLabGroupIdForSchedule(schedule);
    if (labGroupId) {
      return labMembers
        .filter(
          (member) =>
            member.labGroupId === labGroupId && member.role === 'praktikan',
        )
        .map((member) => {
          const existing = users.find((user) => user.id === member.userId);
          return (
            existing ?? {
              id: member.userId,
              name: member.name,
              role: 'praktikan' as const,
              identityNumber: member.identityNumber,
              program: '-',
            }
          );
        })
        .sort((a, b) => a.name.localeCompare(b.name));
    }

    if (schedule.classId) {
      return classParticipants
        .filter((item) => item.classId === schedule.classId)
        .map((item) => users.find((user) => user.id === item.userId))
        .filter((user): user is User => user?.role === 'praktikan')
        .sort((a, b) => a.name.localeCompare(b.name));
    }

    return [];
  }

  // Build attendance data for a given session
  function getSessionAttendanceData(session: Session, schedule?: Schedule) {
    const sessionRecords = attendanceBySessionId.get(session.id) ?? [];
    const targetSchedule = schedule ?? getSchedule(session.scheduleId);
    const enrolledPraktikan = getSchedulePraktikan(targetSchedule);
    const enrolledById = new Map(enrolledPraktikan.map((user) => [user.id, user]));

    sessionRecords.forEach((record) => {
      if (!enrolledById.has(record.userId)) {
        const user = users.find((item) => item.id === record.userId);
        if (user?.role === 'praktikan') {
          enrolledById.set(user.id, user);
        }
      }
    });

    const sessionPraktikan = [...enrolledById.values()].sort((a, b) =>
      a.name.localeCompare(b.name),
    );

    const recordByUserId = new Map<string, AttendanceRecord>();

    sessionRecords.forEach((record) => {
      recordByUserId.set(record.userId, record);
    });

    const attendedUsers: { user: User; checkedInAt: string }[] = [];
    const excusedUsers: { user: User; excusedAt: string | null }[] = [];
    const absentUsers: User[] = [];

    sessionPraktikan.forEach((praktikan) => {
      const record = recordByUserId.get(praktikan.id);
      if (record?.status === 'present' && record.checkedInAt) {
        attendedUsers.push({
          user: praktikan,
          checkedInAt: record.checkedInAt,
        });
      } else if (record?.status === 'excused') {
        excusedUsers.push({ user: praktikan, excusedAt: record.excusedAt });
      } else {
        absentUsers.push(praktikan);
      }
    });

    const totalStudents = sessionPraktikan.length;
    const attendedCount = attendedUsers.length;
    const excusedCount = excusedUsers.length;
    const coveragePercent =
      totalStudents > 0
        ? Math.round(((attendedCount + excusedCount) / totalStudents) * 100)
        : 0;
    const percentage =
      totalStudents > 0
        ? Math.round((attendedCount / totalStudents) * 100)
        : 0;

    return {
      attendedUsers,
      excusedUsers,
      absentUsers,
      attendedCount,
      excusedCount,
      coveragePercent,
      totalStudents,
      percentage,
    };
  }

  // Generate structured report text for export/copy
  function generateReportText(schedule: Schedule, session: Session) {
    const {
      attendedUsers,
      excusedUsers,
      absentUsers,
      attendedCount,
      totalStudents,
      percentage,
    } = getSessionAttendanceData(session, schedule);

    const assistant = getUser(schedule.assistantId);
    const sessionStatusLabel =
      session.status === 'open'
        ? 'DIBUKA (Aktif)'
        : session.status === 'closed'
          ? 'DITUTUP (Selesai)'
          : 'TERJADWAL (Belum Dibuka)';

    const lines = [
      '========================================',
      '     REKAP PRESENSI PRAKTIKUM LABORA',
      '========================================',
      `Mata Praktikum : ${schedule.praktikum}`,
      `Kelas          : ${schedule.kelas}`,
      `Ruang          : ${schedule.ruang}`,
      `Tanggal        : ${formatDate(schedule.date)}`,
      `Waktu          : ${schedule.startTime} - ${schedule.endTime} WIB`,
      `Asisten Pengampu: ${assistant?.name ?? '-'}`,
      `Status Sesi    : ${sessionStatusLabel}`,
      session.openedAt
        ? `Waktu Dibuka   : ${formatDateTimeWithSeconds(session.openedAt)} WIB`
        : null,
      session.closedAt
        ? `Waktu Ditutup  : ${formatDateTimeWithSeconds(session.closedAt)} WIB`
        : null,
      '----------------------------------------',
      `RINGKASAN: ${attendedCount} hadir · ${excusedUsers.length} izin · ${absentUsers.length} belum hadir dari ${totalStudents} mahasiswa (${percentage}% hadir)`,
      '----------------------------------------',
      '',
      `DAFTAR HADIR (${attendedUsers.length}):`,
      attendedUsers.length === 0
        ? '  (Belum ada praktikan yang presensi)'
        : attendedUsers
            .map(
              (item, idx) =>
                `  ${idx + 1}. ${item.user.name} (${item.user.identityNumber}) - Hadir pukul ${formatTimeWithSeconds(item.checkedInAt)} WIB`,
            )
            .join('\n'),
      '',
      `DAFTAR IZIN DISETUJUI (${excusedUsers.length}):`,
      excusedUsers.length === 0
        ? '  (Belum ada izin yang disetujui)'
        : excusedUsers
            .map(
              (item, idx) =>
                `  ${idx + 1}. ${item.user.name} (${item.user.identityNumber})${item.excusedAt ? ` - Disetujui ${formatDateTimeWithSeconds(item.excusedAt)} WIB` : ''}`,
            )
            .join('\n'),
      '',
      `DAFTAR BELUM HADIR (${absentUsers.length}):`,
      absentUsers.length === 0
        ? '  (Semua praktikan telah hadir)'
        : absentUsers
            .map(
              (user, idx) =>
                `  ${idx + 1}. ${user.name} (${user.identityNumber})`,
            )
            .join('\n'),
      '',
      '========================================',
      `Dicetak pada: ${formatDateTimeWithSeconds(new Date().toISOString())} WIB`,
      '========================================',
    ];

    return lines.filter((l) => l !== null).join('\n');
  }

  function handleCopyReport(schedule: Schedule, session: Session) {
    const text = generateReportText(schedule, session);

    if (
      Platform.OS === 'web' &&
      typeof navigator !== 'undefined' &&
      navigator.clipboard
    ) {
      navigator.clipboard
        .writeText(text)
        .then(() => {
          showToast('Rekap presensi berhasil disalin ke clipboard!');
        })
        .catch(() => {
          setReportModalText(text);
        });
    } else {
      setReportModalText(text);
      showToast('Teks rekap presensi siap dilihat/disalin');
    }
  }

  // Active session for modal
  const activeModalSession = selectedSchedule
    ? getSessionsForSchedule(selectedSchedule.id)[0]
    : null;

  const dashboardShortcuts: {
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
    onPress: () => void;
  }[] = [
    { label: 'Perizinan', icon: 'document-text-outline', onPress: () => router.push('/asisten/izin') },
    { label: 'Jadwal', icon: 'calendar-outline', onPress: () => router.push('/asisten/kelola-jadwal') },
    { label: 'Kelola Data', icon: 'folder-open-outline', onPress: () => router.push('/asisten/kelola-data') },
    { label: 'Peta', icon: 'map-outline', onPress: () => router.push('/asisten/peta') },
    { label: 'Presensi', icon: 'finger-print-outline', onPress: () => router.push('/asisten/presensi') },
    {
      label: 'Rekap Presensi',
      icon: 'stats-chart-outline',
      onPress: () => setActiveTab('rekap'),
    },
  ];

  const statusFilterOptions: {
    value: StatusFilter;
    label: string;
    count: number;
  }[] = [
    { value: 'all', label: 'Semua Status', count: assignedSchedules.length },
    { value: 'open', label: 'Dibuka', count: openSessionsCount },
    { value: 'scheduled', label: 'Terjadwal', count: scheduledSessionsCount },
    { value: 'closed', label: 'Ditutup', count: closedSessionsCount },
  ];

  const rekapSearchKey = rekapSearchPraktikan.trim().toLowerCase();
  const rekapMatchesSearch = (name: string, identityNumber: string) =>
    !rekapSearchKey ||
    name.toLowerCase().includes(rekapSearchKey) ||
    identityNumber.toLowerCase().includes(rekapSearchKey);

  const rekapQueryKey = rekapSearchQuery.trim().toLowerCase();
  const rekapMatchesQuery = (praktikum: string, ruang: string) =>
    !rekapQueryKey ||
    praktikum.toLowerCase().includes(rekapQueryKey) ||
    ruang.toLowerCase().includes(rekapQueryKey);

  const visibleRekapRows = assignedSchedules
    .filter((schedule) =>
      rekapSelectedScheduleId === 'all'
        ? true
        : schedule.id === rekapSelectedScheduleId,
    )
    .filter((schedule) =>
      rekapMatchesQuery(schedule.praktikum, schedule.ruang),
    )
    .flatMap((schedule) => {
      const session = getSessionsForSchedule(schedule.id)[0];
      if (!session) return [];

      const data = getSessionAttendanceData(session, schedule);

      return [
        {
          schedule,
          session,
          ...data,
          attended: data.attendedUsers.filter((item) =>
            rekapMatchesSearch(item.user.name, item.user.identityNumber),
          ),
          excused: data.excusedUsers.filter((item) =>
            rekapMatchesSearch(item.user.name, item.user.identityNumber),
          ),
          absent: data.absentUsers.filter((user) =>
            rekapMatchesSearch(user.name, user.identityNumber),
          ),
        },
      ];
    });

  const expandedRekapRow = expandedRekapScheduleId
    ? visibleRekapRows.find(
        (row) => row.schedule.id === expandedRekapScheduleId,
      )
    : undefined;

  const averagePresencePercent =
    visibleRekapRows.length === 0
      ? 0
      : Math.round(
          visibleRekapRows.reduce((total, row) => total + row.percentage, 0) /
            visibleRekapRows.length,
        );

  return (
    <ThemedView style={styles.screen}>
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingBottom: insets.bottom + 128 },
          ]}
          keyboardShouldPersistTaps="handled">
          {/* Feedback Toast */}
          {feedbackToast ? (
            <View
              style={[
                styles.feedbackToast,
                {
                  backgroundColor: theme.primary,
                  borderColor: theme.border,
                },
              ]}>
              <ThemedText style={styles.feedbackToastText}>
                {feedbackToast}
              </ThemedText>
            </View>
          ) : null}

          {activeTab === 'jadwal' ? (
            <>
              {/* Top Big Capsule Container Asisten */}
              <DashboardCapsule
                title="Manajemen Praktikum"
                subtitle="Kelola sesi dan presensimu hari ini"
              />

              <View style={styles.shortcutGrid}>
                {dashboardShortcuts.map((shortcut) => (
                  <Pressable
                    key={shortcut.label}
                    accessibilityRole="button"
                    onPress={shortcut.onPress}
                    style={({ pressed }) => [
                      styles.shortcutTile,
                      {
                        backgroundColor: '#FFFFFF',
                        borderColor: theme.glassBorderHighlight,
                        shadowColor: theme.primary,
                      },
                      pressed && styles.pressed,
                    ]}>
                    <View style={styles.quickIconCircle}>
                      <Ionicons
                        name={shortcut.icon}
                        size={21}
                        color={theme.primary}
                      />
                    </View>
                    <ThemedText
                      type="smallBold"
                      numberOfLines={2}
                      style={{ color: theme.text, textAlign: 'center' }}>
                      {shortcut.label}
                    </ThemedText>
                  </Pressable>
                ))}
              </View>
            </>
          ) : (
            <BackButton onPress={() => setActiveTab('jadwal')} />
          )}

          {/* ============================================================== */}
          {/* TAB 1: JADWAL & KONTROL SESI (SRS-04 & SRS-05)                  */}
          {/* ============================================================== */}
          {activeTab === 'jadwal' && (
            <View style={styles.tabContent}>
              {/* Search & Filter Controls */}
              <View style={styles.searchFilterRow}>
                <StyledSearchBar
                  style={styles.searchBar}
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  placeholder="Cari praktikum / kelas"
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    statusFilter === 'all'
                      ? 'Buka filter jadwal'
                      : `Filter jadwal aktif: ${statusFilterOptions.find((option) => option.value === statusFilter)?.label}`
                  }
                  accessibilityState={{ expanded: filterModalVisible }}
                  onPress={() => setFilterModalVisible(true)}
                  style={({ pressed }) => [
                    styles.filterButton,
                    {
                      backgroundColor:
                        statusFilter === 'all' ? '#FFFFFF' : theme.primary,
                      borderColor:
                        statusFilter === 'all'
                          ? theme.glassBorderHighlight
                          : theme.primary,
                    },
                    pressed && styles.pressed,
                  ]}>
                  <Ionicons
                    name="filter-outline"
                    size={18}
                    color={
                      statusFilter === 'all' ? theme.primary : theme.primaryText
                    }
                  />
                  <ThemedText
                    type="smallBold"
                    style={{
                      color:
                        statusFilter === 'all' ? theme.text : theme.primaryText,
                    }}>
                    Filter
                  </ThemedText>
                </Pressable>
              </View>

              {/* Schedules List */}
              {filteredSchedules.length === 0 ? (
                <ThemedView
                  type="backgroundElement"
                  style={[styles.emptyContainer, { borderColor: theme.border }]}>
                  <ThemedText type="smallBold" style={styles.emptyTitle}>
                    Tidak Ada Jadwal Praktikum
                  </ThemedText>
                  <ThemedText
                    type="small"
                    themeColor="textSecondary"
                    style={styles.emptySubtitle}>
                    {searchQuery
                      ? 'Tidak ada jadwal yang cocok dengan kata kunci pencarian.'
                      : 'Belum ada sesi praktikum yang sesuai dengan filter yang dipilih.'}
                  </ThemedText>
                  {(statusFilter !== 'all' || searchQuery) && (
                    <Pressable
                      onPress={() => {
                        setStatusFilter('all');
                        setSearchQuery('');
                      }}
                      style={[
                        styles.resetFilterButton,
                        { backgroundColor: theme.primary },
                      ]}>
                      <ThemedText
                        type="smallBold"
                        style={{ color: theme.primaryText }}>
                        Reset Semua Filter
                      </ThemedText>
                    </Pressable>
                  )}
                </ThemedView>
              ) : (
                <PaginatedCards
                  items={filteredSchedules}
                  keyExtractor={(schedule) => schedule.id}
                  pageSize={4}
                  style={styles.scheduleList}
                  renderItem={(schedule) => {
                    const session = getSessionsForSchedule(schedule.id)[0];
                    const assistant = getUser(schedule.assistantId);

                    const attendanceData = session
                      ? getSessionAttendanceData(session, schedule)
                      : {
                          attendedCount: 0,
                          excusedCount: 0,
                          coveragePercent: 0,
                          totalStudents: getSchedulePraktikan(schedule).length,
                          percentage: 0,
                        };

                    const isOpen = session?.status === 'open';
                    const isScheduled = session?.status === 'scheduled';
                    const isClosed = session?.status === 'closed';
                    const sessionWindow = getPracticumWindowState(schedule);
                    const canOpenSession = sessionWindow.phase === 'open';
                    const openSessionLabel = getSessionButtonLabel(
                      sessionWindow.phase,
                      schedule.startTime,
                      'Buka Sesi Presensi',
                    );

                    return (
                      <BlurView
                        intensity={64}
                        tint="light"
                        style={[
                          styles.scheduleCard,
                          {
                            borderColor: isOpen ? theme.moss : 'rgba(255, 255, 255, 0.88)',
                          },
                          isOpen && styles.scheduleCardActive,
                        ]}>
                        {/* Card Header */}
                        <View style={styles.scheduleCardHeader}>
                          <View style={{ flex: 1, gap: Spacing.half }}>
                            <View style={styles.praktikumTitleRow}>
                              <ThemedText
                                type="subtitle"
                                style={styles.praktikumTitleText}>
                                {schedule.praktikum}
                              </ThemedText>
                            </View>
                            <ThemedText
                              type="small"
                              themeColor="textSecondary"
                              style={styles.scheduleSubMeta}>
                              {schedule.kelas} · {schedule.ruang}
                            </ThemedText>
                          </View>
                          <SessionStatusBadge
                            status={session?.status ?? 'scheduled'}
                          />
                        </View>

                        {/* Schedule Timing & Assistant */}
                        <View
                          style={[
                            styles.scheduleInfoBox,
                            {
                              backgroundColor: 'rgba(255, 255, 255, 0.56)',
                              borderColor: 'rgba(200, 185, 149, 0.45)',
                            },
                          ]}>
                          <View style={styles.infoCol}>
                            <ThemedText
                              type="small"
                              themeColor="textSecondary"
                              style={styles.infoColLabel}>
                              Tanggal
                            </ThemedText>
                            <ThemedText type="smallBold">
                              {new Date(`${schedule.date.slice(0, 10)}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}
                            </ThemedText>
                          </View>

                          <View style={styles.infoDivider} />

                          <View style={styles.infoCol}>
                            <ThemedText
                              type="small"
                              themeColor="textSecondary"
                              style={styles.infoColLabel}>
                              Jam Pelaksanaan
                            </ThemedText>
                            <ThemedText type="smallBold">
                              {schedule.startTime} - {schedule.endTime} WIB
                            </ThemedText>
                          </View>

                          <View style={styles.infoDivider} />

                          <View style={styles.infoCol}>
                            <ThemedText
                              type="small"
                              themeColor="textSecondary"
                              style={styles.infoColLabel}>
                              Asisten PJ
                            </ThemedText>
                            <ThemedText type="smallBold" numberOfLines={1}>
                              {assistant?.name ?? '-'}
                            </ThemedText>
                          </View>
                        </View>

                        {/* Session Status Banner with Timing Info (SRS-04 & SRS-05) */}
                        <View
                          style={[
                            styles.sessionStatusBanner,
                            {
                              backgroundColor: isClosed
                                ? theme.dangerSoft
                                : theme.glassInput,
                              borderColor: isOpen
                                ? theme.primary
                                : isClosed
                                  ? theme.danger
                                  : theme.border,
                            },
                          ]}>
                          <View style={styles.statusBannerTextRow}>
                            <ThemedText
                              type="smallBold"
                              style={{
                                color: isOpen
                                  ? theme.primary
                                  : isClosed
                                    ? theme.danger
                                    : theme.text,
                              }}>
                              {isOpen
                                ? '● Sesi Sedang Dibuka'
                                : isClosed
                                  ? '■ Sesi Telah Ditutup'
                                  : '○ Sesi Belum Dibuka'}
                            </ThemedText>
                            <ThemedText
                              type="small"
                              themeColor="textSecondary">
                              {isOpen && session?.openedAt
                                ? `Dibuka sejak ${formatTimeWithSeconds(session.openedAt)} WIB`
                                : isClosed && session?.closedAt
                                  ? `Ditutup pada ${formatTimeWithSeconds(session.closedAt)} WIB`
                                  : 'Praktikan menunggu sesi dibuka'}
                            </ThemedText>
                          </View>
                          <ThemedText
                            type="small"
                            themeColor="textSecondary"
                            style={styles.sessionBannerExplanation}>
                            {isOpen
                              ? 'Presensi sedang aktif. Praktikan dapat melakukan check-in saat ini.'
                              : isClosed
                                ? 'Presensi telah selesai. Praktikan tidak dapat lagi melakukan presensi.'
                                : 'Praktikan belum dapat melakukan presensi hingga Anda membuka sesi ini.'}
                          </ThemedText>
                        </View>

                        {/* Live Attendance Progress */}
                        <View style={styles.attendanceProgressSection}>
                          <View style={styles.attendanceProgressMeta}>
                            <ThemedText
                              type="smallBold"
                              themeColor="textSecondary">
                              Kehadiran Praktikan:
                            </ThemedText>
                            <ThemedText type="smallBold" style={{ flexShrink: 1 }}>
                              {attendanceData.attendedCount} hadir ·{' '}
                              {attendanceData.excusedCount} izin ·{' '}
                              {Math.max(0, attendanceData.totalStudents - attendanceData.attendedCount - attendanceData.excusedCount)} belum hadir
                            </ThemedText>
                          </View>
                          <ThemedText type="small" themeColor="textSecondary">
                            {attendanceData.percentage}% hadir dari {attendanceData.totalStudents} praktikan
                          </ThemedText>
                          <View
                            style={[
                              styles.progressBarTrack,
                              {
                                backgroundColor: theme.background,
                                borderColor: theme.border,
                              },
                            ]}>
                            <View
                              style={[
                                styles.progressBarFill,
                                {
                                  width: `${attendanceData.coveragePercent}%`,
                                  backgroundColor:
                                    attendanceData.percentage >= 100
                                      ? theme.primary
                                      : theme.moss,
                                },
                              ]}
                            />
                          </View>
                        </View>

                        {/* Action Buttons Row */}
                        <View style={styles.cardActionsRow}>
                          {/* Button: Lihat Detail Sesi */}
                          <Pressable
                            accessibilityRole="button"
                            onPress={() => {
                              setSelectedSchedule(schedule);
                            }}
                            style={({ pressed }) => [
                              styles.detailActionButton,
                              {
                                borderColor: theme.primary,
                                backgroundColor: theme.backgroundSelected,
                              },
                              pressed && styles.pressed,
                            ]}>
                            <ThemedText
                              type="smallBold"
                              style={{ color: theme.primary }}>
                              Detail
                            </ThemedText>
                          </Pressable>
                          {!session && (
                            <Pressable
                              accessibilityRole="button"
                              onPress={() => handleCreateSession(schedule.id)}
                              style={({ pressed }) => [
                                styles.sessionActionButton,
                                { backgroundColor: theme.primary },
                                pressed && styles.pressed,
                              ]}>
                              <ThemedText
                                type="smallBold"
                                style={{ color: theme.primaryText }}>
                                Buat Sesi
                              </ThemedText>
                            </Pressable>
                          )}

                          {/* Quick Session Toggle Button*/}
                          {session && (
                            <>
                              {isScheduled && (
                                <Pressable
                                  accessibilityRole="button"
                                  accessibilityState={{
                                    disabled: !canOpenSession,
                                  }}
                                  disabled={!canOpenSession}
                                  onPress={() =>
                                    handleOpenSession(session, schedule)
                                  }
                                  style={({ pressed }) => [
                                    styles.sessionActionButton,
                                    {
                                      backgroundColor: canOpenSession
                                        ? theme.primary
                                        : theme.backgroundSelected,
                                      borderColor: canOpenSession
                                        ? theme.primary
                                        : theme.border,
                                    },
                                    !canOpenSession && styles.disabledButton,
                                    pressed && canOpenSession && styles.pressed,
                                  ]}>
                                  <ThemedText
                                    type="smallBold"
                                    style={{
                                      color: canOpenSession
                                        ? theme.primaryText
                                        : theme.textSecondary,
                                    }}>
                                    {openSessionLabel}
                                  </ThemedText>
                                </Pressable>
                              )}

                              {isOpen && (
                                <Pressable
                                  accessibilityRole="button"
                                  onPress={() =>
                                    handleCloseSession(session, schedule)
                                  }
                                  style={({ pressed }) => [
                                    styles.sessionActionButton,
                                    {
                                      backgroundColor: theme.danger,
                                      borderColor: theme.danger,
                                    },
                                    pressed && styles.pressed,
                                  ]}>
                                  <ThemedText
                                    type="smallBold"
                                    style={{ color: '#FFFFFF' }}>
                                    Tutup Sesi Presensi
                                  </ThemedText>
                                </Pressable>
                              )}

                              {isClosed && (
                                <Pressable
                                  accessibilityRole="button"
                                  accessibilityState={{
                                    disabled: !canOpenSession,
                                  }}
                                  disabled={!canOpenSession}
                                  onPress={() =>
                                    handleOpenSession(session, schedule)
                                  }
                                  style={({ pressed }) => [
                                    styles.sessionActionButton,
                                    {
                                      backgroundColor: canOpenSession
                                        ? theme.primary
                                        : theme.backgroundSelected,
                                      borderColor: canOpenSession
                                        ? theme.primary
                                        : theme.border,
                                      borderWidth: 1,
                                    },
                                    !canOpenSession && styles.disabledButton,
                                    pressed && canOpenSession && styles.pressed,
                                  ]}>
                                  <ThemedText
                                    type="smallBold"
                                    style={{
                                      color: canOpenSession
                                        ? theme.primaryText
                                        : theme.textSecondary,
                                    }}>
                                    {getSessionButtonLabel(
                                      sessionWindow.phase,
                                      schedule.startTime,
                                      'Buka Kembali',
                                    )}
                                  </ThemedText>
                                </Pressable>
                              )}
                            </>
                            
                          )}
                        </View>
                      </BlurView>
                    );
                  }}
                />
              )}
            </View>
          )}

          <Modal
            visible={filterModalVisible}
            transparent
            animationType="fade"
            onRequestClose={() => setFilterModalVisible(false)}>
            <View style={styles.confirmBackdrop}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Tutup filter jadwal"
                style={StyleSheet.absoluteFill}
                onPress={() => setFilterModalVisible(false)}
              />
              <ThemedView
                style={[
                  styles.confirmCard,
                  {
                    backgroundColor: theme.backgroundElement,
                    borderColor: theme.border,
                  },
                ]}>
                <View style={styles.filterModalHeader}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <ThemedText type="subtitle" style={styles.confirmTitle}>
                      Filter Jadwal
                    </ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      Pilih status sesi yang ingin ditampilkan.
                    </ThemedText>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Tutup filter"
                    onPress={() => setFilterModalVisible(false)}
                    style={({ pressed }) => [
                      styles.modalCloseCircle,
                      pressed && styles.pressed,
                    ]}>
                    <Ionicons name="close" size={17} color="#242B18" />
                  </Pressable>
                </View>
                <View style={styles.filterOptionList}>
                  {statusFilterOptions.map((option) => {
                    const selected = statusFilter === option.value;
                    return (
                      <Pressable
                        key={option.value}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        onPress={() => {
                          setStatusFilter(option.value);
                          setFilterModalVisible(false);
                        }}
                        style={({ pressed }) => [
                          styles.filterOption,
                          {
                            backgroundColor: selected
                              ? theme.glassGreenLight
                              : theme.backgroundElement,
                            borderColor: selected ? theme.primary : theme.border,
                          },
                          pressed && styles.pressed,
                        ]}>
                        <ThemedText type="smallBold" style={{ flex: 1 }}>
                          {option.label}
                        </ThemedText>
                        <View style={styles.filterOptionTrailing}>
                          <ThemedText type="small" themeColor="textSecondary">
                            {option.count}
                          </ThemedText>
                          {selected ? (
                            <Ionicons
                              name="checkmark-circle"
                              size={20}
                              color={theme.primary}
                            />
                          ) : null}
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              </ThemedView>
            </View>
          </Modal>

          {/* ============================================================== */}
          {/* REKAP PRESENSI KESELURUHAN */}
          {/* ============================================================== */}
          {activeTab === 'rekap' && (
            <View style={styles.tabContent}>
              <View style={styles.rekapHeadingBlock}>
                <ThemedText type="smallBold" style={styles.rekapEyebrow}>
                  REKAP PRESENSI
                </ThemedText>
                <ThemedText type="subtitle" style={styles.rekapHeading}>
                  Kehadiran Praktikan
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  Ringkasan kehadiran seluruh praktikan pada praktikum yang kamu
                  ampu.
                </ThemedText>
              </View>

              {/* Statistik ringkas */}
              <View
                style={[
                  styles.rekapStatPanel,
                  { backgroundColor: '#EDE5D4', borderColor: '#DDD2BC' },
                ]}>
                <View style={styles.rekapStatPanelItem}>
                  <View style={styles.rekapStatIconCircle}>
                    <Ionicons
                      name="calendar-outline"
                      size={19}
                      color={theme.primary}
                    />
                  </View>
                  <ThemedText
                    type="smallBold"
                    style={[styles.rekapStatNumber, { color: theme.primary }]}>
                    {visibleRekapRows.length}
                  </ThemedText>
                  <ThemedText type="small" style={styles.rekapStatLabel}>
                    Jadwal
                  </ThemedText>
                </View>

                <View
                  style={[
                    styles.rekapStatDivider,
                    { backgroundColor: '#D8CEB8' },
                  ]}
                />

                <View style={styles.rekapStatPanelItem}>
                  <View style={styles.rekapStatIconCircle}>
                    <Ionicons
                      name="radio-button-on-outline"
                      size={19}
                      color={theme.primary}
                    />
                  </View>
                  <ThemedText
                    type="smallBold"
                    style={[styles.rekapStatNumber, { color: theme.primary }]}>
                    {visibleRekapRows.filter((row) => row.session.status === 'open').length}
                  </ThemedText>
                  <ThemedText type="small" style={styles.rekapStatLabel}>
                    Sesi Dibuka
                  </ThemedText>
                </View>

                <View
                  style={[
                    styles.rekapStatDivider,
                    { backgroundColor: '#D8CEB8' },
                  ]}
                />

                <View style={styles.rekapStatPanelItem}>
                  <View style={styles.rekapStatIconCircle}>
                    <Ionicons
                      name="stats-chart-outline"
                      size={19}
                      color={theme.primary}
                    />
                  </View>
                  <ThemedText
                    type="smallBold"
                    style={[styles.rekapStatNumber, { color: theme.primary }]}>
                    {averagePresencePercent}%
                  </ThemedText>
                  <ThemedText type="small" style={styles.rekapStatLabel}>
                    Rata-rata Hadir
                  </ThemedText>
                </View>
              </View>

              <ThemedText type="smallBold" style={styles.rekapListHeading}>
                Daftar Rekap
              </ThemedText>

              {/* Search mata kuliah / lab */}
              <View style={styles.rekapSearchRow}>
                <StyledSearchBar
                  value={rekapSearchQuery}
                  onChangeText={setRekapSearchQuery}
                  placeholder="Cari mata kuliah atau lab"
                  style={styles.rekapSearchField}
                />

                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: rekapFilterOpen }}
                  onPress={() => setRekapFilterOpen((open) => !open)}
                  style={({ pressed }) => [
                    styles.rekapFilterButton,
                    { backgroundColor: theme.primary },
                    pressed && styles.pressed,
                  ]}>
                  <Ionicons
                    name="funnel-outline"
                    size={16}
                    color={theme.primaryText}
                  />
                  <ThemedText
                    type="smallBold"
                    style={{ color: theme.primaryText }}>
                    Filter
                  </ThemedText>
                </Pressable>
              </View>

              {rekapFilterOpen && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.rekapScheduleFilterList}>
                  <Pressable
                    onPress={() => setRekapSelectedScheduleId('all')}
                    style={[
                      styles.chip,
                      {
                        backgroundColor:
                          rekapSelectedScheduleId === 'all'
                            ? theme.primary
                            : '#F6F3EC',
                        borderColor: '#E6E0D2',
                      },
                    ]}>
                    <ThemedText
                      type="smallBold"
                      style={{
                        color:
                          rekapSelectedScheduleId === 'all'
                            ? theme.primaryText
                            : theme.text,
                      }}>
                      Semua Praktikum
                    </ThemedText>
                  </Pressable>

                  {assignedSchedules.map((schedule) => (
                    <Pressable
                      key={schedule.id}
                      onPress={() => setRekapSelectedScheduleId(schedule.id)}
                      style={[
                        styles.chip,
                        {
                          backgroundColor:
                            rekapSelectedScheduleId === schedule.id
                              ? theme.primary
                              : '#F6F3EC',
                          borderColor: '#E6E0D2',
                        },
                      ]}>
                      <ThemedText
                        type="smallBold"
                        style={{
                          color:
                            rekapSelectedScheduleId === schedule.id
                              ? theme.primaryText
                              : theme.text,
                        }}>
                        {schedule.praktikum} ({schedule.kelas})
                      </ThemedText>
                    </Pressable>
                  ))}
                </ScrollView>
              )}

              {/* Daftar Rekap per Jadwal */}
              {visibleRekapRows.length === 0 ? (
                <ThemedView
                  type="backgroundElement"
                  style={[
                    styles.rekapTableEmpty,
                    { backgroundColor: '#EDE5D4', borderColor: '#DDD2BC' },
                  ]}>
                  <ThemedText type="small" themeColor="textSecondary">
                    Tidak ada jadwal yang cocok dengan filter.
                  </ThemedText>
                </ThemedView>
              ) : (
                <View style={styles.rekapList}>
                  {visibleRekapRows.map((row) => {
                    const expanded =
                      expandedRekapScheduleId === row.schedule.id;

                    return (
                      <ThemedView
                        key={row.schedule.id}
                        style={[
                          styles.rekapCard,
                          {
                            backgroundColor: '#EDE5D4',
                            borderColor: expanded ? theme.primary : '#DDD2BC',
                          },
                        ]}>
                        <View style={styles.rekapCardHeaderRow}>
                          <View style={styles.flex}>
                            <ThemedText type="smallBold" style={styles.rekapCardTitle}>
                              {row.schedule.praktikum}
                            </ThemedText>
                            <ThemedText type="small" themeColor="textSecondary">
                              {row.schedule.kelas} · {row.schedule.ruang}
                            </ThemedText>
                          </View>
                          <SessionStatusBadge status={row.session.status} />
                        </View>

                        <View style={styles.rekapCardMetaRow}>
                          <View style={styles.rekapCardMetaItem}>
                            <ThemedText type="small" themeColor="textSecondary">
                              Tanggal
                            </ThemedText>
                            <ThemedText type="smallBold">
                              {formatDate(row.schedule.date)}
                            </ThemedText>
                          </View>
                          <View style={styles.rekapCardMetaItem}>
                            <ThemedText type="small" themeColor="textSecondary">
                              Hadir
                            </ThemedText>
                            <ThemedText
                              type="smallBold"
                              style={{ color: theme.primary }}>
                              {row.attendedCount}/{row.totalStudents} ({row.percentage}%)
                            </ThemedText>
                          </View>
                        </View>

                        <View style={styles.rekapCardFooter}>
                          <View
                            style={[
                              styles.progressBarTrack,
                              styles.rekapCardProgress,
                              {
                                backgroundColor: '#EDE8DC',
                                borderColor: '#E6E0D2',
                              },
                            ]}>
                            <View
                              style={[
                                styles.progressBarFill,
                                {
                                  width: `${row.percentage}%`,
                                  backgroundColor: theme.primary,
                                },
                              ]}
                            />
                          </View>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Lihat rekap ${row.schedule.praktikum}`}
                            onPress={() =>
                              setExpandedRekapScheduleId(
                                expanded ? null : row.schedule.id,
                              )
                            }
                            style={({ pressed }) => [
                              styles.detailButton,
                              {
                                borderColor: theme.primary,
                                backgroundColor: expanded
                                  ? theme.primary
                                  : '#F6F3EC',
                              },
                              pressed && styles.pressed,
                            ]}>
                            <ThemedText
                              type="smallBold"
                              style={{
                                color: expanded
                                  ? theme.primaryText
                                  : theme.primary,
                              }}>
                              {expanded ? 'Tutup Detail' : 'Lihat Detail'}
                            </ThemedText>
                            <ThemedText
                              type="smallBold"
                              style={{
                                color: expanded
                                  ? theme.primaryText
                                  : theme.primary,
                              }}>
                              {expanded ? '∨' : '›'}
                            </ThemedText>
                          </Pressable>
                        </View>
                      </ThemedView>
                    );
                  })}
                </View>
              )}

            </View>
          )}

          {/* ============================================================== */}
          {/* MODAL DETAIL SESI (SRS-04, 05)   */}
          {/* ============================================================== */}
          <Modal
            visible={!!selectedSchedule}
            transparent
            animationType="slide"
            onRequestClose={() => setSelectedSchedule(null)}>
            <View style={styles.modalBackdrop}>
              <Pressable
                style={StyleSheet.absoluteFill}
                onPress={() => setSelectedSchedule(null)}
              />

              <ThemedView
                style={[
                  styles.modalSheet,
                  {
                    backgroundColor: '#F6F3EC',
                    paddingBottom: insets.bottom + Spacing.four,
                  },
                ]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Tutup detail sesi"
                  hitSlop={8}
                  onPress={() => setSelectedSchedule(null)}
                  style={styles.modalHandlePressable}>
                  <View
                    style={[
                      styles.modalHandle,
                      { backgroundColor: '#D8CEB8' },
                    ]}
                  />
                </Pressable>

                {selectedSchedule && activeModalSession && (
                  <ScrollView
                    contentContainerStyle={styles.modalScrollContent}
                    showsVerticalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled">
                    {/* Modal Header */}
                    <View style={styles.modalHeader}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <ThemedText type="subtitle" style={styles.modalTitleText}>
                          {selectedSchedule.praktikum}
                        </ThemedText>
                        <ThemedText type="small" style={{ color: '#6A6E5C' }}>
                          {selectedSchedule.kelas} · {selectedSchedule.ruang}
                        </ThemedText>
                      </View>
                      <View style={styles.modalHeaderRight}>
                        <SessionStatusBadge status={activeModalSession.status} />
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Tutup"
                          onPress={() => setSelectedSchedule(null)}
                          style={({ pressed }) => [
                            styles.modalCloseCircle,
                            pressed && styles.pressed,
                          ]}>
                          <Ionicons name="close" size={17} color="#242B18" />
                        </Pressable>
                      </View>
                    </View>

                    {/* DETAIL SESI & KONTROL */}
                    <View style={styles.modalTabBody}>
                      {/* Section Spesifikasi Jadwal Praktikum (SRS-04) */}
                      <View style={styles.modalSectionCard}>
                        <View style={styles.modalSectionHeaderRow}>
                          <View style={styles.modalSectionIconWrap}>
                            <Ionicons
                              name="information-circle-outline"
                              size={16}
                              color={theme.primary}
                            />
                          </View>
                          <ThemedText
                            type="smallBold"
                            style={styles.modalSectionHeading}>
                            Informasi Jadwal Praktikum
                          </ThemedText>
                        </View>

                        <View style={styles.modalDetailList}>
                          <View style={[styles.modalDetailRow, styles.modalDetailRowBorder]}>
                            <ThemedText type="small" style={styles.modalDetailLabel}>
                              Mata Kuliah
                            </ThemedText>
                            <ThemedText type="smallBold" style={styles.modalDetailValue}>
                              {selectedSchedule.praktikum}
                            </ThemedText>
                          </View>

                          <View style={[styles.modalDetailRow, styles.modalDetailRowBorder]}>
                            <ThemedText type="small" style={styles.modalDetailLabel}>
                              Kelas
                            </ThemedText>
                            <ThemedText type="smallBold" style={styles.modalDetailValue}>
                              {selectedSchedule.kelas}
                            </ThemedText>
                          </View>

                          <View style={[styles.modalDetailRow, styles.modalDetailRowBorder]}>
                            <ThemedText type="small" style={styles.modalDetailLabel}>
                              Ruang Laboratorium
                            </ThemedText>
                            <ThemedText type="smallBold" style={styles.modalDetailValue}>
                              {selectedSchedule.ruang}
                            </ThemedText>
                          </View>

                          <View style={[styles.modalDetailRow, styles.modalDetailRowBorder]}>
                            <ThemedText type="small" style={styles.modalDetailLabel}>
                              Hari & Tanggal
                            </ThemedText>
                            <ThemedText type="smallBold" style={styles.modalDetailValue}>
                              {formatDate(selectedSchedule.date)}
                            </ThemedText>
                          </View>

                          <View style={[styles.modalDetailRow, styles.modalDetailRowBorder]}>
                            <ThemedText type="small" style={styles.modalDetailLabel}>
                              Waktu Praktikum
                            </ThemedText>
                            <ThemedText type="smallBold" style={styles.modalDetailValue}>
                              {selectedSchedule.startTime} -{' '}
                              {selectedSchedule.endTime} WIB
                            </ThemedText>
                          </View>

                          <View style={styles.modalDetailRow}>
                            <ThemedText type="small" style={styles.modalDetailLabel}>
                              Asisten
                            </ThemedText>
                            <ThemedText type="smallBold" style={styles.modalDetailValue}>
                              {getUser(selectedSchedule.assistantId)?.name ??
                                '-'}
                            </ThemedText>
                          </View>
                        </View>
                      </View>

                      {/* Kontrol Sesi Presensi: Buka & Tutup (SRS-05) */}
                      <View
                        style={[
                          styles.sessionControlCard,
                          {
                            backgroundColor:
                              activeModalSession.status === 'open'
                                ? '#E3ECD4'
                                : activeModalSession.status === 'closed'
                                  ? '#F9E8E6'
                                  : '#EDE5D4',
                            borderColor:
                              activeModalSession.status === 'open'
                                ? theme.moss
                                : activeModalSession.status === 'closed'
                                  ? '#E5A9A3'
                                  : '#DDD2BC',
                          },
                        ]}>
                        <View style={styles.modalSectionHeaderRow}>
                          <View
                            style={[
                              styles.modalSectionIconWrap,
                              {
                                backgroundColor:
                                  activeModalSession.status === 'open'
                                    ? theme.primary
                                    : activeModalSession.status === 'closed'
                                      ? theme.danger
                                      : '#F6F3EC',
                              },
                            ]}>
                            <Ionicons
                              name={
                                activeModalSession.status === 'open'
                                  ? 'radio-button-on'
                                  : activeModalSession.status === 'closed'
                                    ? 'checkmark-done'
                                    : 'time-outline'
                              }
                              size={15}
                              color={
                                activeModalSession.status === 'scheduled'
                                  ? theme.primary
                                  : '#FFFFFF'
                              }
                            />
                          </View>
                          <ThemedText
                            type="smallBold"
                            style={{
                              flex: 1,
                              fontSize: 15,
                              color:
                                activeModalSession.status === 'open'
                                  ? theme.primary
                                  : activeModalSession.status === 'closed'
                                    ? theme.danger
                                    : '#242B18',
                            }}>
                            {activeModalSession.status === 'open'
                              ? 'Presensi Sedang Berlangsung'
                              : activeModalSession.status === 'closed'
                                ? 'Sesi Telah Selesai & Ditutup'
                                : 'Sesi Belum Dibuka'}
                          </ThemedText>
                        </View>

                        <ThemedText type="small" style={{ color: '#6A6E5C', lineHeight: 19 }}>
                          {activeModalSession.status === 'open'
                            ? 'Praktikan saat ini diizinkan untuk mencatat kehadiran. Tekan "Tutup Sesi" di bawah ini setelah batas waktu kehadiran berakhir.'
                            : activeModalSession.status === 'closed'
                              ? 'Presensi sudah tidak dapat diakses oleh praktikan. Jika ada praktikan yang membutuhkan dispensasi, Anda dapat membuka kembali sesi ini.'
                              : 'Praktikan kelas ini belum dapat melakukan presensi. Buka sesi sekarang agar praktikan dapat melakukan check-in.'}
                        </ThemedText>

                        {activeModalSession.status === 'scheduled' && (() => {
                          const modalWindow =
                            getPracticumWindowState(selectedSchedule);
                          const canOpen = modalWindow.phase === 'open';

                          return (
                            <Pressable
                              accessibilityRole="button"
                              accessibilityState={{ disabled: !canOpen }}
                              disabled={!canOpen}
                              onPress={() =>
                                handleOpenSession(
                                  activeModalSession,
                                  selectedSchedule,
                                )
                              }
                              style={({ pressed }) => [
                                styles.primaryActionButton,
                                {
                                  backgroundColor: canOpen
                                    ? theme.primary
                                    : '#E2DAC6',
                                },
                                !canOpen && styles.disabledButton,
                                pressed && canOpen && styles.pressed,
                              ]}>
                              <ThemedText
                                type="smallBold"
                                style={{
                                  color: canOpen ? '#FFFFFF' : '#6A6E5C',
                                  fontSize: 14,
                                }}>
                                {getSessionButtonLabel(
                                  modalWindow.phase,
                                  selectedSchedule.startTime,
                                  'Buka Sesi Presensi Sekarang',
                                )}
                              </ThemedText>
                            </Pressable>
                          );
                        })()}

                        {activeModalSession.status === 'open' && (
                          <Pressable
                            accessibilityRole="button"
                            onPress={() =>
                              handleCloseSession(
                                activeModalSession,
                                selectedSchedule,
                              )
                            }
                            style={({ pressed }) => [
                              styles.primaryActionButton,
                              { backgroundColor: theme.danger },
                              pressed && styles.pressed,
                            ]}>
                            <ThemedText
                              type="smallBold"
                              style={{ color: '#FFFFFF', fontSize: 14 }}>
                              Tutup Sesi Presensi Sekarang
                            </ThemedText>
                          </Pressable>
                        )}

                        {activeModalSession.status === 'closed' && (() => {
                          const modalWindow =
                            getPracticumWindowState(selectedSchedule);
                          const canReopen = modalWindow.phase === 'open';

                          return (
                            <Pressable
                              accessibilityRole="button"
                              accessibilityState={{ disabled: !canReopen }}
                              disabled={!canReopen}
                              onPress={() =>
                                handleOpenSession(
                                  activeModalSession,
                                  selectedSchedule,
                                )
                              }
                              style={({ pressed }) => [
                                styles.primaryActionButton,
                                {
                                  backgroundColor: canReopen
                                    ? theme.primary
                                    : '#E2DAC6',
                                },
                                !canReopen && styles.disabledButton,
                                pressed && canReopen && styles.pressed,
                              ]}>
                              <ThemedText
                                type="smallBold"
                                style={{
                                  color: canReopen ? '#FFFFFF' : '#6A6E5C',
                                  fontSize: 14,
                                }}>
                                {getSessionButtonLabel(
                                  modalWindow.phase,
                                  selectedSchedule.startTime,
                                  'Buka Kembali Sesi Presensi',
                                )}
                              </ThemedText>
                            </Pressable>
                          );
                        })()}
                      </View>
                    </View>

                    {/* Modal Close Button */}
                  </ScrollView>
                )}
              </ThemedView>
            </View>
          </Modal>

          {/* ============================================================== */}
          {/* MODAL KONFIRMASI BUKA / TUTUP SESI                    */}
          {/* ============================================================== */}
          <Modal
            visible={!!confirmAction}
            transparent
            animationType="fade"
            onRequestClose={() => setConfirmAction(null)}>
            <View style={styles.confirmBackdrop}>
              <Pressable
                style={StyleSheet.absoluteFill}
                onPress={() => setConfirmAction(null)}
              />

              <ThemedView
                style={[
                  styles.confirmCard,
                  {
                    backgroundColor: theme.backgroundElement,
                    borderColor: theme.border,
                  },
                ]}>
                <ThemedText type="subtitle" style={styles.confirmTitle}>
                  {confirmAction?.type === 'close'
                    ? 'Tutup Sesi Praktikum?'
                    : confirmAction?.type === 'reopen'
                      ? 'Buka Kembali Sesi?'
                      : 'Buka Sesi Praktikum?'}
                </ThemedText>

                <ThemedText
                  type="small"
                  themeColor="textSecondary"
                  style={styles.confirmMessage}>
                  {confirmAction?.type === 'close'
                    ? `Anda akan menutup sesi praktikum "${confirmAction.schedule.praktikum}" (${confirmAction.schedule.kelas}). Setelah ditutup, praktikan tidak akan dapat melakukan presensi kehadiran lagi.`
                    : confirmAction?.type === 'reopen'
                      ? `Anda akan membuka kembali sesi praktikum "${confirmAction.schedule.praktikum}" (${confirmAction.schedule.kelas}). Praktikan dapat kembali melakukan presensi kehadiran.`
                      : `Anda akan membuka sesi praktikum "${confirmAction?.schedule.praktikum}" (${confirmAction?.schedule.kelas}). Praktikan kelas ini dapat langsung melakukan presensi kehadiran.`}
                </ThemedText>

                <View style={styles.confirmActionsRow}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setConfirmAction(null)}
                    style={({ pressed }) => [
                      styles.confirmCancelButton,
                      {
                        backgroundColor: theme.background,
                        borderColor: theme.border,
                      },
                      pressed && styles.pressed,
                    ]}>
                    <ThemedText type="smallBold">Batal</ThemedText>
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    onPress={executeConfirmedAction}
                    style={({ pressed }) => [
                      styles.confirmOkButton,
                      {
                        backgroundColor:
                          confirmAction?.type === 'close'
                            ? theme.danger
                            : theme.primary,
                      },
                      pressed && styles.pressed,
                    ]}>
                    <ThemedText
                      type="smallBold"
                      style={{ color: '#FFFFFF' }}>
                      {confirmAction?.type === 'close'
                        ? 'Ya, Tutup Sesi'
                        : confirmAction?.type === 'reopen'
                          ? 'Ya, Buka Kembali'
                          : 'Ya, Buka Sesi'}
                    </ThemedText>
                  </Pressable>
                </View>
              </ThemedView>
            </View>
          </Modal>

          {/* ============================================================== */}
          {/* MODAL TEKS REKAP LAPORAN PRESENSI                    */}
          {/* ============================================================== */}
          <Modal
            visible={!!reportModalText}
            transparent
            animationType="slide"
            onRequestClose={() => setReportModalText(null)}>
            <View style={styles.confirmBackdrop}>
              <Pressable
                style={StyleSheet.absoluteFill}
                onPress={() => setReportModalText(null)}
              />

              <ThemedView
                style={[
                  styles.reportModalCard,
                  {
                    backgroundColor: theme.backgroundElement,
                    borderColor: theme.border,
                  },
                ]}>
                <ThemedText type="subtitle" style={{ fontSize: 18 }}>
                  Teks Rekapitulasi Presensi
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  Salin teks laporan presensi di bawah ini untuk dibagikan ke
                  grup chat atau dokumen laporan praktikum.
                </ThemedText>

                <TextInput
                  value={reportModalText ?? ''}
                  multiline
                  editable={false}
                  selectTextOnFocus
                  style={[
                    styles.reportTextInput,
                    {
                      backgroundColor: theme.background,
                      color: theme.text,
                      borderColor: theme.border,
                    },
                  ]}
                />

                <View style={styles.reportModalButtons}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setReportModalText(null)}
                    style={({ pressed }) => [
                      styles.confirmCancelButton,
                      {
                        backgroundColor: theme.background,
                        borderColor: theme.border,
                      },
                      pressed && styles.pressed,
                    ]}>
                    <ThemedText type="smallBold">Tutup</ThemedText>
                  </Pressable>

                  {Platform.OS === 'web' && (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        if (
                          reportModalText &&
                          typeof navigator !== 'undefined' &&
                          navigator.clipboard
                        ) {
                          navigator.clipboard.writeText(reportModalText);
                          showToast('Teks berhasil disalin ke clipboard!');
                          setReportModalText(null);
                        }
                      }}
                      style={({ pressed }) => [
                        styles.confirmOkButton,
                        { backgroundColor: theme.primary },
                        pressed && styles.pressed,
                      ]}>
                      <ThemedText
                        type="smallBold"
                        style={{ color: theme.primaryText }}>
                        Salin ke Clipboard
                      </ThemedText>
                    </Pressable>
                  )}
                </View>
              </ThemedView>
            </View>
          </Modal>
        </ScrollView>

          {/* Detail Rekap (Modal) */}
          <Modal
                visible={!!expandedRekapRow}
                  transparent
                  animationType="slide"
                  onRequestClose={() => setExpandedRekapScheduleId(null)}>
                  <View style={styles.rekapDetailBackdrop}>
                    <Pressable
                      style={StyleSheet.absoluteFill}
                      onPress={() => setExpandedRekapScheduleId(null)}
                    />

                    {expandedRekapRow && (
                      <ThemedView
                        style={[
                          styles.rekapDetailSheet,
                          {
                            backgroundColor: '#F6F3EC',
                            borderColor: '#E6E0D2',
                            paddingBottom: insets.bottom + Spacing.four,
                          },
                        ]}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Tutup detail rekap"
                          hitSlop={8}
                          onPress={() => setExpandedRekapScheduleId(null)}
                          style={styles.modalHandlePressable}>
                          <View
                            style={[
                              styles.modalHandle,
                              { backgroundColor: theme.border },
                            ]}
                          />
                        </Pressable>

                        <View style={styles.rekapDetailHeader}>
                          <View style={styles.flex}>
                            <ThemedText type="smallBold" style={{ fontSize: 16 }}>
                              Rekap {expandedRekapRow.schedule.praktikum}
                            </ThemedText>
                            <ThemedText type="small" themeColor="textSecondary">
                              {expandedRekapRow.schedule.kelas} ·{' '}
                              {expandedRekapRow.schedule.ruang} ·{' '}
                              {formatDate(expandedRekapRow.schedule.date)}
                            </ThemedText>
                          </View>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Tutup rekap"
                            onPress={() => setExpandedRekapScheduleId(null)}
                            style={({ pressed }) => [
                              styles.closeDetailButton,
                              {
                                backgroundColor: '#F6F3EC',
                                borderColor: '#E6E0D2',
                              },
                              pressed && styles.pressed,
                            ]}>
                            <ThemedText
                              type="smallBold"
                              style={{ color: theme.primary }}>
                              Tutup
                            </ThemedText>
                          </Pressable>
                        </View>

                        <View style={styles.rekapDetailSummary}>
                          <ThemedText type="smallBold">
                            {expandedRekapRow.attendedCount} hadir ·{' '}
                            {expandedRekapRow.excusedCount} izin ·{' '}
                            {Math.max(
                              0,
                              expandedRekapRow.totalStudents -
                                expandedRekapRow.attendedCount -
                                expandedRekapRow.excusedCount,
                            )}{' '}
                            belum hadir ({expandedRekapRow.percentage}% hadir)
                          </ThemedText>
                          <Pressable
                            accessibilityRole="button"
                            onPress={() =>
                              handleCopyReport(
                                expandedRekapRow.schedule,
                                expandedRekapRow.session,
                              )
                            }
                            style={({ pressed }) => [
                              styles.copyMiniButton,
                              { backgroundColor: theme.primary },
                              pressed && styles.pressed,
                            ]}>
                            <ThemedText
                              type="smallBold"
                              style={{
                                color: theme.primaryText,
                                fontSize: 11,
                              }}>
                              Salin Rekap
                            </ThemedText>
                          </Pressable>
                        </View>

                        <View
                          style={[
                            styles.progressBarTrack,
                            {
                              backgroundColor: '#EDE8DC',
                              borderColor: '#E6E0D2',
                            },
                          ]}>
                          <View
                            style={[
                              styles.progressBarFill,
                              {
                                width: `${expandedRekapRow.percentage}%`,
                                backgroundColor: theme.primary,
                              },
                            ]}
                          />
                        </View>

                        <StyledSearchBar
                          value={rekapSearchPraktikan}
                          onChangeText={setRekapSearchPraktikan}
                          placeholder="Cari nama atau NIM praktikan..."
                        />

                        <ScrollView
                          style={styles.rekapDetailScroll}
                          contentContainerStyle={styles.rekapDetailScrollContent}
                          showsVerticalScrollIndicator>
                          {expandedRekapRow.attended.length === 0 &&
                          expandedRekapRow.excused.length === 0 &&
                          expandedRekapRow.absent.length === 0 ? (
                            <ThemedText
                              type="small"
                              themeColor="textSecondary"
                              style={styles.noPraktikanMatch}>
                              {rekapSearchKey
                                ? 'Tidak ada praktikan yang cocok dengan pencarian.'
                                : 'Belum ada praktikan pada kelas ini.'}
                            </ThemedText>
                          ) : null}

                          {expandedRekapRow.attended.map((item) => (
                            <View key={item.user.id} style={styles.rekapDetailRow}>
                              <View style={styles.rekapDetailRowMeta}>
                                <ThemedText type="smallBold">
                                  {item.user.name}
                                </ThemedText>
                                <ThemedText
                                  type="small"
                                  themeColor="textSecondary">
                                  {item.user.identityNumber}
                                </ThemedText>
                              </View>
                              <View style={styles.rekapDetailRowStatus}>
                                <View
                                  style={[
                                    styles.statusPill,
                                    { backgroundColor: theme.primary },
                                  ]}>
                                  <ThemedText
                                    type="small"
                                    style={{ color: theme.primaryText }}>
                                    Hadir
                                  </ThemedText>
                                </View>
                                <ThemedText type="small" themeColor="textSecondary">
                                  {formatTimeWithSeconds(item.checkedInAt)} WIB
                                </ThemedText>
                              </View>
                            </View>
                          ))}

                          {expandedRekapRow.excused.map((item) => (
                            <View key={item.user.id} style={styles.rekapDetailRow}>
                              <View style={styles.rekapDetailRowMeta}>
                                <ThemedText type="smallBold">
                                  {item.user.name}
                                </ThemedText>
                                <ThemedText
                                  type="small"
                                  themeColor="textSecondary">
                                  {item.user.identityNumber}
                                </ThemedText>
                              </View>
                              <View style={styles.rekapDetailRowStatus}>
                                <View
                                  style={[
                                    styles.statusPill,
                                    {
                                      backgroundColor: 'rgba(136, 144, 99, 0.35)',
                                    },
                                  ]}>
                                  <ThemedText
                                    type="small"
                                    style={{ color: theme.text }}>
                                    Izin
                                  </ThemedText>
                                </View>
                                <ThemedText type="small" themeColor="textSecondary">
                                  {item.excusedAt
                                    ? `${formatTimeWithSeconds(item.excusedAt)} WIB`
                                    : 'Disetujui'}
                                </ThemedText>
                              </View>
                            </View>
                          ))}

                          {expandedRekapRow.absent.map((user) => (
                            <View key={user.id} style={styles.rekapDetailRow}>
                              <View style={styles.rekapDetailRowMeta}>
                                <ThemedText type="smallBold">
                                  {user.name}
                                </ThemedText>
                                <ThemedText
                                  type="small"
                                  themeColor="textSecondary">
                                  {user.identityNumber}
                                </ThemedText>
                              </View>
                              <View style={styles.rekapDetailRowStatus}>
                                <View
                                  style={[
                                    styles.statusPill,
                                    { backgroundColor: 'rgba(53, 64, 36, 0.15)' },
                                  ]}>
                                  <ThemedText
                                    type="small"
                                    themeColor="textSecondary">
                                    Belum
                                  </ThemedText>
                                </View>
                              </View>
                            </View>
                          ))}
                        </ScrollView>
                      </ThemedView>
                    )}
                  </View>
                </Modal>

      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F6F3EC' },
  safeArea: {
    flex: 1,
  },
  content: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    paddingBottom: 128,
    gap: Spacing.four,
  },
  shortcutGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    width: '100%',
    maxWidth: 360,
    justifyContent: 'space-between',
    alignSelf: 'center',
    gap: Spacing.two,
    rowGap: Spacing.three,
  },
  shortcutTile: {
    position: 'relative',
    width: '30%',
    flexBasis: '30%',
    flexGrow: 0,
    aspectRatio: undefined,
    minHeight: 90,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.one,
    borderRadius: 20,
    borderWidth: 1,
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 3,
  },
  quickIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#EEF2E6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBigCapsule: {
    backgroundColor: '#354024',
    borderRadius: 36,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.five,
    gap: Spacing.three,
    shadowColor: '#1A2111',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.25,
    shadowRadius: 20,
    elevation: 8,
  },
  innerTitleBox: {
    backgroundColor: '#27301B',
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    paddingVertical: Spacing.four,
    paddingHorizontal: Spacing.four,
    gap: 4,
  },
  innerBoxTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: '#FFFFFF',
    fontFamily: Fonts.bold,
  },
  innerBoxSubtitle: {
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.7)',
    fontFamily: Fonts.regular,
  },
  actionPillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  actionPillButton: {
    backgroundColor: '#27301B',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.35)',
    paddingVertical: 10,
    paddingHorizontal: Spacing.four,
    borderRadius: 999,
  },
  actionPillText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
    fontFamily: Fonts.bold,
  },
  pillStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    marginTop: 4,
  },
  ovalStatPill: {
    flex: 1,
    backgroundColor: '#445130',
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.one,
    gap: 2,
  },
  ovalStatPillActive: {
    backgroundColor: '#27301B',
    borderColor: 'rgba(255, 255, 255, 0.45)',
  },
  ovalStatNumber: {
    fontSize: 22,
    fontWeight: '700',
    color: '#FFFFFF',
    fontFamily: Fonts.bold,
  },
  ovalStatLabel: {
    fontSize: 11,
    color: 'rgba(255, 255, 255, 0.8)',
    fontFamily: Fonts.medium,
    textAlign: 'center',
  },
  asymmetricTabsWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: 4,
  },
  asymTabPill: {
    paddingVertical: 12,
    paddingHorizontal: Spacing.four,
    alignItems: 'center',
    justifyContent: 'center',
  },
  asymTabActive: {
    backgroundColor: '#354024',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderBottomRightRadius: 24,
    borderBottomLeftRadius: 6,
    shadowColor: '#354024',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 3,
  },
  asymTabInactive: {
    backgroundColor: 'transparent',
  },
  asymTabText: {
    fontSize: 14,
    fontFamily: Fonts.bold,
  },
  asymTabTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  asymTabTextInactive: {
    color: '#242B18',
    fontWeight: '500',
  },
  feedbackToast: {
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderRadius: Spacing.two,
    borderWidth: 1,
    alignItems: 'center',
  },
  feedbackToastText: {
    color: '#FFFFFF',
    fontWeight: '600',
    textAlign: 'center',
    fontSize: 13,
  },
  statsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  statCard: {
    flexGrow: 1,
    flexBasis: '47%',
    maxWidth: '49%',
    alignItems: 'center',
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.two,
    borderRadius: 22,
    borderWidth: 1.5,
    gap: Spacing.half,
  },
  statValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
  statValue: {
    fontSize: 26,
    lineHeight: 30,
    fontFamily: Fonts.bold,
  },
  pulseDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#34D399',
  },
  tabNavContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
    padding: Spacing.half,
    borderWidth: 1,
    borderRadius: 18,
  },
  tabNavButton: {
    flexGrow: 1,
    flexBasis: 150,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.two,
    borderRadius: 12,
  },
  tabContent: {
    gap: Spacing.three,
  },
  searchFilterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  searchBar: {
    flex: 1,
    minWidth: 0,
  },
  filterButton: {
    minHeight: 44,
    marginTop: 6,
    paddingHorizontal: Spacing.two,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one,
    borderRadius: 14,
    borderWidth: 1,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#E6E0D2',
    borderRadius: 16,
    paddingHorizontal: Spacing.three,
    paddingVertical: Platform.OS === 'ios' ? Spacing.two : Spacing.one,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: Fonts.regular,
    paddingVertical: 4,
  },
  searchClearButton: {
    paddingHorizontal: Spacing.one,
    paddingVertical: Spacing.half,
  },
  chip: {
    minHeight: 34,
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.two + 4,
    borderRadius: 15,
    borderWidth: 1.2,
    shadowColor: '#354024',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.1,
    shadowRadius: 5,
    elevation: 1,
  },
  emptyContainer: {
    padding: Spacing.five,
    borderRadius: 22,
    borderWidth: 1.5,
    alignItems: 'center',
    gap: Spacing.two,
  },
  emptyTitle: {
    fontSize: 16,
  },
  emptySubtitle: {
    textAlign: 'center',
    maxWidth: 320,
  },
  resetFilterButton: {
    marginTop: Spacing.two,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
    borderRadius: 14,
  },
  scheduleList: {
    gap: Spacing.three,
  },
  scheduleCard: {
    padding: Spacing.four,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderBottomRightRadius: 28,
    borderBottomLeftRadius: 24,
    borderWidth: 1.5,
    gap: Spacing.three,
    overflow: 'hidden',
    backgroundColor: 'rgba(255, 255, 255, 0.56)',
    shadowColor: '#354024',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.14,
    shadowRadius: 18,
    elevation: 5,
    ...(Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(18px)',
          WebkitBackdropFilter: 'blur(18px)',
        } as object)
      : {}),
  },
  scheduleCardActive: {
    borderWidth: 2,
  },
  scheduleCardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  praktikumTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.one,
  },
  praktikumTitleText: {
    fontSize: 18,
    lineHeight: 24,
    fontFamily: Fonts.bold,
  },
  scheduleSubMeta: {
    fontSize: 13,
  },
  scheduleInfoBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  infoCol: {
    flex: 1,
    gap: 2,
  },
  infoColLabel: {
    fontSize: 11,
  },
  infoDivider: {
    width: 1,
    height: 28,
    backgroundColor: '#889063',
    opacity: 0.4,
    marginHorizontal: Spacing.one,
  },
  sessionStatusBanner: {
    borderWidth: 1,
    borderRadius: 10,
    padding: Spacing.three,
    gap: 4,
  },
  statusBannerTextRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.one,
  },
  sessionBannerExplanation: {
    fontSize: 12,
    lineHeight: 16,
  },
  attendanceProgressSection: {
    gap: 6,
  },
  attendanceProgressMeta: {
    gap: 2,
  },
  attendanceErrorBanner: {
    borderWidth: 1,
    borderRadius: 12,
    padding: Spacing.three,
    gap: Spacing.one,
  },
  progressBarTrack: {
    height: 8,
    borderRadius: 4,
    borderWidth: 1,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 4,
  },
  cardActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    gap: Spacing.two,
    paddingTop: Spacing.one,
  },
  detailActionButton: {
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderRadius: 8,
    borderWidth: 1,
  },
  sessionActionButton: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderRadius: 8,
    borderWidth: 1,
  },
  flex: {
    flex: 1,
  },
  rekapHeadingBlock: {
    gap: Spacing.half,
  },
  rekapEyebrow: {
    fontSize: 11,
    letterSpacing: 0.8,
  },
  rekapHeading: {
    fontSize: 22,
    lineHeight: 28,
  },
  rekapStatPanel: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.three + 2,
    paddingHorizontal: Spacing.two,
    borderRadius: 22,
    borderWidth: 1,
    shadowColor: '#354024',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 3,
  },
  rekapStatPanelItem: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  rekapStatIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#F6F3EC',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  rekapStatDivider: {
    width: 1,
    alignSelf: 'stretch',
    marginVertical: Spacing.two,
  },
  rekapStatNumber: {
    fontSize: 24,
    lineHeight: 30,
  },
  rekapStatLabel: {
    fontSize: 11,
    color: '#6A6E5C',
    textAlign: 'center',
  },
  rekapListHeading: {
    fontSize: 20,
    lineHeight: 26,
  },
  rekapSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  rekapSearchField: {
    flex: 1,
    minWidth: 0,
  },
  rekapFilterButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one,
    minHeight: 48,
    paddingHorizontal: Spacing.three,
    borderRadius: 14,
  },
  backButton: {
    alignSelf: 'flex-start',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: 999,
    borderWidth: 1,
  },
  rekapList: {
    gap: Spacing.two,
  },
  rekapCardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
  },
  rekapCardTitle: {
    fontSize: 15,
  },
  rekapCardMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.three,
  },
  rekapCardMetaItem: {
    gap: 2,
  },
  rekapCardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  rekapCardProgress: {
    flex: 1,
  },
  rekapTableCard: {
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: '#E6E0D2',
    overflow: 'hidden',
    backgroundColor: '#F6F3EC',
  },
  rekapTableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(200, 185, 149, 0.6)',
  },
  rekapTableHeaderRow: {
    backgroundColor: 'rgba(136, 144, 99, 0.3)',
  },
  rekapTableRowZebra: {
    backgroundColor: 'rgba(136, 144, 99, 0.08)',
  },
  rekapCellSchedule: {
    flex: 1,
    gap: 2,
  },
  rekapCellDate: {
    width: 116,
  },
  rekapCellStatus: {
    width: 92,
  },
  rekapCellCount: {
    width: 64,
    gap: 2,
  },
  rekapCellAction: {
    width: 76,
    alignItems: 'flex-end',
  },
  rekapTableEmpty: {
    padding: Spacing.four,
    borderRadius: 16,
    borderWidth: 1.5,
  },
  rekapDetailCard: {
    padding: Spacing.four,
    borderRadius: 18,
    borderWidth: 1.5,
    gap: Spacing.three,
  },
  rekapDetailBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  rekapDetailSheet: {
    maxHeight: '88%',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1.5,
    borderBottomWidth: 0,
    paddingTop: Spacing.three,
    paddingHorizontal: Spacing.four,
    gap: Spacing.two,
  },
  rekapDetailScroll: {
    flexShrink: 1,
  },
  rekapDetailScrollContent: {
    gap: Spacing.one,
  },
  rekapDetailHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
  },
  rekapDetailSummary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  rekapDetailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(200, 185, 149, 0.5)',
  },
  rekapDetailRowMeta: {
    flex: 1,
    gap: 2,
  },
  rekapDetailRowStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  statusPill: {
    paddingHorizontal: Spacing.two,
    paddingVertical: 2,
    borderRadius: 999,
  },
  detailButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  closeDetailButton: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: 999,
    borderWidth: 1,
  },
  rekapFilterSection: {
    marginTop: Spacing.two,
    gap: Spacing.one,
  },
  rekapScheduleFilterList: {
    flexDirection: 'row',
    gap: Spacing.one,
    paddingVertical: 4,
  },
  rekapCard: {
    padding: Spacing.four,
    borderRadius: 16,
    borderWidth: 1,
    gap: Spacing.three,
  },
  rekapCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: Spacing.two,
  },
  rekapSummaryBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  rekapSummaryTextRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.one,
  },
  copyMiniButton: {
    paddingVertical: 4,
    paddingHorizontal: Spacing.two,
    borderRadius: 6,
  },
  rekapPraktikanSection: {
    gap: Spacing.two,
  },
  rekapPraktikanSectionTitle: {
    fontSize: 13,
  },
  noPraktikanMatch: {
    fontStyle: 'italic',
    paddingVertical: Spacing.two,
  },
  praktikanRowsList: {
    maxHeight: 360,
    flexGrow: 0,
  },
  praktikanRowsContent: {
    gap: Spacing.two,
    paddingVertical: Spacing.half,
  },
  praktikanRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.two,
    borderWidth: 1,
    borderRadius: 10,
    gap: Spacing.two,
  },
  praktikanAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  praktikanMeta: {
    flex: 1,
    gap: 2,
  },
  praktikanAttendanceStatus: {
    alignItems: 'flex-end',
    gap: 2,
  },
  statusChipHadir: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 12,
  },
  statusChipBelumHadir: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 12,
    borderWidth: 1,
  },
  timestampText: {
    fontSize: 11,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    maxHeight: '92%',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: Spacing.three,
    paddingHorizontal: Spacing.four,
  },
  modalHandle: {
    width: 44,
    height: 4,
    borderRadius: 2,
  },
  modalHandlePressable: {
    width: 64,
    height: 28,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.one,
  },
  modalScrollContent: {
    gap: Spacing.three,
    paddingBottom: Spacing.four,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.two,
  },
  modalTitleText: {
    fontSize: 20,
    lineHeight: 26,
    color: '#242B18',
  },
  modalHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  modalCloseCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#EDE5D4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTabBody: {
    gap: Spacing.three,
  },
  modalSectionCard: {
    backgroundColor: '#EDE5D4',
    borderColor: '#DDD2BC',
    borderWidth: 1,
    borderRadius: 20,
    padding: Spacing.three + 2,
    gap: Spacing.two,
    shadowColor: '#354024',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 2,
  },
  modalSectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  modalSectionIconWrap: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#F6F3EC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSectionHeading: {
    fontSize: 14,
    color: '#242B18',
  },
  modalDetailList: {
    gap: 2,
  },
  modalDetailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: 8,
  },
  modalDetailRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: '#DFD6C3',
  },
  modalDetailLabel: {
    color: '#6A6E5C',
    flex: 1,
  },
  modalDetailValue: {
    color: '#242B18',
    textAlign: 'right',
    flexShrink: 1,
  },
  sessionControlCard: {
    borderWidth: 1,
    borderRadius: 20,
    padding: Spacing.three + 2,
    gap: Spacing.two + 2,
  },
  primaryActionButton: {
    marginTop: 2,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
  },
  modalRekapMetricHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.two,
  },
  confirmBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.four,
  },
  confirmCard: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 20,
    borderWidth: 1,
    padding: Spacing.four,
    gap: Spacing.three,
  },
  filterModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  filterOptionList: {
    gap: Spacing.two,
  },
  filterOption: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: 14,
    borderWidth: 1,
  },
  filterOptionTrailing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  confirmTitle: {
    fontSize: 20,
    lineHeight: 24,
  },
  confirmMessage: {
    fontSize: 14,
    lineHeight: 20,
  },
  confirmActionsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  confirmCancelButton: {
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.four,
    borderRadius: 8,
    borderWidth: 1,
  },
  confirmOkButton: {
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.four,
    borderRadius: 8,
  },
  reportModalCard: {
    width: '100%',
    maxWidth: 600,
    maxHeight: '80%',
    borderRadius: 20,
    borderWidth: 1,
    padding: Spacing.four,
    gap: Spacing.two,
  },
  reportTextInput: {
    fontFamily: Fonts.mono,
    fontSize: 12,
    lineHeight: 18,
    padding: Spacing.three,
    borderWidth: 1,
    borderRadius: 8,
    height: 280,
    textAlignVertical: 'top',
  },
  reportModalButtons: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  pressed: {
    opacity: 0.75,
  },
  disabledButton: {
    opacity: 0.6,
  },
});