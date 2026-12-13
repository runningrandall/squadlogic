'use client';

import { TeamRouteRedirector } from '@/components/team-route-redirector';

export default function LegacyTrailheadRedirectPage() {
  return (
    <TeamRouteRedirector
      targetSection="trailhead"
      title="Select a Team for Trailhead Check-In"
      description="Choose which team's Trailhead Check-In PWA workspace you want to open."
    />
  );
}
