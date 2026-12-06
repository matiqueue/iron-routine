import { describe, expect, it } from 'vitest';
import {
  computeBaseKcalPerSet,
  estimateExerciseCalories,
  estimateWorkoutCalories,
} from '../utils/exerciseCalories';
import { Exercise } from '../types/workout';

const bench: Exercise = {
  id: 'lib_barbell_bench',
  name: 'Wyciskanie sztangi na ławce płaskiej',
  category: 'klatka',
  equipment: 'Sztanga',
  sets: 4,
  reps: '6-8',
  rest: 150,
  description: '',
  imageUrl: '',
  secondaryMuscles: [
    { muscle: 'front_delts', weight: 0.45 },
    { muscle: 'triceps', weight: 0.45 },
  ],
};

const curl: Exercise = {
  id: 'lib_bicep_curl',
  name: 'Uginanie ramion ze sztangą',
  category: 'ramiona',
  equipment: 'Wyciąg',
  sets: 3,
  reps: '12',
  rest: 60,
  description: '',
  imageUrl: '',
};

describe('exerciseCalories', () => {
  it('scores compound barbell chest higher per set than isolation cable arm work', () => {
    const benchKcal = computeBaseKcalPerSet(bench);
    const curlKcal = computeBaseKcalPerSet(curl);
    expect(benchKcal).toBeGreaterThan(curlKcal);
    expect(benchKcal).toBeGreaterThanOrEqual(8);
    expect(curlKcal).toBeGreaterThanOrEqual(4);
  });

  it('scales estimateExerciseCalories by bodyWeight and setLogs volume', () => {
    const planned70 = estimateExerciseCalories(bench, { bodyWeightKg: 70 });
    const planned95 = estimateExerciseCalories(bench, { bodyWeightKg: 95 });
    expect(planned95.totalKcal).toBeGreaterThan(planned70.totalKcal);

    const logged = estimateExerciseCalories(bench, {
      bodyWeightKg: 80,
      setLogs: {
        0: { completed: true, weight: '100', reps: '8' },
        1: { completed: true, weight: '100', reps: '8' },
        2: { completed: true, weight: '100', reps: '8' },
        3: { completed: true, weight: '100', reps: '8' },
      },
    });
    expect(logged.totalKcal).toBeGreaterThanOrEqual(35);
    expect(logged.rangeMin).toBeLessThan(logged.totalKcal);
    expect(logged.rangeMax).toBeGreaterThan(logged.totalKcal);
  });

  it('computes 0 workout calories when no sets are completed and realistic total when completed', () => {
    expect(
      estimateWorkoutCalories({
        exercises: [bench, curl],
        setsMap: {},
        durationMinutes: 45,
        bodyWeightKg: 80,
      })
    ).toBe(0);

    const burned = estimateWorkoutCalories({
      exercises: [bench, curl],
      setsMap: {
        [bench.id]: {
          0: { completed: true, weight: '90', reps: '8' },
          1: { completed: true, weight: '90', reps: '8' },
          2: { completed: true, weight: '90', reps: '8' },
          3: { completed: true, weight: '90', reps: '8' },
        },
        [curl.id]: {
          0: { completed: true, weight: '30', reps: '12' },
          1: { completed: true, weight: '30', reps: '12' },
          2: { completed: true, weight: '30', reps: '12' },
        },
      },
      durationMinutes: 45,
      bodyWeightKg: 80,
    });
    expect(burned).toBeGreaterThan(100);
    expect(burned).toBeLessThan(600);
  });
});
