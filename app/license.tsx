import { useRouter } from 'expo-router';
import React from 'react';
import { Alert, Linking, ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import license from '../assets/legal/farview-license.json';
import { TextButton } from '../src/components/Field';
import { SOURCE_CODE_URL } from '../src/config';
import { spacing, useTheme } from '../src/theme';

export default function LicenseScreen() {
  const router = useRouter();
  const { colors } = useTheme();

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <TextButton title="Back" onPress={() => router.back()} />
        <Text style={[styles.title, { color: colors.text }]}>License & source code</Text>
        <TextButton
          title="FarView source code on GitHub"
          onPress={() => {
            void Linking.openURL(SOURCE_CODE_URL).catch(() => {
              Alert.alert('Could not open link', SOURCE_CODE_URL);
            });
          }}
        />
        <Text selectable style={[styles.text, { color: colors.textMuted }]}>
          {license.text}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.md },
  title: { fontSize: 22, fontWeight: '700' },
  text: { fontSize: 13, lineHeight: 20 },
});
