import AsyncStorage from '@react-native-async-storage/async-storage';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  useViewerController,
  type ViewerController,
} from '../hooks/useViewerController';
import type { AppSettings } from '../settings';

/**
 * Viewer-wide state: the live connection controller, the camera list and the
 * local activity timeline. Lifted above the tab navigator so the connection
 * survives tab switches.
 *
 * Activity entries are derived strictly from real signalling state changes —
 * nothing is fabricated in the UI.
 */

export type EventKind =
  | 'camera-online'
  | 'camera-offline'
  | 'stream-live'
  | 'stream-stopped'
  | 'session-failed'
  | 'signaling-error';

export interface SecurityEvent {
  id: string;
  at: number;
  kind: EventKind;
  cameraId: string;
  message: string;
}

const EVENT_STORAGE_KEY = 'farview.events.v1';
const EVENT_LIMIT = 200;

interface ViewerContextValue {
  controller: ViewerController;
  events: SecurityEvent[];
  clearEvents: () => void;
  /** Timestamp of the most recent moment the camera was reachable. */
  lastSeenAt: number | null;
}

const ViewerContext = createContext<ViewerContextValue | null>(null);

let eventSequence = 0;

function makeEvent(
  kind: EventKind,
  cameraId: string,
  message: string,
): SecurityEvent {
  eventSequence += 1;
  return {
    id: `${Date.now()}-${eventSequence}`,
    at: Date.now(),
    kind,
    cameraId,
    message,
  };
}

export function ViewerProvider({
  settings,
  getAccessToken,
  children,
}: {
  settings: AppSettings;
  getAccessToken: () => Promise<string | null>;
  children: React.ReactNode;
}) {
  const controller = useViewerController(settings, getAccessToken);

  const [events, setEvents] = useState<SecurityEvent[]>([]);
  const [lastSeenAt, setLastSeenAt] = useState<number | null>(null);

  // Load persisted events once per mount.
  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(EVENT_STORAGE_KEY)
      .then((stored) => {
        if (!mounted || !stored) return;
        try {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) setEvents(parsed.slice(0, EVENT_LIMIT));
        } catch {
          // Corrupt storage: start empty.
        }
      })
      .catch(() => {
        // Storage unavailable: session-only events.
      });
    return () => {
      mounted = false;
    };
  }, []);

  const recordEvent = useCallback(
    (kind: EventKind, cameraId: string, message: string) => {
      const event = makeEvent(kind, cameraId, message);
      setEvents((previous) => {
        const next = [event, ...previous].slice(0, EVENT_LIMIT);
        AsyncStorage.setItem(EVENT_STORAGE_KEY, JSON.stringify(next)).catch(
          () => {
            // Non-fatal.
          },
        );
        return next;
      });
    },
    [],
  );

  const clearEvents = useCallback(() => {
    setEvents([]);
    AsyncStorage.removeItem(EVENT_STORAGE_KEY).catch(() => {
      // Non-fatal.
    });
  }, []);

  // Record real camera presence changes.
  const prevOnlineRef = useRef<boolean | null>(null);
  useEffect(() => {
    const prev = prevOnlineRef.current;
    if (controller.cameraOnline) {
      setLastSeenAt(Date.now());
    }
    if (prev !== null && prev !== controller.cameraOnline) {
      recordEvent(
        controller.cameraOnline ? 'camera-online' : 'camera-offline',
        controller.activeCameraId ?? settings.cameraId,
        controller.cameraOnline
          ? 'Camera came online'
          : 'Camera went offline',
      );
    }
    prevOnlineRef.current = controller.cameraOnline;
  }, [controller.cameraOnline, controller.activeCameraId, recordEvent, settings.cameraId]);

  // Record session phase transitions.
  const prevPhaseRef = useRef(controller.phase);
  useEffect(() => {
    const prev = prevPhaseRef.current;
    if (prev !== controller.phase) {
      if (controller.phase === 'live') {
        recordEvent(
          'stream-live',
          controller.activeCameraId ?? settings.cameraId,
          'Live view started',
        );
      } else if (
        controller.phase === 'idle' &&
        (prev === 'live' || prev === 'reconnecting' || prev === 'connecting')
      ) {
        recordEvent(
          'stream-stopped',
          controller.activeCameraId ?? settings.cameraId,
          controller.phaseDetail ?? 'Live view ended',
        );
      } else if (controller.phase === 'failed') {
        recordEvent(
          'session-failed',
          controller.activeCameraId ?? settings.cameraId,
          controller.phaseDetail ?? 'Live view failed',
        );
      }
      prevPhaseRef.current = controller.phase;
    }
  }, [controller.phase, controller.phaseDetail, controller.activeCameraId, recordEvent, settings.cameraId]);

  // Record signalling failures.
  const prevSignalingRef = useRef(controller.signaling);
  useEffect(() => {
    const prev = prevSignalingRef.current;
    if (prev !== controller.signaling && controller.signaling === 'error') {
      recordEvent(
        'signaling-error',
        controller.activeCameraId ?? settings.cameraId,
        controller.signalingDetail ?? 'Signaling connection failed',
      );
    }
    prevSignalingRef.current = controller.signaling;
  }, [controller.signaling, controller.signalingDetail, controller.activeCameraId, recordEvent, settings.cameraId]);

  const value = useMemo<ViewerContextValue>(
    () => ({
      controller,
      events,
      clearEvents,
      lastSeenAt,
    }),
    [controller, events, clearEvents, lastSeenAt],
  );

  return (
    <ViewerContext.Provider value={value}>{children}</ViewerContext.Provider>
  );
}

export function useViewer(): ViewerContextValue {
  const value = useContext(ViewerContext);
  if (!value) {
    throw new Error('useViewer must be used inside ViewerProvider');
  }
  return value;
}
