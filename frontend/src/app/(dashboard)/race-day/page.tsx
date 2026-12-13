'use client';

import { TeamRouteRedirector } from '@/components/team-route-redirector';

export default function LegacyRaceDayRedirectPage() {
  return (
    <TeamRouteRedirector
      targetSection="race-day"
      title="Select a Team for Race Day"
      description="Choose which team's Race Day schedule and exports you want to open."
    />
  );
}
