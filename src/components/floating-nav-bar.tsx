import { useTheme } from '@/hooks/use-theme';
import { Ionicons } from '@expo/vector-icons';
import { router, usePathname } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

export type TabItem = {
  key: string;
  label: string;
  iconName: keyof typeof Ionicons.glyphMap;
  route?: string;
  /** Tidak lagi dibedakan secara visual; tab aktif selalu berada di lekukan. */
  isCenter?: boolean;
  onPress?: () => void;
};

type FloatingNavBarProps = {
  tabs: TabItem[];
};

const AnimatedPath = Animated.createAnimatedComponent(Path);

const BAR_HEIGHT = 70;
const OVERFLOW = 36; // ruang di atas bar untuk lingkaran yang menonjol
const CORNER_RADIUS = 22;
const NOTCH_DEPTH = 36;
const NOTCH_HALF_WIDTH = 54;
const NOTCH_SHOULDER = 28;
const CIRCLE_SIZE = 56;
const CIRCLE_CENTER_Y = OVERFLOW - 5;
const TAB_GAP = 8;
const BAR_COLOR = 'rgba(136, 144, 99, 0.28)';
const BAR_STROKE = 'rgba(255, 255, 255, 0.68)';

/** Path bar dengan lekukan setengah elips di sekitar `x`. Berjalan di UI thread. */
function buildBarPath(width: number, x: number, depth: number) {
  'worklet';
  const h = BAR_HEIGHT;
  const r = CORNER_RADIUS;
  const d = NOTCH_DEPTH * depth;
  const left = Math.min(NOTCH_HALF_WIDTH, Math.max(x - r, 0));
  const right = Math.min(NOTCH_HALF_WIDTH, Math.max(width - r - x, 0));
  const shoulderL = Math.min(NOTCH_SHOULDER, left * 0.5);
  const shoulderR = Math.min(NOTCH_SHOULDER, right * 0.5);

  return (
    `M${r},0 L${x - left},0 ` +
    `C${x - left + left * 0.45},0 ${x - shoulderL},${d} ${x},${d} ` +
    `C${x + shoulderR},${d} ${x + right - right * 0.45},0 ${x + right},0 ` +
    `L${width - r},0 Q${width},0 ${width},${r} ` +
    `L${width},${h - r} Q${width},${h} ${width - r},${h} ` +
    `L${r},${h} Q0,${h} 0,${h - r} L0,${r} Q0,0 ${r},0 Z`
  );
}

function isRouteActive(pathname: string, route: string) {
  return pathname === route || pathname.startsWith(`${route}/`);
}

type NavTabProps = {
  tab: TabItem;
  active: boolean;
  inactiveColor: string;
};

function NavTab({ tab, active, inactiveColor }: NavTabProps) {
  const iconVisibility = useSharedValue(active ? 0 : 1);

  useEffect(() => {
    iconVisibility.value = withTiming(active ? 0 : 1, { duration: 160 });
  }, [active, iconVisibility]);

  const iconStyle = useAnimatedStyle(() => ({
    opacity: iconVisibility.value,
    transform: [{ translateY: (1 - iconVisibility.value) * -8 }],
  }));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={tab.label}
      accessibilityState={{ selected: active }}
      onPress={
        tab.onPress ??
        (tab.route
          ? () => router.navigate(tab.route as Parameters<typeof router.navigate>[0])
          : undefined)
      }
      style={({ pressed }) => [styles.tab, pressed && styles.pressed]}>
      <Animated.View style={iconStyle}>
        <Ionicons
          name={tab.iconName}
          size={24}
          color={inactiveColor}
        />
      </Animated.View>
    </Pressable>
  );
}

export function FloatingNavBar({ tabs }: FloatingNavBarProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const bottomInset = Math.max(insets.bottom, 16);
  const [width, setWidth] = useState(0);

  const activeIndex = tabs.findIndex(
    (tab) => tab.route != null && isRouteActive(pathname, tab.route),
  );
  const activeTab = activeIndex >= 0 ? tabs[activeIndex] : undefined;

  // Jarak horizontal agar tab pertama/terakhir tetap muat di dalam lekukan.
  const horizontalPadding = useMemo(() => {
    const n = tabs.length;
    if (n <= 1 || width === 0) return 12;
    const minFirstCenter = CORNER_RADIUS + NOTCH_HALF_WIDTH;
    const availableWidth = width - TAB_GAP * (n - 1);
    const padding = (minFirstCenter - availableWidth / (2 * n)) / (1 - 1 / n);
    return Math.max(12, padding);
  }, [tabs.length, width]);

  const centers = useMemo(() => {
    const contentWidth = width - horizontalPadding * 2 - TAB_GAP * (tabs.length - 1);
    const tabWidth = contentWidth / tabs.length;
    return tabs.map(
      (_, index) =>
        horizontalPadding + index * (tabWidth + TAB_GAP) + tabWidth / 2,
    );
  }, [horizontalPadding, tabs, width]);

  const notchX = useSharedValue(0);
  const depth = useSharedValue(0);
  const pop = useSharedValue(1);
  const positioned = useRef(false);
  const lastIndex = useRef(-1);

  const activeCenter = activeIndex >= 0 ? centers[activeIndex] : undefined;

  useEffect(() => {
    if (width === 0) return;

    if (activeCenter === undefined) {
      depth.value = withTiming(0, { duration: 200 });
      return;
    }

    if (!positioned.current) {
      notchX.value = activeCenter;
      depth.value = withTiming(1, { duration: 260 });
      positioned.current = true;
      lastIndex.current = activeIndex;
      return;
    }

    notchX.value = withSpring(activeCenter, {
      damping: 15,
      stiffness: 170,
      mass: 0.8,
    });
    depth.value = withTiming(1, { duration: 200 });

    if (lastIndex.current !== activeIndex) {
      pop.value = withSequence(
        withTiming(0.8, { duration: 110 }),
        withSpring(1, { damping: 7, stiffness: 190, mass: 0.7 }),
      );
      lastIndex.current = activeIndex;
    }
  }, [activeCenter, activeIndex, depth, notchX, pop, width]);

  const pathProps = useAnimatedProps(() => ({
    d: buildBarPath(width, notchX.value, depth.value),
  }));

  const circleStyle = useAnimatedStyle(() => ({
    opacity: depth.value,
    transform: [
      { translateX: notchX.value - CIRCLE_SIZE / 2 },
      { scale: pop.value * (0.6 + 0.4 * depth.value) },
    ],
  }));

  return (
    <View
      pointerEvents="box-none"
      style={[styles.container, { bottom: bottomInset }]}>
      <View
        style={styles.bar}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
        {width > 0 ? (
          <View style={styles.shape} pointerEvents="none">
            <Svg width={width} height={BAR_HEIGHT + 4}>
              <AnimatedPath
                animatedProps={pathProps}
                fill="rgba(53, 64, 36, 0.18)"
                transform="translate(0 3)"
              />
              <AnimatedPath
                animatedProps={pathProps}
                fill={BAR_COLOR}
                stroke={BAR_STROKE}
                strokeWidth={1}
              />
            </Svg>
          </View>
        ) : null}

        <Animated.View
          pointerEvents="none"
          style={[
            styles.circle,
            { backgroundColor: theme.primary },
            circleStyle,
          ]}>
          {activeTab ? (
            <Ionicons name={activeTab.iconName} size={26} color="#FFFFFF" />
          ) : null}
        </Animated.View>

        <View
          style={[
            styles.tabsRow,
            { paddingHorizontal: horizontalPadding, gap: TAB_GAP },
          ]}>
          {tabs.map((tab, index) => (
            <NavTab
              key={tab.key}
              tab={tab}
              active={index === activeIndex}
              inactiveColor={theme.textSecondary}
            />
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
    zIndex: 9999,
  },
  bar: {
    width: '100%',
    maxWidth: 420,
    height: BAR_HEIGHT + OVERFLOW,
  },
  shape: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: OVERFLOW,
    height: BAR_HEIGHT + 4,
  },
  circle: {
    position: 'absolute',
    left: 0,
    top: CIRCLE_CENTER_Y - CIRCLE_SIZE / 2,
    width: CIRCLE_SIZE,
    height: CIRCLE_SIZE,
    borderRadius: CIRCLE_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#354024',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 8,
  },
  tabsRow: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: OVERFLOW,
    height: BAR_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
  },
  tab: {
    flex: 1,
    height: BAR_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.7,
    transform: [{ scale: 0.95 }],
  },
});