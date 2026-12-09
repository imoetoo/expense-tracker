# Expense tracker

The language of a personal money record: what a person spent, received and moved between their own accounts, and how that compares with what they planned to spend.

## Language

### Transactions

**Transaction**:
One recorded movement of money on one date. It is exactly one of spending, income or a transfer.
_Avoid_: Entry, record, item

**Spending**:
Money paid for something, counted on the date of the purchase whichever account paid for it. A purchase on a credit card is spending on the day of the purchase, not on the day the card bill is paid.
_Avoid_: Expense, cost, outgoing

**Income**:
Money received, such as pay, interest or a refund.
_Avoid_: Earnings, incoming

**Refund**:
Income that gives back money the person spent earlier, such as a shop returning the price of a product or a friend repaying their share of a bill. A refund is classified as income and is taken off the spending counted against a budget. It can be attached to the one spending transaction it gives back.
_Avoid_: Money back, reimbursement, repayment, return

**Attached refund**:
A refund attached to one spending transaction. It counts against the budget month of that spending, whichever month the money arrived in.
_Avoid_: Tagged refund, linked refund, nested refund

**Refund category**:
An income category whose transactions are refunds, such as "Meal refunds" for friends repaying their share of a meal.
_Avoid_: Offset category, special category

**Transfer**:
Money moved between two of the person's own accounts, such as paying a credit card bill from the bank. A transfer is neither spending nor income.
_Avoid_: Payment, move

**Category**:
What a transaction was for, such as Groceries or Salary. A category belongs to either spending or income.
_Avoid_: Tag, label, type

**Description**:
Free text on a transaction that says what it was, such as which friends repaid a meal.
_Avoid_: Remarks, note, memo

**Account**:
Where the money sits or is owed, such as a bank account, a credit card or cash.
_Avoid_: Wallet, source

### Budgets

**Budget**:
The one amount a person plans to spend at most, across all categories, in one budget month. It stays the same from month to month until the person changes it. A change applies from one budget month onward and leaves earlier months as they were. A budget informs without ever stopping a transaction from being recorded.
_Avoid_: Limit, cap, allowance, target

**Budget month**:
One calendar month, from its first day to its last. Each budget month starts with the full budget, so nothing left over or overspent moves into the next one.
_Avoid_: Period, cycle, pay month

**Counted spending**:
The spending in a budget month, less the refunds attached to that spending and less the unattached refunds that arrived in that month. It is the amount compared with the budget, and a single spending transaction never counts below zero.
_Avoid_: Net spending, actual spending, budget spending

**Left**:
The budget minus the counted spending of that budget month. It is negative when the person has overspent.
_Avoid_: Remaining, balance, available

**Overspend**:
The amount by which the counted spending of a budget month exceeds the budget, shown as a negative amount left.
_Avoid_: Deficit, overdraft, excess
