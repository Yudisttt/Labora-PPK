import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState, type ComponentProps } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { Fonts, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/state/auth-context';

const LABORA_LOGO = require('@/assets/images/labora-logo.png');
const LANDING_WAVE_RADII = Array.from(
  { length: 62 },
  (_, index) => 18 + index * 6.1,
);
const SHEET_WAVE_RADII = Array.from(
  { length: 98 },
  (_, index) => 18 + index * 6.1,
);

export default function AuthScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { currentUser, loading, error, signIn, register } = useAuth();
  const [isRegistering, setIsRegistering] = useState(false);
  const [showAuthForm, setShowAuthForm] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [identityNumber, setIdentityNumber] = useState('');
  const [program, setProgram] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!loading && currentUser) {
      router.replace(
        currentUser.role === 'aslab'
          ? '/aslab/dashboard'
          : currentUser.role === 'asisten'
            ? '/asisten/jadwal'
            : '/praktikan/jadwal',
      );
    }
  }, [currentUser, loading]);

  useEffect(() => {
    if (!showAuthForm) {
      return;
    }

    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setShowAuthForm(false);
      setFormError(null);
      return true;
    });

    return () => subscription.remove();
  }, [showAuthForm]);

  async function handleSubmit() {
    setFormError(null);
    const normalizedEmail = email.trim();

    if (!normalizedEmail || !password) {
      setFormError('Email dan kata sandi wajib diisi.');
      return;
    }

    if (isRegistering) {
      if (!name.trim() || !identityNumber.trim() || !program.trim()) {
        setFormError('Lengkapi nama, nomor identitas, dan program studi.');
        return;
      }

      if (password.length < 6) {
        setFormError('Kata sandi harus terdiri dari minimal 6 karakter.');
        return;
      }
    }

    setSubmitting(true);

    try {
      if (isRegistering) {
        await register({
          name,
          email: normalizedEmail,
          password,
          identityNumber,
          program,
        });
      } else {
        await signIn(normalizedEmail, password);
      }
    } catch (submitError) {
      setFormError(
        submitError instanceof Error
          ? submitError.message
          : 'Tidak dapat menyelesaikan autentikasi. Coba lagi.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <View style={styles.screen}>
      <StatusBar style="dark" />
      <WaveBackdrop isSheet={showAuthForm} />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {!showAuthForm ? (
          <ScrollView
            contentContainerStyle={[
              styles.landingScrollContent,
              {
                paddingTop: Math.max(insets.top + 36, 56),
                paddingBottom: Math.max(insets.bottom + 32, 44),
              },
            ]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            <View style={styles.landingPage}>
              <ThemedText
                style={styles.landingGreeting}
                accessibilityRole="header">
                Selamat Datang!
              </ThemedText>

              <View style={styles.landingLogoWrap}>
                <Image
                  source={LABORA_LOGO}
                  contentFit="contain"
                  transition={150}
                  accessibilityLabel="Logo Labora"
                  style={styles.landingLogo}
                />
              </View>

              <View style={styles.landingCopy}>
                <ThemedText style={styles.landingCopyLead}>
                  Selamat Datang di Labora!
                </ThemedText>
                <ThemedText style={styles.landingCopyBody}>
                  Kelola jadwal dan presensi praktikum mu disini!
                </ThemedText>
                <ThemedText style={styles.landingCopySub}>
                  The choice is yours: Log in or create an account.
                </ThemedText>
              </View>

              {error ? (
                <View
                  accessibilityRole="alert"
                  style={[
                    styles.errorBox,
                    {
                      backgroundColor: theme.dangerSoft,
                      borderColor: theme.danger,
                    },
                  ]}>
                  <ThemedText type="small" style={{ color: theme.danger }}>
                    {error}
                  </ThemedText>
                </View>
              ) : null}

              <View style={styles.landingActions}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setIsRegistering(true);
                    setFormError(null);
                    setShowAuthForm(true);
                  }}
                  style={({ pressed }) => [
                    styles.landingCreateButton,
                    pressed && styles.dimmed,
                  ]}>
                  <ThemedText style={styles.landingCreateButtonText}>
                    Create Account
                  </ThemedText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setIsRegistering(false);
                    setFormError(null);
                    setShowAuthForm(true);
                  }}
                  style={({ pressed }) => [
                    styles.landingLoginButton,
                    pressed && styles.dimmed,
                  ]}>
                  <ThemedText style={styles.landingLoginButtonText}>
                    Log In
                  </ThemedText>
                </Pressable>
              </View>
            </View>
          </ScrollView>
        ) : (
          <View style={styles.sheetScreenContainer}>
            {/* Area gelombang atas dengan tinggi proporsional agar sheet konsisten seperti swipe-up */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Kembali ke halaman awal"
              onPress={() => {
                setShowAuthForm(false);
                setFormError(null);
              }}
              style={[
                styles.sheetTopSpacer,
                {
                  minHeight: Math.max(insets.top + 108, 148),
                },
              ]}
            />

            {/* Panel Bottom Sheet berukuran seragam untuk Login & Sign Up */}
            <View style={styles.bottomSheet}>
              <LinearGradient
                colors={[
                  'rgba(232, 232, 223, 0.92)',
                  'rgba(225, 226, 214, 0.95)',
                  'rgba(234, 233, 224, 0.98)',
                ]}
                locations={[0, 0.5, 1]}
                style={StyleSheet.absoluteFill}
              />

              {/* Watermark logo samar tepat di tengah belakang form */}
              <View pointerEvents="none" style={styles.sheetWatermarkWrap}>
                <Image
                  source={LABORA_LOGO}
                  contentFit="contain"
                  blurRadius={2}
                  style={styles.sheetWatermarkImage}
                />
              </View>

              {/* Garis handle atas */}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Tutup formulir dan kembali"
                hitSlop={14}
                onPress={() => {
                  setShowAuthForm(false);
                  setFormError(null);
                }}
                style={styles.handleButton}>
                <View style={styles.handleBar} />
              </Pressable>

              <ScrollView
                bounces={false}
                style={styles.sheetScrollView}
                contentContainerStyle={[
                  styles.sheetScrollContent,
                  {
                    paddingTop: isRegistering ? 12 : 24,
                    paddingBottom: Math.max(insets.bottom + 28, 36),
                  },
                ]}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}>
                <View
                  style={[
                    styles.formInner,
                    !isRegistering && styles.formInnerLogin,
                  ]}>
                  <View style={styles.heading}>
                    <ThemedText
                      accessibilityRole="header"
                      style={styles.headingTitle}>
                      {isRegistering ? 'Create Your Account' : 'Welcome Back'}
                    </ThemedText>
                    <ThemedText style={styles.headingSubtitle}>
                      {isRegistering
                        ? 'Buat akun mu dan kelola jadwal dan presensi praktikum mu!'
                        : 'Siap untuk melanjutkan praktikum?'}
                    </ThemedText>
                  </View>

                  {error || formError ? (
                    <View
                      accessibilityRole="alert"
                      style={[
                        styles.errorBox,
                        {
                          backgroundColor: theme.dangerSoft,
                          borderColor: theme.danger,
                        },
                      ]}>
                      <ThemedText
                        type="small"
                        style={{ color: theme.danger, fontWeight: '600' }}>
                        {formError ?? error}
                      </ThemedText>
                    </View>
                  ) : null}

                  <View
                    style={[
                      styles.inputsStack,
                      !isRegistering && styles.inputsStackLogin,
                    ]}>
                    {isRegistering ? (
                      <>
                        <AuthInput
                          value={name}
                          onChangeText={setName}
                          placeholder="Enter full name"
                          autoCapitalize="words"
                        />
                        <AuthInput
                          value={identityNumber}
                          onChangeText={setIdentityNumber}
                          placeholder="Nomor identitas (NIM)"
                          autoCapitalize="characters"
                        />
                        <AuthInput
                          value={program}
                          onChangeText={setProgram}
                          placeholder="Program studi (cth: Informatika)"
                          autoCapitalize="words"
                        />
                      </>
                    ) : null}

                    <AuthInput
                      value={email}
                      onChangeText={setEmail}
                      placeholder="Enter email"
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoComplete="email"
                    />
                    <AuthInput
                      value={password}
                      onChangeText={setPassword}
                      placeholder={
                        isRegistering
                          ? 'Enter password (min. 6 karakter)'
                          : 'Password'
                      }
                      secureTextEntry={!showPassword}
                      autoCapitalize="none"
                      autoComplete={isRegistering ? 'new-password' : 'password'}
                      rightAccessory={
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={
                            showPassword
                              ? 'Sembunyikan kata sandi'
                              : 'Tampilkan kata sandi'
                          }
                          hitSlop={10}
                          onPress={() => setShowPassword((prev) => !prev)}
                          style={styles.eyeButton}>
                          <Ionicons
                            name={
                              showPassword ? 'eye-off-outline' : 'eye-outline'
                            }
                            size={20}
                            color="#9AA093"
                          />
                        </Pressable>
                      }
                    />
                  </View>

                  <Pressable
                    accessibilityRole="button"
                    disabled={submitting || loading}
                    onPress={handleSubmit}
                    style={({ pressed }) => [
                      styles.submitShadowWrap,
                      (pressed || submitting || loading) && styles.dimmed,
                    ]}>
                    <LinearGradient
                      colors={['#DFCEBB', '#B0AC95', '#6E7559']}
                      locations={[0, 0.48, 1]}
                      start={{ x: 0, y: 0.5 }}
                      end={{ x: 1, y: 0.5 }}
                      style={styles.submitGradient}>
                      {submitting || loading ? (
                        <ActivityIndicator color="#1F2418" />
                      ) : (
                        <ThemedText style={styles.submitText}>
                          {isRegistering ? 'Get Started' : 'Log In'}
                        </ThemedText>
                      )}
                    </LinearGradient>
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    disabled={submitting}
                    onPress={() => {
                      setIsRegistering((previous) => !previous);
                      setFormError(null);
                    }}
                    style={styles.modeToggle}>
                    <ThemedText style={styles.modeToggleLabel}>
                      {isRegistering
                        ? 'Already have an account? '
                        : "Don't have an account? "}
                    </ThemedText>
                    <ThemedText style={styles.modeToggleAction}>
                      {isRegistering ? 'Log In' : 'Sign Up'}
                    </ThemedText>
                  </Pressable>

                  {isRegistering ? (
                    <ThemedText style={styles.assistantNote}>
                      Akun asisten disiapkan oleh pengelola agar peran tidak
                      dapat diklaim sendiri.
                    </ThemedText>
                  ) : null}
                </View>
              </ScrollView>
            </View>
          </View>
        )}
      </KeyboardAvoidingView>
    </View>
  );
}

function WaveBackdrop({ isSheet }: { isSheet: boolean }) {
  const radii = isSheet ? SHEET_WAVE_RADII : LANDING_WAVE_RADII;

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <LinearGradient
        colors={
          isSheet
            ? ['#9EA681', '#838C63', '#7B845B', '#C9CDB8']
            : ['#D6DAC7', '#C6CCB2', '#DAD8C8', '#ECE8DF']
        }
        locations={isSheet ? [0, 0.34, 0.64, 1] : [0, 0.44, 0.76, 1]}
        start={{ x: 0.15, y: 0 }}
        end={{ x: 0.85, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      <LinearGradient
        colors={
          isSheet
            ? [
                'rgba(66, 74, 40, 0.22)',
                'rgba(235, 232, 222, 0.06)',
                'rgba(245, 241, 232, 0.30)',
              ]
            : [
                'rgba(255, 255, 255, 0.28)',
                'rgba(148, 157, 116, 0.20)',
                'rgba(255, 252, 246, 0.48)',
              ]
        }
        locations={[0, 0.58, 1]}
        start={{ x: 0, y: 0.15 }}
        end={{ x: 1, y: 0.95 }}
        style={StyleSheet.absoluteFill}
      />

      <View
        style={[
          styles.waveSvgWrap,
          isSheet && styles.waveSvgWrapSheet,
        ]}>
        <Svg
          width="100%"
          height="100%"
          viewBox={isSheet ? '0 0 390 620' : '0 0 390 420'}
          preserveAspectRatio="xMidYMin slice">
          {radii.map((radius) => (
            <Circle
              key={radius}
              cx={218}
              cy={-26}
              r={radius}
              fill="none"
              stroke={
                isSheet
                  ? 'rgba(62, 70, 37, 0.52)'
                  : 'rgba(98, 107, 68, 0.56)'
              }
              strokeWidth={1.55}
            />
          ))}
        </Svg>
      </View>
    </View>
  );
}

function AuthInput({
  rightAccessory,
  ...props
}: {
  rightAccessory?: React.ReactNode;
} & ComponentProps<typeof TextInput>) {
  return (
    <View style={styles.inputContainer}>
      <TextInput
        {...props}
        placeholderTextColor="#A0A498"
        style={styles.input}
      />
      {rightAccessory}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#D6DAC7',
  },
  flex: {
    flex: 1,
  },
  waveSvgWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '48%',
    minHeight: 330,
    maxHeight: 440,
  },
  waveSvgWrapSheet: {
    height: '72%',
    minHeight: 540,
    maxHeight: 720,
  },
  landingScrollContent: {
    flexGrow: 1,
    paddingHorizontal: Spacing.four,
    justifyContent: 'center',
  },
  landingPage: {
    width: '100%',
    maxWidth: 380,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.four,
  },
  landingGreeting: {
    fontFamily: Fonts.bold,
    fontSize: 28,
    lineHeight: 36,
    color: '#4B3B1B',
    textAlign: 'center',
    marginTop: Spacing.two,
    marginBottom: Spacing.three,
  },
  landingLogoWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: Spacing.two,
  },
  landingLogo: {
    width: 172,
    height: 212,
  },
  landingCopy: {
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: Spacing.two,
    marginTop: Spacing.two,
  },
  landingCopyLead: {
    fontFamily: Fonts.semiBold,
    fontSize: 12.5,
    lineHeight: 18,
    color: '#25291C',
    textAlign: 'center',
  },
  landingCopyBody: {
    fontFamily: Fonts.medium,
    fontSize: 12,
    lineHeight: 18,
    color: '#2B3020',
    textAlign: 'center',
  },
  landingCopySub: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 18,
    color: '#343A28',
    textAlign: 'center',
  },
  landingActions: {
    width: '100%',
    maxWidth: 320,
    alignSelf: 'center',
    gap: 14,
    marginTop: Spacing.two,
  },
  landingCreateButton: {
    minHeight: 50,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#354024',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.14,
    shadowRadius: 10,
    elevation: 3,
  },
  landingCreateButtonText: {
    fontFamily: Fonts.semiBold,
    fontSize: 14,
    lineHeight: 20,
    color: '#22261A',
  },
  landingLoginButton: {
    minHeight: 50,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderWidth: 1.2,
    borderColor: 'rgba(255, 255, 255, 0.78)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  landingLoginButtonText: {
    fontFamily: Fonts.medium,
    fontSize: 14,
    lineHeight: 20,
    color: '#272C1E',
  },
  sheetScreenContainer: {
    flex: 1,
    width: '100%',
    maxWidth: 500,
    alignSelf: 'center',
  },
  sheetTopSpacer: {
    height: '24%',
    width: '100%',
  },
  bottomSheet: {
    flex: 1,
    width: '100%',
    borderTopLeftRadius: 34,
    borderTopRightRadius: 34,
    borderTopWidth: 1.5,
    borderLeftWidth: 0.5,
    borderRightWidth: 0.5,
    borderColor: 'rgba(255, 255, 255, 0.65)',
    overflow: 'hidden',
    backgroundColor: '#E5E6DC',
    shadowColor: '#252B1B',
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.14,
    shadowRadius: 16,
    elevation: 8,
  },
  sheetWatermarkWrap: {
    position: 'absolute',
    top: 64,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  sheetWatermarkImage: {
    width: 172,
    height: 212,
    opacity: 0.14,
  },
  handleButton: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 14,
    paddingBottom: 8,
  },
  handleBar: {
    width: 96,
    height: 3.5,
    borderRadius: 999,
    backgroundColor: '#2B3022',
  },
  sheetScrollView: {
    flex: 1,
  },
  sheetScrollContent: {
    flexGrow: 1,
    paddingHorizontal: 26,
  },
  formInner: {
    width: '100%',
    maxWidth: 400,
    alignSelf: 'center',
    gap: 16,
  },
  formInnerLogin: {
    gap: 22,
  },
  heading: {
    alignItems: 'center',
    gap: 4,
    marginBottom: 2,
  },
  headingTitle: {
    fontFamily: Fonts.semiBold,
    fontSize: 22,
    lineHeight: 29,
    color: '#1E2218',
    textAlign: 'center',
  },
  headingSubtitle: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 18,
    color: '#464C3B',
    textAlign: 'center',
    maxWidth: 280,
  },
  errorBox: {
    width: '100%',
    padding: Spacing.three,
    borderRadius: 12,
    borderWidth: 1,
  },
  inputsStack: {
    gap: 12,
  },
  inputsStackLogin: {
    marginTop: 45,
    gap: 16,
  },
  inputContainer: {
    minHeight: 48,
    borderRadius: 13,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
    shadowColor: '#354024',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 1,
  },
  input: {
    flex: 1,
    fontFamily: Fonts.regular,
    fontSize: 13.5,
    color: '#23281C',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: 'transparent',
    ...(Platform.OS === 'web'
      ? ({ outlineStyle: 'none' } as unknown as object)
      : {}),
  },
  eyeButton: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  submitShadowWrap: {
    marginTop: 4,
    borderRadius: 999,
    shadowColor: '#354024',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 10,
    elevation: 4,
  },
  submitGradient: {
    minHeight: 48,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
  },
  submitText: {
    fontFamily: Fonts.semiBold,
    fontSize: 14,
    lineHeight: 20,
    color: '#1E2218',
  },
  modeToggle: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 36,
    marginTop: 2,
  },
  modeToggleLabel: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 18,
    color: '#3D4233',
  },
  modeToggleAction: {
    fontFamily: Fonts.semiBold,
    fontSize: 12,
    lineHeight: 18,
    color: '#1E2218',
  },
  assistantNote: {
    fontFamily: Fonts.regular,
    textAlign: 'center',
    fontSize: 11.5,
    lineHeight: 17,
    color: '#555B49',
  },
  dimmed: {
    opacity: 0.68,
  },
});
