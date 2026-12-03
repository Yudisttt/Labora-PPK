import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { BackButton } from '@/components/back-button';
import { PageHeaderCard } from '@/components/dashboard-ui';
import { PaginatedCards } from '@/components/paginated-cards';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { getFirebaseAuth } from '@/services/firebase';
import { openMidtransCheckout } from '@/services/payment-checkout';
import {
  createSandboxCheckout,
  listSandboxPaymentTransactions,
  type SandboxPaymentTransaction,
} from '@/services/payment-sandbox';
import {
  createFinePayment,
  subscribeToPaymentTransactionsForUser,
} from '@/services/payments';
import { subscribeToLateFinesForUser } from '@/services/sessions';
import { useApp } from '@/state/app-context';
import type { LateFine, PaymentTransaction } from '@/types';
import { formatDate } from '@/utils/format';

type PaymentView = 'bills' | 'history';
type BillBadgeStatus = 'unpaid' | 'pending' | 'success' | 'failed';

function formatDateTime(value: string | null | undefined) {
  if (!value) return 'Belum tersedia';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Belum tersedia'
    : date.toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
}

function getBillBadgeStatus(fine: LateFine): BillBadgeStatus {
  if (fine.status === 'paid' || fine.paymentStatus === 'success') return 'success';
  if (fine.paymentStatus === 'pending') return 'pending';
  if (fine.paymentStatus === 'failed') return 'failed';
  return 'unpaid';
}

function getStatusAppearance(status: BillBadgeStatus) {
  switch (status) {
    case 'unpaid':
      return {
        label: 'Belum dibayar',
        icon: 'alert-circle-outline' as const,
        color: 'warning' as const,
      };
    case 'pending':
      return {
        label: 'Menunggu',
        icon: 'time-outline' as const,
        color: 'warning' as const,
      };
    case 'success':
      return {
        label: 'Lunas',
        icon: 'checkmark-circle-outline' as const,
        color: 'success' as const,
      };
    case 'failed':
      return {
        label: 'Gagal',
        icon: 'close-circle-outline' as const,
        color: 'error' as const,
      };
  }
}

function getHistoryStatusAppearance(status: PaymentTransaction['status']) {
  if (status === 'success') {
    return {
      label: 'Berhasil',
      icon: 'checkmark-circle-outline' as const,
      color: 'success' as const,
    };
  }
  if (status === 'failed') {
    return {
      label: 'Gagal',
      icon: 'close-circle-outline' as const,
      color: 'error' as const,
    };
  }
  return {
    label: 'Menunggu pembayaran',
    icon: 'time-outline' as const,
    color: 'warning' as const,
  };
}

function getSandboxStatusLabel(status: SandboxPaymentTransaction['status']) {
  switch (status) {
    case 'initiating':
      return 'Menyiapkan pembayaran';
    case 'pending':
      return 'Menunggu pembayaran';
    case 'success':
      return 'Berhasil';
    case 'failed':
      return 'Gagal';
    case 'refunded':
      return 'Dikembalikan';
  }
}

function getSandboxStatusAppearance(status: SandboxPaymentTransaction['status']) {
  switch (status) {
    case 'success':
      return { label: 'Berhasil', icon: 'checkmark-circle' as const, tone: 'success' as const };
    case 'failed':
      return { label: 'Gagal', icon: 'close-circle' as const, tone: 'error' as const };
    case 'refunded':
      return { label: 'Dikembalikan', icon: 'return-down-back' as const, tone: 'warning' as const };
    case 'initiating':
      return { label: 'Menyiapkan', icon: 'time' as const, tone: 'neutral' as const };
    case 'pending':
      return { label: 'Menunggu pembayaran', icon: 'hourglass' as const, tone: 'warning' as const };
  }
}

export default function PraktikanPembayaranScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { currentUser, getAttendanceForUser, getScheduleForSession } = useApp();
  const userId = currentUser?.id;

  const [activeView, setActiveView] = useState<PaymentView>('bills');
  const [fineState, setFineState] = useState<{
    userId: string;
    fines: LateFine[];
    error: boolean;
  }>();
  const [historyState, setHistoryState] = useState<{
    userId: string;
    transactions: PaymentTransaction[];
    error: boolean;
  }>();
  const [payingFineId, setPayingFineId] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  const [sandboxBusy, setSandboxBusy] = useState(false);
  const [sandboxMessage, setSandboxMessage] = useState<string | null>(null);
  const [sandboxTransactions, setSandboxTransactions] = useState<
    SandboxPaymentTransaction[]
  >([]);
  const [sandboxTransactionsExpanded, setSandboxTransactionsExpanded] =
    useState(true);

  useEffect(() => {
    if (!userId) return;
    return subscribeToLateFinesForUser(
      userId,
      (fines) => setFineState({ userId, fines, error: false }),
      () => setFineState({ userId, fines: [], error: true }),
    );
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    return subscribeToPaymentTransactionsForUser(
      userId,
      (transactions) => setHistoryState({ userId, transactions, error: false }),
      () => setHistoryState({ userId, transactions: [], error: true }),
    );
  }, [userId]);

  const myFines = fineState?.userId === userId ? fineState : undefined;
  const myHistory = historyState?.userId === userId ? historyState : undefined;
  const finesLoading = Boolean(userId) && !myFines;
  const historyLoading = Boolean(userId) && !myHistory;

  const myAttendance = useMemo(
    () => (userId ? getAttendanceForUser(userId) : []),
    [getAttendanceForUser, userId],
  );

  const visibleBills = useMemo(() => {
    const raw = myFines?.fines ?? [];
    return raw
      .flatMap((fine) => {
        const record = myAttendance.find((item) => item.id === fine.attendanceId);
        if (fine.status === 'waived') return [];
        if (record && record.status !== 'present') return [];
        const sessionId = fine.sessionId ?? record?.sessionId;
        const schedule = sessionId ? getScheduleForSession(sessionId) : undefined;
        return [
          {
            fine,
            record,
            schedule,
          },
        ];
      })
      .sort((a, b) => {
        const unpaidA = a.fine.status === 'unpaid' ? 0 : 1;
        const unpaidB = b.fine.status === 'unpaid' ? 0 : 1;
        if (unpaidA !== unpaidB) return unpaidA - unpaidB;
        return (b.fine.createdAt ?? '').localeCompare(a.fine.createdAt ?? '');
      });
  }, [getScheduleForSession, myAttendance, myFines?.fines]);

  const transactions = myHistory?.transactions ?? [];

  async function handlePayFine(attendanceId: string) {
    setPayingFineId(attendanceId);
    setPaymentError(null);
    try {
      const paymentUrl = await createFinePayment(attendanceId);
      await openMidtransCheckout(paymentUrl);
    } catch (error) {
      setPaymentError(
        error instanceof Error
          ? error.message
          : 'Pembayaran tidak dapat dimulai.',
      );
    } finally {
      setPayingFineId(null);
    }
  }

  async function getFirebaseIdToken() {
    const firebaseUser = getFirebaseAuth().currentUser;
    if (!firebaseUser) {
      throw new Error('Sesi login tidak ditemukan. Silakan login ulang.');
    }
    return firebaseUser.getIdToken();
  }

  async function handleSandboxCheckout() {
    setSandboxBusy(true);
    setSandboxMessage(null);
    try {
      const idToken = await getFirebaseIdToken();
      const checkout = await createSandboxCheckout(idToken);
      setSandboxMessage(
        'Checkout simulasi dibuka. Status akan dicek lagi saat kamu kembali.',
      );
      await openMidtransCheckout(checkout.redirectUrl);
      const latestTransactions = await listSandboxPaymentTransactions(
        await getFirebaseIdToken(),
      );
      setSandboxTransactions(latestTransactions);
      const latest = latestTransactions.find(
        (transaction) => transaction.orderId === checkout.orderId,
      );
      setSandboxMessage(
        latest
          ? `Status simulasi: ${getSandboxStatusLabel(latest.status)}. Jika masih menunggu, perbarui status beberapa saat lagi.`
          : 'Checkout selesai, tetapi transaksi belum muncul. Coba perbarui status.',
      );
    } catch (error) {
      setSandboxMessage(
        error instanceof Error
          ? error.message
          : 'Checkout Sandbox gagal dibuat.',
      );
    } finally {
      setSandboxBusy(false);
    }
  }

  async function handleRefreshSandboxTransactions() {
    setSandboxBusy(true);
    setSandboxMessage(null);
    try {
      const idToken = await getFirebaseIdToken();
      const latestTransactions = await listSandboxPaymentTransactions(idToken);
      setSandboxTransactions(latestTransactions);
      setSandboxMessage(
        latestTransactions.length > 0
          ? 'Status transaksi uji diperbarui.'
          : 'Belum ada transaksi uji untuk akun ini.',
      );
    } catch (error) {
      setSandboxMessage(
        error instanceof Error
          ? error.message
          : 'Status transaksi uji gagal dimuat.',
      );
    } finally {
      setSandboxBusy(false);
    }
  }

  function renderStatusBadge(appearance: {
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
    color: 'success' | 'error' | 'warning';
  }) {
    const toneColor =
      appearance.color === 'success'
        ? theme.success
        : appearance.color === 'error'
          ? theme.danger
          : theme.warning;
    return (
      <View
        style={[
          styles.previewStatus,
          { backgroundColor: `${toneColor}18` },
        ]}>
        <Ionicons name={appearance.icon} size={15} color={toneColor} />
        <ThemedText type="smallBold" style={{ color: toneColor }}>
          {appearance.label}
        </ThemedText>
      </View>
    );
  }

  return (
    <ThemedView style={[styles.screen, { backgroundColor: theme.background }]}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingBottom: insets.bottom + 112 },
          ]}>
          <BackButton
            onPress={() =>
              router.canGoBack() ? router.back() : router.replace('/praktikan/jadwal')
            }
          />
          <PageHeaderCard
            title="Pembayaran"
            subtitle="Tagihan denda dan riwayat transaksi praktikum."
          />

          <View
            accessibilityRole="tablist"
            style={[styles.segment, { backgroundColor: theme.glassInput }]}>
            {([
              ['bills', 'Tagihan'],
              ['history', 'Riwayat'],
            ] as const).map(([view, label]) => {
              const selected = activeView === view;
              return (
                <Pressable
                  key={view}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  onPress={() => setActiveView(view)}
                  style={[
                    styles.segmentButton,
                    selected && { backgroundColor: theme.primary },
                  ]}>
                  <ThemedText
                    type="smallBold"
                    style={{ color: selected ? theme.primaryText : theme.text }}>
                    {label}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>

          {activeView === 'bills' ? (
            <>
              <View style={styles.listHeading}>
                <ThemedText type="subtitle">Tagihan denda</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {visibleBills.length} tagihan
                </ThemedText>
              </View>

              {paymentError ? (
                <View
                  style={[
                    styles.errorBanner,
                    { backgroundColor: theme.dangerSoft, borderColor: theme.danger },
                  ]}>
                  <ThemedText type="small" style={{ color: theme.danger }}>
                    {paymentError}
                  </ThemedText>
                </View>
              ) : null}

              {finesLoading ? (
                <View style={styles.loadingWrap}>
                  <ActivityIndicator size="large" color={theme.primary} />
                  <ThemedText type="small" themeColor="textSecondary">
                    Memuat tagihan denda…
                  </ThemedText>
                </View>
              ) : myFines?.error ? (
                <View style={[styles.emptyCard, { backgroundColor: theme.glassInput }]}>
                  <ThemedText type="subtitle">Tagihan belum dapat dimuat</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary" style={styles.emptyText}>
                    Periksa koneksi dan izin Firestore, lalu coba lagi.
                  </ThemedText>
                </View>
              ) : visibleBills.length === 0 ? (
                <View style={[styles.emptyCard, { backgroundColor: theme.glassInput }]}>
                  <View style={[styles.icon, { backgroundColor: theme.successSoft }]}>
                    <Ionicons name="checkmark-done-outline" size={23} color={theme.primary} />
                  </View>
                  <ThemedText type="subtitle">Tidak ada tagihan</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary" style={styles.emptyText}>
                    Tagihan denda yang diterbitkan akan tampil di sini.
                  </ThemedText>
                </View>
              ) : (
                <PaginatedCards
                  items={visibleBills}
                  keyExtractor={({ fine }) => fine.attendanceId}
                  renderItem={({ fine, record, schedule }) => {
                  const badgeStatus = getBillBadgeStatus(fine);
                  const appearance = getStatusAppearance(badgeStatus);
                  const sessionTitle = schedule
                    ? `${schedule.praktikum} · ${schedule.kelas}${
                        schedule.seriesIndex ? ` · Pertemuan ${schedule.seriesIndex}` : ''
                      }`
                    : 'Sesi praktikum';
                  const sessionDate = schedule ? formatDate(schedule.date) : 'Belum tersedia';
                  const issuedDate = formatDateTime(fine.createdAt ?? record?.checkedInAt);
                  const isPaying = payingFineId === fine.attendanceId;

                  return (
                    <View
                      style={[
                        styles.billCard,
                        { backgroundColor: theme.glassInput, borderColor: theme.border },
                      ]}>
                      <View style={styles.billCardHeading}>
                        <View style={[styles.billIcon, { backgroundColor: theme.warningSoft }]}>
                          <Ionicons name="receipt-outline" size={20} color={theme.warning} />
                        </View>
                        {renderStatusBadge(appearance)}
                      </View>
                      <ThemedText type="subtitle">{sessionTitle}</ThemedText>
                      <ThemedText type="small" themeColor="textSecondary">
                        {fine.status === 'paid'
                          ? 'Pembayaran denda sudah diverifikasi.'
                          : fine.paymentStatus === 'pending'
                            ? 'Menunggu penyelesaian atau verifikasi pembayaran Midtrans.'
                            : fine.paymentStatus === 'failed'
                              ? 'Transaksi sebelumnya gagal atau kedaluwarsa. Silakan coba lagi.'
                              : 'Denda keterlambatan presensi praktikum.'}
                      </ThemedText>
                      <View style={[styles.detailDivider, { backgroundColor: theme.border }]} />
                      <View style={styles.billMetaRow}>
                        <ThemedText type="small" themeColor="textSecondary">Tanggal sesi</ThemedText>
                        <ThemedText type="smallBold">{sessionDate}</ThemedText>
                      </View>
                      <View style={styles.billMetaRow}>
                        <ThemedText type="small" themeColor="textSecondary">Tanggal tagihan</ThemedText>
                        <ThemedText type="smallBold">{issuedDate}</ThemedText>
                      </View>
                      <View style={styles.amountRow}>
                        <ThemedText type="smallBold">Nominal denda</ThemedText>
                        <ThemedText type="subtitle">
                          Rp{fine.amount.toLocaleString('id-ID')}
                        </ThemedText>
                      </View>
                      {fine.status === 'unpaid' ? (
                        <Pressable
                          accessibilityRole="button"
                          disabled={payingFineId !== null}
                          onPress={() => void handlePayFine(fine.attendanceId)}
                          style={({ pressed }) => [
                            styles.payButton,
                            { backgroundColor: theme.primary },
                            (payingFineId !== null || pressed) && styles.disabledButton,
                          ]}>
                          <ThemedText type="smallBold" style={{ color: theme.primaryText }}>
                            {isPaying
                              ? 'Membuka Midtrans…'
                              : fine.paymentStatus === 'pending'
                                ? 'Lanjutkan pembayaran'
                                : fine.paymentStatus === 'failed'
                                  ? 'Bayar ulang dengan Midtrans'
                                  : 'Bayar dengan Midtrans'}
                          </ThemedText>
                          <Ionicons name="arrow-forward" size={17} color={theme.primaryText} />
                        </Pressable>
                      ) : null}
                    </View>
                  );
                  }}
                />
              )}
            </>
          ) : (
            <>
              <View style={styles.listHeading}>
                <ThemedText type="subtitle">Riwayat pembayaran</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {transactions.length} transaksi
                </ThemedText>
              </View>

              {historyLoading ? (
                <View style={styles.loadingWrap}>
                  <ActivityIndicator size="large" color={theme.primary} />
                  <ThemedText type="small" themeColor="textSecondary">
                    Memuat riwayat pembayaran…
                  </ThemedText>
                </View>
              ) : myHistory?.error ? (
                <View style={[styles.emptyCard, { backgroundColor: theme.glassInput }]}>
                  <ThemedText type="subtitle">Riwayat belum dapat dimuat</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary" style={styles.emptyText}>
                    Periksa koneksi dan izin Firestore, lalu coba lagi.
                  </ThemedText>
                </View>
              ) : transactions.length === 0 ? (
                <View style={[styles.emptyCard, { backgroundColor: theme.glassInput }]}>
                  <View style={[styles.icon, { backgroundColor: theme.successSoft }]}>
                    <Ionicons name="time-outline" size={23} color={theme.primary} />
                  </View>
                  <ThemedText type="subtitle">Belum ada riwayat</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary" style={styles.emptyText}>
                    Transaksi pembayaran akan tersimpan di sini setelah kamu memulai pembayaran denda.
                  </ThemedText>
                </View>
              ) : (
                <PaginatedCards
                  items={transactions}
                  keyExtractor={(transaction) => transaction.id}
                  renderItem={(transaction) => {
                  const schedule = getScheduleForSession(transaction.sessionId);
                  const appearance = getHistoryStatusAppearance(transaction.status);
                  const sessionTitle = schedule
                    ? `${schedule.praktikum} · ${schedule.kelas}${
                        schedule.seriesIndex ? ` · Pertemuan ${schedule.seriesIndex}` : ''
                      }`
                    : 'Sesi praktikum';

                  return (
                    <View
                      style={[
                        styles.historyCard,
                        { backgroundColor: theme.glassInput, borderColor: theme.border },
                      ]}>
                      <View style={styles.billCardHeading}>
                        {renderStatusBadge(appearance)}
                      </View>
                      <ThemedText type="subtitle">{sessionTitle}</ThemedText>
                      <View style={[styles.detailDivider, { backgroundColor: theme.border }]} />
                      <View style={styles.billMetaRow}>
                        <ThemedText type="small" themeColor="textSecondary">Tanggal sesi</ThemedText>
                        <ThemedText type="smallBold">
                          {schedule ? formatDate(schedule.date) : 'Belum tersedia'}
                        </ThemedText>
                      </View>
                      <View style={styles.billMetaRow}>
                        <ThemedText type="small" themeColor="textSecondary">Tanggal tagihan</ThemedText>
                        <ThemedText type="smallBold">
                          {formatDateTime(transaction.billCreatedAt)}
                        </ThemedText>
                      </View>
                      <View style={styles.billMetaRow}>
                        <ThemedText type="small" themeColor="textSecondary">Waktu transaksi</ThemedText>
                        <ThemedText type="smallBold">
                          {formatDateTime(transaction.transactionTime ?? transaction.createdAt)}
                        </ThemedText>
                      </View>
                      {transaction.paymentType ? (
                        <View style={styles.billMetaRow}>
                          <ThemedText type="small" themeColor="textSecondary">Metode</ThemedText>
                          <ThemedText type="smallBold">{transaction.paymentType}</ThemedText>
                        </View>
                      ) : null}
                      <View style={styles.amountRow}>
                        <ThemedText type="smallBold">Nominal</ThemedText>
                        <ThemedText type="subtitle">
                          Rp{transaction.amount.toLocaleString('id-ID')}
                        </ThemedText>
                      </View>
                    </View>
                  );
                  }}
                />
              )}
            </>
          )}

          {__DEV__ && (
            <View
              style={[
                styles.sandboxPanel,
                {
                  backgroundColor: theme.glassInput,
                  borderColor: theme.border,
                },
              ]}>
              <View style={styles.sandboxHeading}>
                <Ionicons
                  name="flask-outline"
                  size={20}
                  color={theme.primary}
                />
                <ThemedText type="subtitle">Simulasi bayar denda (Dev)</ThemedText>
              </View>
              <ThemedText type="small" themeColor="textSecondary">
                Simulasi Sandbox Rp10.000. Tidak membayar atau mengubah tagihan
                praktikum sungguhan.
              </ThemedText>
              <Pressable
                accessibilityRole="button"
                disabled={sandboxBusy}
                onPress={() => void handleSandboxCheckout()}
                style={[
                  styles.sandboxButton,
                  { backgroundColor: theme.primary },
                  sandboxBusy && styles.disabledButton,
                ]}>
                <ThemedText
                  type="smallBold"
                  style={{ color: theme.primaryText }}>
                  {sandboxBusy ? 'Memproses…' : 'Simulasikan pembayaran Rp10.000'}
                </ThemedText>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={sandboxBusy}
                onPress={() => void handleRefreshSandboxTransactions()}
                style={[
                  styles.sandboxRefresh,
                  { borderColor: theme.border },
                  sandboxBusy && styles.disabledButton,
                ]}>
                <ThemedText type="smallBold">
                  Perbarui status transaksi uji
                </ThemedText>
              </Pressable>
              {sandboxMessage && (
                <ThemedText
                  type="small"
                  themeColor="textSecondary"
                  accessibilityRole="text">
                  {sandboxMessage}
                </ThemedText>
              )}
              {sandboxTransactions.length > 0 ? (
                <View style={styles.transactionList}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Status simulasi terbaru"
                    accessibilityState={{ expanded: sandboxTransactionsExpanded }}
                    onPress={() =>
                      setSandboxTransactionsExpanded((expanded) => !expanded)
                    }
                    style={({ pressed }) => [
                      styles.transactionTitle,
                      pressed && { opacity: 0.75 },
                    ]}>
                    <ThemedText type="smallBold">Status simulasi terbaru</ThemedText>
                    <Ionicons
                      name={
                        sandboxTransactionsExpanded
                          ? 'chevron-up'
                          : 'chevron-down'
                      }
                      size={18}
                      color={theme.textSecondary}
                    />
                  </Pressable>
                  {sandboxTransactionsExpanded
                    ? sandboxTransactions.map((transaction) => {
                        const appearance = getSandboxStatusAppearance(
                          transaction.status,
                        );
                        const toneColor = appearance.tone === 'success'
                          ? theme.success
                          : appearance.tone === 'error'
                            ? theme.danger
                            : appearance.tone === 'warning'
                              ? theme.warning
                              : theme.textSecondary;
                        return (
                          <View
                            key={transaction.id}
                            style={[
                              styles.sandboxTransaction,
                              { borderTopColor: theme.border },
                            ]}>
                            <View style={styles.transactionTitle}>
                              <ThemedText
                                type="smallBold"
                                style={styles.transactionId}>
                                {transaction.orderId}
                              </ThemedText>
                              <View
                                style={[
                                  styles.statusBadge,
                                  { backgroundColor: `${toneColor}18` },
                                ]}>
                                <Ionicons
                                  name={appearance.icon}
                                  size={15}
                                  color={toneColor}
                                />
                                <ThemedText
                                  type="smallBold"
                                  style={{ color: toneColor }}>
                                  {appearance.label}
                                </ThemedText>
                              </View>
                            </View>
                            <ThemedText type="small" themeColor="textSecondary">
                              Rp{transaction.amount.toLocaleString('id-ID')}
                              {transaction.updatedAt
                                ? ` · Diperbarui ${new Date(transaction.updatedAt).toLocaleString('id-ID')}`
                                : ''}
                            </ThemedText>
                          </View>
                        );
                      })
                    : null}
                </View>
              ) : null}
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  safeArea: { flex: 1 },
  content: { gap: Spacing.three, padding: Spacing.three },
  listHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: Spacing.one,
  },
  loadingWrap: {
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.five,
  },
  errorBanner: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    padding: Spacing.three,
  },
  billCard: {
    gap: Spacing.two,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 20,
    padding: Spacing.three,
  },
  billCardHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  billIcon: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
  },
  previewStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  detailDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: Spacing.one,
  },
  billMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  payButton: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one,
    borderRadius: 14,
    paddingHorizontal: Spacing.three,
  },
  historyCard: {
    gap: Spacing.two,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 20,
    padding: Spacing.three,
  },
  emptyCard: {
    alignItems: 'center',
    gap: Spacing.two,
    borderRadius: 20,
    padding: Spacing.four,
  },
  emptyText: { textAlign: 'center' },
  sandboxPanel: {
    gap: Spacing.two,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 20,
    padding: Spacing.three,
    marginTop: Spacing.two,
  },
  sandboxHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  sandboxButton: {
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    paddingHorizontal: Spacing.three,
  },
  sandboxRefresh: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    paddingHorizontal: Spacing.three,
  },
  disabledButton: { opacity: 0.6 },
  sandboxTransaction: {
    gap: Spacing.one,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.two,
  },
  transactionList: { gap: Spacing.one },
  transactionTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  transactionId: { flex: 1 },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  segment: {
    flexDirection: 'row',
    borderRadius: 18,
    padding: 4,
  },
  segmentButton: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
  },
  icon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
});