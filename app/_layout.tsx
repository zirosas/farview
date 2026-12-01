import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AuthLinkHandler, AuthProvider, useAuth } from '../src/auth/AuthProvider';
import { SettingsProvider, useSettings } from '../src/settings';
import { DevicesProvider } from '../src/state/devices';
import { ViewerProvider } from '../src/state/viewer';
import { ThemeProvider, useTheme } from '../src/theme';

function RootNavigator() {
  const { ready, settings } = useSettings();
  const { ready: authReady, getAccessToken } = useAuth();
  const { dark, colors } = useTheme();

  if (!ready || !authReady) {
    return (
      <View style={[styles.loading, { backgroundColor: colors.bg }]}>
        <ActivityIndicator color={colors.primary} size="large" />
      </View>
    );
  }

  return (
    <DevicesProvider>
      <ViewerProvider settings={settings} getAccessToken={getAccessToken}>
        <AuthLinkHandler />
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
          <AuthProvider>
            <RootNavigator />
          </AuthProvider>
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
