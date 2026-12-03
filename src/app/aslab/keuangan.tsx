import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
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

const PAYMENT_STATUS_LABEL: Record<Payment['status'], string> = {
  pending: 'Menunggu',
  success: 'Berhasil',
  failed: 'Gagal',
};

const HISTORY_LIMIT = 20;

export default function AslabKeuanganScreen() {
  const insets = useSafeAreaInsets();
  const { getUser, getScheduleForSession } = useApp();

  const [fines, setFines] = useState<Fine[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [unavailable, setUnavailable] = useState(false);
  const [selectedItem, setSelectedItem] = useState<FinanceTimelineItem | null>(
    null,
  );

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
  const selectedPayments = useMemo(
    () =>
      selectedItem
        ? payments
            .filter((payment) => payment.fineId === selectedItem.id)
            .sort((a, b) =>
              (b.createdAt ?? '').localeCompare(a.createdAt ?? ''),
            )
        : [],
    [payments, selectedItem],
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
                renderItem={(item) => (
                  <HistoryRow
                    item={item}
                    onPress={() => setSelectedItem(item)}
                  />
                )}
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

      <Modal
        visible={selectedItem !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedItem(null)}>
        <View style={styles.detailBackdrop}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Tutup detail transaksi"
            style={StyleSheet.absoluteFill}
            onPress={() => setSelectedItem(null)}
          />
          {selectedItem ? (
            <View style={styles.detailSheet}>
              <ScrollView
                style={styles.detailScroll}
                contentContainerStyle={[
                  styles.detailContent,
                  { paddingBottom: insets.bottom + Spacing.four },
                ]}
                showsVerticalScrollIndicator>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Tutup detail transaksi"
                  hitSlop={8}
                  onPress={() => setSelectedItem(null)}
                  style={styles.detailHandlePressable}>
                  <View style={styles.detailHandle} />
                </Pressable>

                <View style={styles.detailHeader}>
                  <View style={styles.flex}>
                    <ThemedText style={styles.detailTitle}>
                      Detail Transaksi
                    </ThemedText>
                    <ThemedText type="small" style={styles.detailSubtitle}>
                      {selectedItem.name}
                    </ThemedText>
                  </View>
                  <ThemedText style={styles.detailStatus}>
                    {STATUS_LABEL[selectedItem.status]}
                  </ThemedText>
                </View>

                <View style={styles.detailSection}>
                  <FinanceDetailRow
                    label="NIM"
                    value={getUser(selectedItem.userId)?.identityNumber ?? selectedItem.userId}
                  />
                  <FinanceDetailRow label="Mata Kuliah" value={selectedItem.course} />
                  <FinanceDetailRow label="Kelas" value={selectedItem.className} />
                  <FinanceDetailRow label="Lab / Ruang" value={selectedItem.labName} />
                  <FinanceDetailRow
                    label="Nominal Tagihan"
                    value={formatRupiah(selectedItem.amount)}
                  />
                  <FinanceDetailRow
                    label="Tanggal Tagihan"
                    value={
                      selectedItem.createdAt
                        ? formatDate(selectedItem.createdAt)
                        : 'Tanggal tidak tercatat'
                    }
                  />
                  <FinanceDetailRow
                    label="Tanggal Dibayar"
                    value={
                      selectedItem.paidAt
                        ? formatDate(selectedItem.paidAt)
                        : 'Belum dibayar'
                    }
                    last
                  />
                </View>

                <View style={styles.paymentHistory}>
                  <ThemedText style={styles.detailSectionTitle}>
                    Riwayat Pembayaran
                  </ThemedText>
                  {selectedPayments.length === 0 ? (
                    <ThemedText type="small" style={styles.detailSubtitle}>
                      Belum ada transaksi pembayaran untuk tagihan ini.
                    </ThemedText>
                  ) : (
                    selectedPayments.map((payment, index) => (
                      <View key={payment.id} style={styles.paymentAttempt}>
                        <View style={styles.paymentAttemptHeader}>
                          <ThemedText type="smallBold">
                            Transaksi {index + 1}
                          </ThemedText>
                          <ThemedText style={styles.detailStatus}>
                            {PAYMENT_STATUS_LABEL[payment.status]}
                          </ThemedText>
                        </View>
                        <FinanceDetailRow
                          label="Nominal"
                          value={formatRupiah(payment.amount)}
                        />
                        <FinanceDetailRow
                          label="Dibuat"
                          value={
                            payment.createdAt
                              ? formatDate(payment.createdAt)
                              : 'Tanggal tidak tercatat'
                          }
                        />
                        {payment.paidAt ? (
                          <FinanceDetailRow
                            label="Dibayar"
                            value={formatDate(payment.paidAt)}
                            last
                          />
                        ) : null}
                      </View>
                    ))
                  )}
                </View>
              </ScrollView>
            </View>
          ) : null}
        </View>
      </Modal>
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

function HistoryRow({
  item,
  onPress,
}: {
  item: FinanceTimelineItem;
  onPress: () => void;
}) {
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
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Lihat detail transaksi ${item.name}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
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
      <Ionicons
        name="chevron-forward"
        size={17}
        color={AslabTokens.inkMuted}
      />
    </Pressable>
  );
}

function FinanceDetailRow({
  label,
  value,
  last = false,
}: {
  label: string;
  value: string;
  last?: boolean;
}) {
  return (
    <View style={[styles.detailRow, last && styles.detailRowLast]}>
      <ThemedText type="small" style={styles.detailLabel}>
        {label}
      </ThemedText>
      <ThemedText type="smallBold" style={styles.detailValue}>
        {value}
      </ThemedText>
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
  detailBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(20, 32, 24, 0.42)',
  },
  detailSheet: {
    maxHeight: '85%',
    backgroundColor: AslabTokens.surface,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.one,
    shadowColor: '#000000',
    shadowOpacity: 0.14,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: -4 },
    elevation: 12,
  },
  detailScroll: {
    flexShrink: 1,
  },
  detailContent: {
    gap: Spacing.three,
    paddingTop: Spacing.one,
  },
  detailHandlePressable: {
    alignSelf: 'center',
    width: 52,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailHandle: {
    width: 40,
    height: 4,
    borderRadius: 999,
    backgroundColor: AslabTokens.borderSubtle,
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  detailTitle: {
    fontFamily: Fonts.bold,
    fontSize: 18,
    color: AslabTokens.ink,
  },
  detailSubtitle: {
    color: AslabTokens.inkMuted,
  },
  detailStatus: {
    fontFamily: Fonts.bold,
    fontSize: 11,
    color: AslabTokens.primary,
    textAlign: 'right',
  },
  detailSection: {
    borderTopWidth: 1,
    borderTopColor: AslabTokens.borderSubtle,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AslabTokens.borderSubtle,
  },
  detailRowLast: {
    borderBottomWidth: 0,
  },
  detailLabel: {
    color: AslabTokens.inkMuted,
  },
  detailValue: {
    flex: 1,
    color: AslabTokens.ink,
    textAlign: 'right',
  },
  paymentHistory: {
    gap: Spacing.two,
  },
  detailSectionTitle: {
    fontFamily: Fonts.bold,
    fontSize: 14,
    color: AslabTokens.ink,
  },
  paymentAttempt: {
    paddingTop: Spacing.two,
    borderTopWidth: 1,
    borderTopColor: AslabTokens.borderSubtle,
  },
  paymentAttemptHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  flex: {
    flex: 1,
  },
  pressed: {
    opacity: 0.8,
  },
});
