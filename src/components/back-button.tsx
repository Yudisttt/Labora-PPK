import { Ionicons } from '@expo/vector-icons';
import { Platform, Pressable, StyleSheet, type ViewStyle } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

type BackButtonProps = {
  label?: string;
  accessibilityLabel?: string;
  onPress: () => void;
  style?: ViewStyle;
};

/** Circular back button placed at the top-left of screens. */
export function BackButton({
  label = 'Kembali',
  accessibilityLabel,
  onPress,
  style,
}: BackButtonProps) {
  const theme = useTheme();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: '#FFFFFF',
          borderColor: 'rgba(53, 64, 36, 0.14)',
          ...(Platform.OS === 'web'
            ? ({ backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)' } as object)
            : {}),
        },
        pressed && styles.pressed,
        style,
      ]}>
      <Ionicons name="chevron-back" size={18} color={theme.primary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
    borderWidth: 1,
    shadowColor: '#242B18',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 3,
  },
  pressed: {
    opacity: 0.78,
  },
});
