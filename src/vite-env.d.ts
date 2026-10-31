/// <reference types="vite/client" />

import type { DesktopBridge } from './types';

declare global {
  interface Window {
    /**
     * Present only in the Electron desktop build (T5.1). The web build leaves
     * it undefined, which is how the app tells the two environments apart.
     */
    dotanoteDesktop?: DesktopBridge;
  }
}

export {};
