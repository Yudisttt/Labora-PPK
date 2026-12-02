import { Redirect, Stack } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { AslabNavBar, AslabTokens } from '@/components/aslab-ui';
import { useAuth } from '@/state/auth-context';

export default function AslabLayout() {
  const { currentUser, loading } = useAuth();

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={AslabTokens.primary} />
      </View>
    );
  }

  if (!currentUser || currentUser.role !== 'aslab') {
    return <Redirect href="/" />;
  }

  return (
    <View style={styles.container}>
      <Stack screenOptions={{ headerShown: false }} />
      <AslabNavBar />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: AslabTokens.canvas,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AslabTokens.canvas,
  },
});
