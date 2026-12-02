import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AslabTokens } from '@/components/aslab-ui';
import { LaboratoryMapView } from '@/components/laboratory-map-view';
import { ThemedText } from '@/components/themed-text';
import { Fonts, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useUserLocation } from '@/hooks/use-user-location';
import {
  MAX_LAB_RADIUS_METERS,
  MIN_LAB_RADIUS_METERS,
  saveLaboratory,
  subscribeLaboratories,
} from '@/services/laboratories';
import type { Laboratory } from '@/types';

const RADIUS_PRESETS = ['25', '50', '75', '100'];

type Draft = {
  latitude: string;
  longitude: string;
  radius: string;
};

function toDraft(lab: Laboratory): Draft {
  return {
    latitude: lab.latitude.toFixed(6),
    longitude: lab.longitude.toFixed(6),
    radius: String(lab.radius),
  };
}

/** Peta untuk mengatur titik & radius presensi */
export default function AslabPetaScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { userLocation } = useUserLocation();

  const [laboratories, setLaboratories] = useState<Laboratory[]>([]);
  const [selectedLabId, setSelectedLabId] = useState<string | null>(null);
  const [edits, setEdits] = useState<Partial<Draft>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = subscribeLaboratories(
      (value) => {
        setLaboratories(value);
        setSelectedLabId((currentId) =>
          currentId && value.some((lab) => lab.id === currentId)
            ? currentId
            : value[0]?.id ?? null,
        );
      },
      (subscribeError) => setError(subscribeError.message),
    );

    return () => unsubscribe();
  }, []);

  const selectedLab = useMemo(
    () => laboratories.find((lab) => lab.id === selectedLabId) ?? null,
    [laboratories, selectedLabId],
  );

  /** Nilai form = data tersimpan + perubahan yang belum disimpan */
  const draft = useMemo<Draft | null>(() => {
    if (!selectedLab) return null;
    const base = toDraft(selectedLab);
    return {
      latitude: edits.latitude ?? base.latitude,
      longitude: edits.longitude ?? base.longitude,
      radius: edits.radius ?? base.radius,
    };
  }, [edits, selectedLab]);

  function selectLab(id: string) {
    setSelectedLabId(id);
    setEdits({});
    setError(null);
  }

  function showToast(message: string) {
    setToastMessage(message);
    setTimeout(() => setToastMessage(null), 3200);
  }

  const draftLatitude = draft ? Number(draft.latitude) : NaN;
  const draftLongitude = draft ? Number(draft.longitude) : NaN;
  const draftRadius = draft ? Number(draft.radius) : NaN;

  const draftPosition =
    Number.isFinite(draftLatitude) && Number.isFinite(draftLongitude)
      ? { latitude: draftLatitude, longitude: draftLongitude }
      : null;

  const isDirty =
    selectedLab && draft
      ? Math.abs(draftLatitude - selectedLab.latitude) > 1e-6 ||
        Math.abs(draftLongitude - selectedLab.longitude) > 1e-6 ||
        draftRadius !== selectedLab.radius
      : false;

  function handleMapClick(coords: { latitude: number; longitude: number }) {
    if (!selectedLab) return;

    setEdits((current) => ({
      ...current,
      latitude: coords.latitude.toFixed(6),
      longitude: coords.longitude.toFixed(6),
    }));
    setError(null);
  }

  async function handleSave() {
    if (!selectedLab || !draft) return;

    if (!Number.isFinite(draftLatitude) || Math.abs(draftLatitude) > 90) {
      setError('Latitude harus berupa angka antara -90 dan 90.');
      return;
    }

    if (!Number.isFinite(draftLongitude) || Math.abs(draftLongitude) > 180) {
      setError('Longitude harus berupa angka antara -180 dan 180.');
      return;
    }

    if (
      !Number.isFinite(draftRadius) ||
      draftRadius < MIN_LAB_RADIUS_METERS ||
      draftRadius > MAX_LAB_RADIUS_METERS
    ) {
      setError(
        `Radius presensi harus antara ${MIN_LAB_RADIUS_METERS} dan ${MAX_LAB_RADIUS_METERS} meter.`,
      );
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await saveLaboratory(
        {
          name: selectedLab.name,
          latitude: draftLatitude,
          longitude: draftLongitude,
          radius: draftRadius,
          description: selectedLab.description ?? '',
        },
        selectedLab.id,
      );
      showToast(`Titik & radius ${selectedLab.name} tersimpan.`);
      setEdits({});
    } catch (saveError) {
      setError(
        saveError instanceof Error ? saveError.message : 'Gagal menyimpan titik.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <View style={styles.screen}>
      <View style={styles.mapContainer}>
        <LaboratoryMapView
          laboratories={laboratories}
          userLocation={userLocation}
          selectedLabId={selectedLabId}
          onSelectLab={selectLab}
          onMapClick={handleMapClick}
          editLocation={draftPosition}
          editRadius={Number.isFinite(draftRadius) ? draftRadius : undefined}
          isAssistantMode
        />

        {/* Floating top controls bergaya layar Track Order pada referensi */}
        <View
          pointerEvents="box-none"
          style={[styles.floatingTopBar, { top: Math.max(insets.top, 12) + 8 }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Kembali"
            onPress={() =>
              router.canGoBack() ? router.back() : router.replace('/aslab/laboratorium')
            }
            style={({ pressed }) => [
              styles.floatingCircleBtn,
              pressed && styles.pressed,
            ]}>
            <Ionicons name="chevron-back" size={20} color={AslabTokens.ink} />
          </Pressable>

          <View style={styles.floatingTitlePill}>
            <Ionicons name="map" size={14} color={AslabTokens.primary} />
            <ThemedText style={styles.floatingTitleText}>
              Peta Lab · {laboratories.length} ruang
            </ThemedText>
          </View>
        </View>

        {toastMessage ? (
          <View
            style={[
              styles.floatingToast,
              { top: Math.max(insets.top, 12) + 60 },
            ]}>
            <Ionicons name="checkmark-circle" size={16} color="#FFFFFF" />
            <ThemedText style={styles.toastText}>{toastMessage}</ThemedText>
          </View>
        ) : null}
      </View>

      {/* Bottom Sheet Kontrol */}
      <View style={[styles.drawer, { paddingBottom: Math.max(insets.bottom, 16) + 74 }]}>
        <View style={styles.handle} />

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipScroll}>
          {laboratories.map((lab) => {
            const active = lab.id === selectedLabId;
            return (
              <Pressable
                key={lab.id}
                accessibilityRole="button"
                onPress={() => selectLab(lab.id)}
                style={[
                  styles.chip,
                  active && styles.chipActive,
                ]}>
                <ThemedText
                  style={[
                    styles.chipText,
                    active && styles.chipTextActive,
                  ]}>
                  {lab.name}
                </ThemedText>
              </Pressable>
            );
          })}
        </ScrollView>

        {!selectedLab || !draft ? (
          <ThemedText style={styles.emptyNote}>
            {laboratories.length === 0
              ? 'Belum ada ruang laboratorium. Tambahkan lewat menu Laboratorium.'
              : 'Pilih ruang laboratorium untuk mengatur titiknya.'}
          </ThemedText>
        ) : (
          <ScrollView
            style={styles.panelScroll}
            contentContainerStyle={styles.panel}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator>
            {/* Banner info ruang terpilih */}
            <View style={styles.summaryStrip}>
              <View style={styles.summaryIconWrap}>
                <Ionicons name="location" size={18} color="#FFFFFF" />
              </View>
              <View style={styles.flex}>
                <ThemedText style={styles.summaryTitle} numberOfLines={1}>
                  {selectedLab.name}
                </ThemedText>
                <ThemedText style={styles.summarySub} numberOfLines={1}>
                  {selectedLab.description || 'Ketuk peta untuk geser titik'}
                </ThemedText>
              </View>
              {isDirty ? (
                <View style={styles.dirtyBadge}>
                  <ThemedText style={styles.dirtyBadgeText}>
                    Diubah
                  </ThemedText>
                </View>
              ) : (
                <View style={styles.radiusBadge}>
                  <ThemedText style={styles.radiusBadgeText}>
                    {draft.radius || selectedLab.radius} m
                  </ThemedText>
                </View>
              )}
            </View>

            <View style={styles.coordinateRow}>
              <View style={styles.flex}>
                <ThemedText style={styles.fieldHint}>Latitude</ThemedText>
                <TextInput
                  value={draft.latitude}
                  onChangeText={(value) =>
                    setEdits((current) => ({ ...current, latitude: value }))
                  }
                  keyboardType="numeric"
                  placeholderTextColor={AslabTokens.inkMuted}
                  style={styles.input}
                />
              </View>
              <View style={styles.flex}>
                <ThemedText style={styles.fieldHint}>Longitude</ThemedText>
                <TextInput
                  value={draft.longitude}
                  onChangeText={(value) =>
                    setEdits((current) => ({ ...current, longitude: value }))
                  }
                  keyboardType="numeric"
                  placeholderTextColor={AslabTokens.inkMuted}
                  style={styles.input}
                />
              </View>
            </View>

            <View style={styles.radiusSection}>
              <View style={styles.radiusHeader}>
                <ThemedText style={styles.fieldLabel}>
                  Radius Presensi (Meter)
                </ThemedText>
                <TextInput
                  value={draft.radius}
                  onChangeText={(value) =>
                    setEdits((current) => ({ ...current, radius: value }))
                  }
                  keyboardType="numeric"
                  placeholderTextColor={AslabTokens.inkMuted}
                  style={styles.radiusInputCompact}
                />
              </View>
              <View style={styles.presetRow}>
                {RADIUS_PRESETS.map((preset) => {
                  const active = draft.radius === preset;
                  return (
                    <Pressable
                      key={preset}
                      accessibilityRole="button"
                      onPress={() =>
                        setEdits((current) => ({ ...current, radius: preset }))
                      }
                      style={[
                        styles.presetChip,
                        active && styles.presetChipActive,
                      ]}>
                      <ThemedText
                        style={[
                          styles.presetText,
                          active && styles.presetTextActive,
                        ]}>
                        {preset} m
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {error ? (
              <View
                style={[
                  styles.errorBox,
                  { backgroundColor: theme.dangerSoft, borderColor: theme.danger },
                ]}>
                <ThemedText type="small" style={{ color: theme.danger }}>
                  {error}
                </ThemedText>
              </View>
            ) : null}

            <View style={styles.actionRow}>
              {isDirty ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={saving}
                  onPress={() => setEdits({})}
                  style={({ pressed }) => [
                    styles.resetBtn,
                    pressed && styles.pressed,
                  ]}>
                  <ThemedText style={styles.resetBtnText}>Batal</ThemedText>
                </Pressable>
              ) : null}

              <Pressable
                accessibilityRole="button"
                disabled={!isDirty || saving}
                onPress={handleSave}
                style={({ pressed }) => [
                  styles.saveBtn,
                  !isDirty && styles.saveBtnDisabled,
                  (pressed || saving) && styles.pressed,
                ]}>
                <ThemedText
                  style={[
                    styles.saveBtnText,
                    !isDirty && styles.saveBtnTextDisabled,
                  ]}>
                  {saving ? 'Menyimpan...' : 'Simpan Titik'}
                </ThemedText>
              </Pressable>
            </View>
          </ScrollView>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: AslabTokens.canvas,
  },
  mapContainer: {
    flex: 1,
    position: 'relative',
  },
  floatingTopBar: {
    position: 'absolute',
    left: Spacing.three,
    right: Spacing.three,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    zIndex: 20,
  },
  floatingCircleBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: AslabTokens.surface,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#1F2617',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 10,
    elevation: 5,
  },
  floatingTitlePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    shadowColor: '#1F2617',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 5,
  },
  floatingTitleText: {
    fontFamily: Fonts.bold,
    fontSize: 12,
    color: AslabTokens.ink,
  },
  floatingToast: {
    position: 'absolute',
    left: Spacing.three,
    right: Spacing.three,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    backgroundColor: AslabTokens.primary,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 14,
    zIndex: 25,
    shadowColor: '#1F2617',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 10,
    elevation: 6,
  },
  toastText: {
    fontFamily: Fonts.semiBold,
    fontSize: 12,
    color: '#FFFFFF',
    flex: 1,
  },
  drawer: {
    backgroundColor: AslabTokens.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 10,
    paddingHorizontal: Spacing.three,
    gap: Spacing.two + 2,
    marginTop: -18,
    shadowColor: '#1F2617',
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.1,
    shadowRadius: 16,
    elevation: 10,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: AslabTokens.borderSubtle,
    alignSelf: 'center',
  },
  chipScroll: {
    gap: Spacing.two,
    paddingBottom: 2,
  },
  chip: {
    backgroundColor: AslabTokens.canvas,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
  },
  chipActive: {
    backgroundColor: AslabTokens.primary,
  },
  chipText: {
    fontFamily: Fonts.semiBold,
    fontSize: 12,
    color: AslabTokens.inkMuted,
  },
  chipTextActive: {
    color: '#FFFFFF',
  },
  emptyNote: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    color: AslabTokens.inkMuted,
    paddingBottom: Spacing.two,
  },
  panelScroll: {
    maxHeight: 255,
  },
  panel: {
    gap: Spacing.two + 2,
    paddingBottom: Spacing.two,
  },
  summaryStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 2,
    backgroundColor: AslabTokens.surfaceSoft,
    padding: Spacing.two + 4,
    borderRadius: 18,
  },
  summaryIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: AslabTokens.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryTitle: {
    fontFamily: Fonts.bold,
    fontSize: 14,
    color: AslabTokens.ink,
  },
  summarySub: {
    fontFamily: Fonts.regular,
    fontSize: 11,
    color: AslabTokens.inkMuted,
  },
  dirtyBadge: {
    backgroundColor: '#F4E4C8',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  dirtyBadgeText: {
    fontFamily: Fonts.bold,
    fontSize: 10,
    color: '#7A4F0B',
  },
  radiusBadge: {
    backgroundColor: AslabTokens.surface,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  radiusBadgeText: {
    fontFamily: Fonts.bold,
    fontSize: 11,
    color: AslabTokens.primary,
  },
  coordinateRow: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  fieldHint: {
    fontFamily: Fonts.medium,
    fontSize: 11,
    color: AslabTokens.inkMuted,
    marginBottom: 4,
  },
  fieldLabel: {
    fontFamily: Fonts.bold,
    fontSize: 12,
    color: AslabTokens.ink,
  },
  input: {
    backgroundColor: AslabTokens.canvas,
    borderRadius: 14,
    paddingHorizontal: Spacing.three,
    paddingVertical: Platform.OS === 'ios' ? 10 : 8,
    fontSize: 13,
    fontFamily: Fonts.medium,
    color: AslabTokens.ink,
  },
  radiusSection: {
    gap: 8,
  },
  radiusHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  radiusInputCompact: {
    width: 82,
    textAlign: 'center',
    backgroundColor: AslabTokens.canvas,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 13,
    fontFamily: Fonts.bold,
    color: AslabTokens.ink,
  },
  presetRow: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  presetChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: AslabTokens.canvas,
  },
  presetChipActive: {
    backgroundColor: AslabTokens.primary,
  },
  presetText: {
    fontFamily: Fonts.semiBold,
    fontSize: 11,
    color: AslabTokens.inkMuted,
  },
  presetTextActive: {
    color: '#FFFFFF',
  },
  errorBox: {
    padding: Spacing.three,
    borderRadius: 14,
    borderWidth: 1,
  },
  actionRow: {
    flexDirection: 'row',
    gap: Spacing.two,
    paddingTop: 2,
  },
  resetBtn: {
    paddingHorizontal: Spacing.three + 4,
    paddingVertical: 12,
    borderRadius: 999,
    backgroundColor: AslabTokens.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resetBtnText: {
    fontFamily: Fonts.bold,
    fontSize: 13,
    color: AslabTokens.ink,
  },
  saveBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 999,
    backgroundColor: AslabTokens.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnDisabled: {
    backgroundColor: AslabTokens.surfaceMuted,
  },
  saveBtnText: {
    fontFamily: Fonts.bold,
    fontSize: 13,
    color: '#FFFFFF',
  },
  saveBtnTextDisabled: {
    color: AslabTokens.inkMuted,
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  pressed: {
    opacity: 0.78,
  },
});
