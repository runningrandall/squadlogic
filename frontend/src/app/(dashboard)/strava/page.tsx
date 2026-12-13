'use client';

import { TeamRouteRedirector } from '@/components/team-route-redirector';

export default function LegacyStravaRedirectPage() {
  return (
    <TeamRouteRedirector
      targetSection="strava"
      title="Select a Team for Strava Sync"
      description="Choose which team's Strava training and volume dashboard you want to open."
    />
  );
}
