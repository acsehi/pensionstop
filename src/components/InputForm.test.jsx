// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import InputForm from './InputForm';

const VALID = {
  currentAge: '40',
  currentPot: '100000',
  retirementAge: '67',
  targetAge: '90',
  annualDrawdown: '30000',
  growthRatePct: '5',
  inflationPct: '2.5',
};

function submit(overrides = {}, beforeSubmit = () => {}) {
  const onCalculate = vi.fn();
  const { container } = render(<InputForm onCalculate={onCalculate} />);
  for (const [id, value] of Object.entries({ ...VALID, ...overrides })) {
    fireEvent.change(container.querySelector(`#${id}`), { target: { value } });
  }
  beforeSubmit(container);
  fireEvent.click(screen.getByRole('button', { name: 'Calculate' }));
  const errors = screen.queryAllByRole('alert').map((el) => el.id.replace('-error', ''));
  return { onCalculate, errors, container };
}

// The minimum pension age check depends on today's date.
beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 29) }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('InputForm', () => {
  it('passes valid inputs on as numbers, with a blank lump sum as 0%', () => {
    const { onCalculate, errors } = submit();
    expect(errors).toEqual([]);
    expect(onCalculate).toHaveBeenCalledExactlyOnceWith({
      currentAge: 40,
      currentPot: 100_000,
      retirementAge: 67,
      targetAge: 90,
      annualDrawdown: 30_000,
      growthRatePct: 5,
      inflationPct: 2.5,
      lumpSumPct: 0,
      includeStatePension: true,
    });
  });

  it.each([
    ['a fractional current age', { currentAge: '40.5' }, 'currentAge'],
    ['a fractional retirement age', { retirementAge: '66.5' }, 'retirementAge'],
    ['a fractional target age', { targetAge: '89.5' }, 'targetAge'],
    ['retiring at or before the current age', { currentAge: '67' }, 'retirementAge'],
    ['retiring at 56 after April 2028', { retirementAge: '56' }, 'retirementAge'],
    ['a target age at or before retirement', { targetAge: '67' }, 'targetAge'],
    ['a missing pot', { currentPot: '' }, 'currentPot'],
    ['a zero income', { annualDrawdown: '0' }, 'annualDrawdown'],
    ['inflation at or above growth', { inflationPct: '5' }, 'inflationPct'],
    ['a lump sum above 25%', { lumpSumPct: '26' }, 'lumpSumPct'],
  ])('rejects %s', (_, overrides, field) => {
    const { onCalculate, errors } = submit(overrides);
    expect(errors).toEqual([field]);
    expect(onCalculate).not.toHaveBeenCalled();
  });

  it('rejects a lump sum the browser cannot read instead of treating it as 0%', () => {
    // Browsers report text such as "2e" as an empty value with validity.badInput set.
    const { onCalculate, errors } = submit({}, (container) => {
      const input = container.querySelector('#lumpSumPct');
      Object.defineProperty(input, 'validity', { value: { badInput: true } });
    });
    expect(errors).toEqual(['lumpSumPct']);
    expect(onCalculate).not.toHaveBeenCalled();
  });

  it('shows each unit once', () => {
    const { container } = submit();
    const wrapper = container.querySelector('#growthRatePct').parentElement;
    expect(wrapper.textContent).toBe('%/year');
  });
});
