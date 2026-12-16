'use client';

export interface ConsistencyDay {
  date: string;
  rides: number;
  miles: number;
  trainingLoad: number;
}

function cellClass(load: number): string {
  if (load <= 0) return 'bg-sl-surface-subtle';
  if (load < 35) return 'bg-emerald-200 dark:bg-emerald-900';
  if (load < 70) return 'bg-emerald-400 dark:bg-emerald-700';
  if (load < 110) return 'bg-emerald-600 dark:bg-emerald-500';
  return 'bg-orange-500';
}

export function ConsistencyHeatmap({
  days,
  consecutiveActiveDays,
  daysSinceLastRide,
}: {
  days: ConsistencyDay[];
  consecutiveActiveDays: number;
  daysSinceLastRide: number | null;
}) {
  // Chunk into 7-day columns (16 weeks)
  const weeks: ConsistencyDay[][] = [];
  for (let i = 0; i < days.length; i += 7) {
    weeks.push(days.slice(i, i + 7));
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-sl-ink-muted">
        <div>
          Active Streak: <strong className="text-sl-ink">{consecutiveActiveDays} day(s)</strong> · Last Ride:{' '}
          <strong className="text-sl-ink">
            {daysSinceLastRide === null
              ? 'None'
              : daysSinceLastRide === 0
                ? 'Today'
                : `${daysSinceLastRide}d ago`}
          </strong>
        </div>
        <div className="flex items-center gap-1 text-[11px] text-sl-ink-muted">
          <span>Rest</span>
          <span className="h-3 w-3 rounded-sm bg-sl-surface-subtle inline-block" />
          <span className="h-3 w-3 rounded-sm bg-emerald-200 dark:bg-emerald-900 inline-block" />
          <span className="h-3 w-3 rounded-sm bg-emerald-400 dark:bg-emerald-700 inline-block" />
          <span className="h-3 w-3 rounded-sm bg-emerald-600 dark:bg-emerald-500 inline-block" />
          <span className="h-3 w-3 rounded-sm bg-orange-500 inline-block" />
          <span>Hard</span>
        </div>
      </div>

      <div className="flex gap-1 overflow-x-auto pb-1">
        {weeks.map((week, wIdx) => (
          <div key={wIdx} className="flex flex-col gap-1">
            {week.map((day) => (
              <div
                key={day.date}
                title={`${day.date}: ${day.rides} ride(s), ${day.miles} mi, Load ${day.trainingLoad}`}
                className={`h-3.5 w-3.5 rounded-sm ${cellClass(day.trainingLoad)}`}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
