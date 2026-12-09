import { useState, type ReactNode } from 'react';
import { formatMoney } from '../lib/money';
import type { BudgetSummary, CategoryShare, Totals } from '../lib/summary';
import type { CategoryType } from '../types';

// ---------- Totals strip ----------

interface StripProps {
  totals: Totals;
  currency: string;
  /** Finishes the sentence under the bar, for example "this month" or "in 2026". */
  period: string;
  /** The month's budget figures. Left out for periods that have no budget, such as a year. */
  budget?: BudgetSummary;
  onBudget?: () => void;
}

/**
 * Income, spending and net for a period. The bar under them shows how much of
 * the income was spent and how much is left.
 */
export function TotalsStrip({ totals, currency, period, budget, onBudget }: StripProps) {
  const { income, expense, net } = totals;
  const share = income > 0 ? Math.min(1, expense / income) : 0;

  let note: ReactNode;
  if (income === 0 && expense === 0) note = `Nothing recorded ${period} yet.`;
  else if (income === 0) note = `No income recorded ${period}.`;
  else if (expense > income) {
    note = (
      <>
        Spent <strong className="num">{formatMoney(expense - income, currency)}</strong> more than came in {period}.
      </>
    );
  } else {
    note = (
      <>
        Spent <strong className="num">{Math.round(share * 100)}%</strong> of what came in {period}.
      </>
    );
  }

  return (
    <div className="strip">
      <dl>
        <div>
          <dt>Income</dt>
          <dd className="num is-in">{formatMoney(income, currency)}</dd>
        </div>
        <div>
          <dt>Spending</dt>
          <dd className="num is-out">{formatMoney(expense, currency)}</dd>
        </div>
        <div>
          <dt>Net</dt>
          <dd className={`num${net < 0 ? ' is-out' : ''}`}>{formatMoney(net, currency)}</dd>
        </div>
      </dl>
      {income > 0 && (
        <div className="flow" aria-hidden="true">
          {expense > 0 && <i className="flow-out" style={{ width: `${share * 100}%` }} />}
          {expense < income && <i className="flow-in" />}
        </div>
      )}
      <p className="flow-note">{note}</p>
      {budget && onBudget && <BudgetLine budget={budget} currency={currency} onBudget={onBudget} />}
    </div>
  );
}

/**
 * The budget for the month on screen: what is left, a bar for the share used,
 * and the figures behind it. Tapping it opens the budget form.
 */
function BudgetLine(props: { budget: BudgetSummary; currency: string; onBudget: () => void }) {
  const { budget, currency, onBudget } = props;
  if (budget.budget === null || budget.left === null) {
    return (
      <button type="button" className="link-btn budget-set" onClick={onBudget}>
        Set a budget
      </button>
    );
  }
  const used = Math.min(1, Math.max(0, budget.counted / budget.budget));
  const money = (minor: number) => formatMoney(minor, currency);

  return (
    <button
      type="button"
      className="budget"
      data-over={budget.over || undefined}
      onClick={onBudget}
      aria-label={`Budget ${money(budget.budget)}, ${money(budget.left)} left${budget.over ? ', over budget' : ''}. Change budget`}
    >
      <span className="budget-head">
        <span>Budget</span>
        <span className={`budget-left num${budget.over ? ' is-out' : ''}`}>{money(budget.left)} left</span>
      </span>
      <span className="budget-track" aria-hidden="true">
        {used > 0 && <i style={{ width: `${used * 100}%` }} />}
      </span>
      <span className="budget-note">
        {budget.over && <strong>Over budget. </strong>}
        <span className="num">{money(budget.counted)}</span> used of <span className="num">{money(budget.budget)}</span>.
        {budget.refunds !== 0 && (
          <>
            {' '}
            Spending <span className="num">{money(budget.spending)}</span>, less{' '}
            <span className="num">{money(budget.refunds)}</span> in refunds.
          </>
        )}
      </span>
    </button>
  );
}

// ---------- Bars over time ----------

export interface BarItem {
  key: string;
  /** Short text under the bar. Empty hides the tick. */
  tick: string;
  /** Full name of the period, for the readout and screen readers. */
  name: string;
  value: number;
}

interface BarsProps {
  items: BarItem[];
  type: CategoryType;
  currency: string;
  /** Shown while no bar is selected. */
  idle: ReactNode;
  /** Label and action for the link beside a selected bar. */
  openLabel?: string;
  onOpen?: (key: string) => void;
}

/** One bar per day or month. Tapping or hovering a bar shows its amount above the chart. */
export function TimeBars({ items, type, currency, idle, openLabel, onOpen }: BarsProps) {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const max = Math.max(0, ...items.map((item) => item.value));
  const active = items.find((item) => item.key === activeKey);

  return (
    <div className="chart">
      <p className="readout" aria-live="polite">
        {active ? (
          <>
            <span>
              {active.name}: <strong className="num">{formatMoney(active.value, currency)}</strong>
            </span>
            {onOpen && openLabel && (
              <button type="button" className="link-btn" onClick={() => onOpen(active.key)}>
                {openLabel}
              </button>
            )}
          </>
        ) : (
          <span className="soft">{idle}</span>
        )}
      </p>
      <div className="bars" data-type={type} onMouseLeave={() => setActiveKey(null)}>
        {items.map((item) => (
          <button
            key={item.key}
            type="button"
            className="bar"
            aria-pressed={item.key === activeKey}
            aria-label={`${item.name}, ${formatMoney(item.value, currency)}`}
            onMouseEnter={() => setActiveKey(item.key)}
            onFocus={() => setActiveKey(item.key)}
            onClick={() => setActiveKey(item.key)}
          >
            {item.value > 0 && <i style={{ height: `max(3px, ${(item.value / max) * 100}%)` }} />}
          </button>
        ))}
      </div>
      <div className="axis" aria-hidden="true">
        {items.map((item) => (
          <span key={item.key}>{item.tick}</span>
        ))}
      </div>
    </div>
  );
}

// ---------- Ranked categories ----------

interface RankProps {
  rows: CategoryShare[];
  type: CategoryType;
  currency: string;
}

/** Categories from largest to smallest, each with its amount and share of the total. */
export function RankList({ rows, type, currency }: RankProps) {
  const max = rows[0]?.total ?? 0;
  return (
    <ul className="list" data-type={type}>
      {rows.map((row) => (
        <li key={row.id} className="rank-row">
          <span className="tile emoji" aria-hidden="true">
            {row.icon}
          </span>
          <div>
            <div className="rank-top">
              <span>{row.name}</span>
              <span className="num">{formatMoney(row.total, currency)}</span>
            </div>
            <div className="rank-bottom">
              <span className="rank-track" aria-hidden="true">
                <i style={{ width: `${(row.total / max) * 100}%` }} />
              </span>
              <span className="rank-share num">{Math.round(row.share * 100)}%</span>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
