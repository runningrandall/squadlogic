'use client';

import { TeamRouteRedirector } from '@/components/team-route-redirector';

export default function LegacyRaceResultsRedirectPage() {
  return (
    <TeamRouteRedirector
      targetSection="race-day/results"
      title="Select a Team for Season Race Results"
      description="Choose which team's Season Race Results and Call-Up Tracker you want to open."
    />
  );
}
