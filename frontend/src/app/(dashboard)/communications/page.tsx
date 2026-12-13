'use client';

import { TeamRouteRedirector } from '@/components/team-route-redirector';

export default function LegacyCommunicationsRedirectPage() {
  return (
    <TeamRouteRedirector
      targetSection="communications"
      title="Select a Team for Communications"
      description="Choose which team's Integrations Hub and announcement composer you want to open."
    />
  );
}
