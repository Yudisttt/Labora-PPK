import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AslabHeader, AslabTokens } from '@/components/aslab-ui';
import { PaginatedCards } from '@/components/paginated-cards';
import { ThemedText } from '@/components/themed-text';
import { Fonts, Spacing } from '@/constants/theme';
import { subscribeFines, subscribePayments } from '@/services/finance';
import { useApp } from '@/state/app-context';
import type { Fine, Payment } from '@/types';
import {
  buildFinanceSummary,
  enrichFines,
  formatRupiah,
  type FinanceTimelineItem,
} from '@/utils/finance-summary';
import { formatDate } from '@/utils/format';

const STATUS_LABEL: Record<Fine['status'], string> = {
  unpaid: 'Belum Bayar',
  pending: 'Pending',
  paid: 'Lunas',
  failed: 'Gagal',
};

const HISTORY_LIMIT = 20;

export default function AslabKeuanganScreen() {
  const insets = useSafeAreaInsets();
  const { getUser, getScheduleForSession } = useApp();

  const [fines, setFines] = useState<Fine[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const unsubscribers = [
      subscribeFines((feed) => {
        setFines(feed.items);
        if (feed.unavailable) setUnavailable(true);
      }),
      subscribePayments((feed) => {
        setPayments(feed.items);
        if (feed.unavailable) setUnavailable(true);
      }),
    ];

    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, []);

  const enrichedFines = useMemo(
    () => enrichFines(fines, getUser, getScheduleForSession),
    [fines, getScheduleForSession, getUser],
  );

  const summary = useMemo(
    () => buildFinanceSummary(enrichedFines, payments),
    [enrichedFines, payments],
  );

  const isEmpty = summary.timeline.length === 0;

  return (
    <View style={styles.screen}>
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingBottom: insets.bottom + 128 },
          ]}
          showsVerticalScrollIndicator={false}>
          <AslabHeader
            variant="page"
            title="Riwayat Keuangan"
            subtitle="Denda praktikum dan status pembayarannya"
            onBack={() =>
              router.canGoBack() ? router.back() : router.replace('/aslab/dashboard')
            }
          />

          <View style={styles.summaryRow}>
            <SummaryCard
              icon="receipt-outline"
              label="Total Denda"
              value={formatRupiah(summary.totalBilled)}
            />
            <SummaryCard
              icon="checkmark-done-outline"
              label="Dibayar"
              value={formatRupiah(summary.totalPaid)}
            />
          </View>

          <View style={styles.outstandingCard}>
            <View style={styles.outstandingIcon}>
              <Ionicons name="alert-circle-outline" size={18} color={AslabTokens.primary} />
            </View>
            <View style={styles.flex}>
              <ThemedText style={styles.outstandingLabel}>Tunggakan</ThemedText>
              <ThemedText style={styles.outstandingValue}>
                {formatRupiah(summary.outstanding)}
              </ThemedText>
            </View>
            <ThemedText style={styles.outstandingHint}>
              {summary.countByStatus.unpaid} tagihan belum dibayar
            </ThemedText>
          </View>

          <View style={styles.statusRow}>
            {(
              [
                { key: 'unpaid', label: 'Belum Bayar' },
                { key: 'pending', label: 'Pending' },
                { key: 'paid', label: 'Lunas' },
                { key: 'failed', label: 'Gagal' },
              ] as { key: keyof typeof summary.countByStatus; label: string }[]
            ).map((chip) => (
              <View key={chip.key} style={styles.statusChip}>
                <ThemedText style={styles.statusChipValue}>
                  {summary.countByStatus[chip.key]}
                </ThemedText>
                <ThemedText style={styles.statusChipLabel}>{chip.label}</ThemedText>
              </View>
            ))}
          </View>

          <View style={styles.sectionHeaderRow}>
            <ThemedText style={styles.sectionTitle}>Riwayat Transaksi</ThemedText>
            {summary.timeline.length > 0 ? (
              <ThemedText style={styles.sectionCount}>
                {summary.timeline.length} tagihan
              </ThemedText>
            ) : null}
          </View>

          {isEmpty ? (
            <View style={styles.emptyCard}>
              <View style={styles.emptyIconWrap}>
                <Ionicons name="wallet-outline" size={22} color={AslabTokens.primary} />
              </View>
              <ThemedText style={styles.emptyTitle}>Belum ada data keuangan</ThemedText>
              <ThemedText style={styles.emptySubtitle}>
                {unavailable
                  ? 'Koleksi tagihan/pembayaran belum tersedia atau belum dapat dibaca role ini. Riwayat muncul setelah data denda dibuat.'
                  : 'Tagihan denda dibuat otomatis setelah sesi praktikum ditutup dan keterlambatan terdeteksi.'}
              </ThemedText>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/aslab/jadwal')}
                style={({ pressed }) => [
                  styles.emptyButton,
                  pressed && styles.pressed,
                ]}>
                <ThemedText style={styles.emptyButtonText}>Buka Jadwal</ThemedText>
              </Pressable>
            </View>
          ) : (
            <>
              <PaginatedCards
                style={styles.list}
                items={summary.timeline.slice(0, HISTORY_LIMIT)}
                keyExtractor={(item) => item.id}
                renderItem={(item) => <HistoryRow item={item} />}
              />
              {summary.timeline.length > HISTORY_LIMIT ? (
                <View style={styles.moreNote}>
                  <ThemedText type="small" style={{ color: AslabTokens.inkMuted }}>
                    Menampilkan {HISTORY_LIMIT} dari {summary.timeline.length} tagihan
                    terbaru
                  </ThemedText>
                </View>
              ) : null}
            </>
          )}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

function SummaryCard({
  icon,
  label,
  value,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
}) {
  return (
    <View style={styles.summaryCard}>
      <View style={styles.summaryIconCircle}>
        <Ionicons name={icon} size={16} color={AslabTokens.primary} />
      </View>
      <ThemedText style={styles.summaryLabel}>{label}</ThemedText>
      <ThemedText
        style={styles.summaryValue}
        numberOfLines={1}
        adjustsFontSizeToFit>
        {value}
      </ThemedText>
    </View>
  );
}

function HistoryRow({ item }: { item: FinanceTimelineItem }) {
  const isPaid = item.status === 'paid';
  const isFailed = item.status === 'failed';
  const isPending = item.status === 'pending';

  const pillBg = isPaid
    ? AslabTokens.primary
    : isFailed
      ? '#FDECEA'
      : isPending
        ? '#EFE6D2'
        : AslabTokens.surfaceMuted;
  const pillColor = isPaid
    ? '#FFFFFF'
    : isFailed
      ? '#B42318'
      : isPending
        ? '#6D5421'
        : AslabTokens.inkMuted;

  return (
    <View style={styles.row}>
      <View
        style={[
          styles.rowIcon,
          {
            backgroundColor: isPaid
              ? AslabTokens.surfaceSoft
              : isFailed
                ? '#FDECEA'
                : AslabTokens.surfaceMuted,
          },
        ]}>
        <Ionicons
          name={
            isPaid
              ? 'checkmark-circle'
              : isPending
                ? 'time-outline'
                : 'alert-circle-outline'
          }
          size={20}
          color={isPaid ? AslabTokens.primary : isFailed ? '#B42318' : AslabTokens.inkMuted}
        />
      </View>

      <View style={styles.flex}>
        <ThemedText style={styles.rowTitle} numberOfLines={1}>
          {item.name}
        </ThemedText>
        <ThemedText style={styles.rowSubtitle} numberOfLines={1}>
          {item.course} · Kls {item.className} · Lab {item.labName}
        </ThemedText>
        <ThemedText style={styles.rowMeta} numberOfLines={1}>
          {item.createdAt ? formatDate(item.createdAt) : 'Tanggal tidak tercatat'}
        </ThemedText>
      </View>

      <View style={styles.rowRight}>
        <ThemedText style={styles.rowAmount}>{formatRupiah(item.amount)}</ThemedText>
        <View style={[styles.statusPill, { backgroundColor: pillBg }]}>
          <ThemedText style={[styles.statusPillText, { color: pillColor }]}>
            {STATUS_LABEL[item.status]}
          </ThemedText>
        </View>
      </View>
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
    gap: Spacing.three,
  },
  summaryRow: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  summaryCard: {
    flex: 1,
    backgroundColor: AslabTokens.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: AslabTokens.borderSubtle,
    padding: Spacing.three,
    gap: 3,
  },
  summaryIconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: AslabTokens.surfaceSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.one,
  },
  summaryLabel: {
    fontFamily: Fonts.regular,
    fontSize: 11,
    color: AslabTokens.inkMuted,
  },
  summaryValue: {
    fontFamily: Fonts.bold,
    fontSize: 18,
    color: AslabTokens.ink,
  },
  outstandingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    backgroundColor: AslabTokens.surfaceSoft,
    borderRadius: 18,
    padding: Spacing.three,
  },
  outstandingIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: AslabTokens.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outstandingLabel: {
    fontFamily: Fonts.regular,
    fontSize: 11,
    color: AslabTokens.inkMuted,
  },
  outstandingValue: {
    fontFamily: Fonts.bold,
    fontSize: 20,
    color: AslabTokens.primary,
  },
  outstandingHint: {
    flexShrink: 1,
    maxWidth: 96,
    textAlign: 'right',
    fontFamily: Fonts.regular,
    fontSize: 10,
    color: AslabTokens.inkMuted,
  },
  statusRow: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  statusChip: {
    flex: 1,
    alignItems: 'center',
    gap: 1,
    backgroundColor: AslabTokens.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: AslabTokens.borderSubtle,
    paddingVertical: Spacing.two,
  },
  statusChipValue: {
    fontFamily: Fonts.bold,
    fontSize: 15,
    color: AslabTokens.primary,
  },
  statusChipLabel: {
    fontFamily: Fonts.regular,
    fontSize: 9,
    color: AslabTokens.inkMuted,
    textAlign: 'center',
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
  sectionCount: {
    fontFamily: Fonts.regular,
    fontSize: 11,
    color: AslabTokens.inkMuted,
  },
  list: {
    gap: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 2,
    backgroundColor: AslabTokens.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: AslabTokens.borderSubtle,
    padding: Spacing.three,
  },
  rowIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTitle: {
    fontFamily: Fonts.bold,
    fontSize: 14,
    color: AslabTokens.ink,
  },
  rowSubtitle: {
    fontFamily: Fonts.regular,
    fontSize: 11,
    color: AslabTokens.inkMuted,
  },
  rowMeta: {
    fontFamily: Fonts.regular,
    fontSize: 10,
    color: AslabTokens.inkMuted,
    marginTop: 1,
  },
  rowRight: {
    alignItems: 'flex-end',
    gap: 3,
  },
  rowAmount: {
    fontFamily: Fonts.bold,
    fontSize: 13,
    color: AslabTokens.ink,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.two,
    paddingVertical: 2,
    borderRadius: 999,
  },
  statusPillText: {
    fontFamily: Fonts.bold,
    fontSize: 9,
  },
  emptyCard: {
    alignItems: 'center',
    gap: Spacing.one,
    backgroundColor: AslabTokens.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: AslabTokens.borderSubtle,
    padding: Spacing.four,
  },
  emptyIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: AslabTokens.surfaceSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.one,
  },
  emptyTitle: {
    fontFamily: Fonts.bold,
    fontSize: 15,
    color: AslabTokens.ink,
  },
  emptySubtitle: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 18,
    color: AslabTokens.inkMuted,
    textAlign: 'center',
  },
  emptyButton: {
    marginTop: Spacing.two,
    backgroundColor: AslabTokens.primary,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
    borderRadius: 999,
  },
  emptyButtonText: {
    fontFamily: Fonts.bold,
    fontSize: 12,
    color: '#FFFFFF',
  },
  moreNote: {
    alignItems: 'center',
    paddingVertical: Spacing.two,
  },
  flex: {
    flex: 1,
  },
  pressed: {
    opacity: 0.8,
  },
});
