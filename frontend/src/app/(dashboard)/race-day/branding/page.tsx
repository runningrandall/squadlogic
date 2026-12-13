'use client';

import { TeamRouteRedirector } from '@/components/team-route-redirector';

export default function LegacyRaceDayBrandingRedirectPage() {
  return (
    <TeamRouteRedirector
      targetSection="race-day/branding"
      title="Select a Team for Branding & Hub"
      description="Choose which team's Branding & Hub settings you want to open."
    />
  );
}
