import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '../../src/components/Button';
import { StatusPill, type StatusTone } from '../../src/components/StatusPill';
import { Chip, StateBlock } from '../../src/components/ui';
import { useDevices } from '../../src/state/devices';
import { useViewer, type SecurityEvent } from '../../src/state/viewer';
import { useTheme, spacing } from '../../src/theme';
import { formatClock } from '../../src/utils/format';

/**
 * Activity timeline. Entries are recorded locally from real signalling state
 * changes (camera presence, live-view lifecycle, failures). Recorded clips and
 * snapshots are not part of this build, so no thumbnails or playback controls
 * are shown.
 */
export default function ActivityScreen() {
  const { events, clearEvents } = useViewer();
  const { cameras } = useDevices();
  const { colors } = useTheme();

  const nameFor = (cameraId: string) => {
    const camera = cameras.find((entry) => entry.cameraId === cameraId);
    return camera?.name || cameraId;
  };

  const camerasInEvents = useMemo(() => {
    const seen = new Map<string, string>();
    events.forEach((event) => {
      if (!seen.has(event.cameraId)) {
        seen.set(event.cameraId, nameFor(event.cameraId));
      }
    });
    return [...seen.entries()].map(([id, name]) => ({ id, name }));
  }, [events, cameras]);

  const [kindFilter, setKindFilter] = useState<'all' | EventGroup>('all');
  const [cameraFilter, setCameraFilter] = useState<string | null>(null);

  const filtered = events.filter(
    (event) =>
      (kindFilter === 'all' || EVENT_GROUPS[kindFilter].kinds.includes(event.kind)) &&
      (cameraFilter === null || event.cameraId === cameraFilter),
  );

  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: colors.bg }]} edges={['top']}>
      <View style={[styles.header, { paddingHorizontal: spacing.lg }]}>
        <View style={styles.headerText}>
          <Text style={[styles.eyebrow, { color: colors.primary }]}>FarView</Text>
          <Text style={[styles.title, { color: colors.text }]}>Activity</Text>
        </View>
        {events.length > 0 ? (
          <StatusPill label={`${events.length}`} tone="neutral" icon="activity" />
        ) : null}
      </View>

      {events.length === 0 ? (
        <StateBlock
          icon="activity"
          title="No activity yet"
          body="Activity appears here when a camera connects, goes offline, or a live view starts or ends."
        />
      ) : (
        <>
          <View style={[styles.filters, { paddingHorizontal: spacing.lg }]}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterRow}
            >
              <Chip
                label="All"
                selected={kindFilter === 'all'}
                onPress={() => setKindFilter('all')}
              />
              {(Object.keys(EVENT_GROUPS) as EventGroup[]).map((group) => (
                <Chip
                  key={group}
                  label={EVENT_GROUPS[group].label}
                  selected={kindFilter === group}
                  onPress={() => setKindFilter(group)}
                />
              ))}
            </ScrollView>
            {camerasInEvents.length > 1 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filterRow}
              >
                <Chip
                  label="All cameras"
                  selected={cameraFilter === null}
                  onPress={() => setCameraFilter(null)}
                />
                {camerasInEvents.map((camera) => (
                  <Chip
                    key={camera.id}
                    label={camera.name}
                    selected={cameraFilter === camera.id}
                    onPress={() => setCameraFilter(camera.id)}
                  />
                ))}
              </ScrollView>
            ) : null}
          </View>

          <ScrollView
            style={styles.flex}
            contentContainerStyle={[styles.content, { paddingHorizontal: spacing.lg }]}
            showsVerticalScrollIndicator={false}
          >
            {filtered.length === 0 ? (
              <StateBlock
                icon="filter"
                title="Nothing matches"
                body="No activity matches the selected filters."
              />
            ) : (
              <View style={styles.timeline}>
                {filtered.map((event) => (
                  <EventRow
                    key={event.id}
                    event={event}
                    cameraName={nameFor(event.cameraId)}
                  />
                ))}
              </View>
            )}

            <View style={styles.clearRow}>
              <Button
                title="Clear activity"
                variant="ghost"
                compact
                onPress={clearEvents}
              />
            </View>
          </ScrollView>
        </>
      )}
    </SafeAreaView>
  );
}

type EventGroup = 'camera' | 'stream' | 'issues';

const EVENT_GROUPS: Record<
  EventGroup,
  { label: string; kinds: SecurityEvent['kind'][] }
> = {
  camera: {
    label: 'Camera',
    kinds: ['camera-online', 'camera-offline'],
  },
  stream: {
    label: 'Live view',
    kinds: ['stream-live', 'stream-stopped'],
  },
  issues: {
    label: 'Issues',
    kinds: ['session-failed', 'signaling-error'],
  },
};

const EVENT_META: Record<
  SecurityEvent['kind'],
  {
    icon: 'check' | 'power' | 'eye' | 'close' | 'alert' | 'wifiOff';
    tone: StatusTone;
    label: string;
  }
> = {
  'camera-online': { icon: 'check', tone: 'ok', label: 'Camera online' },
  'camera-offline': { icon: 'power', tone: 'neutral', label: 'Camera offline' },
  'stream-live': { icon: 'eye', tone: 'live', label: 'Live view started' },
  'stream-stopped': { icon: 'close', tone: 'neutral', label: 'Live view ended' },
  'session-failed': { icon: 'alert', tone: 'bad', label: 'Live view failed' },
  'signaling-error': { icon: 'wifiOff', tone: 'bad', label: 'Connection error' },
};

function EventRow({
  event,
  cameraName,
}: {
  event: SecurityEvent;
  cameraName: string;
}) {
  const { colors } = useTheme();
  const meta = EVENT_META[event.kind];
  return (
    <View style={styles.timelineRow}>
      <View style={styles.timelineMeta}>
        <Text style={[styles.timelineTime, { color: colors.textFaint }]}>
          {formatClock(event.at)}
        </Text>
        <Text style={[styles.timelineDate, { color: colors.textFaint }]}>
          {formatDay(event.at)}
        </Text>
      </View>
      <View style={styles.timelineContent}>
        <View
          style={[
            styles.timelineCard,
            { backgroundColor: colors.panel, borderColor: colors.border },
          ]}
        >
          <View style={styles.timelineHead}>
            <StatusPill label={meta.label} tone={meta.tone} icon={meta.icon} />
          </View>
          {event.message ? (
            <Text
              style={[styles.timelineBody, { color: colors.textFaint }]}
              numberOfLines={2}
            >
              {event.message}
            </Text>
          ) : null}
          <Text style={[styles.timelineCamera, { color: colors.textFaint }]}>
            {cameraName}
          </Text>
        </View>
      </View>
    </View>
  );
}

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function formatDay(at: number): string {
  const date = new Date(at);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return 'Today';
  return `${MONTHS[date.getMonth()]} ${date.getDate()}`;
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
  filters: {
    gap: spacing.sm,
    paddingBottom: spacing.sm,
  },
  filterRow: {
    gap: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  content: {
    paddingBottom: spacing.xxl,
    gap: spacing.lg,
  },
  timeline: {
    gap: spacing.md,
  },
  timelineRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  timelineMeta: {
    width: 58,
    alignItems: 'flex-end',
    gap: 1,
    paddingTop: 2,
  },
  timelineTime: {
    fontSize: 11,
    fontWeight: '700',
  },
  timelineDate: {
    fontSize: 10,
  },
  timelineContent: {
    flex: 1,
  },
  timelineCard: {
    borderWidth: 1,
    borderRadius: 14,
    padding: spacing.md,
    gap: spacing.sm,
  },
  timelineHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  timelineBody: {
    fontSize: 12,
    lineHeight: 17,
  },
  timelineCamera: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.4,
  },
  clearRow: {
    alignItems: 'center',
  },
});
