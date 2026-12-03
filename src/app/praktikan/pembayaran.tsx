import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { BackButton } from '@/components/back-button';
import { PageHeaderCard } from '@/components/dashboard-ui';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { openMidtransCheckout } from '@/services/payment-checkout';
import {
  createSandboxCheckout,
  listSandboxPaymentTransactions,
  type SandboxPaymentTransaction,
} from '@/services/payment-sandbox';
import { getFirebaseAuth } from '@/services/firebase';
import { useApp } from '@/state/app-context';
import { subscribeToLateFinesForUser } from '@/services/sessions';
import {
  createFinePayment,
  subscribeToPaymentTransactionsForUser,
} from '@/services/payments';
import type { LateFine, PaymentTransaction } from '@/types';

type PaymentView = 'bills' | 'history';
type PreviewStatus = 'unpaid' | 'pending' | 'success' | 'failed';

function getPreviewStatus(status: PreviewStatus) {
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
        label: 'Berhasil',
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
  const { getScheduleForSession } = useApp();
  const [activeView, setActiveView] = useState<PaymentView>('bills');
  const [sandboxBusy, setSandboxBusy] = useState(false);
  const [sandboxMessage, setSandboxMessage] = useState<string | null>(null);
  const [sandboxTransactions, setSandboxTransactions] = useState<
    SandboxPaymentTransaction[]
  >([]);
  const [fines, setFines] = useState<LateFine[]>([]);
  const [transactions, setTransactions] = useState<PaymentTransaction[]>([]);
  const [loading, setLoading] = useState(() => Boolean(getFirebaseAuth().currentUser));
  const [fineBusy, setFineBusy] = useState<string | null>(null);
  const [fineMessage, setFineMessage] = useState<string | null>(null);
  const userId = getFirebaseAuth().currentUser?.uid;

  useEffect(() => {
    if (!userId) {
      return;
    }
    let pending = 2;
    const markLoaded = () => {
      pending -= 1;
      if (pending === 0) setLoading(false);
    };
    const unsubscribeFines = subscribeToLateFinesForUser(
      userId,
      (items) => {
        setFines(items);
        markLoaded();
      },
      () => {
        setFineMessage('Tagihan tidak dapat dimuat. Coba buka kembali halaman.');
        markLoaded();
      },
    );
    const unsubscribeTransactions = subscribeToPaymentTransactionsForUser(
      userId,
      (items) => {
        setTransactions(items);
        markLoaded();
      },
      () => {
        setFineMessage('Riwayat pembayaran tidak dapat dimuat.');
        markLoaded();
      },
    );
    return () => {
      unsubscribeFines();
      unsubscribeTransactions();
    };
  }, [userId]);

  async function handleFinePayment(fine: LateFine) {
    setFineBusy(fine.attendanceId);
    setFineMessage(null);
    try {
      const paymentUrl = await createFinePayment(fine.attendanceId);
      await openMidtransCheckout(paymentUrl);
      setFineMessage('Pembayaran dibuka. Status akan diperbarui setelah dikonfirmasi.');
    } catch (error) {
      setFineMessage(error instanceof Error ? error.message : 'Pembayaran tidak dapat dibuka.');
    } finally {
      setFineBusy(null);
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
      const transactions = await listSandboxPaymentTransactions(
        await getFirebaseIdToken(),
      );
      setSandboxTransactions(transactions);
      const latest = transactions.find(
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
      const transactions = await listSandboxPaymentTransactions(idToken);
      setSandboxTransactions(transactions);
      setSandboxMessage(
        transactions.length > 0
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

  function renderPreviewStatus(status: PreviewStatus) {
    const appearance = getPreviewStatus(status);
    const toneColor = appearance.color === 'success'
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

  function renderBillCard(bill: LateFine) {
    const schedule = bill.sessionId
      ? getScheduleForSession(bill.sessionId)
      : undefined;
    const status: PreviewStatus = bill.status === 'paid'
      ? 'success'
      : bill.paymentStatus === 'pending'
        ? 'pending'
        : 'unpaid';
    return (
      <View
        key={bill.attendanceId}
        style={[
          styles.billCard,
          { backgroundColor: theme.glassInput, borderColor: theme.border },
        ]}>
        <View style={styles.billCardHeading}>
          <View style={[styles.billIcon, { backgroundColor: theme.warningSoft }]}>
            <Ionicons name="receipt-outline" size={20} color={theme.warning} />
          </View>
          {renderPreviewStatus(status)}
        </View>
        <ThemedText type="subtitle">Denda keterlambatan presensi</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {schedule ? `${schedule.praktikum} · ${schedule.kelas}` : 'Sesi praktikum'}
        </ThemedText>
        <View style={[styles.detailDivider, { backgroundColor: theme.border }]} />
        <View style={styles.billMetaRow}>
          <ThemedText type="small" themeColor="textSecondary">Status</ThemedText>
          <ThemedText type="smallBold">{bill.status === 'paid' ? 'Lunas' : bill.status === 'waived' ? 'Dihapus' : 'Belum dibayar'}</ThemedText>
        </View>
        <View style={styles.amountRow}>
          <ThemedText type="smallBold">Nominal denda</ThemedText>
          <ThemedText type="subtitle">
            Rp{bill.amount.toLocaleString('id-ID')}
          </ThemedText>
        </View>
        {bill.status === 'unpaid' && (
        <Pressable
          accessibilityRole="button"
          disabled={fineBusy === bill.attendanceId || bill.paymentStatus === 'pending'}
          onPress={() => void handleFinePayment(bill)}
          style={[styles.payButton, { backgroundColor: theme.primary }, (fineBusy === bill.attendanceId || bill.paymentStatus === 'pending') && styles.disabledButton]}>
          <ThemedText type="smallBold" style={{ color: theme.primaryText }}>
            {fineBusy === bill.attendanceId ? 'Menyiapkan pembayaran…' : bill.paymentStatus === 'pending' ? 'Menunggu pembayaran' : 'Lanjut ke pembayaran'}
          </ThemedText>
          <Ionicons name="arrow-forward" size={17} color={theme.primaryText} />
        </Pressable>
        )}
      </View>
    );
  }

  function renderHistoryCard(payment: PaymentTransaction) {
    return (
      <View
        key={payment.id}
        style={[
          styles.historyCard,
          { backgroundColor: theme.glassInput, borderColor: theme.border },
        ]}>
        <View style={styles.billCardHeading}>
          {renderPreviewStatus(payment.status)}
        </View>
        <ThemedText type="subtitle">Pembayaran denda praktikum</ThemedText>
        <View style={[styles.detailDivider, { backgroundColor: theme.border }]} />
        <View style={styles.billMetaRow}>
          <ThemedText type="small" themeColor="textSecondary">Sesi</ThemedText>
          <ThemedText type="smallBold">{payment.sessionId}</ThemedText>
        </View>
        <View style={styles.billMetaRow}>
          <ThemedText type="small" themeColor="textSecondary">Dibuat</ThemedText>
          <ThemedText type="smallBold">{payment.createdAt ? new Date(payment.createdAt).toLocaleString('id-ID') : 'Belum tersedia'}</ThemedText>
        </View>
        <View style={styles.billMetaRow}>
          <ThemedText type="small" themeColor="textSecondary">Waktu transaksi</ThemedText>
          <ThemedText type="smallBold">{payment.transactionTime ? new Date(payment.transactionTime).toLocaleString('id-ID') : 'Belum tersedia'}</ThemedText>
        </View>
        <View style={styles.amountRow}>
          <ThemedText type="smallBold">Nominal</ThemedText>
          <ThemedText type="subtitle">
            Rp{payment.amount.toLocaleString('id-ID')}
          </ThemedText>
        </View>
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
                <ThemedText type="subtitle">Simulasi bayar denda</ThemedText>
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
                  <ThemedText type="smallBold">Status simulasi terbaru</ThemedText>
                  {sandboxTransactions.map((transaction) => {
                    const appearance = getSandboxStatusAppearance(transaction.status);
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
                          <ThemedText type="smallBold" style={styles.transactionId}>
                            {transaction.orderId}
                          </ThemedText>
                          <View
                            style={[
                              styles.statusBadge,
                              { backgroundColor: `${toneColor}18` },
                            ]}>
                            <Ionicons name={appearance.icon} size={15} color={toneColor} />
                            <ThemedText type="smallBold" style={{ color: toneColor }}>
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
                  })}
                </View>
              ) : (
                <ThemedText type="small" themeColor="textSecondary">
                  Belum ada transaksi simulasi. Status pembayaran akan muncul di sini.
                </ThemedText>
              )}
            </View>
          )}

          {activeView === 'bills' ? (
            <>
              <View style={styles.listHeading}>
                <ThemedText type="subtitle">Tagihan denda</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {fines.filter((fine) => fine.status !== 'waived').length} tagihan
                </ThemedText>
              </View>
              {loading ? (
                <ThemedText type="small" themeColor="textSecondary">Memuat tagihan…</ThemedText>
              ) : null}
              {fines.filter((fine) => fine.status !== 'waived').map(renderBillCard)}
              {!loading && fines.filter((fine) => fine.status !== 'waived').length === 0 && (
                <View style={[styles.emptyCard, { backgroundColor: theme.glassInput }]}>
                  <View style={[styles.icon, { backgroundColor: theme.successSoft }]}>
                    <Ionicons name="checkmark-done-outline" size={23} color={theme.primary} />
                  </View>
                  <ThemedText type="subtitle">Tidak ada tagihan</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary" style={styles.emptyText}>
                    Tagihan denda yang diterbitkan akan tampil di sini.
                  </ThemedText>
                </View>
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
              {loading ? (
                <ThemedText type="small" themeColor="textSecondary">Memuat riwayat…</ThemedText>
              ) : null}
              {transactions.map(renderHistoryCard)}
              {!loading && transactions.length === 0 && (
                <View style={[styles.emptyCard, { backgroundColor: theme.glassInput }]}>
                  <View style={[styles.icon, { backgroundColor: theme.successSoft }]}>
                    <Ionicons name="time-outline" size={23} color={theme.primary} />
                  </View>
                  <ThemedText type="subtitle">Belum ada riwayat</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary" style={styles.emptyText}>
                    Transaksi pembayaran akan tersimpan di sini.
                  </ThemedText>
                </View>
              )}
            </>
          )}
          {fineMessage && (
            <ThemedText type="small" themeColor="textSecondary" accessibilityRole="text">
              {fineMessage}
            </ThemedText>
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
    opacity: 0.55,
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
  historyPanel: {
    gap: Spacing.two,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 20,
    padding: Spacing.three,
    marginTop: Spacing.two,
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
