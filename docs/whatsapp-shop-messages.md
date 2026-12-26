# Duukar's WhatsApp messages to its businesses

The wording to give Meta, from `lib/notifications/shop-messages.ts`. Each is a
utility message in English, from Eagle Info Solutions' number, with the footer
"Duukar, from Eagle Info Solutions". Each is off until it is switched on in the platform
settings, which waits for Meta's approval. A changed wording needs a new name
(`_v2`) and a new approval.

## Account ready

- Name: `duukar_account_ready_v1`
- Goes out: After sign up
- Blanks: {{1}} person, {{2}} business

```
Duukar: your account is ready.

Hello {{1}}, the workspace for {{2}} is open. Please sign in at duukar.com with the email address you gave us.

If anything is not clear, reply to this message and we will help you.
```

## Trial ending

- Name: `duukar_trial_ending_v1`
- Goes out: 14, 7, 3 and 1 days before it ends
- Blanks: {{1}} person, {{2}} business, {{3}} date

```
Duukar: your free trial is close to its end.

Hello {{1}}, the free trial for {{2}} ends on {{3}}. After that day you can read your records, but you cannot add new ones until you choose a plan. The free plan is one of them.

You can choose in Settings, under Billing. Your records stay with you either way.
```

## Trial ended

- Name: `duukar_trial_ended_v1`
- Goes out: The morning after it ends
- Blanks: {{1}} person, {{2}} business, {{3}} date

```
Duukar: your free trial has ended.

Hello {{1}}, the free trial for {{2}} ended on {{3}}. Your records are safe and you can still read them, but you cannot add new ones for now.

Full use comes back when you update your account in Settings, under Billing. Please reply to this message if you need help.
```

## Payment due soon

- Name: `duukar_payment_due_v1`
- Goes out: 7 days and 1 day before the paid time ends
- Blanks: {{1}} person, {{2}} business, {{3}} date

```
Duukar: your subscription is due soon.

Hello {{1}}, the subscription for {{2}} is paid until {{3}}. We do not take money from you automatically, so please pay before that day to keep full use.

You can pay in Settings, under Billing. If you have already paid, thank you, and please ignore this message.
```

## Payment received

- Name: `duukar_payment_received_v1`
- Goes out: When a payment is confirmed
- Blanks: {{1}} person, {{2}} amount, {{3}} business, {{4}} date

```
Duukar: we have received your payment.

Hello {{1}}, thank you. We received {{2}} for {{3}}, and your subscription now runs until {{4}}.

You can see this payment in Settings, under Billing.
```

## Payment failed

- Name: `duukar_payment_failed_v1`
- Goes out: When a payment does not go through
- Blanks: {{1}} person, {{2}} business

```
Duukar: your payment did not go through.

Hello {{1}}, we did not receive the last payment you tried for {{2}}. Please try again in Settings, under Billing.

If the money left your account, reply to this message and we will check it with you.
```

## Payment late

- Name: `duukar_payment_overdue_v1`
- Goes out: The morning after the due date
- Blanks: {{1}} person, {{2}} business, {{3}} date, {{4}} until

```
Duukar: your subscription payment is late.

Hello {{1}}, the subscription for {{2}} was due on {{3}}. You still have full use until {{4}}. After that day you can read your records, but you cannot add new ones until you pay or move to the free plan.

You can do both in Settings, under Billing. If you need more time, please reply and talk to us.
```

## Reading only

- Name: `duukar_read_only_v1`
- Goes out: 7 days after the due date, still unpaid
- Blanks: {{1}} person, {{2}} business

```
Duukar: your workspace is now for reading only.

Hello {{1}}, we have not received the subscription payment for {{2}}. Your records are safe and you can still read them, but you cannot add new ones for now.

Full use comes back when you pay or move to the free plan in Settings, under Billing. Reply here if something is wrong.
```

## Payment returned

- Name: `duukar_payment_returned_v1`
- Goes out: When the payment company takes one back
- Blanks: {{1}} person, {{2}} amount, {{3}} business, {{4}} date

```
Duukar: the payment company returned your payment.

Hello {{1}}, the payment of {{2}} for {{3}} went back, so your subscription now ends on {{4}}.

If you did not ask for this, please reply to this message and we will look into it with you.
```

## Subscription cancelled

- Name: `duukar_plan_cancelled_v1`
- Goes out: When the business cancels
- Blanks: {{1}} person, {{2}} business, {{3}} date

```
Duukar: we have cancelled your subscription, as you asked.

Hello {{1}}, {{2}} keeps full use until {{3}}. After that day you can still read your records.

If you did not ask for this, please reply to this message.
```

## On the free plan

- Name: `duukar_free_plan_v1`
- Goes out: When the business moves to it
- Blanks: {{1}} person, {{2}} business

```
Duukar: you are now on the free plan.

Hello {{1}}, {{2}} has moved to the free plan. It has no end date and there is nothing to pay. Your records stay as they are.

If you did not ask for this, please reply to this message.
```

## Account paused

- Name: `duukar_account_paused_v1`
- Goes out: When you deactivate a business
- Blanks: {{1}} person, {{2}} business

```
Duukar: we have paused your account.

Hello {{1}}, we have paused the account for {{2}}. Your records are safe and you can still read them, but you cannot add new ones.

Please reply to this message, so that we can tell you why and help you open it again.
```

## Account open again

- Name: `duukar_account_open_again_v1`
- Goes out: When you reactivate a business
- Blanks: {{1}} person, {{2}} business

```
Duukar: your account is open again.

Hello {{1}}, you can use {{2}} in full from now. Thank you for your patience.

Please reply to this message if anything does not work as before.
```

## Planned work

- Name: `duukar_planned_work_v1`
- Goes out: When you send it, below
- Blanks: {{1}} person, {{2}} business, {{3}} day, {{4}} from, {{5}} to

```
Duukar: we have work planned on the system.

Hello {{1}}, {{2}} may not open for a short time on {{3}}, between {{4}} and {{5}}. Your records are safe, and you do not need to do anything.

Please reply to this message if you still cannot sign in after that.
```
