# Expense tracker

A mobile-first web app for recording spending, income and transfers between your accounts. It runs in the browser, keeps its data on the device, and can write every change to a Google Sheet.

## What it does

- Records spending, income and transfers with an amount, a date and an optional description.
- Classifies each transaction two ways:
  - **Category.** What the money was for, such as Groceries or Salary. Categories are split into spending and income, and each has an icon.
  - **Account.** Where the money moved, such as a bank account, a credit card, cash or an e-wallet. Each account has a type and an opening balance.
- Has four screens in the bottom bar, with the add button between them:
  - **Transactions.** A month of entries under five tabs, each with income, spending and net for the period.
    - **Daily.** The month grouped by day, with each day's income and spending.
    - **Calendar.** A month grid with amounts in each day. Tap a day to list its transactions.
    - **Monthly.** One row per month of the year. Tap a month to open it.
    - **Summary.** Spend per day, the biggest spend, the change against the month before, totals by type of account, and the top categories.
    - **Description.** Entries grouped by description with a count and a net amount, plus a search over descriptions, categories and accounts.
  - **Stats.** Spending or income per day or per month as bars, and categories ranked by amount.
  - **Accounts.** A balance for each account, grouped by type, and a **Move money** button for transfers.
  - **More.** Google Sheets, categories and currency.
- Compares each month's spending with a budget you set, and takes refunds off before comparing.
- Sends each add, edit and delete to a Google Sheet once you connect one.

A transfer moves money between two of your accounts, such as paying a credit card bill from the bank. It changes both balances and counts as neither spending nor income.

## Budget and refunds

- **Budget.** One amount for all spending in a calendar month. Set it from the budget line on the Transactions screen or from the More screen. It repeats every month until you change it, and a change applies from the month on screen onward, so earlier months keep the budget they had. Nothing carries over from one month to the next.
- **What is left.** The Transactions screen shows the budget, the amount left and a bar for the share used. An overspend shows as a negative amount with the words "Over budget". The Monthly tab shows the amount left for each month. The budget never stops you from saving a transaction.
- **Refund category.** An income category can be marked as a refund category, for money a shop or a friend gives back. "Refund" is marked from the start, and you can add your own, such as "Meal refunds". A refund stays in the Income total. The budget takes it off the month's spending.
- **Attached refund.** A refund can be attached to the spending it gives back, from the "Refund of" field or with **Add a refund** in the spending's form. It then comes off the budget in the month of that spending, even when the money arrives later. One spending can hold several refunds and never counts below zero. Deleting the spending keeps its refunds and detaches them.

The Spending total on every screen is unchanged by refunds. Only the budget's figure differs, and the budget line shows the spending, the refunds and the result.

## Run it

Requires Node 22 or newer.

```bash
npm install
npm run dev
```

Open the address Vite prints. To try it on a phone on the same Wi-Fi network, run `npm run dev -- --host` and open the network address.

```bash
npm test         # unit tests, including the Apps Script code against a fake sheet
npm run build    # type-check and build static files into dist/
```

The build is a set of static files with relative paths, so any static host can serve it.

## Connect Google Sheets

The app talks to your sheet through a small Apps Script web app that you deploy from the sheet itself. No Google Cloud project is needed. The More screen walks through the same steps and has a button that copies the script with your secret filled in.

1. Create or open a Google Sheet. Open **Extensions > Apps Script**.
2. Replace the sample code with the script from the app's More screen (**Copy script**). The source is [`apps-script/Code.gs`](apps-script/Code.gs).
3. Choose **Deploy > New deployment**, type **Web app**. Set **Execute as** to **Me** and **Who has access** to **Anyone**. Approve the permission prompt.
4. Paste the web app URL into the More screen and press **Connect spreadsheet**.

The script creates a `Transactions` tab with these columns:

| ID | Date | Type | Category | Account | Account type | To account | Amount | Signed amount | Description | Updated at | Refund of |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |

`Signed amount` is negative for spending, positive for income and zero for a transfer, so a `SUM` over it gives the net. `To account` is filled only for transfers. `Refund of` holds the ID of the spending an attached refund belongs to, and is empty for every other row.

### How the sync behaves

- Every change goes into an outbox saved in the browser, then to the sheet. If the sheet cannot be reached, the change waits. The app retries when the page loads, when the connection returns, and every 30 seconds.
- The button in the top bar of the Transactions screen shows the state: synced, syncing, or how many changes are waiting.
- Connecting to an empty sheet sends everything already in the app.
- **Send everything to the sheet** replaces the sheet's rows with the app's data. **Load everything from the sheet** replaces the app's data with the sheet's rows.
- Renaming a category or account updates the rows that use it.

### Limits to know about

- Data lives in each browser's local storage. A phone and a computer each hold their own copy. To move data between them, connect both to the same sheet and use **Load everything from the sheet**. Changes typed directly into the sheet reach the app only through that button.
- "Who has access: Anyone" means the web app URL accepts requests without a Google sign-in. The script rejects any request that lacks the secret built into your copy of it. Treat the URL and the secret like a password.
- Account balances are the opening balance plus what the app has recorded. Opening balances stay in the browser and are not written to the sheet.
- Budgets and refund category marks stay in the browser and are not written to the sheet. A second device has no budget until you set one there. A refund category you added arrives from the sheet as a refund category only if it holds an attached refund. Otherwise you mark it again on that device.
- Amounts have two decimal places. The currency setting changes the symbol shown, not the numbers.

## Try the sync without a Google account

```bash
npm run mock-sheet
```

This runs `apps-script/Code.gs` against an in-memory sheet at `http://localhost:8787/exec` with the secret `dev-secret`. The dev build of the app accepts that address. `GET http://localhost:8787/rows` shows what the sheet holds.

## Project layout

```
apps-script/Code.gs      The script that runs inside the Google Sheet
src/lib/                 Dates, money, summaries, storage and sync. No UI code.
src/lib/store.ts         All app data, saving, and the outbox for the sheet
src/screens/             Transactions (five tabs), Stats, Accounts and More
src/components/          Totals strip with the budget line, charts, transaction list, forms
GLOSSARY.md              The words the app and its code use, such as Budget and Refund
docs/agents/             Where issues live and how agent skills should read this repo
tests/                   Unit tests and the fake Apps Script environment
```
