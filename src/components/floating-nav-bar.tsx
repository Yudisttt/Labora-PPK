import { router, usePathname } from 'expo-router';
import { Modal, StyleSheet, View, Pressable, Platform, Text } from 'react-native';
import { BlurView } from 'expo-blur';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';

import { useTheme } from '@/hooks/use-theme';

export type TabItem = {
  key: string;
  label: string;
  iconName: keyof typeof Ionicons.glyphMap;
  route: string;
  isCenter?: boolean;
  isMore?: boolean;
  menuItems?: {
    key: string;
    label: string;
    iconName: keyof typeof Ionicons.glyphMap;
    route: string;
  }[];
  onPress?: () => void;
};

type FloatingNavBarProps = {
  tabs: TabItem[];
};

export function FloatingNavBar({ tabs }: FloatingNavBarProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const [moreMenuVisible, setMoreMenuVisible] = useState(false);

  const bottomInset = Math.max(insets.bottom, 16);

  return (
    <View
      pointerEvents="box-none"
      style={[styles.floatingContainer, { bottom: bottomInset }]}>
      <BlurView
        intensity={56}
        tint="light"
        style={[
          styles.navBarShell,
          {
            backgroundColor: 'rgba(255, 255, 255, 0.28)',
            borderColor: 'rgba(255, 255, 255, 0.78)',
          },
        ]}>
        <View style={styles.tabsRow}>
          {tabs.map((tab) => {
            const isActive = tab.isMore
              ? tab.menuItems?.some((item) => pathname === item.route) ?? false
              : pathname === tab.route;

            if (tab.isCenter) {
              return (
                <View key={tab.key} style={styles.centerAnchor}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={tab.label}
                    onPress={tab.onPress ?? (() => router.navigate(tab.route as Parameters<typeof router.navigate>[0]))}
                    style={({ pressed }) => [
                      tab.onPress ? styles.backButton : styles.diamondButton,
                      {
                        backgroundColor: theme.primary,
                        borderColor: theme.glassBorderHighlight,
                      },
                      pressed && styles.pressed,
                    ]}>
                    <View
                      style={tab.onPress ? styles.backIcon : styles.diamondInner}>
                      <Ionicons
                        name={tab.iconName}
                        size={22}
                        color={theme.primaryText}
                      />
                    </View>
                  </Pressable>
                </View>
              );
            }

            if (tab.isMore) {
              return (
                <Pressable
                  key={tab.key}
                  accessibilityRole="button"
                  accessibilityLabel={tab.label}
                  accessibilityState={{ expanded: moreMenuVisible }}
                  onPress={() => setMoreMenuVisible(true)}
                  style={({ pressed }) => [
                    styles.tabItem,
                    pressed && styles.pressed,
                  ]}>
                  <View style={styles.iconWrapper}>
                    <Ionicons
                      name={tab.iconName}
                      size={22}
                      color={isActive || moreMenuVisible ? theme.primary : '#9E9481'}
                    />
                    {(isActive || moreMenuVisible) && (
                      <View
                        style={[
                          styles.activeDot,
                          { backgroundColor: theme.primary },
                        ]}
                      />
                    )}
                  </View>
                </Pressable>
              );
            }

            return (
              <Pressable
                key={tab.key}
                accessibilityRole="button"
                accessibilityLabel={tab.label}
                onPress={() => router.navigate(tab.route as Parameters<typeof router.navigate>[0])}
                style={({ pressed }) => [
                  styles.tabItem,
                  pressed && styles.pressed,
                ]}>
                <View style={styles.iconWrapper}>
                  <Ionicons
                    name={tab.iconName}
                    size={22}
                    color={isActive ? theme.primary : '#9E9481'}
                  />
                  {isActive && (
                    <View
                      style={[
                        styles.activeDot,
                        { backgroundColor: theme.primary },
                      ]}
                    />
                  )}
                </View>
              </Pressable>
            );
          })}
        </View>
      </BlurView>
      <Modal
        visible={moreMenuVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setMoreMenuVisible(false)}>
        <View style={styles.modalRoot}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Tutup menu"
            onPress={() => setMoreMenuVisible(false)}
            style={styles.modalBackdrop}
          />
          <View
            style={[
              styles.menuSheet,
              {
                backgroundColor: theme.background,
                borderColor: theme.glassBorder,
                paddingBottom: Math.max(insets.bottom, 20) + 12,
              },
            ]}>
            <View style={[styles.sheetHandle, { backgroundColor: theme.border }]} />
            <View style={styles.sheetHeading}>
              <View>
                <Text style={[styles.sheetTitle, { color: theme.text }]}>Menu lainnya</Text>
                <Text style={[styles.sheetSubtitle, { color: theme.textSecondary }]}>
                  Akses fitur tambahan praktikan
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Tutup menu"
                onPress={() => setMoreMenuVisible(false)}
                hitSlop={10}
                style={styles.closeButton}>
                <Ionicons name="close" size={21} color={theme.textSecondary} />
              </Pressable>
            </View>
            <View style={styles.menuItems}>
              {tabs
                .find((tab) => tab.isMore)
                ?.menuItems?.map((item) => {
                  const selected = pathname === item.route;
                  return (
                    <Pressable
                      key={item.key}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => {
                        setMoreMenuVisible(false);
                        router.navigate(item.route as Parameters<typeof router.navigate>[0]);
                      }}
                      style={({ pressed }) => [
                        styles.menuItem,
                        {
                          backgroundColor: selected ? theme.successSoft : theme.glassInput,
                          borderColor: theme.glassBorder,
                        },
                        pressed && styles.pressed,
                      ]}>
                      <View style={[styles.menuItemIcon, { backgroundColor: theme.background }]}>
                        <Ionicons name={item.iconName} size={21} color={theme.primary} />
                      </View>
                      <Text style={[styles.menuItemLabel, { color: theme.text }]}>
                        {item.label}
                      </Text>
                      <Ionicons name="chevron-forward" size={18} color={theme.textSecondary} />
                    </Pressable>
                  );
                })}
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  floatingContainer: {
    position: 'absolute',
    left: 24,
    right: 24,
    alignItems: 'center',
    zIndex: 9999,
  },
  navBarShell: {
    width: '100%',
    maxWidth: 360,
    minHeight: 62,
    borderRadius: 32,
    borderWidth: 1,
    overflow: 'hidden',
    paddingVertical: 6,
    paddingHorizontal: 12,
    shadowColor: '#3A2E12',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 10,
    position: 'relative',
    ...(Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(24px)',
          WebkitBackdropFilter: 'blur(24px)',
        } as unknown as object)
      : {}),
  },
  tabsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    position: 'relative',
  },
  tabItem: {
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
    minHeight: 48,
  },
  iconWrapper: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  activeDot: {
    position: 'absolute',
    bottom: -2,
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  centerAnchor: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 60,
    marginTop: -18,
  },
  diamondButton: {
    width: 48,
    height: 48,
    borderRadius: 16,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ rotate: '45deg' }],
    shadowColor: '#354024',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 8,
  },
  diamondInner: {
    transform: [{ rotate: '-45deg' }],
    alignItems: 'center',
    justifyContent: 'center',
  },
  backButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#354024',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.28,
    shadowRadius: 9,
    elevation: 7,
  },
  backIcon: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.75,
    transform: [{ scale: 0.94 }],
  },
  modalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(25, 29, 20, 0.38)',
  },
  menuSheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    paddingTop: 12,
    paddingHorizontal: 22,
    gap: 20,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 42,
    height: 4,
    borderRadius: 2,
  },
  sheetHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sheetTitle: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 18,
  },
  sheetSubtitle: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    marginTop: 2,
  },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuItems: {
    gap: 10,
  },
  menuItem: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 18,
    paddingHorizontal: 12,
  },
  menuItemIcon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuItemLabel: {
    flex: 1,
    fontFamily: 'Poppins_500Medium',
    fontSize: 14,
  },
});
