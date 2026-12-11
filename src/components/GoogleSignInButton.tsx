import React from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { useTheme } from '../theme';

import darkArtwork from '../../assets/google-signin/sign-in-dark.png';
import lightArtwork from '../../assets/google-signin/sign-in-light.png';

/**
 * Google's pre-approved "Sign in with Google" button artwork.
 *
 * Source: https://developers.google.com/identity/branding-guidelines
 * Downloaded from the official sign-in assets bundle. The artwork must not be
 * recoloured or restyled — only scaled while preserving its aspect ratio — so
 * the button is rendered from the supplied PNGs instead of app-drawn text.
 */
const BUTTON_WIDTH = 180;
const BUTTON_HEIGHT = 40;

interface GoogleSignInButtonProps {
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function GoogleSignInButton({
  onPress,
  loading = false,
  disabled = false,
  style,
}: GoogleSignInButtonProps) {
  const { dark } = useTheme();
  const isDisabled = disabled || loading;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Sign in with Google"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      onPress={onPress}
      disabled={isDisabled}
      hitSlop={8}
      style={({ pressed }) => [
        styles.base,
        pressed && !isDisabled && styles.pressed,
        isDisabled && styles.disabled,
        style,
      ]}
    >
      <Image
        source={dark ? darkArtwork : lightArtwork}
        style={styles.artwork}
        resizeMode="contain"
      />
      {loading ? (
        <View style={styles.spinner}>
          <ActivityIndicator
            size="small"
            color={dark ? '#E3E3E3' : '#1F1F1F'}
          />
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    width: BUTTON_WIDTH,
    height: BUTTON_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  artwork: {
    width: BUTTON_WIDTH,
    height: BUTTON_HEIGHT,
  },
  spinner: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.8,
  },
  disabled: {
    opacity: 0.55,
  },
});
