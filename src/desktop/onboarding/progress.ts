const STEP_KEY = 'dotanote_onboarding_step';

export const STEP_COUNT = 5;

/** The step the assistant was on, so quitting the app resumes where the user left. */
export function loadStep(): number {
  const stored = Number(localStorage.getItem(STEP_KEY));
  return Number.isInteger(stored) && stored >= 1 && stored <= STEP_COUNT ? stored : 1;
}

export function saveStep(step: number): void {
  localStorage.setItem(STEP_KEY, String(step));
}

export function clearStep(): void {
  localStorage.removeItem(STEP_KEY);
}
