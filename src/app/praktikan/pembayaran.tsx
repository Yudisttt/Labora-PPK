import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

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

type PaymentView = 'bills' | 'history';
type PreviewStatus = 'unpaid' | 'pending' | 'success' | 'failed';

type PreviewBill = {
  id: string;
  session: string;
  sessionDate: string;
  issuedDate: string;
  amount: number;
  status: 'unpaid' | 'pending';
  note: string;
};

type PreviewPayment = {
  session: string;
  sessionDate: string;
  billDate: string;
  amount: number;
  transactionTime: string;
  status: Exclude<PreviewStatus, 'unpaid'>;
};

// Explicitly illustrative UI data. Replace with server data in the integration phase.
const PREVIEW_BILLS: PreviewBill[] = [
  {
    id: 'DEMO-FINE-001',
    session: 'Praktikum Pemrograman Web · Pertemuan 04',
    sessionDate: '12 Nov 2026',
    issuedDate: '12 Nov 2026',
    amount: 10_000,
    status: 'unpaid',
    note: 'Terlambat presensi · 12 menit',
  },
  {
    id: 'DEMO-FINE-002',
    session: 'Praktikum Basis Data · Pertemuan 03',
    sessionDate: '28 Okt 2026',
    issuedDate: '28 Okt 2026',
    amount: 10_000,
    status: 'pending',
    note: 'Menunggu verifikasi pembayaran',
  },
];

const PREVIEW_HISTORY: PreviewPayment[] = [
  {
    session: 'Praktikum Jaringan Komputer · Pertemuan 02',
    sessionDate: '21 Okt 2026',
    billDate: '21 Okt 2026',
    amount: 10_000,
    transactionTime: '21 Okt 2026 · 14.32 WIB',
    status: 'success',
  },
  {
    session: 'Praktikum Basis Data · Pertemuan 03',
    sessionDate: '28 Okt 2026',
    billDate: '28 Okt 2026',
    amount: 10_000,
    transactionTime: '28 Okt 2026 · 15.08 WIB',
    status: 'pending',
  },
  {
    session: 'Praktikum Pemrograman Web · Pertemuan 01',
    sessionDate: '14 Okt 2026',
    billDate: '14 Okt 2026',
    amount: 10_000,
    transactionTime: '14 Okt 2026 · 16.11 WIB',
    status: 'failed',
  },
];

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
  const [activeView, setActiveView] = useState<PaymentView>('bills');
  const [sandboxBusy, setSandboxBusy] = useState(false);
  const [sandboxMessage, setSandboxMessage] = useState<string | null>(null);
  const [sandboxTransactions, setSandboxTransactions] = useState<
    SandboxPaymentTransaction[]
  >([]);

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

  function renderBillCard(bill: PreviewBill) {
    return (
      <View
        key={bill.id}
        style={[
          styles.billCard,
          { backgroundColor: theme.glassInput, borderColor: theme.border },
        ]}>
        <View style={styles.billCardHeading}>
          <View style={[styles.billIcon, { backgroundColor: theme.warningSoft }]}>
            <Ionicons name="receipt-outline" size={20} color={theme.warning} />
          </View>
          {renderPreviewStatus(bill.status)}
        </View>
        <ThemedText type="subtitle">{bill.session}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {bill.note}
        </ThemedText>
        <View style={[styles.detailDivider, { backgroundColor: theme.border }]} />
        <View style={styles.billMetaRow}>
          <ThemedText type="small" themeColor="textSecondary">Tanggal sesi</ThemedText>
          <ThemedText type="smallBold">{bill.sessionDate}</ThemedText>
        </View>
        <View style={styles.billMetaRow}>
          <ThemedText type="small" themeColor="textSecondary">Tanggal tagihan</ThemedText>
          <ThemedText type="smallBold">{bill.issuedDate}</ThemedText>
        </View>
        <View style={styles.amountRow}>
          <ThemedText type="smallBold">Nominal denda</ThemedText>
          <ThemedText type="subtitle">
            Rp{bill.amount.toLocaleString('id-ID')}
          </ThemedText>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: true }}
          disabled
          style={[styles.payButton, { backgroundColor: theme.primary }]}>
          <ThemedText type="smallBold" style={{ color: theme.primaryText }}>
            Lanjut ke pembayaran
          </ThemedText>
          <Ionicons name="arrow-forward" size={17} color={theme.primaryText} />
        </Pressable>
        <ThemedText type="small" themeColor="textSecondary" style={styles.previewHint}>
          Checkout tagihan akan dihubungkan pada tahap integrasi berikutnya.
        </ThemedText>
      </View>
    );
  }

  function renderHistoryCard(payment: PreviewPayment) {
    return (
      <View
        key={`${payment.session}-${payment.transactionTime}`}
        style={[
          styles.historyCard,
          { backgroundColor: theme.glassInput, borderColor: theme.border },
        ]}>
        <View style={styles.billCardHeading}>
          {renderPreviewStatus(payment.status)}
        </View>
        <ThemedText type="subtitle">{payment.session}</ThemedText>
        <View style={[styles.detailDivider, { backgroundColor: theme.border }]} />
        <View style={styles.billMetaRow}>
          <ThemedText type="small" themeColor="textSecondary">Tanggal sesi</ThemedText>
          <ThemedText type="smallBold">{payment.sessionDate}</ThemedText>
        </View>
        <View style={styles.billMetaRow}>
          <ThemedText type="small" themeColor="textSecondary">Tanggal tagihan</ThemedText>
          <ThemedText type="smallBold">{payment.billDate}</ThemedText>
        </View>
        <View style={styles.billMetaRow}>
          <ThemedText type="small" themeColor="textSecondary">Waktu transaksi</ThemedText>
          <ThemedText type="smallBold">{payment.transactionTime}</ThemedText>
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
          <View style={styles.heading}>
            <ThemedText type="title">Pembayaran</ThemedText>
            <ThemedText themeColor="textSecondary">
              Tagihan denda dan riwayat transaksi praktikum.
            </ThemedText>
          </View>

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
                  {PREVIEW_BILLS.length} tagihan
                </ThemedText>
              </View>
              {PREVIEW_BILLS.map(renderBillCard)}
              {PREVIEW_BILLS.length === 0 && (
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
                  {PREVIEW_HISTORY.length} transaksi
                </ThemedText>
              </View>
              {PREVIEW_HISTORY.map(renderHistoryCard)}
              {PREVIEW_HISTORY.length === 0 && (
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
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  safeArea: { flex: 1 },
  content: { gap: Spacing.three, padding: Spacing.three },
  heading: { gap: Spacing.one, paddingTop: Spacing.two },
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
  previewHint: { textAlign: 'center' },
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
