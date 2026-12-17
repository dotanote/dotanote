import { createContext, useContext } from 'react';

/**
 * Whether hover hints and tooltips are shown (General → Show UI Hints).
 *
 * Hints are extra help only: elements keep their accessible names when the
 * hints are off.
 */
export const HintsContext = createContext(true);

export function useHints(): boolean {
  return useContext(HintsContext);
}

/** The tooltip text when hints are on, nothing when they are off. */
export function hintTitle(showHints: boolean, text: string): string | undefined {
  return showHints ? text : undefined;
}
