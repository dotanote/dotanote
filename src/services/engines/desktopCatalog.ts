import { useCallback, useEffect, useState } from 'react';

import { DesktopModelCatalog } from '../../types';
import { getDesktopBridge } from './desktopBridge';

interface DesktopModelCatalogState {
  catalog: DesktopModelCatalog | null;
  refresh: () => Promise<void>;
}

/**
 * Reads the model catalog of the main process.
 *
 * The main process owns the state of every model, so the renderer asks for it
 * and asks again while something is moving: a model that is being installed
 * changes its status every second.
 */
export function useDesktopModelCatalog(pollMs = 0): DesktopModelCatalogState {
  const [catalog, setCatalog] = useState<DesktopModelCatalog | null>(null);

  const refresh = useCallback(async () => {
    const bridge = getDesktopBridge();
    if (!bridge) {
      return;
    }

    try {
      const next = await bridge.getModelCatalog();
      setCatalog(next);
    } catch {
      // The main process is not ready yet; the next poll tries again.
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      const bridge = getDesktopBridge();
      if (!bridge) {
        return;
      }

      try {
        const next = await bridge.getModelCatalog();
        if (!cancelled) {
          setCatalog(next);
        }
      } catch {
        // The main process is not ready yet; the next poll tries again.
      }
    };

    void load();

    if (pollMs <= 0) {
      return () => {
        cancelled = true;
      };
    }

    const timer = window.setInterval(() => {
      void load();
    }, pollMs);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [pollMs]);

  return { catalog, refresh };
}
