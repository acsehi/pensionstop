/**
 * UK DC Pension "Stop Contributing" Calculator
 *
 * All calculations run in real terms (today's money) using the real growth rate
 * r = (1 + nominal growth) / (1 + inflation) − 1. Retirement is modelled year by year,
 * with withdrawals taken at the end of each year.
 *
 * "Income" means gross (before-tax) retirement income: pension withdrawals plus the
 * State Pension, when included. The State Pension reduces what the pot has to fund.
 *
 * Rules and rates are for the 2026/27 tax year (England, Wales and Northern Ireland).
 */

export const TAX_YEAR = '2026/27';

// Higher-rate threshold (Personal Allowance + basic-rate band). Frozen in cash terms until
// 5 April 2031, so it falls in real terms until then; assumed to rise with inflation afterwards.
export const HIGHER_RATE_THRESHOLD = 50_270;
export const THRESHOLD_FREEZE_END = new Date(2031, 3, 6);

// Lump Sum Allowance: lifetime cap on tax-free cash. Fixed in cash terms (not index-linked).
export const TAX_FREE_LUMP_SUM = 268_275;
export const MAX_TAX_FREE_PCT = 25;

// Normal minimum pension age: 55, rising to 57 from 6 April 2028.
export const NMPA_RISE_DATE = new Date(2028, 3, 6);

// Full new State Pension (2026/27). Assumed to rise with inflation → constant in real terms.
export const STATE_PENSION_WEEKLY = 241.3;
export const STATE_PENSION_ANNUAL = STATE_PENSION_WEEKLY * 52; // £12,547.60/yr

const MS_PER_YEAR = 365.25 * 24 * 60 * 60 * 1000;
const yearsBetween = (from, to) => (to - from) / MS_PER_YEAR;

/**
 * State Pension age under current legislation, using the latest birth date consistent with
 * `currentAge` (the conservative choice). Transitional cohorts are rounded up to a whole year:
 *   born before 6 Apr 1960 → 66 · 6 Apr 1960 – 5 Apr 1977 → 67 · on/after 6 Apr 1977 → 68
 */
export function statePensionAge(currentAge, now = new Date()) {
  const latestBirthDate = new Date(now.getFullYear() - currentAge, now.getMonth(), now.getDate());
  if (latestBirthDate < new Date(1960, 3, 6)) return 66;
  if (latestBirthDate < new Date(1977, 3, 6)) return 67;
  return 68;
}

/** Normal minimum pension age at the planned retirement date: 55, or 57 from 6 April 2028. */
export function minimumPensionAge(currentAge, retirementAge, now = new Date()) {
  const retirementDate = new Date(now.getTime() + (retirementAge - currentAge) * MS_PER_YEAR);
  return retirementDate < NMPA_RISE_DATE ? 55 : 57;
}

/**
 * Present value of an annuity paying `annualAmount` at the end of each year for `years`.
 * Handles growthRate === 0 as linear (annualAmount * years).
 */
export function presentValueOfAnnuity(annualAmount, growthRate, years) {
  if (years <= 0) return 0;
  if (growthRate === 0) return annualAmount * years;
  return annualAmount * (1 - Math.pow(1 + growthRate, -years)) / growthRate;
}

/** Present value of `payments[k]` paid at the end of year k + 1. */
function presentValue(payments, r) {
  return payments.reduce((pv, amount, k) => pv + amount / Math.pow(1 + r, k + 1), 0);
}

/**
 * Age (fractional) at which a pot starting at `startAge` can no longer fund
 * `withdrawalAt(age)`, or Infinity if it lasts beyond `maxAge`.
 */
function depletionAge(pot, startAge, r, withdrawalAt, maxAge = 200) {
  for (let age = startAge; age < maxAge; age++) {
    const available = pot * (1 + r);
    const withdrawal = withdrawalAt(age);
    if (withdrawal > 0 && available < withdrawal * (1 - 1e-9)) {
      return age + Math.max(0, available) / withdrawal;
    }
    pot = available - withdrawal;
  }
  return Infinity;
}

/** Year-by-year pot size (real terms), taking the lump sum and withdrawals from retirement. */
function potSeries({ startAge, endAge, startPot, retirementAge, lumpSum, r, withdrawalAt }) {
  const series = [];
  let pot = startPot;
  for (let age = startAge; age <= endAge; age++) {
    series.push({ age, pot: Math.max(0, pot) });
    if (age === retirementAge) pot -= lumpSum;
    pot = Math.max(0, pot * (1 + r) - (age >= retirementAge ? withdrawalAt(age) : 0));
  }
  return series;
}

/**
 * Calculate the results for the pension stop-contributing calculator.
 *
 * @param {object} inputs
 * @param {number} inputs.currentAge
 * @param {number} inputs.currentPot       - current pot size in £
 * @param {number} inputs.retirementAge
 * @param {number} inputs.targetAge        - age at which the pot should run out
 * @param {number} inputs.annualDrawdown   - desired annual income before tax, in today's £,
 *                                           including the State Pension when included
 * @param {number} inputs.growthRatePct    - nominal annual growth after fees (e.g. 5 for 5%)
 * @param {number} inputs.inflationPct     - annual inflation (e.g. 2.5 for 2.5%)
 * @param {number} inputs.lumpSumPct       - 0–25: % of pot taken as tax-free cash at retirement
 * @param {boolean} inputs.includeStatePension - whether to factor in the State Pension
 * @param {Date}   [inputs.now]            - today's date (for date-dependent rules)
 *
 * @returns {object} calculation results
 */
export function calculatePensionStop({
  currentAge,
  currentPot,
  retirementAge,
  targetAge,
  annualDrawdown,
  growthRatePct,
  inflationPct = 0,
  lumpSumPct = 0,
  includeStatePension = true,
  now = new Date(),
}) {
  const r_nominal = growthRatePct / 100;
  const inflation = inflationPct / 100;
  // All calculations in real terms (today's money)
  const r = (1 + r_nominal) / (1 + inflation) - 1;
  const p = lumpSumPct / 100;
  const yearsToRetirement = retirementAge - currentAge;
  const yearsInRetirement = targetAge - retirementAge;
  const inflationFactor = Math.pow(1 + inflation, yearsToRetirement);
  const discountToToday = (amountAtRetirement) =>
    amountAtRetirement / Math.pow(1 + r, yearsToRetirement);

  // --- Rules over time, in today's money ---
  const spAge = statePensionAge(currentAge, now);
  const statePension = includeStatePension ? STATE_PENSION_ANNUAL : 0;
  const statePensionAt = (age) => (includeStatePension && age >= spAge ? STATE_PENSION_ANNUAL : 0);

  const frozenYears = Math.max(0, yearsBetween(now, THRESHOLD_FREEZE_END));
  const thresholdAt = (age) =>
    HIGHER_RATE_THRESHOLD / Math.pow(1 + inflation, Math.min(age - currentAge, frozenYears));

  // The Lump Sum Allowance is fixed in cash terms, so it is worth less in today's money by retirement.
  const lumpSumCap = TAX_FREE_LUMP_SUM / inflationFactor;

  /** Split a pot at retirement into upfront tax-free cash and the drawdown pot. */
  function splitPot(total) {
    const lumpSum = Math.min(p * total, lumpSumCap);
    return { total, lumpSum, drawdownPot: total - lumpSum };
  }

  /** Total pot at retirement whose drawdown pot (after any lump sum) equals `drawdownPot`. */
  function totalForDrawdownPot(drawdownPot) {
    if (!Number.isFinite(drawdownPot)) return Infinity;
    const uncapped = drawdownPot / (1 - p);
    return p * uncapped <= lumpSumCap ? uncapped : drawdownPot + lumpSumCap;
  }

  /**
   * Smallest pot at retirement whose drawdown pot funds `withdrawalsFor(lumpSum)` (one amount
   * per retirement year) until the target age. Solved by bisection because the lump sum, and
   * the tax-free allowance left after it, depend on the pot size.
   */
  function solvePot(withdrawalsFor) {
    const shortfall = (total) => {
      const { lumpSum, drawdownPot } = splitPot(total);
      return presentValue(withdrawalsFor(lumpSum), r) - drawdownPot;
    };
    let lo = 0;
    let hi = 0; // stays 0 when the State Pension covers everything
    if (shortfall(0) > 0) {
      hi = 1;
      while (shortfall(hi) > 0 && hi < 1e15) hi *= 2;
      for (let i = 0; i < 80; i++) {
        const mid = (lo + hi) / 2;
        if (shortfall(mid) > 0) lo = mid;
        else hi = mid;
      }
    }
    const split = splitPot(hi);
    return { ...split, withdrawals: withdrawalsFor(split.lumpSum) };
  }

  const retirementAges = Array.from({ length: yearsInRetirement }, (_, k) => retirementAge + k);
  const desiredWithdrawalAt = (age) => Math.max(0, annualDrawdown - statePensionAt(age));

  // Tax-free cash not taken upfront makes this share of each withdrawal tax-free, until the
  // Lump Sum Allowance is used up. After that withdrawals are fully taxable.
  const spreadTaxFreeShare = (MAX_TAX_FREE_PCT / 100 - p) / (1 - p);

  /**
   * Year-by-year withdrawals: the desired amount, limited to what keeps taxable income (taxable
   * part of the withdrawal + State Pension) within the basic-rate band.
   */
  function basicRatePlan(lumpSum) {
    let allowance = TAX_FREE_LUMP_SUM - lumpSum * inflationFactor; // in cash terms
    return retirementAges.map((age) => {
      const priceLevel = Math.pow(1 + inflation, age - currentAge);
      const taxFreeLeft = Math.max(0, allowance) / priceLevel;
      const taxableRoom = Math.max(0, thresholdAt(age) - statePensionAt(age));
      const withdrawal = Math.min(
        desiredWithdrawalAt(age),
        taxableRoom / (1 - spreadTaxFreeShare),
        taxableRoom + taxFreeLeft,
      );
      const taxFree = Math.min(spreadTaxFreeShare * withdrawal, taxFreeLeft);
      allowance -= taxFree * priceLevel;
      return { age, withdrawal, taxFree };
    });
  }

  // --- Criterion 1: Sufficiency — fund the desired income every year until the target age ---
  const sufficiency = solvePot(() => retirementAges.map(desiredWithdrawalAt));

  // --- Criterion 2: 40% tax band — never withdraw more than keeps you in the basic-rate band ---
  const plan = solvePot((lumpSum) => basicRatePlan(lumpSum).map((year) => year.withdrawal));

  const incomePlan = basicRatePlan(plan.lumpSum).map(({ age, withdrawal, taxFree }) => {
    const sp = statePensionAt(age);
    return {
      age,
      withdrawal,
      taxFree,
      statePension: sp,
      income: withdrawal + sp,
      taxableIncome: withdrawal - taxFree + sp,
      threshold: thresholdAt(age),
      capped: withdrawal < desiredWithdrawalAt(age) - 0.01,
    };
  });
  const firstCappedYear = incomePlan.find((year) => year.capped);
  const taxBreachesThreshold = firstCappedYear !== undefined;
  const triggeringCriterion = taxBreachesThreshold ? 'tax' : 'sufficiency';
  const effectiveIncomeFirstYear = incomePlan[0]?.income ?? 0;

  // Nothing is left to spread once the upfront lump sum uses the whole allowance.
  const taxFreeShare = lumpSumCap - plan.lumpSum > 0.01 ? spreadTaxFreeShare : 0;
  // First age at which the allowance no longer covers the full tax-free share.
  const taxFreeCashEndAge =
    taxFreeShare > 0
      ? (incomePlan.find((year) => year.taxFree < taxFreeShare * year.withdrawal - 0.01)?.age ?? null)
      : null;

  const planWithdrawalAt = (age) => plan.withdrawals[age - retirementAge] ?? desiredWithdrawalAt(age);

  // Sanity check: the planned drawdown pot should run out at the target age.
  const actualDepletionAge = depletionAge(plan.drawdownPot, retirementAge, r, planWithdrawalAt);

  // --- Effective target, and the moving target before retirement ---
  const effectivePotAtRetirement = plan.total;
  const stopPotToday = discountToToday(effectivePotAtRetirement);
  const alreadyAtTarget = currentPot >= stopPotToday;
  // The target grows at the real rate r each year you keep contributing.
  const targetMilestones = [5, 10]
    .map((n) => currentAge + n)
    .filter((age) => age < retirementAge)
    .map((age) => ({ age, pot: effectivePotAtRetirement / Math.pow(1 + r, retirementAge - age) }));

  // --- Current pot, if contributions stopped today ---
  const projectedPotAtRetirement = currentPot * Math.pow(1 + r, yearsToRetirement);
  const projected = splitPot(projectedPotAtRetirement);
  const depletionAgeCurrentPot = depletionAge(projected.drawdownPot, retirementAge, r, desiredWithdrawalAt);

  // --- Perpetuity pot (infinite drawdown) ---
  // Funds the full income until State Pension age, then the reduced withdrawal forever.
  const yearsBeforeStatePension = includeStatePension ? Math.max(0, spAge - retirementAge) : 0;
  const perpetualWithdrawal = desiredWithdrawalAt(retirementAge + yearsBeforeStatePension);
  const infiniteDrawdownPot =
    r > 0
      ? presentValueOfAnnuity(annualDrawdown, r, yearsBeforeStatePension) +
        perpetualWithdrawal / r / Math.pow(1 + r, yearsBeforeStatePension)
      : Infinity;
  const infinitePotAtRetirement = totalForDrawdownPot(infiniteDrawdownPot);
  const infinitePotToday = discountToToday(infinitePotAtRetirement);

  // --- Chart series (real terms) ---
  const targetSeries = potSeries({
    startAge: currentAge,
    endAge: targetAge,
    startPot: stopPotToday,
    retirementAge,
    lumpSum: plan.lumpSum,
    r,
    withdrawalAt: planWithdrawalAt,
  });
  const currentSeriesEndAge =
    depletionAgeCurrentPot === Infinity
      ? targetAge
      : Math.min(Math.ceil(depletionAgeCurrentPot), targetAge + 5);
  const currentSeries = potSeries({
    startAge: currentAge,
    endAge: currentSeriesEndAge,
    startPot: currentPot,
    retirementAge,
    lumpSum: projected.lumpSum,
    r,
    withdrawalAt: desiredWithdrawalAt,
  });

  return {
    yearsToRetirement,
    yearsInRetirement,
    r, // real growth rate
    r_nominal,
    inflation,

    // State Pension
    includeStatePension,
    statePension,
    statePensionAge: spAge,
    phase1Years: retirementAges.filter((age) => statePensionAt(age) === 0).length,
    phase2Years: retirementAges.filter((age) => statePensionAt(age) > 0).length,

    // Criterion 1
    sufficiencyPotAtRetirement: sufficiency.total,
    sufficiencyPotToday: discountToToday(sufficiency.total),
    sufficiencyLumpSum: sufficiency.lumpSum,

    // Criterion 2
    taxBreachesThreshold,
    firstTaxCappedAge: firstCappedYear?.age ?? null,
    firstTaxCappedIncome: firstCappedYear?.income ?? null,
    thresholdAtRetirement: thresholdAt(retirementAge),
    taxFreeShare,
    taxFreeCashEndAge, // null if the allowance lasts to the target age

    // Effective target
    effectivePotAtRetirement,
    triggeringCriterion,
    incomePlan,

    // Lump sum
    lumpSumPct,
    lumpSumAmount: plan.lumpSum,
    lumpSumCapped: p > 0 && p * plan.total > lumpSumCap,
    drawdownPotAtRetirement: plan.drawdownPot,

    // Depletion ages
    targetAge,
    actualDepletionAge,
    depletionAgeCurrentPot,

    // Stop pot in today's money
    stopPotToday,
    targetMilestones,

    // Current trajectory
    projectedPotAtRetirement,
    projectedLumpSum: projected.lumpSum,

    // Nominal (future £) at retirement
    nominalPotAtRetirement: effectivePotAtRetirement * inflationFactor,
    nominalProjectedPotAtRetirement: projectedPotAtRetirement * inflationFactor,
    nominalIncomeFirstYear: effectiveIncomeFirstYear * inflationFactor,
    nominalThresholdAtRetirement: thresholdAt(retirementAge) * inflationFactor,
    nominalLumpSumAmount: plan.lumpSum * inflationFactor,

    // Perpetuity (infinite drawdown) pot
    infinitePotAtRetirement,
    infinitePotToday,

    // Chart series (real terms)
    targetSeries,
    currentSeries,

    // Final recommendation
    alreadyAtTarget,
  };
}
