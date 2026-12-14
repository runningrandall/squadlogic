import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const APP_BUNDLE_ID = 'io.squadlogic.app';
const FALLBACK_TEAM_ID = 'TEAMIDPLACEHOLDER';

export function GET() {
  const teamId = process.env.APPLE_TEAM_ID?.trim() || FALLBACK_TEAM_ID;
  const appID = `${teamId}.${APP_BUNDLE_ID}`;

  return NextResponse.json(
    {
      applinks: {
        apps: [],
        details: [
          {
            appID,
            paths: ['/login', '/onboarding', '/teams/*', '/t/*'],
          },
        ],
      },
      webcredentials: {
        apps: [appID],
      },
    },
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=3600',
      },
    },
  );
}
