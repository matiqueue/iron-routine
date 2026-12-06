import { Exercise, EquipmentType, MuscleCategory, SetEntry } from '../types/workout';

const CATEGORY_BASE_KCAL: Record<MuscleCategory, number> = {
  nogi: 9.5,
  ogolne: 9.0,
  plecy: 8.2,
  klatka: 7.8,
  barki: 6.6,
  ramiona: 4.8,
  brzuch: 4.5,
};

const EQUIPMENT_MULTIPLIER: Record<EquipmentType, number> = {
  Sztanga: 1.18,
  Hantle: 1.08,
  'Masa ciała': 1.05,
  Inne: 1.0,
  Maszyna: 0.96,
  Wyciąg: 0.92,
};

export function parseAverageReps(rawReps?: string): number {
  const str = String(rawReps || '').trim();
  if (!str) return 10;
  const nums = str.match(/\d+/g)?.map((n) => parseInt(n, 10)).filter((n) => n > 0 && n < 200);
  if (!nums || nums.length === 0) return 10;
  if (nums.length >= 2) {
    return Math.round((nums[0] + nums[1]) / 2);
  }
  return nums[0];
}

/**
 * Computes baseline kcal burned per working set for an exercise (calibrated ~78 kg athlete).
 * Accounts for recruited muscle group mass, compound secondary muscles, equipment stability demand,
 * and repetition range.
 */
export function computeBaseKcalPerSet(
  ex: Pick<Exercise, 'category' | 'primaryMuscle' | 'secondaryMuscles' | 'equipment' | 'reps' | 'rest' | 'kcalPerSet'>
): number {
  if (typeof ex.kcalPerSet === 'number' && ex.kcalPerSet > 0) {
    return Math.round(ex.kcalPerSet);
  }
  const base = CATEGORY_BASE_KCAL[ex.category] ?? 6.5;
  const eqFactor = ex.equipment ? (EQUIPMENT_MULTIPLIER[ex.equipment] ?? 1.0) : 1.0;

  const heavySecondaries = (ex.secondaryMuscles || []).filter((s) => s.weight >= 0.3).length;
  const secondaryBonus = Math.min(2.2, heavySecondaries * 0.65);

  const avgReps = parseAverageReps(ex.reps);
  const repFactor = Math.max(0.82, Math.min(1.26, 0.85 + avgReps * 0.015));

  const raw = (base + secondaryBonus) * eqFactor * repFactor;
  return Math.max(4, Math.min(16, Math.round(raw)));
}

export interface ExerciseCalorieEstimate {
  perSetKcal: number;
  totalKcal: number;
  rangeMin: number;
  rangeMax: number;
}

export function estimateExerciseCalories(
  ex: Exercise,
  opts?: {
    bodyWeightKg?: number;
    setsCount?: number;
    setLogs?: Record<number, SetEntry>;
  }
): ExerciseCalorieEstimate {
  const basePerSet = computeBaseKcalPerSet(ex);
  const weightKg = opts?.bodyWeightKg && opts.bodyWeightKg > 30 ? opts.bodyWeightKg : 78;
  const weightFactor = Math.max(0.68, Math.min(1.45, weightKg / 78));

  const completedLogs = opts?.setLogs
    ? Object.values(opts.setLogs).filter((s) => s?.completed)
    : [];

  if (completedLogs.length > 0) {
    let total = 0;
    for (const sEntry of completedLogs) {
      const w = parseFloat(String(sEntry.weight || '').replace(',', '.'));
      const r = parseInt(String(sEntry.reps || ''), 10);
      const loadBonus =
        !isNaN(w) && w > 0 && !isNaN(r) && r > 0 ? Math.min(3.8, (w * r) / 450) : 0;
      total += basePerSet * weightFactor + loadBonus;
    }
    const totalRounded = Math.max(1, Math.round(total));
    const perSetRounded = Math.max(1, Math.round(totalRounded / completedLogs.length));
    return {
      perSetKcal: perSetRounded,
      totalKcal: totalRounded,
      rangeMin: Math.max(1, Math.round(totalRounded * 0.85)),
      rangeMax: Math.round(totalRounded * 1.15),
    };
  }

  const setsCount = Math.max(1, opts?.setsCount ?? ex.sets ?? 3);
  const perSet = Math.max(3, Math.round(basePerSet * weightFactor));
  const totalKcal = perSet * setsCount;
  return {
    perSetKcal: perSet,
    totalKcal,
    rangeMin: Math.max(1, Math.round(totalKcal * 0.85)),
    rangeMax: Math.round(totalKcal * 1.15),
  };
}

/**
 * Computes active kcal burned for a full workout session (both completed sets + active gym time/EPOC).
 */
export function estimateWorkoutCalories(params: {
  exercises: Exercise[];
  setsMap?: Record<string, Record<number, SetEntry>>;
  durationMinutes?: number;
  bodyWeightKg?: number;
}): number {
  const weightKg = params.bodyWeightKg && params.bodyWeightKg > 30 ? params.bodyWeightKg : 78;
  const weightFactor = Math.max(0.68, Math.min(1.45, weightKg / 78));

  let setCalories = 0;
  let completedSetsCount = 0;

  for (const ex of params.exercises || []) {
    const logs = params.setsMap?.[ex.id] || {};
    const doneLogs = Object.values(logs).filter((s) => s?.completed);
    if (doneLogs.length === 0) continue;
    completedSetsCount += doneLogs.length;
    setCalories += estimateExerciseCalories(ex, {
      bodyWeightKg: weightKg,
      setLogs: logs,
    }).totalKcal;
  }

  if (completedSetsCount === 0) {
    return 0;
  }

  const mins = params.durationMinutes && params.durationMinutes > 0
    ? Math.min(240, params.durationMinutes)
    : Math.max(15, completedSetsCount * 2.5);
  const activeTransitionEpocKcal = mins * 1.35 * weightFactor;

  return Math.max(10, Math.round(setCalories + activeTransitionEpocKcal));
}
