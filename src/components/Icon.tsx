import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { ICON_SPECS, type IconName, type Shape } from './icons';

export type { IconName } from './icons';

/**
 * Outline icon renderer built from plain Views (keeps the app dependency-free
 * while staying visually consistent across Android and iOS).
 */

interface IconProps {
  name: IconName;
  size?: number;
  color: string;
  style?: StyleProp<ViewStyle>;
}

function RenderShape({ shape, s, color }: { shape: Shape; s: number; color: string }) {
  const opacity = shape.o ?? 1;
  switch (shape.kind) {
    case 'ring':
      return (
        <View
          style={[
            styles.abs,
            {
              left: (shape.x - shape.r) * s,
              top: (shape.y - shape.r) * s,
              width: shape.r * 2 * s,
              height: shape.r * 2 * s,
              borderRadius: shape.r * s,
              borderWidth: shape.t * s,
              borderColor: color,
              opacity,
            },
          ]}
        />
      );
    case 'arc': {
      const R = shape.r * s;
      const isTop = shape.half === 'top';
      return (
        <View
          style={[
            styles.abs,
            {
              left: (shape.x - shape.r) * s,
              top: isTop ? (shape.y - shape.r) * s : shape.y * s,
              width: R * 2,
              height: R,
              borderTopWidth: isTop ? shape.t * s : 0,
              borderBottomWidth: isTop ? 0 : shape.t * s,
              borderLeftWidth: shape.t * s,
              borderRightWidth: shape.t * s,
              borderTopLeftRadius: isTop ? R : 0,
              borderTopRightRadius: isTop ? R : 0,
              borderBottomLeftRadius: isTop ? 0 : R,
              borderBottomRightRadius: isTop ? 0 : R,
              borderTopColor: isTop ? color : 'transparent',
              borderBottomColor: isTop ? 'transparent' : color,
              borderLeftColor: color,
              borderRightColor: color,
              opacity,
            },
          ]}
        />
      );
    }
    case 'dot':
      return (
        <View
          style={[
            styles.abs,
            {
              left: (shape.x - shape.r) * s,
              top: (shape.y - shape.r) * s,
              width: shape.r * 2 * s,
              height: shape.r * 2 * s,
              borderRadius: shape.r * s,
              backgroundColor: color,
              opacity,
            },
          ]}
        />
      );
    case 'bar': {
      const transform: Record<string, unknown>[] = [];
      if (shape.rot) transform.push({ rotate: `${shape.rot}deg` });
      if (shape.skewX) transform.push({ skewX: `${shape.skewX}deg` });
      return (
        <View
          style={[
            styles.abs,
            {
              left: shape.x * s,
              top: shape.y * s,
              width: shape.w * s,
              height: shape.h * s,
              borderRadius: (shape.rr ?? shape.h / 2) * s,
              backgroundColor: color,
              opacity,
              transform,
            },
          ]}
        />
      );
    }
    case 'box':
      return (
        <View
          style={[
            styles.abs,
            {
              left: shape.x * s,
              top: shape.y * s,
              width: shape.w * s,
              height: shape.h * s,
              borderRadius: (shape.rr ?? 2) * s,
              borderWidth: shape.t * s,
              borderColor: color,
              opacity,
            },
          ]}
        />
      );
    default:
      return null;
  }
}

export function Icon({ name, size = 22, color, style }: IconProps) {
  const s = size / 24;
  const shapes = ICON_SPECS[name];
  return (
    <View
      style={[styles.base, { width: size, height: size }, style]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {shapes.map((shape, index) => (
        <RenderShape key={index} shape={shape} s={s} color={color} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    position: 'relative',
  },
  abs: {
    position: 'absolute',
  },
});
