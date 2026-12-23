# ADR-017: Salaries

Date: 2026-12-23
Status: accepted (owner answered "All yes, build it" to the four points below on 2026-12-23)

## Context

The team was in the system and their pay was not. Salaries were typed into
Expenses by hand, with no payslip, no record of advances, and PAYE and NSSF
worked out somewhere else.

## Decision

1. **Pay** (owner): a fixed monthly amount a person, with a box for extras such
   as commission. A person is a staff account, or a name for someone who does
   not sign in. Outside technicians are left out: they are paid per job.
2. **Advances** (owner): recorded when given and taken off the next pay. What is
   still to come off is added up from the records, never stored.
3. **PAYE and NSSF** (owner): worked out, and switched on per person. Offered
   only where the home currency is UGX.
4. **One "Pay salaries" step a month** (owner), which records the expenses and
   makes payslips. Nothing here sends money.
5. **No ledger rules of its own.** Paying writes ordinary SALARIES expenses
   (`lib/payroll/pay.ts`), so profit, cash, payables, the stock books and salary
   privacy apply as they stand: an advance and a person's pay as paid, PAYE and
   NSSF as owed, one of each per branch, due the 15th of the next month.
   Together they come to the whole pay plus the business's own 10% NSSF.
6. Those expenses are edited, voided and deleted only from Salaries
   (`refuseSalariesExpense`). Paying the PAYE and NSSF owed is done in Expenses
   or Payables like any other bill.
7. **Undo is per person.** It voids their pay and takes their part off the PAYE
   and NSSF owed. Once either has been paid on, is in closed books, or was
   carried into the stock books when they opened, it is refused and the correction goes in their next pay.
8. Administrators set pay and pay it (`can.managePay`). Someone given salaries
   (ADR-016) looks, and downloads payslips unless downloads are off.

## The rates

`lib/payroll/calculate.ts`, resident monthly PAYE from 1 July 2026: nothing to
335,000; 20% to 410,000; 25% to 485,000; 30% above; 10% more above 10,000,000.
NSSF 5% from the person and 10% from the business on the whole pay. The
person's NSSF does not lower the pay PAYE is worked out on. A change of rates
is a new dated table there; payslips keep the figures they were paid with.

- https://taxsummaries.pwc.com/uganda/individual/taxes-on-personal-income
- https://www.rsm.global/uganda/sites/default/files/media/Uganda%20Resources%20Page/RSMEA_Uganda%20Tax%20Guide%202026-27.pdf
- https://work.co.ug/guides/how-to-calculate-paye-uganda

## Consequences

- An advance is a cost on the day it is given, not in the month it comes off.
- Months before July 2026 cannot be paid here: the rates were different.
- Left out: Local Service Tax, non-resident PAYE, benefits in kind, overtime,
  leave, and staff opening their own payslips.
- Salaries already typed into Expenses are not turned into payslips. The month's
  page warns when there are some, so nobody is counted twice.
