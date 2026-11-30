import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type PaymentView = 'bills' | 'history';

export default function PraktikanPembayaranScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [activeView, setActiveView] = useState<PaymentView>('bills');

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
