import { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { BackButton } from '@/components/back-button';
import { PageHeaderCard } from '@/components/dashboard-ui';
import { PaginatedCards } from '@/components/paginated-cards';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { subscribeToPaymentTransactionsForUser } from '@/services/payments';
import { useApp } from '@/state/app-context';
import type { PaymentTransaction } from '@/types';

function formatDateTime(value: string | null) {
  if (!value) return 'Belum tersedia';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Belum tersedia'
    : date.toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
}

function statusLabel(status: PaymentTransaction['status']) {
  if (status === 'success') return 'Berhasil';
  if (status === 'failed') return 'Gagal';
  return 'Menunggu pembayaran';
}

export default function PaymentHistoryScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { currentUser, getScheduleForSession } = useApp();
  const [history, setHistory] = useState<{
    userId: string;
    transactions: PaymentTransaction[];
    loading: boolean;
    error: boolean;
  }>();
  const userId = currentUser?.id;

  useEffect(() => {
    if (!userId) return;
    return subscribeToPaymentTransactionsForUser(
      userId,
      (transactions) => setHistory({ userId, transactions, loading: false, error: false }),
      () => setHistory({ userId, transactions: [], loading: false, error: true }),
    );
  }, [userId]);

  const userHistory = history?.userId === userId ? history : undefined;
  const isLoading = !!userId && !userHistory;

  return (
    <ThemedView style={[styles.screen, { backgroundColor: theme.background }]}>
      <SafeAreaView style={styles.screen} edges={['top']}>
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]}>
          <View style={styles.header}>
            <BackButton onPress={() => router.back()} />
            <PageHeaderCard
              title="Riwayat Pembayaran"
              subtitle="Transaksi tersimpan dan diperbarui otomatis dari backend."
            />
          </View>

          {isLoading || userHistory?.loading ? (
            <View style={styles.center}>
              <ActivityIndicator size="large" color={theme.primary} />
              <ThemedText type="small" themeColor="textSecondary">Memuat riwayat…</ThemedText>
            </View>
          ) : userHistory?.error ? (
            <ThemedView type="backgroundElement" style={styles.notice}>
              <ThemedText type="smallBold">Riwayat belum dapat dimuat</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Periksa koneksi dan izin Firestore, lalu coba lagi.
              </ThemedText>
            </ThemedView>
          ) : userHistory?.transactions.length ? (
            <PaginatedCards
              items={userHistory.transactions}
              keyExtractor={(transaction) => transaction.id}
              renderItem={(transaction) => {
              const schedule = getScheduleForSession(transaction.sessionId);
              const statusColor = transaction.status === 'success'
                ? theme.success
                : transaction.status === 'failed' ? theme.danger : theme.primary;
              return (
                <ThemedView key={transaction.id} type="backgroundElement" style={styles.card}>
                  <ThemedText type="smallBold">
                    {schedule ? `${schedule.praktikum} · ${schedule.kelas}` : 'Sesi praktikum'}
                  </ThemedText>
                  <ThemedText type="small">
                    Nominal: Rp{transaction.amount.toLocaleString('id-ID')}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    Tanggal tagihan: {formatDateTime(transaction.billCreatedAt)}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    Waktu transaksi: {formatDateTime(transaction.transactionTime)}
                  </ThemedText>
                  {transaction.paymentType ? (
                    <ThemedText type="small" themeColor="textSecondary">
                      Metode: {transaction.paymentType}
                    </ThemedText>
                  ) : null}
                  <ThemedText type="smallBold" style={{ color: statusColor }}>
                    Status: {statusLabel(transaction.status)}
                  </ThemedText>
                </ThemedView>
              );
              }}
            />
          ) : (
            <ThemedView type="backgroundElement" style={styles.notice}>
              <ThemedText type="smallBold">Belum ada transaksi</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Transaksi pembayaran akan muncul di sini setelah kamu memulai pembayaran denda.
              </ThemedText>
            </ThemedView>
          )}
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: {
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.four,
    gap: Spacing.three,
  },
  header: { gap: Spacing.three },
  pressed: { opacity: 0.7 },
  center: { alignItems: 'center', paddingVertical: Spacing.six, gap: Spacing.two },
  notice: { padding: Spacing.four, borderRadius: 18, gap: Spacing.two },
  card: { padding: Spacing.four, borderRadius: 18, gap: Spacing.two },
});
