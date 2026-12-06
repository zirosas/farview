import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import {
  Alert,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '../../src/auth/AuthProvider';
import { Button } from '../../src/components/Button';
import { Icon } from '../../src/components/Icon';
import { Card, ListRow, SectionHeader } from '../../src/components/ui';
import {
  ACCOUNT_DELETION_URL,
  PRIVACY_POLICY_URL,
  SUPPORT_EMAIL,
} from '../../src/config';
import { useSettings } from '../../src/settings';
import { useTheme, radius, spacing } from '../../src/theme';

/** Account settings: identity, password, sign out and account deletion. */
export default function AccountScreen() {
  const router = useRouter();
  const { user, signOut, deleteAccount } = useAuth();
  const { update } = useSettings();
  const { colors } = useTheme();
  const [busy, setBusy] = useState(false);

  const signOutNow = () => {
    Alert.alert('Sign out?', 'Your cameras stay paired to your account.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: () => {
          void signOut().then(() => router.replace('/'));
        },
      },
    ]);
  };

  const confirmDelete = () => {
    Alert.alert(
      'Delete your account?',
      'This permanently deletes your account, homes, device registrations and pairings. Cameras cannot reconnect with their old credentials. Live video is not recorded, so there is no cloud video to delete.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete account',
          style: 'destructive',
          onPress: () => {
            setBusy(true);
            void deleteAccount()
              .then(() => {
                update({ mode: '', cameraId: '', cameraDeviceId: '' });
                router.replace('/');
              })
              .catch((caught) => {
                Alert.alert(
                  'Could not delete account',
                  caught instanceof Error ? caught.message : 'Try again.',
                );
              })
              .finally(() => setBusy(false));
          },
        },
      ],
    );
  };

  const createdAt = user?.created_at
    ? new Date(user.created_at).toLocaleDateString()
    : null;

  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: colors.bg }]} edges={['top']}>
      <View style={[styles.header, { paddingHorizontal: spacing.lg }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={() => router.back()}
          style={({ pressed }) => [
            styles.back,
            { backgroundColor: colors.panel, borderColor: colors.border },
            pressed && { opacity: 0.6 },
          ]}
        >
          <Text style={[styles.backGlyph, { color: colors.text }]}>‹</Text>
        </Pressable>
        <View style={styles.headerText}>
          <Text style={[styles.eyebrow, { color: colors.primary }]}>
            FarView
          </Text>
          <Text style={[styles.title, { color: colors.text }]}>Account</Text>
        </View>
      </View>

      <ScrollView
        style={styles.flex}
        contentContainerStyle={[styles.content, { paddingHorizontal: spacing.lg }]}
        showsVerticalScrollIndicator={false}
      >
        <Card style={styles.profileCard}>
          <View style={[styles.avatar, { backgroundColor: colors.primarySoft }]}>
            <Icon name="shield" size={24} color={colors.primary} />
          </View>
          <View style={styles.profileText}>
            <Text style={[styles.email, { color: colors.text }]} numberOfLines={1}>
              {user?.email ?? 'Signed in'}
            </Text>
            <Text style={[styles.meta, { color: colors.textFaint }]}>
              {createdAt ? `Member since ${createdAt}` : 'FarView account'}
            </Text>
          </View>
        </Card>

        <SectionHeader title="Security" />
        <Card style={styles.sectionCard}>
          <ListRow
            icon="shield"
            title="Change password"
            subtitle="Choose a new password for this account"
            onPress={() => router.push('/auth/update-password' as never)}
          />
          <ListRow
            icon="power"
            title="Sign out"
            subtitle="Cameras stay paired to your account"
            onPress={signOutNow}
          />
        </Card>

        <SectionHeader title="Data" />
        <Card style={styles.sectionCard}>
          <Text style={[styles.body, { color: colors.textMuted }]}>
            FarView stores account, home, device, pairing and connection state
            in the cloud. Live video is streamed to your viewer and is not
            recorded or uploaded to cloud storage. Diagnostics stay on this
            phone unless you share them.
          </Text>
          <ListRow
            icon="shield"
            title="Privacy policy"
            subtitle="What is collected, why and for how long"
            onPress={() => {
              void Linking.openURL(PRIVACY_POLICY_URL).catch(() => {
                Alert.alert('Could not open the privacy policy', PRIVACY_POLICY_URL);
              });
            }}
          />
          <ListRow
            icon="info"
            title="Contact support"
            subtitle={SUPPORT_EMAIL}
            onPress={() => {
              void Linking.openURL(`mailto:${SUPPORT_EMAIL}`).catch(() => {
                Alert.alert('Could not open email', SUPPORT_EMAIL);
              });
            }}
          />
        </Card>

        <SectionHeader title="Danger zone" />
        <Card style={styles.sectionCard}>
          <Text style={[styles.body, { color: colors.textMuted }]}>
            Deleting your account immediately revokes camera credentials and
            stops open streams. You can also request deletion from the web page
            without the app.
          </Text>
          <ListRow
            icon="person"
            title="Delete from the web"
            subtitle="Sign in on the account deletion page"
            onPress={() => {
              void Linking.openURL(ACCOUNT_DELETION_URL).catch(() => {
                Alert.alert(
                  'Could not open the deletion page',
                  ACCOUNT_DELETION_URL,
                );
              });
            }}
          />
          <Button
            title={busy ? 'Deleting…' : 'Delete account'}
            variant="danger"
            onPress={busy ? () => {} : confirmDelete}
            loading={busy}
            disabled={busy}
          />
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: spacing.lg + spacing.xs,
    paddingBottom: spacing.md,
    gap: spacing.sm,
  },
  back: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  backGlyph: {
    fontSize: 26,
    lineHeight: 28,
    marginTop: -2,
  },
  headerText: {
    flex: 1,
    gap: 1,
  },
  eyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.4,
    textTransform: 'uppercase',
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  content: {
    paddingBottom: spacing.xxl,
    gap: spacing.md,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileText: {
    flex: 1,
    gap: 3,
  },
  email: {
    fontSize: 16,
    fontWeight: '800',
  },
  meta: {
    fontSize: 12,
  },
  sectionCard: {
    gap: spacing.md,
  },
  body: {
    fontSize: 13,
    lineHeight: 19,
  },
});
