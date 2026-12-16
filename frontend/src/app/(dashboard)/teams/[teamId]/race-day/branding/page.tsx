'use client';

import { useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';

export default function TeamRaceDayBrandingRedirectPage() {
  const params = useParams<{ teamId: string | string[] }>();
  const teamId = Array.isArray(params?.teamId) ? params.teamId[0] : params?.teamId ?? '';
  const router = useRouter();

  useEffect(() => {
    if (teamId) {
      router.replace(`/teams/${teamId}/branding`);
    }
  }, [router, teamId]);

  return (
    <div
      role="status"
      className="flex min-h-[40vh] items-center justify-center p-6 text-sm text-sl-ink-muted"
    >
      Redirecting to team branding...
    </div>
  );
}
