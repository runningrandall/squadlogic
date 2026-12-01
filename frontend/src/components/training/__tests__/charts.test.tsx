import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { PmcChart } from '../PmcChart';
import { VolumeBarChart } from '../VolumeBarChart';
import { ConsistencyHeatmap } from '../ConsistencyHeatmap';
import { ReadinessBadge } from '../ReadinessBadge';

describe('Training Dashboard Chart Components', () => {
  it('renders PmcChart empty state and populated multi-series chart', () => {
    const { rerender } = render(<PmcChart series={[]} />);
    expect(screen.getByText(/No training load data/i)).toBeInTheDocument();

    rerender(
      <PmcChart
        targetPeakCtl={35}
        series={[
          { date: '2027-06-14', dailyLoad: 60, fitnessCtl: 22.1, fatigueAtl: 28.4, formTsb: -6.3 },
          { date: '2027-06-15', dailyLoad: 80, fitnessCtl: 23.5, fatigueAtl: 35.8, formTsb: -12.3 },
        ]}
      />,
    );
    expect(screen.getByText(/Fitness \(CTL\): 23.5/)).toBeInTheDocument();
    expect(screen.getByText(/Fatigue \(ATL\): 35.8/)).toBeInTheDocument();
    expect(screen.getByText(/Form \(TSB\): -12.3/)).toBeInTheDocument();
    expect(screen.getByText(/Goal CTL 35/)).toBeInTheDocument();
  });

  it('renders VolumeBarChart and ConsistencyHeatmap with ReadinessBadge', () => {
    render(
      <div>
        <ReadinessBadge status="overtraining_risk" />
        <VolumeBarChart
          metric="miles"
          targetValue={30}
          buckets={[
            {
              key: '2027-06-08',
              label: '06-08',
              startDate: '2027-06-08',
              endDate: '2027-06-14',
              miles: 24.5,
              elevationFeet: 2200,
              movingHours: 2.8,
              rides: 3,
              trainingLoad: 165,
            },
          ]}
        />
        <ConsistencyHeatmap
          consecutiveActiveDays={4}
          daysSinceLastRide={0}
          days={[
            { date: '2027-06-14', rides: 1, miles: 10, trainingLoad: 62 },
            { date: '2027-06-15', rides: 0, miles: 0, trainingLoad: 0 },
          ]}
        />
      </div>,
    );

    expect(screen.getByText('Overtraining Risk')).toBeInTheDocument();
    expect(screen.getAllByText(/24.5 mi/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/4 day\(s\)/)).toBeInTheDocument();
    expect(screen.getByText('Today')).toBeInTheDocument();
  });
});
