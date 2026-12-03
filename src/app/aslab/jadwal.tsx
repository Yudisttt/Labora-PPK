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
import { ThemedText } from '@/components/themed-text';
import { Fonts, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { subscribeLabGroups } from '@/services/lab-groups';
import { useApp } from '@/state/app-context';
import type { LabGroup } from '@/types';
import { formatDate } from '@/utils/format';
import {
  PERIOD_OPTIONS,
  describeDayOffset,
  getLabHistory,
  getScheduleOverview,
  resolvePeriodRange,
  type LabHistoryItem,
  type PeriodKey,
  type UpcomingScheduleItem,
} from '@/utils/lab-status';

type TabKey = 'berlangsung' | 'mendatang' | 'riwayat';

export default function AslabJadwalScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { schedules, sessions } = useApp();

  const [labGroups, setLabGroups] = useState<LabGroup[]>([]);
  const [activeTab, setActiveTab] = useState<TabKey>('berlangsung');
  const [period, setPeriod] = useState<PeriodKey>('semua');
  const [periodMenuOpen, setPeriodMenuOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const periodRange = useMemo(() => resolvePeriodRange(period), [period]);

  useEffect(() => {
    const unsubscribe = subscribeLabGroups(
      (value) => {
        setLabGroups(value);
        setError(null);
      },
      (subscribeError) => {
        const code = 'code' in subscribeError ? String(subscribeError.code) : '';
        setError(
          code === 'permission-denied'
            ? 'Akses "labGroups" ditolak Firestore. Pastikan firestore.rules terbaru sudah dipublikasikan.'
            : subscribeError.message,
        );
      },
    );

    return () => unsubscribe();
  }, []);

  const overview = useMemo(
    () => getScheduleOverview(labGroups, schedules, sessions, new Date(), periodRange),
    [labGroups, schedules, sessions, periodRange],
  );

  /** Riwayat kegiatan praktikum (SRS-38). */
  const history = useMemo(
    () => getLabHistory(labGroups, schedules, sessions, new Date(), periodRange),
    [labGroups, schedules, sessions, periodRange],
  );

  const visibleRows: UpcomingScheduleItem[] =
    activeTab === 'berlangsung'
      ? overview.ongoing
      : activeTab === 'mendatang'
        ? overview.upcoming
        : [];

  const visibleHistory: LabHistoryItem[] = activeTab === 'riwayat' ? history : [];
  const isEmpty = activeTab === 'riwayat' ? history.length === 0 : visibleRows.length === 0;

  const tabs: {
    key: TabKey;
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
    count: number;
  }[] = [
    {
      key: 'berlangsung',
      label: 'Berlangsung',
      icon: 'radio-button-on-outline',
      count: overview.ongoing.length,
    },
    {
      key: 'mendatang',
      label: 'Mendatang',
      icon: 'calendar-outline',
      count: overview.upcoming.length,
    },
    {
      key: 'riwayat',
      label: 'Riwayat',
      icon: 'time-outline',
      count: history.length,
    },
  ];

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
            variant="page"
            title="Jadwal Praktikum"
            subtitle="Sesi berlangsung & akan datang di lab kamu"
            showGreeting={false}
            stats={[]}
            backAction={{
              label: 'Kembali',
              onPress: () =>
                router.canGoBack() ? router.back() : router.replace('/aslab/dashboard'),
            }}
          />

          {error ? (
            <View
              style={[
                styles.errorBox,
                { backgroundColor: theme.dangerSoft, borderColor: theme.danger },
              ]}>
              <ThemedText type="small" style={{ color: theme.danger }}>
                {error}
              </ThemedText>
            </View>
          ) : null}

          <View style={styles.tabShell}>
            {tabs.map((tab) => {
              const active = activeTab === tab.key;
              return (
                <Pressable
                  key={tab.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => setActiveTab(tab.key)}
                  style={({ pressed }) => [
                    styles.tabPill,
                    active && styles.tabPillActive,
                    pressed && styles.pressed,
                  ]}>
                  <View
                    style={[
                      styles.tabIconWrap,
                      active && styles.tabIconWrapActive,
                    ]}>
                    <Ionicons
                      name={tab.icon}
                      size={14}
                      color={active ? '#FFFFFF' : AslabTokens.primary}
                    />
                  </View>
                  <ThemedText
                    numberOfLines={1}
                    style={[
                      styles.tabLabel,
                      active && styles.tabLabelActive,
                    ]}>
                    {tab.label} ({tab.count})
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.headingBlock}>
            <ThemedText style={styles.heading}>
              {activeTab === 'berlangsung'
                ? 'Sedang Berlangsung'
                : activeTab === 'mendatang'
                  ? 'Jadwal Akan Datang'
                  : 'Riwayat Kegiatan'}
            </ThemedText>
          </View>

          {/* Filter periode (SRS-40) */}
          <View style={styles.controlRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Filter periode: ${periodRange.label}`}
              accessibilityState={{ expanded: periodMenuOpen }}
              onPress={() => setPeriodMenuOpen(true)}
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

          {isEmpty ? (
            <View style={styles.emptyBox}>
              <View style={styles.emptyIconCircle}>
                <Ionicons
                  name={
                    activeTab === 'riwayat'
                      ? 'time-outline'
                      : 'calendar-clear-outline'
                  }
                  size={24}
                  color={AslabTokens.primary}
                />
              </View>
              <ThemedText style={styles.emptyTitle}>
                {activeTab === 'riwayat' ? 'Belum ada riwayat' : 'Belum ada jadwal'}
              </ThemedText>
              <ThemedText style={styles.emptyText}>
                {labGroups.length === 0
                  ? 'Buat lab kelas lebih dulu lewat menu Laboratorium.'
                  : activeTab === 'riwayat'
                    ? 'Riwayat muncul setelah pertemuan selesai atau sesinya ditutup asisten.'
                    : 'Jadwal dibuat oleh asisten praktikum. Minta asisten menambahkan jadwal untuk mata kuliah ini.'}
              </ThemedText>
            </View>
          ) : activeTab === 'riwayat' ? (
            <PaginatedCards
              style={styles.list}
              items={visibleHistory}
              keyExtractor={(row) => `${row.id}-${row.labGroupId}`}
              renderItem={(row) => (
                <View style={styles.card}>
                  <View style={styles.cardTop}>
                    <View
                      style={[
                        styles.dateBlock,
                        { backgroundColor: AslabTokens.surfaceMuted },
                      ]}>
                      <ThemedText
                        style={[styles.dateOffset, { color: AslabTokens.inkMuted }]}>
                        {formatDate(row.date).split(',')[0]}
                      </ThemedText>
                      <ThemedText
                        style={[styles.dateHour, { color: AslabTokens.primary }]}>
                        {row.startTime}
                      </ThemedText>
                    </View>

                    <View style={styles.flex}>
                      <ThemedText style={styles.cardTitle} numberOfLines={1}>
                        {row.course} · Kls {row.className}
                      </ThemedText>
                      <ThemedText style={styles.cardSubtitle} numberOfLines={1}>
                        Lab {row.labName} · {row.ruang}
                      </ThemedText>
                      <ThemedText style={styles.cardMeta} numberOfLines={1}>
                        {formatDate(row.date)}
                      </ThemedText>
                    </View>

                    <View
                      style={[styles.statusPill, { backgroundColor: AslabTokens.surfaceSoft }]}>
                      <Ionicons name="checkmark" size={11} color={AslabTokens.primary} />
                      <ThemedText
                        style={[styles.statusPillText, { color: AslabTokens.primary }]}>
                        Selesai
                      </ThemedText>
                    </View>
                  </View>

                  <View style={styles.metaRow}>
                    <View style={styles.metaItem}>
                      <Ionicons name="time-outline" size={12} color={AslabTokens.primary} />
                      <ThemedText style={styles.metaText} numberOfLines={1}>
                        {row.durationMinutes !== null
                          ? `Sesi dibuka ${row.durationMinutes} menit`
                          : `Jadwal ${row.startTime}–${row.endTime} WIB`}
                      </ThemedText>
                    </View>
                  </View>
                </View>
              )}
            />
          ) : (
            <PaginatedCards
              style={styles.list}
              items={visibleRows}
              keyExtractor={(row) => `${row.id}-${row.labGroupId}`}
              renderItem={(row) => (
                <View
                  style={[styles.card, row.isLive && styles.cardLive]}>
                  <View style={styles.cardTop}>
                    <View
                      style={[
                        styles.dateBlock,
                        {
                          backgroundColor: row.isLive
                            ? AslabTokens.primary
                            : AslabTokens.surfaceSoft,
                        },
                      ]}>
                      <ThemedText
                        style={[
                          styles.dateOffset,
                          { color: row.isLive ? '#FFFFFF' : AslabTokens.primary },
                        ]}>
                        {describeDayOffset(row.date)}
                      </ThemedText>
                      <ThemedText
                        style={[
                          styles.dateHour,
                          { color: row.isLive ? '#FFFFFF' : AslabTokens.primary },
                        ]}>
                        {row.startTime}
                      </ThemedText>
                    </View>

                    <View style={styles.flex}>
                      <ThemedText style={styles.cardTitle} numberOfLines={1}>
                        {row.course} · {row.className}
                      </ThemedText>
                      <ThemedText style={styles.cardSubtitle} numberOfLines={1}>
                        Lab {row.labName} · {row.ruang}
                      </ThemedText>
                    </View>

                    <SessionStatusBadge status={row.sessionStatus} />
                  </View>

                  <View style={styles.metaRow}>
                    <View style={styles.metaItem}>
                      <Ionicons
                        name="calendar-outline"
                        size={13}
                        color={AslabTokens.primary}
                      />
                      <ThemedText numberOfLines={1} style={styles.metaText}>
                        {formatDate(row.date)}
                      </ThemedText>
                    </View>
                    <View style={styles.metaDivider} />
                    <View style={styles.metaItem}>
                      <Ionicons
                        name="time-outline"
                        size={13}
                        color={AslabTokens.primary}
                      />
                      <ThemedText numberOfLines={1} style={styles.metaText}>
                        {row.startTime}–{row.endTime} WIB
                      </ThemedText>
                    </View>
                  </View>
                </View>
              )}
            />
          )}
        </ScrollView>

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
                Berlaku untuk daftar jadwal dan riwayat di layar ini.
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
    gap: Spacing.three + 2,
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
  tabShell: {
    flexDirection: 'row',
    backgroundColor: AslabTokens.surfaceMuted,
    borderRadius: 22,
    padding: 4,
    gap: 4,
  },
  tabPill: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 9,
    paddingHorizontal: 4,
    borderRadius: 18,
  },
  tabPillActive: {
    backgroundColor: AslabTokens.surface,
    shadowColor: '#242B18',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 2,
  },
  tabIconWrap: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: AslabTokens.surfaceSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabIconWrapActive: {
    backgroundColor: AslabTokens.primary,
  },
  tabLabel: {
    fontFamily: Fonts.medium,
    fontSize: 11,
    color: AslabTokens.inkMuted,
  },
  tabLabelActive: {
    fontFamily: Fonts.bold,
    color: AslabTokens.ink,
  },
  headingBlock: {
    gap: 2,
  },
  heading: {
    fontFamily: Fonts.bold,
    fontSize: 18,
    color: AslabTokens.ink,
  },
  subheading: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 17,
    color: AslabTokens.inkMuted,
  },
  controlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  periodPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    maxWidth: 160,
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
  list: {
    gap: Spacing.two + 4,
  },
  card: {
    backgroundColor: AslabTokens.surface,
    borderRadius: 22,
    padding: Spacing.three,
    gap: Spacing.two + 2,
    shadowColor: '#242B18',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },
  cardLive: {
    borderWidth: 1.5,
    borderColor: AslabTokens.primary,
    backgroundColor: '#FAFDF6',
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 2,
  },
  dateBlock: {
    minWidth: 58,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    paddingHorizontal: 6,
    borderRadius: 14,
  },
  dateOffset: {
    fontFamily: Fonts.semiBold,
    fontSize: 9,
  },
  dateHour: {
    fontFamily: Fonts.bold,
    fontSize: 13,
  },
  cardTitle: {
    fontFamily: Fonts.bold,
    fontSize: 14,
    color: AslabTokens.ink,
  },
  cardSubtitle: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    color: AslabTokens.inkMuted,
    marginTop: 1,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    backgroundColor: AslabTokens.canvas,
    paddingVertical: 8,
    paddingHorizontal: Spacing.three,
    borderRadius: 14,
  },
  metaItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  metaText: {
    flex: 1,
    fontFamily: Fonts.medium,
    fontSize: 11,
    color: AslabTokens.ink,
  },
  metaDivider: {
    width: 1,
    height: 16,
    backgroundColor: AslabTokens.borderSubtle,
  },
  cardMeta: {
    fontFamily: Fonts.regular,
    fontSize: 11,
    color: AslabTokens.inkMuted,
    marginTop: 2,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: Spacing.two,
    paddingVertical: 3,
    borderRadius: 999,
  },
  statusPillText: {
    fontFamily: Fonts.bold,
    fontSize: 10,
  },
  emptyBox: {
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
  emptyIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: AslabTokens.surfaceSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: {
    fontFamily: Fonts.bold,
    fontSize: 15,
    color: AslabTokens.ink,
  },
  emptyText: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    color: AslabTokens.inkMuted,
    textAlign: 'center',
    lineHeight: 18,
  },
  pressed: {
    opacity: 0.8,
  },
});
