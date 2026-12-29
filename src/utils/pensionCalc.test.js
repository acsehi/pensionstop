import { describe, expect, it } from 'vitest';
import {
  STATE_PENSION_ANNUAL,
  TAX_FREE_LUMP_SUM,
  calculatePensionStop,
  minimumPensionAge,
  statePensionAge,
} from './pensionCalc';

// Fixed date, because State Pension age, minimum pension age and the threshold freeze depend on it.
const now = new Date(2026, 11, 29);

const calculate = (overrides = {}) =>
  calculatePensionStop({
    currentAge: 40,
    currentPot: 100_000,
    retirementAge: 67,
    targetAge: 90,
    annualDrawdown: 30_000,
    growthRatePct: 5,
    inflationPct: 2.5,
    lumpSumPct: 0,
    includeStatePension: true,
    now,
    ...overrides,
  });

describe('age rules', () => {
  it('uses the State Pension age for the latest possible birth date', () => {
    expect(statePensionAge(67, now)).toBe(66); // born by 29 Dec 1959
    expect(statePensionAge(66, now)).toBe(67); // born by 29 Dec 1960
    expect(statePensionAge(50, now)).toBe(67); // born by 29 Dec 1976
    expect(statePensionAge(49, now)).toBe(68); // born by 29 Dec 1977
  });

  it('raises the minimum pension age to 57 from 6 April 2028', () => {
    expect(minimumPensionAge(54, 55, now)).toBe(55); // retires Dec 2027
    expect(minimumPensionAge(54, 56, now)).toBe(57); // retires Dec 2028
  });
});

describe('target pot', () => {
  it('matches a hand calculation', () => {
    const result = calculate({
      currentAge: 64,
      retirementAge: 65,
      targetAge: 67,
      annualDrawdown: 10_000,
      inflationPct: 0,
      includeStatePension: false,
    });
    const atRetirement = 10_000 / 1.05 + 10_000 / 1.05 ** 2;
    expect(result.effectivePotAtRetirement).toBeCloseTo(atRetirement, 4);
    expect(result.stopPotToday).toBeCloseTo(atRetirement / 1.05, 4);
  });

  it('only funds what the State Pension does not cover', () => {
    const atStatePensionAge = { retirementAge: 68, inflationPct: 0 };
    const withStatePension = calculate(atStatePensionAge);
    const equivalent = calculate({
      ...atStatePensionAge,
      annualDrawdown: 30_000 - STATE_PENSION_ANNUAL,
      includeStatePension: false,
    });
    expect(withStatePension.stopPotToday).toBeCloseTo(equivalent.stopPotToday, 4);
  });

  it('is met by an empty pot when the State Pension covers the whole income', () => {
    const result = calculate({ currentPot: 0, retirementAge: 68, annualDrawdown: 10_000 });
    expect(result.stopPotToday).toBe(0);
    expect(result.alreadyAtTarget).toBe(true);
    expect(result.depletionAgeCurrentPot).toBe(Infinity);
  });

  it('never shrinks when the income is funded forever', () => {
    const result = calculate({ includeStatePension: false });
    expect(result.infinitePotAtRetirement * result.r).toBeCloseTo(30_000, 4);
  });

  it('drives a chart series from the stop pot today to zero at the target age', () => {
    const { targetSeries, stopPotToday } = calculate({ lumpSumPct: 25 });
    expect(targetSeries[0]).toEqual({ age: 40, pot: stopPotToday });
    expect(targetSeries.at(-1).age).toBe(90);
    expect(targetSeries.at(-1).pot).toBeCloseTo(0, 2);
  });
});

describe('tax-free cash', () => {
  it('caps the upfront lump sum at the allowance in cash terms', () => {
    const result = calculate({ annualDrawdown: 60_000, lumpSumPct: 25 });
    expect(result.lumpSumCapped).toBe(true);
    expect(result.nominalLumpSumAmount).toBeCloseTo(TAX_FREE_LUMP_SUM, 4);
    expect(result.taxFreeShare).toBe(0);
  });

  it('stops making withdrawals tax-free once the allowance is used up', () => {
    const result = calculate({ annualDrawdown: 60_000 });
    expect(result.taxFreeShare).toBeCloseTo(0.25, 10);
    expect(result.taxFreeCashEndAge).toBe(77);
    const after = result.incomePlan.filter((year) => year.age > 77);
    expect(after.every((year) => year.taxFree === 0)).toBe(true);
  });

  it('lasts to the target age when the allowance is large enough', () => {
    const result = calculate();
    expect(result.taxFreeShare).toBeCloseTo(0.25, 10);
    expect(result.taxFreeCashEndAge).toBeNull();
  });
});

describe('40% tax band', () => {
  it('leaves a modest income uncapped', () => {
    const result = calculate();
    expect(result.triggeringCriterion).toBe('sufficiency');
    expect(result.firstTaxCappedAge).toBeNull();
    expect(result.effectivePotAtRetirement).toBeCloseTo(result.sufficiencyPotAtRetirement, 4);
  });

  it('caps income at the threshold from the first year when it is too high throughout', () => {
    const result = calculate({ annualDrawdown: 80_000, lumpSumPct: 25 });
    expect(result.triggeringCriterion).toBe('tax');
    expect(result.firstTaxCappedAge).toBe(67);
    expect(result.firstTaxCappedIncome).toBeCloseTo(result.thresholdAtRetirement, 4);
  });

  it('reports the age and income when the cap only starts with the State Pension', () => {
    const result = calculate({
      currentAge: 50,
      retirementAge: 60,
      annualDrawdown: 59_000,
      inflationPct: 2,
    });
    expect(result.incomePlan[0].income).toBeCloseTo(59_000, 4);
    expect(result.firstTaxCappedAge).toBe(67);
    expect(result.firstTaxCappedIncome).toBeLessThan(59_000);
  });
});

/** Small seeded generator, so a failing case is reproducible. */
function randomInputs(count) {
  let seed = 7;
  const random = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
  const int = (min, max) => min + Math.floor(random() * (max - min + 1));
  return Array.from({ length: count }, () => {
    const currentAge = int(16, 74);
    const retirementAge = int(Math.max(55, currentAge + 1), 90);
    const growthTenths = int(1, 100);
    return {
      currentAge,
      currentPot: int(0, 1_500_000),
      retirementAge,
      targetAge: int(retirementAge + 1, 120),
      annualDrawdown: int(1, 150) * 1000,
      growthRatePct: growthTenths / 10,
      inflationPct: int(0, growthTenths - 1) / 10,
      lumpSumPct: [0, 25, int(0, 25)][int(0, 2)],
      includeStatePension: random() < 0.7,
    };
  });
}

describe('any valid inputs', () => {
  // The engine works in today's money. This replays its plan in cash terms, independently.
  it('gives a plan that uses up the pot at the target age within the tax limits', () => {
    for (const inputs of randomInputs(2000)) {
      const result = calculate(inputs);
      const label = JSON.stringify(inputs);
      const growth = 1 + inputs.growthRatePct / 100;
      const inflation = 1 + inputs.inflationPct / 100;

      const potAtRetirement = result.stopPotToday * growth ** result.yearsToRetirement;
      let taxFreeCash = Math.min((potAtRetirement * inputs.lumpSumPct) / 100, TAX_FREE_LUMP_SUM);
      let pot = potAtRetirement - taxFreeCash;
      for (const { age, withdrawal, taxFree, taxableIncome, threshold } of result.incomePlan) {
        const years = age - inputs.currentAge;
        pot = pot * growth - withdrawal * inflation ** (years + 1);
        taxFreeCash += taxFree * inflation ** years;
        expect(taxableIncome, label).toBeLessThanOrEqual(threshold + 1e-6);
      }

      const roundingError = 1e-7 * Math.max(1, potAtRetirement) * growth ** result.yearsInRetirement;
      expect(Math.abs(pot), label).toBeLessThan(roundingError);
      expect(taxFreeCash, label).toBeLessThanOrEqual(TAX_FREE_LUMP_SUM + 0.01);
    }
  });

  it('only says to stop when the current pot lasts to the target age', () => {
    for (const inputs of randomInputs(2000)) {
      const result = calculate(inputs);
      if (result.taxBreachesThreshold) continue; // sized for the capped income instead
      const lasts = result.depletionAgeCurrentPot >= inputs.targetAge - 1e-3;
      expect(lasts, JSON.stringify(inputs)).toBe(result.alreadyAtTarget);
    }
  });
});
