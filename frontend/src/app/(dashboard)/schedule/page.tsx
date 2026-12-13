'use client';

import { TeamRouteRedirector } from '@/components/team-route-redirector';

export default function LegacyScheduleRedirectPage() {
  return (
    <TeamRouteRedirector
      targetSection="schedule"
      title="Select a Team for Schedule & Plans"
      description="Choose which team's practice schedule and session plans you want to open."
    />
  );
}
