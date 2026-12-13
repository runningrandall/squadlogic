'use client';

import { TeamRouteRedirector } from '@/components/team-route-redirector';

export default function LegacyLapTapperRedirectPage() {
  return (
    <TeamRouteRedirector
      targetSection="race-day/lap-tapper"
      title="Select a Team for Feed-Zone Lap Tapper"
      description="Choose which team's Feed-Zone Lap Tapper workspace you want to open."
    />
  );
}
