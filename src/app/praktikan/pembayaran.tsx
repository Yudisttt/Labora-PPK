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
            <View style={[styles.notice, { backgroundColor: theme.glassInput, borderColor: theme.border }]}>
              <View style={[styles.icon, { backgroundColor: theme.successSoft }]}>
                <Ionicons name="receipt-outline" size={22} color={theme.primary} />
              </View>
              <ThemedText type="subtitle" style={styles.noticeTitle}>
                Tagihan denda belum terhubung
              </ThemedText>
              <ThemedText themeColor="textSecondary" style={styles.noticeBody}>
                Bagian ini belum menampilkan tagihan presensi asli. Tombol di atas hanya menjalankan transaksi simulasi Sandbox.
              </ThemedText>
              <View style={[styles.info, { backgroundColor: theme.warningSoft }]}>
                <Ionicons name="information-circle-outline" size={18} color={theme.textSecondary} />
                <ThemedText type="small" themeColor="textSecondary" style={styles.infoText}>
                  Status simulasi tidak mengubah kehadiran maupun tagihan praktikum.
                </ThemedText>
              </View>
            </View>
          ) : (
            <View style={[styles.historyPanel, { backgroundColor: theme.glassInput, borderColor: theme.border }]}>
              <View style={styles.sandboxHeading}>
                <Ionicons name="time-outline" size={20} color={theme.primary} />
                <ThemedText type="subtitle">Riwayat simulasi</ThemedText>
              </View>
              <ThemedText type="small" themeColor="textSecondary">
                Tekan “Perbarui status transaksi uji” untuk mengambil status terakhir dari backend.
              </ThemedText>
              {sandboxTransactions.length === 0 && (
                <ThemedText type="small" themeColor="textSecondary">
                  Belum ada transaksi simulasi yang dimuat.
                </ThemedText>
              )}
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
                        Rp{transaction.amount.toLocaleString('id-ID')}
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
                      {transaction.orderId}
                    </ThemedText>
                  </View>
                );
              })}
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
  heading: { gap: Spacing.one, paddingTop: Spacing.two },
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
  notice: {
    alignItems: 'center',
    gap: Spacing.two,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 24,
    padding: Spacing.four,
    marginTop: Spacing.two,
  },
  icon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noticeTitle: { textAlign: 'center' },
  noticeBody: { textAlign: 'center' },
  info: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: 16,
    marginTop: Spacing.two,
  },
  infoText: { flex: 1 },
});
