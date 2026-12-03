import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AslabHeader, AslabTokens } from '@/components/aslab-ui';
import { PaginatedCards } from '@/components/paginated-cards';
import { StyledSearchBar } from '@/components/styled-search-bar';
import { ThemedText } from '@/components/themed-text';
import { Fonts, Spacing } from '@/constants/theme';
import { subscribeLabGroups } from '@/services/lab-groups';
import { subscribeLabMembers } from '@/services/lab-members';
import type { LabGroup, LabMember, LabMemberRole } from '@/types';

type RoleFilter = 'semua' | LabMemberRole;

const ROLE_LABELS: Record<LabMemberRole, string> = {
  praktikan: 'Praktikan',
  asprak: 'Asprak',
};

function normalizeText(value: string) {
  return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

export default function AslabAnggotaScreen() {
  const insets = useSafeAreaInsets();
  const [labGroups, setLabGroups] = useState<LabGroup[]>([]);
  const [labMembers, setLabMembers] = useState<LabMember[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('semua');
  const [loading, setLoading] = useState(true);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    let completedSubscriptions = 0;

    const markCompleted = () => {
      completedSubscriptions += 1;
      if (active && completedSubscriptions === 2) setLoading(false);
    };

    const reportError = (collectionName: string, error: Error) => {
      if (!active) return;
      const code = 'code' in error ? String(error.code) : '';
      const message =
        code === 'permission-denied'
          ? `Akses "${collectionName}" ditolak Firestore. Pastikan firestore.rules terbaru sudah dipublikasikan.`
          : `Gagal memuat "${collectionName}": ${error.message}`;
      setLoadErrors((errors) =>
        errors.includes(message) ? errors : [...errors, message],
      );
      markCompleted();
    };

    const unsubscribeGroups = subscribeLabGroups(
      (groups) => {
        if (!active) return;
        setLabGroups(groups);
        markCompleted();
      },
      (error) => reportError('labGroups', error),
    );
    const unsubscribeMembers = subscribeLabMembers(
      (members) => {
        if (!active) return;
        setLabMembers(members);
        markCompleted();
      },
      (error) => reportError('labMembers', error),
    );

    return () => {
      active = false;
      unsubscribeGroups();
      unsubscribeMembers();
    };
  }, []);

  const groupsById = useMemo(
    () => new Map(labGroups.map((group) => [group.id, group])),
    [labGroups],
  );

  const visibleMembers = useMemo(() => {
    const query = normalizeText(searchQuery);

    return labMembers
      .filter((member) => roleFilter === 'semua' || member.role === roleFilter)
      .filter((member) => {
        if (!query) return true;
        const group = groupsById.get(member.labGroupId);
        return [
          member.name,
          member.identityNumber,
          member.course,
          ROLE_LABELS[member.role],
          group?.className ?? '',
          group?.name ?? '',
        ].some((value) => normalizeText(value).includes(query));
      })
      .sort((first, second) => {
        const firstGroup = groupsById.get(first.labGroupId);
        const secondGroup = groupsById.get(second.labGroupId);
        const firstLocation = `${first.course} ${firstGroup?.className ?? ''} ${firstGroup?.name ?? ''}`;
        const secondLocation = `${second.course} ${secondGroup?.className ?? ''} ${secondGroup?.name ?? ''}`;
        return (
          firstLocation.localeCompare(secondLocation) ||
          first.name.localeCompare(second.name)
        );
      });
  }, [groupsById, labMembers, roleFilter, searchQuery]);

  const filters: { key: RoleFilter; label: string }[] = [
    { key: 'semua', label: 'Semua' },
    { key: 'praktikan', label: 'Praktikan' },
    { key: 'asprak', label: 'Asprak' },
  ];

  return (
    <View style={styles.screen}>
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingBottom: insets.bottom + 116 },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <AslabHeader
            variant="page"
            title="Daftar Anggota"
            subtitle="Anggota terdaftar di seluruh lab kelas"
            onBack={() =>
              router.canGoBack() ? router.back() : router.replace('/aslab/dashboard')
            }
          />

          <StyledSearchBar
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Cari nama, NIM, mata kuliah, atau lab"
            accessibilityLabel="Hapus pencarian"
          />

          <View style={styles.filterRow}>
            {filters.map((filter) => {
              const selected = roleFilter === filter.key;
              return (
                <Pressable
                  key={filter.key}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => setRoleFilter(filter.key)}
                  style={[styles.filterChip, selected && styles.filterChipSelected]}>
                  <ThemedText
                    style={[
                      styles.filterText,
                      selected && styles.filterTextSelected,
                    ]}>
                    {filter.label}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>

          <ThemedText style={styles.resultCount}>
            {loading ? 'Memuat anggota...' : `${visibleMembers.length} anggota`}
          </ThemedText>

          {loadErrors.map((error) => (
            <View key={error} style={styles.errorCard}>
              <Ionicons name="alert-circle-outline" size={18} color="#A33A2B" />
              <ThemedText style={styles.errorText}>{error}</ThemedText>
            </View>
          ))}

          {loading ? (
            <View style={styles.loading}>
              <ActivityIndicator size="small" color={AslabTokens.primary} />
            </View>
          ) : visibleMembers.length === 0 ? (
            <View style={styles.emptyCard}>
              <Ionicons
                name={loadErrors.length > 0 ? 'alert-circle-outline' : 'people-outline'}
                size={28}
                color={AslabTokens.accent}
              />
              <ThemedText style={styles.emptyTitle}>
                {loadErrors.length > 0
                  ? 'Daftar anggota belum dapat dimuat'
                  : searchQuery || roleFilter !== 'semua'
                    ? 'Anggota tidak ditemukan'
                    : 'Belum ada anggota lab'}
              </ThemedText>
              <ThemedText style={styles.emptySubtitle}>
                {loadErrors.length > 0
                  ? 'Periksa akses Firestore lalu coba buka kembali halaman ini.'
                  : searchQuery || roleFilter !== 'semua'
                    ? 'Coba ubah kata kunci atau filter peran.'
                    : 'Anggota yang ditambahkan ke lab akan tampil di sini.'}
              </ThemedText>
            </View>
          ) : (
            <PaginatedCards
              key={`${roleFilter}:${normalizeText(searchQuery)}`}
              items={visibleMembers}
              keyExtractor={(member) => member.id}
              pageSize={10}
              renderItem={(member) => {
                const group = groupsById.get(member.labGroupId);
                return (
                  <View style={styles.memberCard}>
                    <View style={styles.avatar}>
                      <ThemedText style={styles.avatarText}>
                        {member.name.trim().charAt(0).toLocaleUpperCase() || '?'}
                      </ThemedText>
                    </View>
                    <View style={styles.memberDetails}>
                      <View style={styles.memberTitleRow}>
                        <ThemedText style={styles.memberName} numberOfLines={1}>
                          {member.name || 'Nama belum tersedia'}
                        </ThemedText>
                        <View
                          style={[
                            styles.rolePill,
                            member.role === 'asprak' && styles.asprakPill,
                          ]}>
                          <ThemedText
                            style={[
                              styles.roleText,
                              member.role === 'asprak' && styles.asprakText,
                            ]}>
                            {ROLE_LABELS[member.role]}
                          </ThemedText>
                        </View>
                      </View>
                      <ThemedText style={styles.identityNumber}>
                        {member.identityNumber || 'NIM tidak tersedia'}
                      </ThemedText>
                      <ThemedText style={styles.memberLocation} numberOfLines={2}>
                        {member.course} · Kelas {group?.className ?? '-'} ·{' '}
                        {group?.name ?? 'Lab tidak ditemukan'}
                      </ThemedText>
                    </View>
                  </View>
                );
              }}
            />
          )}
        </ScrollView>
      </SafeAreaView>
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
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
    gap: Spacing.three,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    backgroundColor: AslabTokens.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: AslabTokens.borderSubtle,
    paddingHorizontal: Spacing.three,
    minHeight: 48,
  },
  searchInput: {
    flex: 1,
    color: AslabTokens.ink,
    fontFamily: Fonts.regular,
    fontSize: 13,
    paddingVertical: Spacing.two,
  },
  filterRow: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  filterChip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: AslabTokens.borderSubtle,
    backgroundColor: AslabTokens.surface,
    paddingHorizontal: Spacing.three,
    paddingVertical: 8,
  },
  filterChipSelected: {
    borderColor: AslabTokens.primary,
    backgroundColor: AslabTokens.primary,
  },
  filterText: {
    color: AslabTokens.inkMuted,
    fontFamily: Fonts.semiBold,
    fontSize: 11,
  },
  filterTextSelected: {
    color: '#FFFFFF',
  },
  resultCount: {
    color: AslabTokens.inkMuted,
    fontFamily: Fonts.semiBold,
    fontSize: 12,
    marginTop: Spacing.one,
  },
  loading: {
    paddingVertical: Spacing.five,
  },
  errorCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
    backgroundColor: '#FFF0ED',
    borderColor: '#E8B7AE',
    borderWidth: 1,
    borderRadius: 14,
    padding: Spacing.three,
  },
  errorText: {
    flex: 1,
    color: '#8B3024',
    fontFamily: Fonts.medium,
    fontSize: 12,
    lineHeight: 18,
  },
  emptyCard: {
    alignItems: 'center',
    backgroundColor: AslabTokens.surface,
    borderWidth: 1,
    borderColor: AslabTokens.borderSubtle,
    borderRadius: 20,
    padding: Spacing.five,
    gap: Spacing.two,
  },
  emptyTitle: {
    color: AslabTokens.ink,
    fontFamily: Fonts.bold,
    fontSize: 15,
    textAlign: 'center',
  },
  emptySubtitle: {
    color: AslabTokens.inkMuted,
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
  memberCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    backgroundColor: AslabTokens.surface,
    borderWidth: 1,
    borderColor: AslabTokens.borderSubtle,
    borderRadius: 18,
    padding: Spacing.three,
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AslabTokens.surfaceSoft,
  },
  avatarText: {
    color: AslabTokens.primary,
    fontFamily: Fonts.bold,
    fontSize: 16,
  },
  memberDetails: {
    flex: 1,
    gap: 3,
  },
  memberTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  memberName: {
    flex: 1,
    color: AslabTokens.ink,
    fontFamily: Fonts.semiBold,
    fontSize: 13,
  },
  rolePill: {
    backgroundColor: AslabTokens.surfaceSoft,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  asprakPill: {
    backgroundColor: '#F4E4C8',
  },
  roleText: {
    color: AslabTokens.primary,
    fontFamily: Fonts.semiBold,
    fontSize: 9,
  },
  asprakText: {
    color: '#7A4F0B',
  },
  identityNumber: {
    color: AslabTokens.inkMuted,
    fontFamily: Fonts.medium,
    fontSize: 11,
  },
  memberLocation: {
    color: AslabTokens.inkMuted,
    fontFamily: Fonts.regular,
    fontSize: 10,
    lineHeight: 15,
    marginTop: 2,
  },
});
