import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NextIcon, PrevIcon, SearchIcon } from '../components/Icons';
import { RankList, TotalsStrip } from '../components/Summaries';
import { Day, TxList } from '../components/TxList';
import {
  addMonths,
  daysInMonth,
  formatDay,
  formatMonth,
  formatMonthCompact,
  formatMonthShort,
  monthGrid,
  monthOf,
  monthsOfYear,
  todayISO,
  weekdayLabels,
  withMonth,
  yearOf,
} from '../lib/dates';
import { KIND_ICONS, KIND_LABELS } from '../lib/defaults';
import { formatCompact, formatMoney } from '../lib/money';
import {
  budgetSummary,
  byCategory,
  byDescription,
  byKind,
  groupByDay,
  inMonth,
  onDay,
  search,
  totals,
  totalsBy,
} from '../lib/summary';
import { useAppState } from '../lib/useStore';
import type { AppData, Transaction } from '../types';

export type Tab = 'daily' | 'calendar' | 'monthly' | 'summary' | 'description';

const TABS: { id: Tab; label: string }[] = [
  { id: 'daily', label: 'Daily' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'summary', label: 'Summary' },
  { id: 'description', label: 'Description' },
];

interface Props {
  tab: Tab;
  onTab: (tab: Tab) => void;
  /** The selected day. Its month is the month on screen. */
  date: string;
  onDate: (iso: string) => void;
  onEdit: (tx: Transaction) => void;
  onAdd: () => void;
  onOpenStats: () => void;
  /** Opens the budget form for the month on screen. */
  onBudget: () => void;
  syncChip: ReactNode;
}

export function TransactionsScreen(props: Props) {
  const { tab, onTab, date, onDate, onEdit, onAdd, onOpenStats, onBudget, syncChip } = props;
  const { data } = useAppState();
  const { currency } = data.settings;
  const month = monthOf(date);
  const year = yearOf(date);
  const byYear = tab === 'monthly';
  const monthItems = inMonth(data.transactions, month);
  const yearItems = data.transactions.filter((tx) => tx.date.startsWith(year));
  const [focusSearch, setFocusSearch] = useState(0);

  const step = (direction: 1 | -1) => onDate(addMonths(date, direction * (byYear ? 12 : 1)));
  const openMonth = (ym: string) => {
    onDate(withMonth(date, ym));
    onTab('daily');
  };

  const empty = (
    <div className="empty">
      <span className="emoji" aria-hidden="true">
        🪙
      </span>
      <strong>Nothing in {formatMonth(month)} yet</strong>
      <p>Record what you spend and earn, and this month fills in.</p>
      <button type="button" className="btn btn-gold" onClick={onAdd}>
        Add a transaction
      </button>
    </div>
  );

  return (
    <>
      <header className="top">
        <div className="top-row">
          <div className="period">
            <button
              type="button"
              className="icon-btn"
              onClick={() => step(-1)}
              aria-label={byYear ? 'Previous year' : 'Previous month'}
            >
              <PrevIcon />
            </button>
            <h1 className="period-label">{byYear ? year : formatMonthCompact(month)}</h1>
            <button
              type="button"
              className="icon-btn"
              onClick={() => step(1)}
              aria-label={byYear ? 'Next year' : 'Next month'}
            >
              <NextIcon />
            </button>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Search descriptions"
            onClick={() => {
              onTab('description');
              setFocusSearch((n) => n + 1);
            }}
          >
            <SearchIcon />
          </button>
          {syncChip}
        </div>
        <div className="tabs" role="tablist" aria-label="Views">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              className="tab"
              aria-selected={tab === item.id}
              onClick={() => onTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      <TotalsStrip
        totals={totals(byYear ? yearItems : monthItems)}
        currency={currency}
        period={byYear ? `in ${year}` : month === monthOf(todayISO()) ? 'this month' : `in ${formatMonth(month)}`}
        budget={byYear ? undefined : budgetSummary(data, month)}
        onBudget={onBudget}
      />

      {tab === 'daily' &&
        (monthItems.length
          ? groupByDay(monthItems).map((group) => <Day key={group.date} group={group} onEdit={onEdit} />)
          : empty)}

      {tab === 'calendar' && (
        <CalendarTab date={date} onDate={onDate} onEdit={onEdit} items={monthItems} currency={currency} />
      )}

      {tab === 'monthly' && (
        <MonthlyTab year={year} month={month} items={yearItems} data={data} onOpen={openMonth} />
      )}

      {tab === 'summary' &&
        (monthItems.length ? (
          <SummaryTab month={month} items={monthItems} currency={currency} onOpenStats={onOpenStats} />
        ) : (
          empty
        ))}

      {tab === 'description' && (
        <DescriptionTab month={month} items={monthItems} onEdit={onEdit} focusSignal={focusSearch} />
      )}
    </>
  );
}

// ---------- Calendar ----------

function CalendarTab(props: {
  date: string;
  onDate: (iso: string) => void;
  onEdit: (tx: Transaction) => void;
  items: Transaction[];
  currency: string;
}) {
  const { date, onDate, onEdit, items, currency } = props;
  const today = todayISO();
  const perDay = totalsBy(items, 10);
  const dayItems = onDay(items, date);

  return (
    <>
      <div className="cal">
        <div className="cal-week" aria-hidden="true">
          {weekdayLabels().map((name) => (
            <span key={name}>{name}</span>
          ))}
        </div>
        <div className="cal-grid">
          {monthGrid(monthOf(date)).map((iso, index) => {
            if (!iso) return <div key={`pad-${index}`} className="cal-cell" data-pad />;
            const sums = perDay.get(iso);
            const spoken = [formatDay(iso)];
            if (sums?.income) spoken.push(`received ${formatMoney(sums.income, currency)}`);
            if (sums?.expense) spoken.push(`spent ${formatMoney(sums.expense, currency)}`);
            return (
              <button
                key={iso}
                type="button"
                className="cal-cell"
                aria-pressed={iso === date}
                aria-label={spoken.join(', ')}
                data-today={iso === today || undefined}
                onClick={() => onDate(iso)}
              >
                <span className="cal-num">{Number(iso.slice(8))}</span>
                <span className="cal-sums num">
                  {sums?.income ? <span className="is-in">+{formatCompact(sums.income)}</span> : null}
                  {sums?.expense ? <span className="is-out">−{formatCompact(sums.expense)}</span> : null}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      {dayItems.length ? (
        <Day group={{ date, items: groupByDay(dayItems)[0].items }} onEdit={onEdit} />
      ) : (
        <div className="empty">
          <strong>{formatDay(date)}</strong>
          <p>Nothing recorded on this day. The plus button adds a transaction here.</p>
        </div>
      )}
    </>
  );
}

// ---------- Monthly ----------

function MonthlyTab(props: {
  year: string;
  month: string;
  items: Transaction[];
  data: AppData;
  onOpen: (ym: string) => void;
}) {
  const { year, month, items, data, onOpen } = props;
  const { currency } = data.settings;
  const perMonth = totalsBy(items, 7);
  const months = monthsOfYear(year);
  const max = Math.max(0, ...months.map((ym) => perMonth.get(ym)?.expense ?? 0));

  return (
    <div className="section">
      <ul className="list">
        {[...months].reverse().map((ym) => {
          const sums = perMonth.get(ym);
          const budget = budgetSummary(data, ym);
          const left =
            budget.left === null
              ? ''
              : `${formatMoney(budget.left, currency)} left${budget.over ? ', over budget' : ''}`;
          return (
            <li key={ym}>
              <button
                type="button"
                className="month-row"
                data-current={ym === month || undefined}
                data-quiet={!sums || undefined}
                onClick={() => onOpen(ym)}
                aria-label={
                  sums
                    ? `${formatMonth(ym)}: income ${formatMoney(sums.income, currency)}, spending ${formatMoney(sums.expense, currency)}, net ${formatMoney(sums.net, currency)}${left ? `, ${left}` : ''}`
                    : `${formatMonth(ym)}: nothing recorded`
                }
              >
                <span className="month-name">{formatMonthShort(ym)}</span>
                <span className="month-mid">
                  <span className="month-bar" aria-hidden="true">
                    {sums && sums.expense > 0 && <i style={{ width: `${(sums.expense / max) * 100}%` }} />}
                  </span>
                  {sums && left && (
                    <span className={`month-left num${budget.over ? ' is-out' : ''}`}>{left}</span>
                  )}
                </span>
                {sums ? (
                  <span className="month-sums num">
                    <span className={`month-net${sums.net < 0 ? ' is-out' : ''}`}>
                      {formatMoney(sums.net, currency, 'always')}
                    </span>
                    <span className="is-in">{formatMoney(sums.income, currency)}</span>
                    <span className="is-out">{formatMoney(sums.expense, currency)}</span>
                  </span>
                ) : (
                  <span className="month-sums">No entries</span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ---------- Summary ----------

function SummaryTab(props: { month: string; items: Transaction[]; currency: string; onOpenStats: () => void }) {
  const { month, items, currency, onOpenStats } = props;
  const { data } = useAppState();
  const sums = totals(items);
  const today = todayISO();

  // A month still in progress is averaged over the days so far.
  const days = month === monthOf(today) ? Number(today.slice(8)) : daysInMonth(month);
  const spending = items.filter((tx) => tx.type === 'expense');
  const biggest = [...spending].sort((a, b) => b.amount - a.amount)[0];
  const biggestName =
    biggest && (biggest.description || data.categories.find((c) => c.id === biggest.categoryId)?.name);

  const previousMonth = monthOf(addMonths(`${month}-01`, -1));
  const previous = totals(inMonth(data.transactions, previousMonth)).expense;
  const change = previous > 0 ? (sums.expense - previous) / previous : null;

  const categories = byCategory(items, data.categories, 'expense');
  const kinds = byKind(items, data.accounts);

  return (
    <>
      <div className="section">
        <dl className="facts">
          <div className="fact">
            <dt>Spent per day</dt>
            <dd className="num">{formatMoney(Math.round(sums.expense / days), currency)}</dd>
            <small>
              averaged over {days} {days === 1 ? 'day' : 'days'}
            </small>
          </div>
          <div className="fact">
            <dt>Biggest spend</dt>
            <dd className="num">{biggest ? formatMoney(biggest.amount, currency) : 'None'}</dd>
            <small>{biggest ? biggestName : 'no spending recorded'}</small>
          </div>
          <div className="fact">
            <dt>Against {formatMonthShort(previousMonth)}</dt>
            <dd className="num">
              {change === null
                ? 'No data'
                : `${Math.abs(Math.round(change * 100))}% ${change > 0 ? 'more' : 'less'}`}
            </dd>
            <small>
              {change === null ? 'nothing spent that month' : `${formatMoney(previous, currency)} spent then`}
            </small>
          </div>
          <div className="fact">
            <dt>Transactions</dt>
            <dd className="num">{sums.count}</dd>
            <small>
              {spending.length} spending, {items.filter((tx) => tx.type === 'income').length} income
            </small>
          </div>
        </dl>
      </div>

      {kinds.length > 0 && (
        <div className="section">
          <div className="section-head">
            <h2>By type of account</h2>
          </div>
          <ul className="list">
            {kinds.map((row) => (
              <li key={row.kind} className="pair-row">
                <span className="tile emoji" aria-hidden="true">
                  {KIND_ICONS[row.kind]}
                </span>
                <span className="row-title">{KIND_LABELS[row.kind]}</span>
                <span className="pair-sums num">
                  {row.income > 0 && <span className="is-in">{formatMoney(row.income, currency, 'always')}</span>}
                  {row.expense > 0 && <span className="is-out">{formatMoney(-row.expense, currency)}</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {categories.length > 0 && (
        <div className="section">
          <div className="section-head">
            <h2>Where it went</h2>
            <button type="button" className="link-btn" onClick={onOpenStats}>
              Open stats
            </button>
          </div>
          <RankList rows={categories.slice(0, 5)} type="expense" currency={currency} />
        </div>
      )}
    </>
  );
}

// ---------- Description ----------

function DescriptionTab(props: {
  month: string;
  items: Transaction[];
  onEdit: (tx: Transaction) => void;
  focusSignal: number;
}) {
  const { month, items, onEdit, focusSignal } = props;
  const { data } = useAppState();
  const { currency } = data.settings;
  const [query, setQuery] = useState('');
  const [allMonths, setAllMonths] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusSignal > 0) input.current?.focus();
  }, [focusSignal]);

  const scope = allMonths ? data.transactions : items;
  const matches = search(scope, query, data.categories, data.accounts);
  const groups = byDescription(matches);

  return (
    <div className="section">
      <label className="search">
        <SearchIcon />
        <input
          ref={input}
          type="search"
          placeholder="Search descriptions"
          aria-label="Search descriptions, categories and accounts"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <label className="switch">
        <input type="checkbox" checked={allMonths} onChange={(event) => setAllMonths(event.target.checked)} />
        Search every month, not only {formatMonth(month)}
      </label>

      <div className="section-head" style={{ marginTop: 18 }}>
        <h2>{query.trim() ? 'Matches' : 'By description'}</h2>
        <span className="soft">
          {matches.length} {matches.length === 1 ? 'transaction' : 'transactions'}
        </span>
      </div>

      {groups.length ? (
        <ul className="list">
          {groups.map((group) => (
            <li key={group.label.toLowerCase()}>
              <details className="group">
                <summary>
                  <span className="group-label">{group.label || 'No description'}</span>
                  <span className="group-count num">×{group.count}</span>
                  <span className={`num ${group.net < 0 ? 'is-out' : group.net > 0 ? 'is-in' : ''}`}>
                    <strong>{formatMoney(group.net, currency, 'always')}</strong>
                  </span>
                </summary>
                <TxList transactions={group.items} onEdit={onEdit} showDate />
              </details>
            </li>
          ))}
        </ul>
      ) : (
        <div className="empty">
          <strong>No matches</strong>
          <p>
            {query.trim()
              ? 'Try a shorter word, or search every month.'
              : 'Transactions you record this month are grouped here by their description.'}
          </p>
        </div>
      )}
    </div>
  );
}
