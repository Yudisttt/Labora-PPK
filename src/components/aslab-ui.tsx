import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  StyleSheet,
  View,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BackButton } from '@/components/back-button';
import { FloatingNavBar, type TabItem } from '@/components/floating-nav-bar';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { PageHeaderCard } from '@/components/dashboard-ui';
import { Fonts, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/state/auth-context';

export const AslabTokens = {
  canvas: '#F6F3EC',
  surface: '#FFFFFF',
  surfaceSoft: '#EEF2E6',
  surfaceMuted: '#EDE8DC',
  borderSubtle: '#E6E0D2',
  ink: '#242B18',
  inkMuted: '#6A6E5C',
  primary: '#354024',
  accent: '#889063',
  accentBright: '#788652',
  navBarBg: '#1F2617',
  navBarTextMuted: '#9EA592',
} as const;

/** Modal profil & keluar akun aslab*/
export function AslabAccountModal({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { currentUser, signOut } = useAuth();

  if (!currentUser) return null;

  const initials = currentUser.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  async function handleSignOut() {
    try {
      await signOut();
      onClose();
      router.replace('/');
    } catch (error) {
      Alert.alert(
        'Gagal keluar',
        error instanceof Error ? error.message : 'Silakan coba lagi.',
      );
    }
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />

        <ThemedView
          style={[
            styles.sheet,
            { paddingBottom: insets.bottom + Spacing.four },
          ]}>
          <View style={styles.handle} />

          <View style={styles.profileBanner}>
            <View style={styles.profileAvatar}>
              <ThemedText style={styles.profileAvatarText}>
                {initials || 'AS'}
              </ThemedText>
            </View>
            <View style={styles.flex}>
              <ThemedText style={styles.profileName} numberOfLines={1}>
                {currentUser.name}
              </ThemedText>
              <ThemedText style={styles.profileMeta} numberOfLines={1}>
                Aslab · {currentUser.identityNumber}
              </ThemedText>
            </View>
          </View>

          <View style={styles.accountInfoCard}>
            <View style={styles.accountInfoRow}>
              <Ionicons name="shield-checkmark-outline" size={16} color={AslabTokens.primary} />
              <ThemedText type="small" style={{ color: AslabTokens.inkMuted, flex: 1 }}>
                Peran Aktif
              </ThemedText>
              <ThemedText type="smallBold" style={{ color: AslabTokens.ink }}>
                Asisten Laboratorium
              </ThemedText>
            </View>
            {currentUser.program ? (
              <View style={[styles.accountInfoRow, styles.accountInfoBorder]}>
                <Ionicons name="school-outline" size={16} color={AslabTokens.primary} />
                <ThemedText type="small" style={{ color: AslabTokens.inkMuted, flex: 1 }}>
                  Program Studi
                </ThemedText>
                <ThemedText type="smallBold" style={{ color: AslabTokens.ink }}>
                  {currentUser.program}
                </ThemedText>
              </View>
            ) : null}
          </View>

          <Pressable
            accessibilityRole="button"
            onPress={handleSignOut}
            style={({ pressed }) => [
              styles.signOutButton,
              { backgroundColor: theme.dangerSoft },
              pressed && styles.pressed,
            ]}>
            <Ionicons name="log-out-outline" size={18} color={theme.danger} />
            <ThemedText type="smallBold" style={{ color: theme.danger }}>
              Keluar dari Aplikasi
            </ThemedText>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={onClose}
            style={({ pressed }) => [
              styles.cancelButton,
              pressed && styles.pressed,
            ]}>
            <ThemedText type="smallBold" style={{ color: AslabTokens.inkMuted }}>
              Tutup
            </ThemedText>
          </Pressable>
        </ThemedView>
      </View>
    </Modal>
  );
}

/** Header atas ringkas untuk halaman utama & sub-halaman Aslab. */
export function AslabHeader({
  title,
  subtitle,
  variant = 'greeting',
  onBack,
  rightSlot,
  style,
}: {
  title: string;
  subtitle?: string;
  variant?: 'greeting' | 'page';
  onBack?: () => void;
  rightSlot?: ReactNode;
  style?: ViewStyle;
}) {
  const { currentUser } = useAuth();
  const [accountOpen, setAccountOpen] = useState(false);

  if (variant === 'page') {
    return (
      <>
        <View style={[styles.pageHeader, style]}>
          {onBack ? (
            <BackButton onPress={onBack} />
          ) : (
            <View style={styles.pageHeaderSpacer} />
          )}

          {rightSlot ?? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Akun Aslab"
              onPress={() => setAccountOpen(true)}
              style={({ pressed }) => [
                styles.circleIconBtn,
                pressed && styles.pressed,
              ]}>
              <Ionicons name="person-outline" size={18} color={AslabTokens.ink} />
            </Pressable>
          )}
        </View>
        <PageHeaderCard title={title} subtitle={subtitle ?? ''} />
        <AslabAccountModal
          visible={accountOpen}
          onClose={() => setAccountOpen(false)}
        />
      </>
    );
  }

  const displayName = currentUser?.name ?? 'Asisten Lab';
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <View style={[styles.greetingHeader, style]}>
      <View style={styles.greetingLeft}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Profil Aslab"
          onPress={() => setAccountOpen(true)}
          style={({ pressed }) => [
            styles.avatarBadge,
            pressed && styles.pressed,
          ]}>
          <ThemedText style={styles.avatarText}>{initials || 'AS'}</ThemedText>
        </Pressable>

        <View style={styles.flex}>
          <View style={styles.greetingEyebrowRow}>
            <ThemedText style={styles.greetingEyebrow}>Halo Aslab</ThemedText>
            <View style={styles.rolePill}>
              <ThemedText style={styles.rolePillText}>ASLAB</ThemedText>
            </View>
          </View>
          <ThemedText style={styles.greetingName} numberOfLines={1}>
            {displayName}
          </ThemedText>
          {subtitle ? (
            <ThemedText style={styles.greetingSub} numberOfLines={1}>
              {subtitle}
            </ThemedText>
          ) : null}
        </View>
      </View>

      {rightSlot ?? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Keluar atau info akun"
          onPress={() => setAccountOpen(true)}
          style={({ pressed }) => [
            styles.circleIconBtn,
            pressed && styles.pressed,
          ]}>
          <Ionicons name="log-out-outline" size={19} color={AslabTokens.primary} />
        </Pressable>
      )}

      <AslabAccountModal
        visible={accountOpen}
        onClose={() => setAccountOpen(false)}
      />
    </View>
  );
}

/** Aslab uses the shared glass navigation and keeps its account modal action. */
export function AslabNavBar() {
  const [accountOpen, setAccountOpen] = useState(false);

  const tabs: TabItem[] = [
    {
      key: 'dashboard',
      label: 'Beranda',
      iconName: 'home-outline',
      route: '/aslab/dashboard',
    },
    {
      key: 'jadwal',
      label: 'Jadwal',
      iconName: 'calendar-outline',
      route: '/aslab/jadwal',
    },
    {
      key: 'laboratorium',
      label: 'Laboratorium',
      iconName: 'business',
      route: '/aslab/laboratorium',
      isCenter: true,
    },
    {
      key: 'peta',
      label: 'Peta',
      iconName: 'map-outline',
      route: '/aslab/peta',
    },
    {
      key: 'akun',
      label: 'Akun',
      iconName: 'person-outline',
      onPress: () => setAccountOpen(true),
    },
  ];

  return (
    <>
      <FloatingNavBar tabs={tabs} />
      <AslabAccountModal
        visible={accountOpen}
        onClose={() => setAccountOpen(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    minWidth: 0,
  },
  greetingHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingTop: Spacing.one,
  },
  greetingLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 4,
  },
  avatarBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: AslabTokens.primary,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: AslabTokens.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
    elevation: 3,
  },
  avatarText: {
    fontFamily: Fonts.bold,
    fontSize: 15,
    color: '#FFFFFF',
  },
  greetingEyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  greetingEyebrow: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 16,
    color: AslabTokens.inkMuted,
  },
  rolePill: {
    backgroundColor: AslabTokens.surfaceSoft,
    paddingHorizontal: 7,
    paddingVertical: 1,
    borderRadius: 999,
  },
  rolePillText: {
    fontFamily: Fonts.bold,
    fontSize: 9,
    letterSpacing: 0.6,
    color: AslabTokens.primary,
  },
  greetingName: {
    fontFamily: Fonts.bold,
    fontSize: 18,
    lineHeight: 24,
    color: AslabTokens.ink,
  },
  greetingSub: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 16,
    color: AslabTokens.inkMuted,
  },
  pageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: Spacing.one,
  },
  pageHeaderSpacer: {
    width: 40,
  },
  circleIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: AslabTokens.surface,
    borderWidth: 1,
    borderColor: AslabTokens.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#242B18',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(18, 22, 12, 0.48)',
  },
  sheet: {
    gap: Spacing.three,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    backgroundColor: AslabTokens.surface,
  },
  handle: {
    width: 44,
    height: 4,
    borderRadius: 2,
    backgroundColor: AslabTokens.borderSubtle,
    alignSelf: 'center',
    marginBottom: Spacing.one,
  },
  profileBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    backgroundColor: AslabTokens.primary,
    padding: Spacing.three,
    borderRadius: 20,
  },
  profileAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileAvatarText: {
    fontFamily: Fonts.bold,
    fontSize: 17,
    color: '#FFFFFF',
  },
  profileName: {
    fontFamily: Fonts.bold,
    fontSize: 17,
    color: '#FFFFFF',
  },
  profileMeta: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.8)',
  },
  accountInfoCard: {
    backgroundColor: AslabTokens.canvas,
    borderRadius: 16,
    paddingHorizontal: Spacing.three,
  },
  accountInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.two + 4,
  },
  accountInfoBorder: {
    borderTopWidth: 1,
    borderTopColor: AslabTokens.borderSubtle,
  },
  signOutButton: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    borderRadius: 999,
  },
  cancelButton: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
  },
  pressed: {
    opacity: 0.78,
    transform: [{ scale: 0.96 }],
  },
});
