import { Ionicons } from '@expo/vector-icons';
import {
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type ViewStyle,
} from 'react-native';

import { Fonts } from '@/constants/theme';

type StyledSearchBarProps = {
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  style?: ViewStyle;
  accessibilityLabel?: string;
};

/**
 * Search bar
 */
export function StyledSearchBar({
  value,
  onChangeText,
  placeholder = 'search...',
  style,
  accessibilityLabel = 'Kosongkan pencarian',
}: StyledSearchBarProps) {
  return (
    <View style={[styles.outerWrap, style]}>
      <View style={styles.bar}>
        <View style={styles.iconTab}>
          <Ionicons name="search-outline" size={21} color="#FFFFFF" />
        </View>

        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor="#8B8A84"
          style={styles.input}
        />

        {value.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel}
            onPress={() => onChangeText('')}
            style={({ pressed }) => [
              styles.clearBtn,
              pressed && styles.pressed,
            ]}>
            <Ionicons name="close-circle" size={18} color="#4A401B" />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outerWrap: {
    paddingTop: 6,
    minWidth: 0,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
    minHeight: 44,
    backgroundColor: '#C7C3A9',
    borderRadius: 14,
    paddingRight: 10,
    shadowColor: '#242B18',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 2,
    overflow: 'visible',
  },
  iconTab: {
    width: 52,
    height: 44,
    marginTop: -6,
    marginBottom: 4,
    backgroundColor: '#4A401B',
    borderTopLeftRadius: 10,
    borderTopRightRadius: 10,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#242B18',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 4,
    elevation: 3,
  },
  input: {
    flex: 1,
    minWidth: 0,
    width: 0,
    paddingHorizontal: 10,
    paddingVertical: Platform.OS === 'ios' ? 10 : 8,
    backgroundColor: 'transparent',
    fontFamily: Fonts.regular,
    fontSize: 14,
    color: '#242B18',
  },
  clearBtn: {
    padding: 4,
  },
  pressed: {
    opacity: 0.72,
  },
});
