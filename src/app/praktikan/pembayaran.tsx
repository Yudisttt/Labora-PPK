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
        'Checkout Sandbox dibuka. Setelah selesai, kembali ke sini dan perbarui status uji.',
      );
      await openMidtransCheckout(checkout.redirectUrl);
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
                <ThemedText type="subtitle">Uji pembayaran Sandbox</ThemedText>
              </View>
              <ThemedText type="small" themeColor="textSecondary">
                Khusus development: membuat transaksi uji Rp10.000. Tidak
                menggunakan atau mengubah tagihan praktikum.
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
                  {sandboxBusy ? 'Memproses…' : 'Buka checkout Sandbox'}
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
              {sandboxTransactions.map((transaction) => (
                <View
                  key={transaction.id}
                  style={[
                    styles.sandboxTransaction,
                    { borderTopColor: theme.border },
                  ]}>
                  <ThemedText type="smallBold">
                    {transaction.orderId}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    Rp{transaction.amount.toLocaleString('id-ID')} ·{' '}
                    {getSandboxStatusLabel(transaction.status)}
                  </ThemedText>
                </View>
              ))}
            </View>
          )}

          <View style={[styles.notice, { backgroundColor: theme.glassInput, borderColor: theme.border }]}>
            <View style={[styles.icon, { backgroundColor: theme.successSoft }]}>
              <Ionicons
                name={activeView === 'bills' ? 'receipt-outline' : 'time-outline'}
                size={22}
                color={theme.primary}
              />
            </View>
            <ThemedText type="subtitle" style={styles.noticeTitle}>
              {activeView === 'bills' ? 'Tagihan belum tersedia' : 'Riwayat belum tersedia'}
            </ThemedText>
            <ThemedText themeColor="textSecondary" style={styles.noticeBody}>
              {activeView === 'bills'
                ? 'Daftar tagihan akan tampil setelah layanan pembayaran terhubung ke backend.'
                : 'Transaksi yang sudah dibuat akan tercatat di sini setelah layanan pembayaran terhubung.'}
            </ThemedText>
            <View style={[styles.info, { backgroundColor: theme.warningSoft }]}>
              <Ionicons name="information-circle-outline" size={18} color={theme.textSecondary} />
              <ThemedText type="small" themeColor="textSecondary" style={styles.infoText}>
                Pembayaran belum aktif. Jangan melakukan pembayaran di luar alur resmi aplikasi.
              </ThemedText>
            </View>
          </View>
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
