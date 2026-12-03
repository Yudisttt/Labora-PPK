import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AslabTokens } from '@/components/aslab-ui';
import { DashboardCapsule } from '@/components/dashboard-ui';
import { PaginatedCards } from '@/components/paginated-cards';
import { SessionStatusBadge } from '@/components/session-status-badge';
import { StyledSearchBar } from '@/components/styled-search-bar';
import { ThemedText } from '@/components/themed-text';
import { Fonts, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { subscribeCourses } from '@/services/courses';
import { subscribeFines, subscribePayments } from '@/services/finance';
import { subscribeLabGroups } from '@/services/lab-groups';
import { subscribeLabMembers } from '@/services/lab-members';
import { useApp } from '@/state/app-context';
import type { Course, Fine, LabGroup, LabMember, Payment } from '@/types';
import {
  buildFinanceSummary,
  enrichFines,
  formatRupiah,
} from '@/utils/finance-summary';
import { formatDate } from '@/utils/format';
import {
  LAB_ACTIVITY_ORDER,
  PERIOD_OPTIONS,
  countLabMembers,
  describeDayOffset,
  getLabActivity,
  getLabHistory,
  getScheduleOverview,
  isWithinPeriod,
  resolvePeriodRange,
  type LabActivityState,
  type LabHistoryItem,
  type PeriodKey,
  type UpcomingScheduleItem,
} from '@/utils/lab-status';

type OverviewTab = 'kegiatan' | 'jadwal' | 'riwayat' | 'keuangan' | 'matkul';
type ActivityFilter = 'all' | 'berlangsung' | 'menunggu' | 'terjadwal' | 'selesai';

const ACTIVITY_LABEL: Record<LabActivityState, string> = {
  berlangsung: 'Berlangsung',
  menunggu: 'Menunggu',
  terjadwal: 'Terjadwal',
  selesai: 'Selesai',
  'tanpa-jadwal': 'Tanpa Jadwal',
};

const DASHBOARD_CARD_LIMIT = 4;

function normalizeName(value: string) {
  return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

export default function AslabDashboardScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { schedules, sessions, getUser, getScheduleForSession } = useApp();

  const [courses, setCourses] = useState<Course[]>([]);
  const [labGroups, setLabGroups] = useState<LabGroup[]>([]);
  const [labMembers, setLabMembers] = useState<LabMember[]>([]);
  const [fines, setFines] = useState<Fine[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeOverview, setActiveOverview] = useState<OverviewTab>('kegiatan');
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>('all');
  const [activityFilterMenuOpen, setActivityFilterMenuOpen] = useState(false);
  const [period, setPeriod] = useState<PeriodKey>('minggu');
  const [periodMenuOpen, setPeriodMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const periodRange = useMemo(() => resolvePeriodRange(period), [period]);

  useEffect(() => {
    let active = true;
    let loadedStreams = 0;
    const markLoaded = () => {
      loadedStreams += 1;
      if (active && loadedStreams >= 3) setLoading(false);
    };

    const handleError = (collectionName: string, error: Error) => {
      if (!active) return;
      const code = 'code' in error ? String(error.code) : '';
      setLoadError(
        code === 'permission-denied'
          ? `Akses "${collectionName}" ditolak Firestore. Pastikan firestore.rules terbaru sudah dipublikasikan.`
          : `Gagal memuat "${collectionName}": ${error.message}`,
      );
      markLoaded();
    };

    const unsubscribers = [
      subscribeCourses(
        (value) => {
          if (!active) return;
          setCourses(value);
          setLoadError(null);
          markLoaded();
        },
        (error) => handleError('courses', error),
      ),
      subscribeLabGroups(
        (value) => {
          if (!active) return;
          setLabGroups(value);
          setLoadError(null);
          markLoaded();
        },
        (error) => handleError('labGroups', error),
      ),
      subscribeLabMembers(
        (value) => {
          if (!active) return;
          setLabMembers(value);
          setLoadError(null);
          markLoaded();
        },
        (error) => handleError('labMembers', error),
      ),
      subscribeFines((feed) => {
        if (!active) return;
        setFines(feed.items);
      }),
      subscribePayments((feed) => {
        if (!active) return;
        setPayments(feed.items);
      }),
    ];

    return () => {
      active = false;
      unsubscribers.forEach((unsubscribe) => unsubscribe());
    };
  }, []);

  const uniquePraktikan = useMemo(
    () =>
      new Set(
        labMembers
          .filter((member) => member.role === 'praktikan')
          .map((member) => member.userId),
      ).size,
    [labMembers],
  );

  const uniqueAsprak = useMemo(
    () =>
      new Set(
        labMembers
          .filter((member) => member.role === 'asprak')
          .map((member) => member.userId),
      ).size,
    [labMembers],
  );

  const classCount = useMemo(
    () =>
      new Set(
        labGroups.map(
          (group) => `${normalizeName(group.course)}::${normalizeName(group.className)}`,
        ),
      ).size,
    [labGroups],
  );

  const courseCount = useMemo(
    () => new Set(labGroups.map((group) => normalizeName(group.course))).size,
    [labGroups],
  );

  const perCourse = useMemo(() => {
    const buckets = new Map<
      string,
      {
        course: string;
        labCount: number;
        classes: Set<string>;
        praktikanIds: Set<string>;
      }
    >();

    labGroups.forEach((group) => {
      const key = normalizeName(group.course);
      const bucket = buckets.get(key) ?? {
        course: group.course,
        labCount: 0,
        classes: new Set<string>(),
        praktikanIds: new Set<string>(),
      };

      bucket.labCount += 1;
      bucket.classes.add(normalizeName(group.className));

      labMembers
        .filter((member) => member.labGroupId === group.id && member.role === 'praktikan')
        .forEach((member) => {
          bucket.praktikanIds.add(member.userId);
        });

      buckets.set(key, bucket);
    });

    return [...buckets.values()].sort((a, b) => a.course.localeCompare(b.course));
  }, [labGroups, labMembers]);

  const perLab = useMemo(
    () =>
      [...labGroups]
        .map((group) => ({
          group,
          activity: getLabActivity(group, schedules, sessions),
          counts: countLabMembers(group.id, labMembers),
        }))
        .sort((a, b) => {
          const byState =
            LAB_ACTIVITY_ORDER[a.activity.state] - LAB_ACTIVITY_ORDER[b.activity.state];
          if (byState !== 0) return byState;
          return `${a.group.course} ${a.group.className} ${a.group.name}`.localeCompare(
            `${b.group.course} ${b.group.className} ${b.group.name}`,
          );
        }),
    [labGroups, labMembers, schedules, sessions],
  );

  const activitySummary = useMemo(() => {
    const counts: Record<LabActivityState, number> = {
      berlangsung: 0,
      menunggu: 0,
      terjadwal: 0,
      selesai: 0,
      'tanpa-jadwal': 0,
    };
    perLab.forEach((item) => {
      counts[item.activity.state] += 1;
    });
    return counts;
  }, [perLab]);

  const activityFilterOptions: {
    key: ActivityFilter;
    label: string;
    count: number;
  }[] = [
    { key: 'all', label: 'Semua', count: perLab.length },
    { key: 'berlangsung', label: 'Berlangsung', count: activitySummary.berlangsung },
    { key: 'menunggu', label: 'Menunggu', count: activitySummary.menunggu },
    { key: 'terjadwal', label: 'Terjadwal', count: activitySummary.terjadwal },
    {
      key: 'selesai',
      label: 'Selesai',
      count: activitySummary.selesai + activitySummary['tanpa-jadwal'],
    },
  ];
  const activeActivityFilterLabel =
    activityFilterOptions.find((option) => option.key === activityFilter)?.label ?? 'Semua';

  const filteredLabs = useMemo(() => {
    if (activityFilter === 'all') return perLab;
    if (activityFilter === 'selesai') {
      return perLab.filter(
        (item) =>
          item.activity.state === 'selesai' || item.activity.state === 'tanpa-jadwal',
      );
    }
    return perLab.filter((item) => item.activity.state === activityFilter);
  }, [perLab, activityFilter]);

  const scheduleOverview = useMemo(
    () => getScheduleOverview(labGroups, schedules, sessions, new Date(), periodRange),
    [labGroups, schedules, sessions, periodRange],
  );

  /** Riwayat kegiatan praktikum yang sudah selesai (SRS-38). */
  const labHistory = useMemo(
    () => getLabHistory(labGroups, schedules, sessions, new Date(), periodRange),
    [labGroups, schedules, sessions, periodRange],
  );

  /** Ringkasan & riwayat keuangan denda praktikum pada dashboard (SRS-39 & SRS-40). */
  const enrichedFines = useMemo(
    () => enrichFines(fines, getUser, getScheduleForSession),
    [fines, getScheduleForSession, getUser],
  );

  const searchKey = searchQuery.trim().toLocaleLowerCase();

  const periodFilteredFines = useMemo(
    () =>
      enrichedFines.filter((fine) => {
        if (period !== 'semua') {
          const dateKey = (fine.createdAt ?? '').slice(0, 10);
          if (!dateKey || !isWithinPeriod(dateKey, periodRange)) {
            return false;
          }
        }
        if (!searchKey) return true;
        return (
          (fine.userName ?? fine.userId).toLocaleLowerCase().includes(searchKey) ||
          (fine.course ?? '').toLocaleLowerCase().includes(searchKey) ||
          (fine.labName ?? '').toLocaleLowerCase().includes(searchKey)
        );
      }),
    [enrichedFines, period, periodRange, searchKey],
  );

  const financeSummary = useMemo(
    () => buildFinanceSummary(periodFilteredFines, payments),
    [payments, periodFilteredFines],
  );

  const combinedSchedules = useMemo(
    () => [
      ...scheduleOverview.ongoing.map((item) => ({ ...item, live: true })),
      ...scheduleOverview.upcoming.map((item) => ({ ...item, live: false })),
    ],
    [scheduleOverview],
  );

  /** Filter status kegiatan + pencarian dipakai bersama. */
  const visibleLabs = useMemo(
    () =>
      filteredLabs.filter(
        (item) =>
          !searchKey ||
          item.group.course.toLocaleLowerCase().includes(searchKey) ||
          item.group.name.toLocaleLowerCase().includes(searchKey),
      ),
    [filteredLabs, searchKey],
  );

  const visibleSchedules = useMemo(
    () =>
      combinedSchedules.filter(
        (row) =>
          !searchKey ||
          row.course.toLocaleLowerCase().includes(searchKey) ||
          row.labName.toLocaleLowerCase().includes(searchKey),
      ),
    [combinedSchedules, searchKey],
  );

  const visibleHistory = useMemo(
    () =>
      labHistory.filter(
        (row) =>
          !searchKey ||
          row.course.toLocaleLowerCase().includes(searchKey) ||
          row.labName.toLocaleLowerCase().includes(searchKey),
      ),
    [labHistory, searchKey],
  );

  const visibleCourses = useMemo(
    () =>
      perCourse.filter(
        (item) => !searchKey || item.course.toLocaleLowerCase().includes(searchKey),
      ),
    [perCourse, searchKey],
  );

  const maxCoursePraktikan = Math.max(
    1,
    ...perCourse.map((item) => item.praktikanIds.size),
  );

  const unusedCourses = Math.max(0, courses.length - courseCount);

  return (
    <View style={styles.screen}>
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingBottom: insets.bottom + 116 },
          ]}
          showsVerticalScrollIndicator={false}>
          <DashboardCapsule
            title="Dashboard Aslab"
            subtitle="Pantau laboratorium, jadwal, dan praktikan"
            badges={[
              { icon: 'book-outline', label: `${courseCount} Matkul` },
              { icon: 'albums-outline', label: `${classCount} Kelas` },
              { icon: 'shield-checkmark-outline', label: `${uniqueAsprak} Asprak` },
            ]}
            headerNote={
              unusedCourses > 0
                ? `${unusedCourses} mata kuliah di katalog belum memiliki lab kelas.`
                : null
            }
            stats={[
              {
                label: 'Laboratorium',
                value: labGroups.length,
                onPress: () => router.push('/aslab/laboratorium'),
              },
              {
                label: 'Praktikan',
                value: uniquePraktikan,
                onPress: () => setActiveOverview('matkul'),
              },
              {
                label: 'Sesi Aktif',
                value: activitySummary.berlangsung,
                active: activitySummary.berlangsung > 0,
                onPress: () => router.push('/aslab/jadwal'),
              },
            ]}
          />

          {loadError ? (
            <View
              style={[
                styles.errorBox,
                { backgroundColor: theme.dangerSoft, borderColor: theme.danger },
              ]}>
              <ThemedText type="small" style={{ color: theme.danger }}>
                {loadError}
              </ThemedText>
            </View>
          ) : null}

          {/* Menu cepat */}
          <View style={styles.sectionBlock}>
            <View style={styles.quickRow}>
              {[
                {
                  label: 'Lab Kelas',
                  icon: 'business-outline' as const,
                  onPress: () => router.push('/aslab/laboratorium'),
                },
                {
                  label: 'Ruang Lab',
                  icon: 'location-outline' as const,
                  onPress: () =>
                    router.push({
                      pathname: '/aslab/laboratorium',
                      params: { tab: 'ruang' },
                    }),
                },
                {
                  label: 'Jadwal',
                  icon: 'calendar-outline' as const,
                  onPress: () => router.push('/aslab/jadwal'),
                },
                {
                  label: 'Peta Lab',
                  icon: 'map-outline' as const,
                  onPress: () => router.push('/aslab/peta'),
                },
                {
                  label: 'Keuangan',
                  icon: 'wallet-outline' as const,
                  onPress: () => router.push('/aslab/keuangan'),
                },
                {
                  label: 'Anggota',
                  icon: 'people-outline' as const,
                  onPress: () => router.push('/aslab/anggota'),
                },
              ].map((item) => (
                <Pressable
                  key={item.label}
                  accessibilityRole="button"
                  accessibilityLabel={item.label}
                  onPress={item.onPress}
                  style={({ pressed }) => [
                    styles.quickItem,
                    pressed && styles.pressed,
                  ]}>
                  <View style={styles.quickIconCircle}>
                    <Ionicons
                      name={item.icon}
                      size={21}
                      color={AslabTokens.primary}
                    />
                  </View>
                  <ThemedText style={styles.quickLabel} numberOfLines={1}>
                    {item.label}
                  </ThemedText>
                </Pressable>
              ))}
            </View>
          </View>

          {/* Satu Bagian Fokus dengan Segmented Tab (anti informasi menumpuk) */}
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeaderRow}>
              <ThemedText style={styles.sectionTitle}>Pantauan Praktikum</ThemedText>
            </View>

            {/* Pencarian + filter periode berjajar (SRS-40) */}
            <View style={styles.controlRow}>
              <StyledSearchBar
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Cari lab/matkul"
                style={styles.flex}
              />

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Filter periode: ${periodRange.label}`}
                accessibilityState={{ expanded: periodMenuOpen }}
                onPress={() => {
                  setActivityFilterMenuOpen(false);
                  setPeriodMenuOpen(true);
                }}
                style={({ pressed }) => [
                  styles.periodPill,
                  period !== 'semua' && styles.periodPillActive,
                  pressed && styles.pressed,
                ]}>
                <Ionicons
                  name="options-outline"
                  size={15}
                  color={period !== 'semua' ? '#FFFFFF' : AslabTokens.primary}
                />
                <ThemedText
                  numberOfLines={1}
                  style={[
                    styles.periodPillText,
                    period !== 'semua' && styles.periodPillTextActive,
                  ]}>
                  {periodRange.label}
                </ThemedText>
                <Ionicons
                  name="chevron-down"
                  size={13}
                  color={period !== 'semua' ? '#FFFFFF' : AslabTokens.primary}
                />
              </Pressable>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.segmentScroll}
              contentContainerStyle={styles.segmentContainer}>
              {(
                [
                  { key: 'kegiatan', label: 'Kegiatan', icon: 'pulse-outline' },
                  { key: 'jadwal', label: 'Jadwal Dekat', icon: 'time-outline' },
                  { key: 'riwayat', label: 'Riwayat', icon: 'time' },
                  { key: 'keuangan', label: 'Keuangan', icon: 'wallet-outline' },
                  { key: 'matkul', label: 'Per Matkul', icon: 'bar-chart-outline' },
                ] as {
                  key: OverviewTab;
                  label: string;
                  icon: keyof typeof Ionicons.glyphMap;
                }[]
              ).map((tab) => {
                const active = activeOverview === tab.key;
                return (
                  <Pressable
                    key={tab.key}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      setActiveOverview(tab.key);
                      setActivityFilterMenuOpen(false);
                    }}
                    style={[
                      styles.segmentTab,
                      active && styles.segmentTabActive,
                    ]}>
                    <Ionicons
                      name={tab.icon}
                      size={14}
                      color={active ? '#FFFFFF' : AslabTokens.inkMuted}
                    />
                    <ThemedText
                      numberOfLines={1}
                      style={[
                        styles.segmentText,
                        active && styles.segmentTextActive,
                      ]}>
                      {tab.label}
                    </ThemedText>
                  </Pressable>
                );
              })}
            </ScrollView>

            {activeOverview === 'kegiatan' ? (
              <View style={styles.tabBody}>
                {perLab.length === 0 ? (
                  <EmptyOverviewCard
                    title="Belum ada laboratorium"
                    subtitle="Buat lab kelas di menu Laboratorium untuk mulai memantau kegiatan."
                    actionLabel="Kelola Laboratorium"
                    onPress={() => router.push('/aslab/laboratorium')}
                  />
                ) : visibleLabs.length === 0 ? (
                  <View style={styles.softInfoBox}>
                    <ThemedText type="small" style={{ color: AslabTokens.inkMuted }}>
                      Tidak ada lab dengan status ini sekarang.
                    </ThemedText>
                  </View>
                ) : (
                  <View style={styles.cardList}>
                    {visibleLabs.slice(0, DASHBOARD_CARD_LIMIT).map((item) => {
                      const isLive = item.activity.state === 'berlangsung';
                      const badgeStyle = getActivityTone(item.activity.state);

                      return (
                        <Pressable
                          key={item.group.id}
                          accessibilityRole="button"
                          accessibilityLabel={`${item.group.course} kelas ${item.group.className} ${item.group.name}, status ${item.activity.label}`}
                          onPress={() => router.push('/aslab/laboratorium')}
                          style={({ pressed }) => [
                            styles.itemCard,
                            isLive && styles.itemCardHighlight,
                            pressed && styles.pressed,
                          ]}>
                          <View
                            style={[
                              styles.itemAvatar,
                              {
                                backgroundColor: isLive
                                  ? AslabTokens.primary
                                  : AslabTokens.surfaceSoft,
                              },
                            ]}>
                            <ThemedText
                              style={[
                                styles.itemAvatarText,
                                {
                                  color: isLive ? '#FFFFFF' : AslabTokens.primary,
                                },
                              ]}>
                              {item.group.name}
                            </ThemedText>
                          </View>

                          <View style={styles.flex}>
                            <View style={styles.itemTitleRow}>
                              <ThemedText style={styles.itemTitle} numberOfLines={1}>
                                {item.group.course} · Kls {item.group.className}
                              </ThemedText>
                              <View
                                style={[
                                  styles.statusPill,
                                  { backgroundColor: badgeStyle.bg },
                                ]}>
                                {isLive ? (
                                  <View
                                    style={[
                                      styles.statusDot,
                                      { backgroundColor: badgeStyle.fg },
                                    ]}
                                  />
                                ) : null}
                                <ThemedText
                                  style={[
                                    styles.statusPillText,
                                    { color: badgeStyle.fg },
                                  ]}>
                                  {ACTIVITY_LABEL[item.activity.state]}
                                </ThemedText>
                              </View>
                            </View>

                            <ThemedText style={styles.itemSubtitle} numberOfLines={1}>
                              {item.activity.slot
                                ? `${item.activity.slot.ruang} · ${formatDate(item.activity.slot.date)} · ${item.activity.slot.startTime}`
                                : item.activity.detail}
                            </ThemedText>

                            <ThemedText style={styles.itemMeta} numberOfLines={1}>
                              {item.counts.praktikan} praktikan · {item.counts.asprak} asprak
                            </ThemedText>
                          </View>

                          <Ionicons
                            name="chevron-forward"
                            size={16}
                            color={AslabTokens.inkMuted}
                          />
                        </Pressable>
                      );
                    })}

                    {visibleLabs.length > DASHBOARD_CARD_LIMIT ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => router.push('/aslab/laboratorium')}
                        style={({ pressed }) => [
                          styles.moreButton,
                          pressed && styles.pressed,
                        ]}>
                        <ThemedText style={styles.moreButtonText}>
                          Lihat {visibleLabs.length - DASHBOARD_CARD_LIMIT} lab lainnya
                        </ThemedText>
                        <Ionicons
                          name="arrow-forward"
                          size={14}
                          color={AslabTokens.primary}
                        />
                      </Pressable>
                    ) : null}
                  </View>
                )}
              </View>
            ) : activeOverview === 'jadwal' ? (
              <View style={styles.tabBody}>
                {visibleSchedules.length === 0 ? (
                  <EmptyOverviewCard
                    title="Belum ada jadwal aktif"
                    subtitle="Jadwal praktikum yang berlangsung atau akan datang pada periode ini akan tampil di sini."
                    actionLabel="Buka Halaman Jadwal"
                    onPress={() => router.push('/aslab/jadwal')}
                  />
                ) : (
                  <View style={styles.cardList}>
                    {visibleSchedules
                      .slice(0, DASHBOARD_CARD_LIMIT)
                      .map((row) => (
                        <CompactScheduleCard
                          key={`${row.id}-${row.labGroupId}`}
                          row={row}
                          live={row.live}
                        />
                      ))}

                    {visibleSchedules.length > DASHBOARD_CARD_LIMIT ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => router.push('/aslab/jadwal')}
                        style={({ pressed }) => [
                          styles.moreButton,
                          pressed && styles.pressed,
                        ]}>
                        <ThemedText style={styles.moreButtonText}>
                          Lihat semua ({visibleSchedules.length}) jadwal
                        </ThemedText>
                        <Ionicons
                          name="arrow-forward"
                          size={14}
                          color={AslabTokens.primary}
                        />
                      </Pressable>
                    ) : null}
                  </View>
                )}
              </View>
            ) : activeOverview === 'riwayat' ? (
              <View style={styles.tabBody}>
                {visibleHistory.length === 0 ? (
                  <EmptyOverviewCard
                    title="Belum ada riwayat kegiatan"
                    subtitle="Pertemuan yang sudah lewat atau sesinya sudah ditutup pada periode ini akan tercatat di sini."
                    actionLabel="Buka Halaman Jadwal"
                    onPress={() => router.push('/aslab/jadwal')}
                  />
                ) : (
                  <View style={styles.cardList}>
                    {visibleHistory.slice(0, DASHBOARD_CARD_LIMIT).map((row) => (
                      <CompactHistoryCard key={`${row.id}-${row.labGroupId}`} row={row} />
                    ))}

                    {visibleHistory.length > DASHBOARD_CARD_LIMIT ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => router.push('/aslab/jadwal')}
                        style={({ pressed }) => [
                          styles.moreButton,
                          pressed && styles.pressed,
                        ]}>
                        <ThemedText style={styles.moreButtonText}>
                          Lihat semua ({visibleHistory.length}) riwayat
                        </ThemedText>
                        <Ionicons
                          name="arrow-forward"
                          size={14}
                          color={AslabTokens.primary}
                        />
                      </Pressable>
                    ) : null}
                  </View>
                )}
              </View>
            ) : activeOverview === 'keuangan' ? (
              <View style={styles.tabBody}>
                <View style={styles.financeSummaryRow}>
                  <View style={styles.financeStatBox}>
                    <ThemedText style={styles.financeStatLabel}>Total Denda</ThemedText>
                    <ThemedText style={styles.financeStatValue} numberOfLines={1} adjustsFontSizeToFit>
                      {formatRupiah(financeSummary.totalBilled)}
                    </ThemedText>
                  </View>
                  <View style={styles.financeStatBox}>
                    <ThemedText style={styles.financeStatLabel}>Dibayar</ThemedText>
                    <ThemedText style={styles.financeStatValue} numberOfLines={1} adjustsFontSizeToFit>
                      {formatRupiah(financeSummary.totalPaid)}
                    </ThemedText>
                  </View>
                  <View style={styles.financeStatBox}>
                    <ThemedText style={styles.financeStatLabel}>Tunggakan</ThemedText>
                    <ThemedText style={styles.financeStatValue} numberOfLines={1} adjustsFontSizeToFit>
                      {formatRupiah(financeSummary.outstanding)}
                    </ThemedText>
                  </View>
                </View>

                {financeSummary.timeline.length === 0 ? (
                  <EmptyOverviewCard
                    title="Belum ada riwayat keuangan"
                    subtitle="Tagihan dan pembayaran denda pada periode ini akan muncul otomatis."
                    actionLabel="Buka Halaman Keuangan"
                    onPress={() => router.push('/aslab/keuangan')}
                  />
                ) : (
                  <View style={styles.cardList}>
                    {financeSummary.timeline.slice(0, DASHBOARD_CARD_LIMIT).map((item) => {
                      const isPaid = item.status === 'paid';
                      const statusLabel =
                        item.status === 'paid'
                          ? 'Lunas'
                          : item.status === 'pending'
                            ? 'Pending'
                            : item.status === 'failed'
                              ? 'Gagal'
                              : 'Belum Bayar';
                      return (
                        <Pressable
                          key={item.id}
                          accessibilityRole="button"
                          onPress={() => router.push('/aslab/keuangan')}
                          style={({ pressed }) => [
                            styles.itemCard,
                            pressed && styles.pressed,
                          ]}>
                          <View
                            style={[
                              styles.itemAvatar,
                              {
                                backgroundColor: isPaid
                                  ? AslabTokens.primary
                                  : AslabTokens.surfaceSoft,
                              },
                            ]}>
                            <Ionicons
                              name={isPaid ? 'checkmark' : 'wallet-outline'}
                              size={16}
                              color={isPaid ? '#FFFFFF' : AslabTokens.primary}
                            />
                          </View>

                          <View style={styles.flex}>
                            <ThemedText style={styles.itemTitle} numberOfLines={1}>
                              {item.name}
                            </ThemedText>
                            <ThemedText style={styles.itemSubtitle} numberOfLines={1}>
                              {item.course} · Kls {item.className} · Lab {item.labName}
                            </ThemedText>
                            <ThemedText style={styles.itemMeta} numberOfLines={1}>
                              {item.createdAt ? formatDate(item.createdAt) : 'Tanggal tidak tercatat'}
                            </ThemedText>
                          </View>

                          <View style={styles.financeRight}>
                            <ThemedText style={styles.financeAmount}>
                              {formatRupiah(item.amount)}
                            </ThemedText>
                            <ThemedText
                              style={[
                                styles.financeStatusText,
                                { color: isPaid ? AslabTokens.primary : AslabTokens.inkMuted },
                              ]}>
                              {statusLabel}
                            </ThemedText>
                          </View>
                        </Pressable>
                      );
                    })}

                    <Pressable
                      accessibilityRole="button"
                      onPress={() => router.push('/aslab/keuangan')}
                      style={({ pressed }) => [
                        styles.moreButton,
                        pressed && styles.pressed,
                      ]}>
                      <ThemedText style={styles.moreButtonText}>
                        Lihat semua ({financeSummary.timeline.length}) transaksi
                      </ThemedText>
                      <Ionicons
                        name="arrow-forward"
                        size={14}
                        color={AslabTokens.primary}
                      />
                    </Pressable>
                  </View>
                )}
              </View>
            ) : (
              <View style={styles.tabBody}>
                {visibleCourses.length === 0 ? (
                  <EmptyOverviewCard
                    title="Belum ada data mata kuliah"
                    subtitle="Tambahkan mata kuliah dan lab kelas agar sebaran praktikan terlihat di sini."
                    actionLabel="Kelola Laboratorium"
                    onPress={() => router.push('/aslab/laboratorium')}
                  />
                ) : (
                  <PaginatedCards
                    style={styles.cardList}
                    items={visibleCourses}
                    keyExtractor={(item) => item.course}
                    renderItem={(item) => {
                      const width = Math.round(
                        (item.praktikanIds.size / maxCoursePraktikan) * 100,
                      );
                      return (
                        <View style={styles.courseCard}>
                          <View style={styles.courseHeader}>
                            <View style={styles.flex}>
                              <ThemedText style={styles.itemTitle} numberOfLines={1}>
                                {item.course}
                              </ThemedText>
                              <ThemedText style={styles.itemSubtitle}>
                                {item.labCount} lab · {item.classes.size} kelas
                              </ThemedText>
                            </View>
                            <View style={styles.courseCountPill}>
                              <Ionicons
                                name="people-outline"
                                size={12}
                                color={AslabTokens.primary}
                              />
                              <ThemedText style={styles.courseCountText}>
                                {item.praktikanIds.size}
                              </ThemedText>
                            </View>
                          </View>

                          <View style={styles.barTrack}>
                            <View style={[styles.barFill, { width: `${width}%` }]} />
                          </View>
                        </View>
                      );
                    }}
                  />
                )}
              </View>
            )}
          </View>

          {loading ? (
            <ThemedText
              type="small"
              style={{ color: AslabTokens.inkMuted, textAlign: 'center' }}>
              Memuat data laboratorium...
            </ThemedText>
          ) : null}
        </ScrollView>

        {activeOverview === 'kegiatan' ? (
          <View
            pointerEvents="box-none"
            style={[
              styles.activityFilterFloating,
              { bottom: Math.max(insets.bottom, 14) + 88 },
            ]}>
            {activityFilterMenuOpen ? (
              <View style={styles.activityFilterMenu}>
                {activityFilterOptions.map((option) => {
                  const active = activityFilter === option.key;
                  return (
                    <Pressable
                      key={option.key}
                      accessibilityRole="button"
                      accessibilityLabel={`${option.label}, ${option.count} laboratorium`}
                      accessibilityState={{ selected: active }}
                      onPress={() => {
                        setActivityFilter(option.key);
                        setActivityFilterMenuOpen(false);
                      }}
                      style={({ pressed }) => [
                        styles.activityFilterOption,
                        active && styles.activityFilterOptionActive,
                        pressed && styles.pressed,
                      ]}>
                      <Ionicons
                        name="filter-outline"
                        size={14}
                        color={active ? '#FFFFFF' : AslabTokens.primary}
                      />
                      <ThemedText
                        numberOfLines={1}
                        style={[
                          styles.activityFilterOptionText,
                          active && styles.activityFilterOptionTextActive,
                        ]}>
                        {option.label} ({option.count})
                      </ThemedText>
                      {active ? (
                        <Ionicons name="checkmark" size={15} color="#FFFFFF" />
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                activityFilterMenuOpen
                  ? 'Tutup filter status'
                  : `Filter status: ${activeActivityFilterLabel}`
              }
              accessibilityState={{ expanded: activityFilterMenuOpen }}
              onPress={() => setActivityFilterMenuOpen((open) => !open)}
              style={({ pressed }) => [
                styles.activityFilterFab,
                activityFilter !== 'all' && styles.activityFilterFabActive,
                pressed && styles.pressed,
              ]}>
              <Ionicons
                name={activityFilterMenuOpen ? 'close' : 'filter-outline'}
                size={21}
                color="#FFFFFF"
              />
            </Pressable>
          </View>
        ) : null}

        {/* Dropdown filter periode (SRS-40) */}
        <Modal
          visible={periodMenuOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setPeriodMenuOpen(false)}>
          <View style={styles.filterBackdrop}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setPeriodMenuOpen(false)}
            />

            <View style={styles.filterCard}>
              <View style={styles.filterHeader}>
                <ThemedText style={styles.filterTitle}>Filter Periode</ThemedText>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Tutup filter"
                  hitSlop={8}
                  onPress={() => setPeriodMenuOpen(false)}>
                  <Ionicons name="close" size={18} color={AslabTokens.inkMuted} />
                </Pressable>
              </View>

              <ThemedText style={styles.filterSubtitle}>
                Berlaku untuk Jadwal Dekat, Riwayat, dan Keuangan di Pantauan Praktikum.
              </ThemedText>

              {PERIOD_OPTIONS.map((option) => {
                const active = period === option.key;
                const range = resolvePeriodRange(option.key);
                const description =
                  option.key === 'semua'
                    ? 'Tanpa batas waktu'
                    : option.key === 'hari'
                      ? 'Hanya kegiatan hari ini'
                      : `${formatDate(range.start)} – ${formatDate(range.end)}`;

                return (
                  <Pressable
                    key={option.key}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      setPeriod(option.key);
                      setPeriodMenuOpen(false);
                    }}
                    style={({ pressed }) => [
                      styles.filterOption,
                      active && styles.filterOptionActive,
                      pressed && styles.pressed,
                    ]}>
                    <View style={styles.flex}>
                      <ThemedText
                        style={[
                          styles.filterOptionLabel,
                          active && { color: AslabTokens.primary },
                        ]}>
                        {option.label}
                      </ThemedText>
                      <ThemedText style={styles.filterOptionDesc}>
                        {description}
                      </ThemedText>
                    </View>
                    {active ? (
                      <Ionicons
                        name="checkmark-circle"
                        size={18}
                        color={AslabTokens.primary}
                      />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          </View>
        </Modal>
      </SafeAreaView>
    </View>
  );
}

function CompactScheduleCard({
  row,
  live,
}: {
  row: UpcomingScheduleItem;
  live: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push('/aslab/jadwal')}
      style={({ pressed }) => [
        styles.itemCard,
        live && styles.itemCardHighlight,
        pressed && styles.pressed,
      ]}>
      <View
        style={[
          styles.scheduleTimeBox,
          {
            backgroundColor: live ? AslabTokens.primary : AslabTokens.surfaceSoft,
          },
        ]}>
        <ThemedText
          style={[
            styles.scheduleDayText,
            { color: live ? '#FFFFFF' : AslabTokens.primary },
          ]}>
          {describeDayOffset(row.date)}
        </ThemedText>
        <ThemedText
          style={[
            styles.scheduleHourText,
            { color: live ? '#FFFFFF' : AslabTokens.primary },
          ]}>
          {row.startTime}
        </ThemedText>
      </View>

      <View style={styles.flex}>
        <ThemedText style={styles.itemTitle} numberOfLines={1}>
          {row.course} · {row.className}
        </ThemedText>
        <ThemedText style={styles.itemSubtitle} numberOfLines={1}>
          Lab {row.labName} · {row.ruang}
        </ThemedText>
        <ThemedText style={styles.itemMeta} numberOfLines={1}>
          {formatDate(row.date)} · {row.startTime}–{row.endTime} WIB
        </ThemedText>
      </View>

      <SessionStatusBadge status={row.sessionStatus} />
    </Pressable>
  );
}

function CompactHistoryCard({ row }: { row: LabHistoryItem }) {
  const [, month, day] = row.date.slice(0, 10).split('-');
  const dayLabel = `${day}/${month}`;
  const duration =
    row.durationMinutes !== null
      ? `${row.durationMinutes} menit`
      : `${row.startTime}–${row.endTime} WIB`;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Riwayat ${row.course} kelas ${row.className} ${row.labName}, ${row.date}`}
      onPress={() => router.push('/aslab/jadwal')}
      style={({ pressed }) => [styles.itemCard, pressed && styles.pressed]}>
      <View style={[styles.scheduleTimeBox, { backgroundColor: AslabTokens.surfaceMuted }]}>
        <ThemedText style={[styles.scheduleDayText, { color: AslabTokens.inkMuted }]}>
          {dayLabel}
        </ThemedText>
        <ThemedText style={[styles.scheduleHourText, { color: AslabTokens.primary }]}>
          {row.startTime}
        </ThemedText>
      </View>

      <View style={styles.flex}>
        <ThemedText style={styles.itemTitle} numberOfLines={1}>
          {row.course} · Kls {row.className}
        </ThemedText>
        <ThemedText style={styles.itemSubtitle} numberOfLines={1}>
          Lab {row.labName} · {row.ruang}
        </ThemedText>
        <ThemedText style={styles.itemMeta} numberOfLines={1}>
          {formatDate(row.date)} · {duration}
        </ThemedText>
      </View>

      <View
        style={[
          styles.statusPill,
          { backgroundColor: AslabTokens.surfaceSoft },
        ]}>
        <Ionicons name="checkmark" size={11} color={AslabTokens.primary} />
        <ThemedText
          style={[styles.statusPillText, { color: AslabTokens.primary }]}>
          Selesai
        </ThemedText>
      </View>
    </Pressable>
  );
}

function EmptyOverviewCard({
  title,
  subtitle,
  actionLabel,
  onPress,
}: {
  title: string;
  subtitle: string;
  actionLabel: string;
  onPress: () => void;
}) {
  return (
    <View style={styles.emptyCard}>
      <View style={styles.emptyIconWrap}>
        <Ionicons name="file-tray-outline" size={22} color={AslabTokens.primary} />
      </View>
      <ThemedText style={styles.emptyTitle}>{title}</ThemedText>
      <ThemedText style={styles.emptySubtitle}>{subtitle}</ThemedText>
      <Pressable
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => [
          styles.emptyButton,
          pressed && styles.pressed,
        ]}>
        <ThemedText style={styles.emptyButtonText}>{actionLabel}</ThemedText>
      </Pressable>
    </View>
  );
}

function getActivityTone(state: LabActivityState) {
  switch (state) {
    case 'berlangsung':
      return { bg: AslabTokens.primary, fg: '#FFFFFF' };
    case 'menunggu':
      return { bg: '#F4E4C8', fg: '#7A4F0B' };
    case 'terjadwal':
      return { bg: AslabTokens.surfaceSoft, fg: AslabTokens.primary };
    default:
      return { bg: AslabTokens.surfaceMuted, fg: AslabTokens.inkMuted };
  }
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
    paddingTop: Spacing.three,
    gap: Spacing.three + 4,
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  errorBox: {
    padding: Spacing.three,
    borderRadius: 16,
    borderWidth: 1,
  },
  summaryStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  summaryChip: {
    flex: 1,
    minWidth: 92,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: AslabTokens.surface,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: AslabTokens.borderSubtle,
  },
  summaryChipText: {
    fontFamily: Fonts.semiBold,
    fontSize: 11,
    color: AslabTokens.primary,
  },
  unusedHint: {
    fontFamily: Fonts.regular,
    fontSize: 11,
    color: AslabTokens.inkMuted,
    textAlign: 'center',
    marginTop: -Spacing.two,
  },
  heroCard: {
    borderRadius: 26,
    padding: Spacing.three + 4,
    gap: Spacing.three,
    overflow: 'hidden',
    shadowColor: '#252E18',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.18,
    shadowRadius: 18,
    elevation: 6,
  },
  heroCircleTop: {
    position: 'absolute',
    top: -45,
    right: -35,
    width: 140,
    height: 140,
    borderRadius: 70,
    backgroundColor: 'rgba(255, 255, 255, 0.09)',
  },
  heroCircleBottom: {
    position: 'absolute',
    bottom: -55,
    left: -30,
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  heroEyebrowPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  heroEyebrowText: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    letterSpacing: 0.8,
    color: '#FFFFFF',
  },
  heroLivePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#E4ECD6',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  heroLiveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#354024',
  },
  heroLiveText: {
    fontFamily: Fonts.bold,
    fontSize: 11,
    color: '#354024',
  },
  heroMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderRadius: 20,
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.two,
  },
  heroMetricBlock: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  heroMetricDivider: {
    width: 1,
    height: 40,
    backgroundColor: 'rgba(255, 255, 255, 0.24)',
  },
  heroMetricValue: {
    fontFamily: Fonts.bold,
    fontSize: 32,
    lineHeight: 38,
    color: '#FFFFFF',
  },
  heroMetricLabel: {
    fontFamily: Fonts.medium,
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.86)',
  },
  heroSubStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  heroChip: {
    flex: 1,
    minWidth: 92,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderRadius: 999,
  },
  heroChipText: {
    fontFamily: Fonts.semiBold,
    fontSize: 11,
    color: '#FFFFFF',
  },
  heroNote: {
    fontFamily: Fonts.regular,
    fontSize: 11,
    color: 'rgba(255, 255, 255, 0.8)',
    textAlign: 'center',
  },
  sectionBlock: {
    gap: Spacing.two + 2,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  sectionTitle: {
    fontFamily: Fonts.bold,
    fontSize: 17,
    color: AslabTokens.ink,
  },
  controlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    backgroundColor: AslabTokens.surface,
    borderRadius: 999,
    paddingHorizontal: Spacing.three,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: AslabTokens.borderSubtle,
  },
  searchInput: {
    flex: 1,
    fontFamily: Fonts.regular,
    fontSize: 12,
    color: AslabTokens.ink,
    paddingVertical: 0,
  },
  searchClear: {
    paddingHorizontal: 2,
  },
  periodPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    maxWidth: 148,
    paddingHorizontal: Spacing.three,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: AslabTokens.borderSubtle,
    backgroundColor: AslabTokens.surface,
  },
  periodPillActive: {
    backgroundColor: AslabTokens.primary,
    borderColor: AslabTokens.primary,
  },
  periodPillText: {
    flexShrink: 1,
    fontFamily: Fonts.semiBold,
    fontSize: 11,
    color: AslabTokens.primary,
  },
  periodPillTextActive: {
    color: '#FFFFFF',
  },
  filterBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(18, 22, 12, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.four,
  },
  filterCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: AslabTokens.surface,
    borderRadius: 22,
    padding: Spacing.four,
    gap: Spacing.two,
  },
  filterHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  filterTitle: {
    fontFamily: Fonts.bold,
    fontSize: 16,
    color: AslabTokens.ink,
  },
  filterSubtitle: {
    fontFamily: Fonts.regular,
    fontSize: 11,
    lineHeight: 16,
    color: AslabTokens.inkMuted,
    marginBottom: Spacing.one,
  },
  filterOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 2,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: AslabTokens.borderSubtle,
    backgroundColor: AslabTokens.canvas,
  },
  filterOptionActive: {
    borderColor: AslabTokens.primary,
    backgroundColor: AslabTokens.surfaceSoft,
  },
  filterOptionLabel: {
    fontFamily: Fonts.semiBold,
    fontSize: 13,
    color: AslabTokens.ink,
  },
  filterOptionDesc: {
    fontFamily: Fonts.regular,
    fontSize: 10,
    lineHeight: 14,
    color: AslabTokens.inkMuted,
    marginTop: 1,
  },
  quickRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  quickItem: {
    width: '31.5%',
    flexGrow: 0,
    alignItems: 'center',
    gap: 6,
    backgroundColor: AslabTokens.surface,
    paddingVertical: Spacing.two + 4,
    paddingHorizontal: 4,
    borderRadius: 20,
    shadowColor: '#242B18',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },
  quickIconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: AslabTokens.surfaceSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickLabel: {
    fontFamily: Fonts.semiBold,
    fontSize: 11,
    color: AslabTokens.ink,
    textAlign: 'center',
  },
  segmentScroll: {
    flexGrow: 0,
  },
  segmentContainer: {
    flexDirection: 'row',
    backgroundColor: AslabTokens.surfaceMuted,
    borderRadius: 999,
    padding: 4,
    gap: 4,
  },
  segmentTab: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    paddingHorizontal: Spacing.three,
    minHeight: 38,
    borderRadius: 999,
  },
  segmentTabActive: {
    backgroundColor: AslabTokens.primary,
    shadowColor: '#242B18',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 6,
    elevation: 2,
  },
  segmentText: {
    fontFamily: Fonts.semiBold,
    fontSize: 11,
    color: AslabTokens.inkMuted,
  },
  segmentTextActive: {
    color: '#FFFFFF',
  },
  tabBody: {
    gap: Spacing.two + 2,
  },
  activityFilterFloating: {
    position: 'absolute',
    right: Spacing.three,
    zIndex: 10,
    alignItems: 'flex-end',
    gap: Spacing.two,
  },
  activityFilterMenu: {
    alignItems: 'flex-end',
    gap: Spacing.one,
  },
  activityFilterOption: {
    minWidth: 156,
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(213, 200, 171, 0.8)',
    backgroundColor: 'rgba(248, 243, 231, 0.96)',
    shadowColor: '#242B18',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 9,
    elevation: 5,
  },
  activityFilterOptionActive: {
    borderColor: AslabTokens.primary,
    backgroundColor: AslabTokens.primary,
  },
  activityFilterOptionText: {
    flex: 1,
    fontFamily: Fonts.semiBold,
    fontSize: 11,
    color: AslabTokens.ink,
  },
  activityFilterOptionTextActive: {
    color: '#FFFFFF',
  },
  activityFilterFab: {
    width: 52,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 26,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.82)',
    backgroundColor: AslabTokens.primary,
    shadowColor: '#242B18',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.24,
    shadowRadius: 10,
    elevation: 8,
  },
  activityFilterFabActive: {
    backgroundColor: AslabTokens.ink,
  },
  cardList: {
    gap: Spacing.two + 2,
  },
  itemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 4,
    backgroundColor: AslabTokens.surface,
    padding: Spacing.three,
    borderRadius: 20,
    shadowColor: '#242B18',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },
  itemCardHighlight: {
    backgroundColor: '#FAFDF6',
    borderWidth: 1.5,
    borderColor: AslabTokens.primary,
  },
  itemAvatar: {
    width: 46,
    height: 46,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemAvatarText: {
    fontFamily: Fonts.bold,
    fontSize: 13,
  },
  itemTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  itemTitle: {
    flex: 1,
    fontFamily: Fonts.bold,
    fontSize: 14,
    color: AslabTokens.ink,
  },
  itemSubtitle: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    color: AslabTokens.inkMuted,
    marginTop: 1,
  },
  itemMeta: {
    fontFamily: Fonts.medium,
    fontSize: 11,
    color: AslabTokens.accentBright,
    marginTop: 2,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  statusDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
  },
  statusPillText: {
    fontFamily: Fonts.bold,
    fontSize: 10,
  },
  scheduleTimeBox: {
    minWidth: 58,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    paddingHorizontal: 6,
    borderRadius: 14,
  },
  scheduleDayText: {
    fontFamily: Fonts.semiBold,
    fontSize: 9,
  },
  scheduleHourText: {
    fontFamily: Fonts.bold,
    fontSize: 13,
  },
  courseCard: {
    backgroundColor: AslabTokens.surface,
    padding: Spacing.three,
    borderRadius: 18,
    gap: Spacing.two,
    shadowColor: '#242B18',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  courseHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  courseCountPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: AslabTokens.surfaceSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  courseCountText: {
    fontFamily: Fonts.bold,
    fontSize: 12,
    color: AslabTokens.primary,
  },
  barTrack: {
    height: 7,
    borderRadius: 4,
    backgroundColor: AslabTokens.surfaceSoft,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 4,
    backgroundColor: AslabTokens.accent,
  },
  moreButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: AslabTokens.surfaceSoft,
    paddingVertical: 11,
    borderRadius: 999,
  },
  moreButtonText: {
    fontFamily: Fonts.bold,
    fontSize: 12,
    color: AslabTokens.primary,
  },
  financeSummaryRow: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  financeStatBox: {
    flex: 1,
    backgroundColor: AslabTokens.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: AslabTokens.borderSubtle,
    padding: Spacing.two + 2,
    gap: 2,
  },
  financeStatLabel: {
    fontFamily: Fonts.regular,
    fontSize: 10,
    color: AslabTokens.inkMuted,
  },
  financeStatValue: {
    fontFamily: Fonts.bold,
    fontSize: 13,
    color: AslabTokens.ink,
  },
  financeRight: {
    alignItems: 'flex-end',
    gap: 2,
  },
  financeAmount: {
    fontFamily: Fonts.bold,
    fontSize: 12.5,
    color: AslabTokens.ink,
  },
  financeStatusText: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
  },
  softInfoBox: {
    backgroundColor: AslabTokens.surface,
    padding: Spacing.three,
    borderRadius: 16,
    alignItems: 'center',
  },
  emptyCard: {
    backgroundColor: AslabTokens.surface,
    padding: Spacing.four,
    borderRadius: 22,
    alignItems: 'center',
    gap: Spacing.one + 2,
    shadowColor: '#242B18',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.04,
    shadowRadius: 10,
    elevation: 2,
  },
  emptyIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: AslabTokens.surfaceSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  emptyTitle: {
    fontFamily: Fonts.bold,
    fontSize: 15,
    color: AslabTokens.ink,
  },
  emptySubtitle: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    color: AslabTokens.inkMuted,
    textAlign: 'center',
    lineHeight: 18,
  },
  emptyButton: {
    marginTop: Spacing.one,
    backgroundColor: AslabTokens.primary,
    paddingHorizontal: Spacing.four,
    paddingVertical: 10,
    borderRadius: 999,
  },
  emptyButtonText: {
    fontFamily: Fonts.bold,
    fontSize: 12,
    color: '#FFFFFF',
  },
  pressed: {
    opacity: 0.8,
    transform: [{ scale: 0.98 }],
  },
});
