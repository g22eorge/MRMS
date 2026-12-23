/**
 * What comes off one month's pay in Uganda (ADR-017). Pure, so the pay page
 * shows the same figures the server records.
 *
 * PAYE: resident individuals, Income Tax (Amendment) Act 2026, from 1 July
 * 2026. It is worked out on the whole pay: the person's own NSSF does not
 * lower it. NSSF: 5% from the person and 10% from the business, on the whole
 * pay. Checked 2026-12-23 against PwC, RSM and Pulse Uganda (see the ADR).
 */

type Band = { over: number; rate: number };

/** Each set of monthly bands, newest first. A new rate is a new entry here, never an edit. */
const PAYE_BANDS: { from: string; bands: Band[] }[] = [
  {
    from: "2026-07",
    bands: [
      { over: 335_000, rate: 0.2 },
      { over: 410_000, rate: 0.25 },
      { over: 485_000, rate: 0.3 },
      { over: 10_000_000, rate: 0.4 },
    ],
  },
];

/** The first month pay can be recorded for: the rates before it are not kept. */
export const FIRST_PAY_MONTH = PAYE_BANDS[PAYE_BANDS.length - 1].from;

export const NSSF_EMPLOYEE_RATE = 0.05;
export const NSSF_EMPLOYER_RATE = 0.1;

/** PAYE and NSSF are Ugandan, so they are offered only where the books are in shillings. */
export const hasUgandaTaxes = (baseCurrency: string) => baseCurrency === "UGX";

/** PAYE on one month's pay, to the shilling. */
export function payeFor(gross: number, month: string): number {
  const set = PAYE_BANDS.find((s) => s.from <= month);
  if (!set) throw new Error(`No PAYE rates for ${month}.`);
  let tax = 0;
  set.bands.forEach((band, i) => {
    const top = set.bands[i + 1]?.over ?? Infinity;
    tax += Math.max(0, Math.min(gross, top) - band.over) * band.rate;
  });
  return Math.round(tax);
}

export type PayInput = {
  month: string;
  basicPay: number;
  extraPay: number;
  paye: boolean;
  nssf: boolean;
  /** What to take back now. The most that can be is `advanceLimit`. */
  advanceTaken: number;
};

export type PayResult = {
  gross: number;
  paye: number;
  nssfEmployee: number;
  nssfEmployer: number;
  /** Pay after tax and NSSF: the most an advance can take back this month. */
  advanceLimit: number;
  net: number;
  /** What the month costs the business: the pay and its own NSSF. */
  cost: number;
};

const cents = (n: number) => Math.round(n * 100) / 100;

export function calculatePay(input: PayInput): PayResult {
  const gross = cents(input.basicPay + input.extraPay);
  const paye = input.paye ? payeFor(gross, input.month) : 0;
  const nssfEmployee = input.nssf ? Math.round(gross * NSSF_EMPLOYEE_RATE) : 0;
  const nssfEmployer = input.nssf ? Math.round(gross * NSSF_EMPLOYER_RATE) : 0;
  const advanceLimit = cents(gross - paye - nssfEmployee);
  return {
    gross, paye, nssfEmployee, nssfEmployer, advanceLimit,
    net: cents(advanceLimit - input.advanceTaken),
    cost: cents(gross + nssfEmployer),
  };
}
