// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { calculatePensionStop } from '../utils/pensionCalc';
import ResultPanel from './ResultPanel';

function show(overrides = {}) {
  const inputs = {
    currentAge: 40,
    currentPot: 100_000,
    retirementAge: 67,
    targetAge: 90,
    annualDrawdown: 30_000,
    growthRatePct: 5,
    inflationPct: 2.5,
    lumpSumPct: 0,
    includeStatePension: true,
    now: new Date(2026, 11, 29),
    ...overrides,
  };
  const { container } = render(<ResultPanel result={calculatePensionStop(inputs)} inputs={inputs} />);
  const text = (selector) => container.querySelector(selector)?.textContent.replace(/\s+/g, ' ') ?? null;
  const rows = [...container.querySelectorAll('.breakdown tr')].map((tr) => tr.textContent);
  return {
    recommendation: text('.recommendation'),
    warning: text('.alert'),
    row: (label) => rows.find((row) => row.startsWith(label)),
  };
}

afterEach(cleanup);

describe('ResultPanel', () => {
  it('describes an uncapped target without a tax warning', () => {
    const { recommendation, warning } = show();
    expect(recommendation).toContain('Stop Contributing When Your Pot Reaches');
    expect(recommendation).toContain(
      'funding your £30,000/yr income (before tax, including State Pension) until age 90.',
    );
    expect(warning).toBeNull();
  });

  it('says when the tax cap starts if that is after retirement', () => {
    const { recommendation, warning } = show({
      currentAge: 50,
      retirementAge: 60,
      annualDrawdown: 59_000,
      inflationPct: 2,
    });
    expect(recommendation).toContain('capped to stay out of the 40% band from age 67');
    expect(recommendation).not.toContain('in the first year');
    expect(warning).toContain('until age 74, when the £268,275 allowance runs out.');
  });

  it('separates the capped income from the full income when already at the target', () => {
    const { recommendation } = show({ currentPot: 500_000, annualDrawdown: 80_000, lumpSumPct: 25 });
    expect(recommendation).toContain('Stop Contributing Now');
    expect(recommendation).toContain('until at least age 90.');
    expect(recommendation).toContain('Taking your full £80,000/yr instead, it would last until age 81.');
  });

  it('does not claim an empty pot funds income until retirement', () => {
    expect(show({ currentPot: 0 }).row('Current pot funds')).toContain('for less than a year');
  });

  it('uses the real age ranges for the State Pension phases', () => {
    const before = show();
    expect(before.row('Before State Pension')).toContain('age 67 → 68');
    expect(before.row('With State Pension')).toContain('age 68 → 90');
    cleanup();
    const after = show({ retirementAge: 70 });
    expect(after.row('Before State Pension')).toBeUndefined();
    expect(after.row('With State Pension')).toContain('age 70 → 90');
  });
});
