import { useState } from 'react';
import { NextIcon, PrevIcon } from '../components/Icons';
import { RankList, TimeBars, type BarItem } from '../components/Summaries';
import {
  addMonths,
  daysOfMonth,
  formatDay,
  formatMonth,
  formatMonthCompact,
  formatMonthShort,
  monthOf,
  monthsOfYear,
  withMonth,
  yearOf,
} from '../lib/dates';
import { TYPE_LABELS } from '../lib/defaults';
import { formatMoney } from '../lib/money';
import { byCategory, inMonth, totalsBy } from '../lib/summary';
import { useAppState } from '../lib/useStore';
import type { CategoryType } from '../types';

interface Props {
  date: string;
  onDate: (iso: string) => void;
  /** Opens the Daily list on a month. */
  onOpenMonth: (iso: string) => void;
}

export function StatsScreen({ date, onDate, onOpenMonth }: Props) {
  const { data } = useAppState();
  const { currency } = data.settings;
  const [type, setType] = useState<CategoryType>('expense');
  const [span, setSpan] = useState<'month' | 'year'>('month');

  const month = monthOf(date);
  const year = yearOf(date);
  const byYear = span === 'year';
  const items = byYear ? data.transactions.filter((tx) => tx.date.startsWith(year)) : inMonth(data.transactions, month);
  const valueOf = (sums?: { income: number; expense: number }) => (sums ? sums[type] : 0);

  let bars: BarItem[];
  if (byYear) {
    const perMonth = totalsBy(items, 7);
    bars = monthsOfYear(year).map((ym) => ({
      key: ym,
      tick: formatMonthShort(ym).slice(0, 1),
      name: formatMonth(ym),
      value: valueOf(perMonth.get(ym)),
    }));
  } else {
    const perDay = totalsBy(items, 10);
    bars = daysOfMonth(month).map((iso) => {
      const day = Number(iso.slice(8));
      return {
        key: iso,
        tick: day === 1 || day % 5 === 0 ? String(day) : '',
        name: formatDay(iso),
        value: valueOf(perDay.get(iso)),
      };
    });
  }

  const total = bars.reduce((sum, bar) => sum + bar.value, 0);
  const peak = bars.reduce<BarItem | null>((best, bar) => (bar.value > (best?.value ?? 0) ? bar : best), null);
  const rows = byCategory(items, data.categories, type);
  const noun = TYPE_LABELS[type].toLowerCase();

  return (
    <>
      <header className="top">
        <div className="top-row">
          <div className="period">
            <button
              type="button"
              className="icon-btn"
              onClick={() => onDate(addMonths(date, byYear ? -12 : -1))}
              aria-label={byYear ? 'Previous year' : 'Previous month'}
            >
              <PrevIcon />
            </button>
            <h1 className="period-label">{byYear ? year : formatMonthCompact(month)}</h1>
            <button
              type="button"
              className="icon-btn"
              onClick={() => onDate(addMonths(date, byYear ? 12 : 1))}
              aria-label={byYear ? 'Next year' : 'Next month'}
            >
              <NextIcon />
            </button>
          </div>
        </div>
      </header>

      <div className="seg-row">
        <div className="seg" role="radiogroup" aria-label="What to show">
          {(['expense', 'income'] as const).map((option) => (
            <label key={option}>
              <input type="radio" name="stats-type" checked={type === option} onChange={() => setType(option)} />
              {TYPE_LABELS[option]}
            </label>
          ))}
        </div>
        <div className="seg" role="radiogroup" aria-label="Period">
          {(['month', 'year'] as const).map((option) => (
            <label key={option}>
              <input type="radio" name="stats-span" checked={span === option} onChange={() => setSpan(option)} />
              {option === 'month' ? 'Month' : 'Year'}
            </label>
          ))}
        </div>
      </div>

      <div className="section">
        <div className="section-head">
          <h2>
            {TYPE_LABELS[type]} by {byYear ? 'month' : 'day'}
          </h2>
          <span className={`num ${type === 'expense' ? 'is-out' : 'is-in'}`}>
            <strong>{formatMoney(total, currency)}</strong>
          </span>
        </div>
        <TimeBars
          key={`${span}-${type}-${byYear ? year : month}`}
          items={bars}
          type={type}
          currency={currency}
          idle={
            peak
              ? `Highest: ${peak.name}, ${formatMoney(peak.value, currency)}. Tap a bar for its amount.`
              : `No ${noun} recorded ${byYear ? `in ${year}` : `in ${formatMonth(month)}`}.`
          }
          openLabel={byYear ? 'Open month' : undefined}
          onOpen={byYear ? (ym) => onOpenMonth(withMonth(date, ym)) : undefined}
        />
      </div>

      {rows.length > 0 && (
        <div className="section">
          <div className="section-head">
            <h2>{TYPE_LABELS[type]} by category</h2>
            <span className="soft">
              {rows.length} {rows.length === 1 ? 'category' : 'categories'}
            </span>
          </div>
          <RankList rows={rows} type={type} currency={currency} />
        </div>
      )}
    </>
  );
}
