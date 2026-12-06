-- The currency pickers now offer only the currencies a business has switched
-- on (Settings, Currencies). Until now they offered every currency, so a
-- business may already have records in one it never switched on. This adds
-- each such currency to that business's list, so nothing it already uses
-- disappears from its forms. It only ever adds to the list.
WITH used AS (
  SELECT "orgId", upper(trim("currency")) AS code FROM "Invoice"
  UNION SELECT "orgId", upper(trim("currency")) FROM "Quotation"
  UNION SELECT "orgId", upper(trim("currency")) FROM "Sale"
  UNION SELECT "orgId", upper(trim("currency")) FROM "Payment"
  UNION SELECT "orgId", upper(trim("currency")) FROM "Receipt"
  UNION SELECT "orgId", upper(trim("currency")) FROM "CreditNote"
  UNION SELECT "orgId", upper(trim("currency")) FROM "Refund"
  UNION SELECT "orgId", upper(trim("currency")) FROM "Expense"
  UNION SELECT "orgId", upper(trim("currency")) FROM "SupplierBill"
  UNION SELECT "orgId", upper(trim("currency")) FROM "SupplierPayment"
  UNION SELECT "orgId", upper(trim("currency")) FROM "PurchaseOrder"
  UNION SELECT "orgId", upper(trim("currency")) FROM "BankTransaction"
  UNION SELECT "orgId", upper(trim("currency")) FROM "RecurringInvoice"
),
extra AS (
  SELECT u."orgId", string_agg(u.code, ',' ORDER BY u.code) AS codes
  FROM used u
  JOIN "Organization" o ON o."id" = u."orgId"
  WHERE u.code ~ '^[A-Z]{3}$'
    AND u.code <> upper(trim(o."baseCurrency"))
    AND NOT (u.code = ANY (string_to_array(upper(replace(o."supportedCurrencies", ' ', '')), ',')))
  GROUP BY u."orgId"
)
UPDATE "Organization" o
SET "supportedCurrencies" = CASE
  WHEN trim(o."supportedCurrencies") = '' THEN upper(trim(o."baseCurrency")) || ',' || e.codes
  ELSE o."supportedCurrencies" || ',' || e.codes
END
FROM extra e
WHERE o."id" = e."orgId";
