import * as Battery from 'expo-battery';
import { useEffect, useState } from 'react';

export interface BatteryInfo {
  level: number | null;
  charging: boolean | null;
}

export function useBattery(): BatteryInfo {
  const [level, setLevel] = useState<number | null>(null);
  const [charging, setCharging] = useState<boolean | null>(null);

  useEffect(() => {
    let mounted = true;

    const normalize = (value: number) => (value >= 0 ? value : null);

    Battery.getBatteryLevelAsync()
      .then((value) => {
        if (mounted) setLevel(normalize(value));
      })
      .catch(() => {
        if (mounted) setLevel(null);
      });

    Battery.getBatteryStateAsync()
      .then((state) => {
        if (mounted) setCharging(state === Battery.BatteryState.CHARGING);
      })
      .catch(() => {
        if (mounted) setCharging(null);
      });

    const levelSubscription = Battery.addBatteryLevelListener(
      ({ batteryLevel }) => {
        if (mounted) setLevel(normalize(batteryLevel));
      },
    );
    const stateSubscription = Battery.addBatteryStateListener(
      ({ batteryState }) => {
        if (mounted) {
          setCharging(batteryState === Battery.BatteryState.CHARGING);
        }
      },
    );

    return () => {
      mounted = false;
      levelSubscription.remove();
      stateSubscription.remove();
    };
  }, []);

  return { level, charging };
}
