import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { SettingsProvider, useSettings } from '../src/settings';
import { DevicesProvider } from '../src/state/devices';
import { ViewerProvider } from '../src/state/viewer';
import { ThemeProvider, useTheme } from '../src/theme';
import * as Linking from 'expo-linking';

function RootNavigator() {
  const { ready, settings } = useSettings();
  const { dark, colors } = useTheme();

  // Temporary deep-link diagnostics (removed after pairing verification).
  useEffect(() => {
    Linking.getInitialURL()
      .then((url) => console.log('FARVIEW initialURL:', url))
      .catch(() => {});
  }, []);

  if (!ready) {
    return (
      <View style={[styles.loading, { backgroundColor: colors.bg }]}>
        <ActivityIndicator color={colors.primary} size="large" />
      </View>
    );
  }

  return (
    <DevicesProvider>
      <ViewerProvider settings={settings}>
        <StatusBar style={dark ? 'light' : 'dark'} />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.bg },
            animation: 'fade',
          }}
        />
      </ViewerProvider>
    </DevicesProvider>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <SettingsProvider>
        <ThemeProvider>
          <RootNavigator />
        </ThemeProvider>
      </SettingsProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
