import { useEffect, useMemo, useState } from 'react';
import { router } from 'expo-router';
import { BackButton } from '@/components/back-button';
import { Ionicons } from '@expo/vector-icons';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { PaginatedCards } from '@/components/paginated-cards';
import { Fonts, MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  decidePermissionRequest,
  subscribeToAllPermissionRequests,
} from '@/services/permission-requests';
import { useApp } from '@/state/app-context';
import type { PermissionDecision, PermissionRequest, PermissionRequestStatus } from '@/types';
import { formatDate, formatDateTime } from '@/utils/format';

type RequestFilter = 'all' | PermissionRequestStatus;
type PendingDecision = { request: PermissionRequest; decision: PermissionDecision } | null;

const STATUS_LABELS: Record<PermissionRequestStatus, string> = {
  pending: 'Menunggu pemeriksaan',
  approved: 'Izin diterima',
  rejected: 'Izin ditolak',
};

const CATEGORY_LABELS = {
  negatif: 'Negatif',
  netral: 'Netral',
  positif: 'Positif',
} as const;

const EMPTY_REQUESTS: PermissionRequest[] = [];

function errorMessage(error: unknown) {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String(error.code)
      : '';
  const message = error instanceof Error ? error.message : '';

  if (code === 'permission-denied' || message.includes('permission-denied')) {
    return 'Akses Firestore ditolak. Periksa akun dan aturan akses Firebase.';
  }
  if (
    code === 'unavailable' ||
    code === 'network-request-failed' ||
    message.includes('network')
  ) {
    return 'Tidak dapat terhubung ke Firestore. Periksa koneksi lalu coba lagi.';
  }
  return message || 'Terjadi kesalahan saat memproses pengajuan.';
}

export default function AsistenIzinScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { currentUser, sessions, getSchedule } = useApp();
  const [requestsState, setRequestsState] = useState<{
    requests: PermissionRequest[];
    error: string | null;
  } | null>(null);
  const [filter, setFilter] = useState<RequestFilter>('pending');
  const [filterModalVisible, setFilterModalVisible] = useState(false);
  const [pendingDecision, setPendingDecision] = useState<PendingDecision>(null);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() =>
    subscribeToAllPermissionRequests(
      (requests) => setRequestsState({ requests, error: null }),
      (error) => setRequestsState({ requests: [], error: errorMessage(error) }),
    ),
  []);

  const requests = useMemo(() => {
    const sessionIds = new Set(sessions.map((session) => session.id));
    return (requestsState?.requests ?? EMPTY_REQUESTS).filter((request) => sessionIds.has(request.sessionId));
  }, [requestsState, sessions]);
  const filteredRequests = useMemo(
    () => filter === 'all' ? requests : requests.filter((request) => request.status === filter),
    [filter, requests],
  );
  const counts = useMemo(() => ({
    all: requests.length,
    pending: requests.filter((request) => request.status === 'pending').length,
    approved: requests.filter((request) => request.status === 'approved').length,
    rejected: requests.filter((request) => request.status === 'rejected').length,
  }), [requests]);
  const filterOptions: { value: RequestFilter; label: string; count: number }[] = [
    { value: 'pending', label: STATUS_LABELS.pending, count: counts.pending },
    { value: 'all', label: 'Semua', count: counts.all },
    { value: 'approved', label: STATUS_LABELS.approved, count: counts.approved },
    { value: 'rejected', label: STATUS_LABELS.rejected, count: counts.rejected },
  ];
  const selectedFilter = filterOptions.find((option) => option.value === filter);

  async function confirmDecision() {
    if (!pendingDecision || !currentUser) return;
    setSaving(true);
    setActionError(null);
    try {
      await decidePermissionRequest(
        pendingDecision.request.id,
        pendingDecision.decision,
        currentUser.id,
      );
      setPendingDecision(null);
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <ThemedView style={styles.screen}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Spacing.five }]}
        >
          <BackButton
            accessibilityLabel="Kembali ke jadwal"
            onPress={() => router.canGoBack() ? router.back() : router.replace('/asisten/jadwal')}
          />
          <View
            style={[
              styles.pageIntro,
              {
                backgroundColor: theme.glassGreen,
                backgroundImage: `linear-gradient(135deg, ${theme.moss} 0%, #40502C 88%)`,
                borderColor: theme.glassBorderHighlight,
                shadowColor: theme.primary,
              },
            ]}
          >
            <ThemedText style={[styles.pageIntroTitle, { color: theme.primaryText }]}>
              Pemeriksaan Pengajuan Izin
            </ThemedText>
            <ThemedText style={[styles.pageIntroSubtitle, { color: theme.primaryText }]}>
              Tinjau alasan dan hasil klasifikasi AI. Keputusan izin tetap ditentukan oleh asisten.
            </ThemedText>
          </View>
          <View style={styles.filterRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Filter status, saat ini ${selectedFilter?.label ?? 'Semua'}`}
              accessibilityState={{ expanded: filterModalVisible }}
              onPress={() => setFilterModalVisible(true)}
              style={({ pressed }) => [
                styles.filterTrigger,
                { borderColor: theme.border },
                pressed && styles.pressed,
              ]}
            >
              <Ionicons name="filter-outline" size={19} color={theme.primary} />
              <ThemedText type="smallBold">Filter Status</ThemedText>
              <ThemedText
                type="small"
                numberOfLines={1}
                themeColor="textSecondary"
                style={styles.filterTriggerValue}
              >
                {selectedFilter?.label} ({selectedFilter?.count})
              </ThemedText>
              <Ionicons name="chevron-down" size={18} color={theme.textSecondary} />
            </Pressable>
          </View>

          {!requestsState ? (
            <View style={[styles.messageCard, { borderColor: theme.border }]}>
              <ThemedText themeColor="textSecondary">Memuat pengajuan izin…</ThemedText>
            </View>
          ) : requestsState.error ? (
            <View style={[styles.messageCard, styles.errorCard]}>
              <ThemedText style={{ color: theme.danger }}>{requestsState.error}</ThemedText>
            </View>
          ) : filteredRequests.length === 0 ? (
            <View style={[styles.messageCard, { borderColor: theme.border }]}>
              <ThemedText type="smallBold">Belum ada pengajuan</ThemedText>
              <ThemedText themeColor="textSecondary">
                {filter === 'pending' ? 'Pengajuan baru akan muncul di sini secara langsung.' : 'Tidak ada pengajuan pada kategori ini.'}
              </ThemedText>
            </View>
          ) : (
            <PaginatedCards
              key={filter}
              items={filteredRequests}
              pageSize={5}
              keyExtractor={(request) => request.id}
              renderItem={(request) => {
            const session = sessions.find((item) => item.id === request.sessionId);
            const schedule = session ? getSchedule(session.scheduleId) : undefined;
            const prediction = request.aiPrediction;
            const category = prediction?.label ? CATEGORY_LABELS[prediction.label] : null;
            const oldModel = prediction?.modelVersion === 'edom-sentiment-v1';
            return (
              <View style={[styles.requestCard, { backgroundColor: 'rgba(255,255,255,0.72)', borderColor: 'rgba(255,255,255,0.88)' }]}>
                <View style={styles.cardHeader}>
                  <View style={styles.cardHeading}>
                    <ThemedText type="smallBold">{request.userName}</ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {schedule
                        ? `${schedule.praktikum} · ${schedule.kelas}`
                        : 'Sesi praktikum tidak ditemukan'}
                    </ThemedText>
                  </View>
                  <View style={[styles.statusPill, { backgroundColor: request.status === 'approved' ? theme.primary : request.status === 'rejected' ? theme.danger : 'rgba(136, 144, 99, 0.35)' }]}>
                    <ThemedText
                      type="small"
                      style={{ color: request.status === 'pending' ? theme.text : theme.primaryText }}
                    >
                      {STATUS_LABELS[request.status]}
                    </ThemedText>
                  </View>
                </View>

                {schedule ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    {formatDate(schedule.date)} · {schedule.startTime}–{schedule.endTime} WIB · {schedule.ruang}
                  </ThemedText>
                ) : null}

                <View style={[styles.detailBlock, { backgroundColor: 'rgba(255,255,255,0.58)', borderColor: 'rgba(255,255,255,0.78)' }]}>
                  <ThemedText type="smallBold">Alasan izin</ThemedText>
                  <ThemedText type="small">{request.reason}</ThemedText>
                </View>

                <View style={[styles.aiBlock, { backgroundColor: 'rgba(255,255,255,0.58)', borderColor: 'rgba(255,255,255,0.78)' }]}>
                  <ThemedText type="smallBold">Klasifikasi AI</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {category ?? (prediction?.status === 'error' ? 'Tidak dapat dianalisis' : 'Belum tersedia')}
                    {oldModel ? ' · Model EDOM lama' : ''}
                  </ThemedText>
                </View>

                <ThemedText type="small" themeColor="textSecondary">
                  Diajukan: {request.submittedAt ? formatDateTime(request.submittedAt) : 'Waktu belum tersedia'}
                </ThemedText>

                {request.status === 'pending' ? (
                  <View style={styles.actions}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => { setActionError(null); setPendingDecision({ request, decision: 'approved' }); }}
                      style={[styles.actionButton, { backgroundColor: theme.primary }]}
                    >
                      <ThemedText type="smallBold" style={{ color: theme.primaryText }}>Terima izin</ThemedText>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => { setActionError(null); setPendingDecision({ request, decision: 'rejected' }); }}
                      style={[styles.actionButton, styles.rejectButton, { borderColor: theme.danger }]}
                    >
                      <ThemedText type="smallBold" style={{ color: theme.danger }}>Tolak izin</ThemedText>
                    </Pressable>
                  </View>
                ) : (
                  <ThemedText type="small" themeColor="textSecondary">
                    Diputuskan oleh {request.decisionBy ?? 'asisten'}{request.decisionAt ? ` · ${formatDateTime(request.decisionAt)}` : ''}
                  </ThemedText>
                )}
              </View>
            );
              }}
            />
          )}
        </ScrollView>
      </SafeAreaView>

      <Modal
        transparent
        visible={filterModalVisible}
        animationType="fade"
        onRequestClose={() => setFilterModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Tutup filter status"
            style={StyleSheet.absoluteFill}
            onPress={() => setFilterModalVisible(false)}
          />
          <ThemedView
            style={[
              styles.filterModalCard,
              { backgroundColor: theme.backgroundElement, borderColor: theme.border },
            ]}
          >
            <View style={styles.filterModalHeader}>
              <View style={styles.filterModalHeading}>
                <ThemedText type="subtitle">Filter Pengajuan Izin</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  Pilih status pengajuan yang ingin ditampilkan.
                </ThemedText>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Tutup filter"
                onPress={() => setFilterModalVisible(false)}
                style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}
              >
                <Ionicons name="close" size={18} color={theme.text} />
              </Pressable>
            </View>
            <View style={styles.filterOptions}>
              {filterOptions.map((option) => {
                const selected = filter === option.value;
                return (
                  <Pressable
                    key={option.value}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => {
                      setFilter(option.value);
                      setFilterModalVisible(false);
                    }}
                    style={({ pressed }) => [
                      styles.filterOption,
                      {
                        backgroundColor: selected ? theme.glassGreenLight : theme.backgroundElement,
                        borderColor: selected ? theme.primary : theme.border,
                      },
                      pressed && styles.pressed,
                    ]}
                  >
                    <ThemedText type="smallBold" style={styles.filterOptionLabel}>
                      {option.label}
                    </ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {option.count}
                    </ThemedText>
                    {selected ? (
                      <Ionicons name="checkmark-circle" size={20} color={theme.primary} />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          </ThemedView>
        </View>
      </Modal>

      <Modal
        transparent
        visible={Boolean(pendingDecision)}
        animationType="fade"
        onRequestClose={() => {
          if (!saving) setPendingDecision(null);
        }}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
            <ThemedText type="subtitle">
              {pendingDecision?.decision === 'approved' ? 'Terima pengajuan izin?' : 'Tolak pengajuan izin?'}
            </ThemedText>
            <ThemedText themeColor="textSecondary">
              {pendingDecision?.decision === 'approved'
                ? 'Praktikan akan dicatat tidak hadir dengan izin dan dibebaskan dari denda sesi ini.'
                : 'Keputusan ini akan tersimpan dan terlihat oleh praktikan.'}
            </ThemedText>
            {actionError ? <ThemedText style={{ color: theme.danger }}>{actionError}</ThemedText> : null}
            <View style={styles.actions}>
              <Pressable accessibilityRole="button" disabled={saving} onPress={() => setPendingDecision(null)} style={[styles.actionButton, { borderColor: theme.border, borderWidth: 1 }]}>
                <ThemedText type="smallBold">Batal</ThemedText>
              </Pressable>
              <Pressable accessibilityRole="button" disabled={saving} onPress={confirmDecision} style={[styles.actionButton, { backgroundColor: theme.primary, opacity: saving ? 0.65 : 1 }]}>
                <ThemedText type="smallBold" style={{ color: theme.primaryText }}>{saving ? 'Menyimpan…' : 'Konfirmasi'}</ThemedText>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F6F3EC' },
  safeArea: { flex: 1 },
  content: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    padding: Spacing.three,
    paddingBottom: 110,
    gap: Spacing.three,
  },
  pageIntro: {
    minHeight: 112,
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
    gap: 6,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 56,
    borderBottomLeftRadius: 56,
    borderBottomRightRadius: 16,
    borderWidth: 1.5,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 18,
    elevation: 5,
  },
  pageIntroTitle: {
    fontFamily: Fonts.bold,
    fontSize: 22,
    lineHeight: 28,
  },
  pageIntroSubtitle: {
    fontFamily: Fonts.regular,
    fontSize: 13,
    lineHeight: 20,
  },
  backButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
    borderWidth: 1,
  },
  headerCard: {
    padding: Spacing.four,
    borderRadius: 18,
    borderWidth: 1.5,
    gap: Spacing.two,
  },
  headerTitle: {
    fontSize: 22,
    lineHeight: 28,
  },
  headerStatRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  headerStatCard: {
    flexGrow: 1,
    flexBasis: 90,
    alignItems: 'center',
    gap: 2,
    paddingVertical: Spacing.two,
    borderRadius: 12,
    borderWidth: 1,
  },
  headerStatValue: {
    fontSize: 20,
    lineHeight: 26,
  },
  filterRow: { width: '100%' },
  filterTrigger: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingHorizontal: Spacing.three, borderWidth: 1, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.68)' },
  filterTriggerValue: { flex: 1, textAlign: 'right' },
  filterModalCard: { width: '100%', maxWidth: 440, alignSelf: 'center', borderWidth: 1, borderRadius: 18, padding: Spacing.four, gap: Spacing.three },
  filterModalHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  filterModalHeading: { flex: 1, gap: Spacing.one },
  closeButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 18, backgroundColor: '#EDE5D4' },
  filterOptions: { gap: Spacing.two },
  filterOption: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, borderWidth: 1, borderRadius: 14 },
  filterOptionLabel: { flex: 1 },
  messageCard: { padding: Spacing.three, borderRadius: 14, borderWidth: 1.5, gap: Spacing.one, backgroundColor: 'rgba(255,255,255,0.68)' },
  errorCard: { borderColor: '#B42318', backgroundColor: '#FDECEA' },
  requestCard: { padding: Spacing.three, borderRadius: 16, borderWidth: 1.5, gap: Spacing.two, shadowColor: '#354024', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.07, shadowRadius: 12, elevation: 2 },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: Spacing.two },
  cardHeading: { flex: 1, gap: Spacing.half },
  statusPill: { borderRadius: 999, paddingHorizontal: Spacing.two, paddingVertical: 2 },
  detailBlock: { gap: Spacing.one, padding: Spacing.two, borderRadius: 10, borderWidth: 1 },
  aiBlock: { gap: Spacing.one, padding: Spacing.two, borderRadius: 10, borderWidth: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, marginTop: Spacing.one },
  actionButton: { flexGrow: 1, minWidth: 120, alignItems: 'center', justifyContent: 'center', paddingVertical: Spacing.two, paddingHorizontal: Spacing.three, borderRadius: 10 },
  rejectButton: { borderWidth: 1 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: Spacing.four },
  modalCard: { width: '100%', maxWidth: 440, alignSelf: 'center', borderWidth: 1, borderRadius: 18, padding: Spacing.four, gap: Spacing.three },
  pressed: { opacity: 0.75 },
});
