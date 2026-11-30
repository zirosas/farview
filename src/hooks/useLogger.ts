import { useCallback, useRef, useState } from 'react';

import type { LogEntry, LogLevel } from '../types';

export function useLogger(limit = 100) {
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const sequence = useRef(0);

  const log = useCallback(
    (level: LogLevel, message: string) => {
      sequence.current += 1;
      const entry: LogEntry = {
        id: sequence.current,
        at: Date.now(),
        level,
        message,
      };
      setEntries((previous) => [entry, ...previous].slice(0, limit));
    },
    [limit],
  );

  const clear = useCallback(() => setEntries([]), []);

  return { entries, log, clear };
}
