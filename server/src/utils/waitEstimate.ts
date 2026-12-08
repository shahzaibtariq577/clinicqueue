export interface WaitEstimate {
  minMinutes: number;
  maxMinutes: number;
}

const STEP = 5; // estimates are shown in steps of 5 minutes, so they never look too exact

/**
 * A rough waiting time as a RANGE, never a promise.
 * Every patient ahead takes about `minutesPerPatient`; a patient who is with the doctor right now
 * counts as half (they are probably already part-way through).
 */
export function estimateWait(opts: {
  patientsAhead: number;
  someoneInConsultation: boolean;
  minutesPerPatient: number;
}): WaitEstimate {
  const base = (opts.patientsAhead + (opts.someoneInConsultation ? 0.5 : 0)) * opts.minutesPerPatient;
  if (base <= 0) return { minMinutes: 0, maxMinutes: STEP };

  const minMinutes = Math.max(0, Math.floor((base * 0.7) / STEP) * STEP);
  const maxMinutes = Math.max(minMinutes + STEP, Math.ceil((base * 1.3) / STEP) * STEP);
  return { minMinutes, maxMinutes };
}

const MIN_SAMPLES = 3; // need at least this many finished visits today before we trust the average
const MIN_MINUTES = 2; // clamp so one odd visit cannot make the estimate silly
const MAX_MINUTES = 60;

/**
 * Minutes per patient: the real average of today's finished visits when there are enough of them,
 * otherwise the clinic's default (settings.defaultConsultMinutes).
 */
export function minutesPerPatient(
  finishedDurationsMs: number[],
  defaultMinutes: number
): number {
  if (finishedDurationsMs.length < MIN_SAMPLES) return defaultMinutes;
  const avgMs = finishedDurationsMs.reduce((a, b) => a + b, 0) / finishedDurationsMs.length;
  const minutes = Math.round(avgMs / 60000);
  return Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, minutes));
}
