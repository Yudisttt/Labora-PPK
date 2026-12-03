import { useEffect, useRef, useState } from 'react';
import { router, usePathname } from 'expo-router';
import { StyleSheet, View, Pressable, Platform } from 'react-native';
import { BlurView } from 'expo-blur';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '@/hooks/use-theme';

export type TabItem = {
  key: string;
  label: string;
  iconName: keyof typeof Ionicons.glyphMap;
  route: string;
  isCenter?: boolean;
  onPress?: () => void;
};

type FloatingNavBarProps = {
  tabs: TabItem[];
};

export function FloatingNavBar({ tabs }: FloatingNavBarProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const bottomInset = Math.max(insets.bottom, 16);
  const [tabCenters, setTabCenters] = useState<number[]>([]);
  const activeIndex = tabs.findIndex(
    (tab) => pathname === tab.route || pathname.startsWith(`${tab.route}/`),
  );
  const activeTab = activeIndex >= 0 ? tabs[activeIndex] : undefined;
  const activeCenter =
    activeIndex >= 0 ? tabCenters[activeIndex] : undefined;
  const indicatorX = useSharedValue(0);
  const indicatorScaleX = useSharedValue(1);
  const indicatorScaleY = useSharedValue(1);
  const indicatorOpacity = useSharedValue(0);
  const hasPositionedIndicator = useRef(false);

  useEffect(() => {
    if (activeIndex < 0) {
      indicatorOpacity.value = withTiming(0, { duration: 120 });
      return;
    }

    if (activeCenter === undefined) return;

    if (activeTab?.isCenter) {
      indicatorX.value = activeCenter;
      indicatorScaleX.value = 1;
      indicatorScaleY.value = 1;
      hasPositionedIndicator.current = true;
      indicatorOpacity.value = withTiming(0, { duration: 120 });
      return;
    }

    if (!hasPositionedIndicator.current) {
      indicatorX.value = activeCenter;
      indicatorOpacity.value = withTiming(1, { duration: 140 });
      hasPositionedIndicator.current = true;
      return;
    }

    indicatorOpacity.value = withTiming(1, { duration: 90 });
    indicatorX.value = withSpring(activeCenter, {
      damping: 11,
      stiffness: 160,
      mass: 0.7,
    });
    indicatorScaleX.value = withSequence(
      withTiming(1.35, { duration: 100 }),
      withSpring(1, { damping: 8, stiffness: 150, mass: 0.6 }),
    );
    indicatorScaleY.value = withSequence(
      withTiming(0.82, { duration: 100 }),
      withSpring(1, { damping: 8, stiffness: 150, mass: 0.6 }),
    );
  }, [
    activeCenter,
    activeIndex,
    activeTab?.isCenter,
    indicatorOpacity,
    indicatorScaleX,
    indicatorScaleY,
    indicatorX,
  ]);

  const indicatorPositionStyle = useAnimatedStyle(() => ({
    opacity: indicatorOpacity.value,
    transform: [{ translateX: indicatorX.value - 21 }],
  }));
  const indicatorShapeStyle = useAnimatedStyle(() => ({
    transform: [
      { scaleX: indicatorScaleX.value },
      { scaleY: indicatorScaleY.value },
    ],
  }));

  const recordTabCenter = (index: number, x: number, width: number) => {
    const center = Math.round(x + width / 2);
    setTabCenters((current) => {
      if (current[index] === center) return current;
      const updated = current.slice();
      updated[index] = center;
      return updated;
    });
  };

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.floatingContainer,
        tabs.length > 5 && styles.floatingContainerCompact,
        { bottom: bottomInset },
      ]}>
      <BlurView
        intensity={48}
        tint="light"
        style={[
          styles.navBarShell,
          tabs.length > 5 && styles.navBarShellCompact,
          {
            backgroundColor: 'rgba(136, 144, 99, 0.34)',
            borderColor: 'rgba(53, 64, 36, 0.2)',
          },
        ]}>
        <View style={styles.tabsRow}>
          <Animated.View
            pointerEvents="none"
            style={[styles.activeIndicatorPosition, indicatorPositionStyle]}>
            <Animated.View
              style={[
                styles.activeIndicator,
                {
                  backgroundColor: theme.primary,
                  borderColor: '#F6F3EC',
                },
                indicatorShapeStyle,
              ]}
            />
          </Animated.View>
          {tabs.map((tab, index) => {
            const isActive =
              pathname === tab.route || pathname.startsWith(`${tab.route}/`);

            if (tab.isCenter) {
              return (
                <View
                  key={tab.key}
                  onLayout={(event) =>
                    recordTabCenter(
                      index,
                      event.nativeEvent.layout.x,
                      event.nativeEvent.layout.width,
                    )
                  }
                  style={[
                    styles.centerAnchor,
                    tabs.length > 5 && styles.centerAnchorCompact,
                  ]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={tab.label}
                    accessibilityState={{ selected: isActive }}
                    onPress={tab.onPress ?? (() => router.navigate(tab.route as Parameters<typeof router.navigate>[0]))}
                    style={({ pressed }) => [
                      tab.onPress ? styles.backButton : styles.diamondButton,
                      {
                        backgroundColor: isActive ? theme.primary : theme.moss,
                        borderColor: '#F6F3EC',
                      },
                      pressed && styles.pressed,
                    ]}>
                    <View
                      style={tab.onPress ? styles.backIcon : styles.diamondInner}>
                      <Ionicons
                        name={tab.iconName}
                        size={22}
                        color="#FFFFFF"
                      />
                    </View>
                  </Pressable>
                </View>
              );
            }

            return (
              <Pressable
                key={tab.key}
                accessibilityRole="button"
                accessibilityLabel={tab.label}
                accessibilityState={{ selected: isActive }}
                onPress={() => router.navigate(tab.route as Parameters<typeof router.navigate>[0])}
                onLayout={(event) =>
                  recordTabCenter(
                    index,
                    event.nativeEvent.layout.x,
                    event.nativeEvent.layout.width,
                  )
                }
                style={({ pressed }) => [
                  styles.tabItem,
                  pressed && styles.pressed,
                ]}>
                <View
                  style={[
                    styles.iconWrapper,
                    tabs.length > 5 && styles.iconWrapperCompact,
                  ]}>
                  <Ionicons
                    name={tab.iconName}
                    size={tabs.length > 5 ? 20 : 22}
                    color={isActive ? '#FFFFFF' : theme.primary}
                  />
                </View>
              </Pressable>
            );
          })}
        </View>
      </BlurView>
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
  floatingContainerCompact: {
    left: 16,
    right: 16,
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
    shadowColor: '#354024',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.16,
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
  navBarShellCompact: {
    paddingHorizontal: 6,
  },
  tabsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    position: 'relative',
  },
  activeIndicatorPosition: {
    position: 'absolute',
    left: 0,
    top: 3,
    width: 42,
    height: 42,
    zIndex: 0,
  },
  activeIndicator: {
    flex: 1,
    borderRadius: 999,
    borderWidth: 2,
    shadowColor: '#354024',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.28,
    shadowRadius: 8,
    elevation: 7,
  },
  tabItem: {
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
    minHeight: 48,
    zIndex: 1,
  },
  iconWrapper: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  iconWrapperCompact: {
    width: 34,
    height: 34,
  },
  centerAnchor: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 60,
    marginTop: -18,
    zIndex: 2,
  },
  centerAnchorCompact: {
    width: 52,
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
});
