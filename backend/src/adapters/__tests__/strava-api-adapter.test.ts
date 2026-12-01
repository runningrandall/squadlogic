import type { StravaOrgConfig } from '../../domain/strava-sync.js';
import { StravaApiAdapter } from '../strava-api-adapter.js';

const validConfig: StravaOrgConfig = {
  enabled: true,
  clientId: '12345',
  clientSecret: 'secret-xyz',
};

function okJson(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

describe('StravaApiAdapter', () => {
  it('constructs with default fetch', () => {
    expect(new StravaApiAdapter()).toBeDefined();
  });

  it('exchanges OAuth code and throws on missing creds or HTTP error', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        okJson({
          access_token: 'acc-1',
          refresh_token: 'ref-1',
          expires_at: 9999999999,
          athlete: { id: 777 },
        }),
      )
      .mockResolvedValueOnce(okJson({}, 400));
    const adapter = new StravaApiAdapter(fetchMock as unknown as typeof fetch);

    await expect(
      adapter.exchangeAuthorizationCode({ enabled: true }, 'code'),
    ).rejects.toThrow('clientId and clientSecret are required');

    const token = await adapter.exchangeAuthorizationCode(validConfig, 'code-1');
    expect(token).toEqual({
      accessToken: 'acc-1',
      refreshToken: 'ref-1',
      expiresAt: 9999999999,
      stravaAthleteId: '777',
    });

    await expect(adapter.exchangeAuthorizationCode(validConfig, 'bad')).rejects.toThrow(
      'Strava OAuth token exchange failed (400)',
    );
  });

  it('refreshes OAuth tokens and handles errors', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        okJson({ access_token: 'acc-2', refresh_token: 'ref-2', expires_at: 8888888888 }),
      )
      .mockResolvedValueOnce(okJson({}, 401));
    const adapter = new StravaApiAdapter(fetchMock as unknown as typeof fetch);

    await expect(adapter.refreshAccessToken({ enabled: true }, 'ref')).rejects.toThrow(
      'clientId and clientSecret are required',
    );

    expect(await adapter.refreshAccessToken(validConfig, 'ref-1')).toEqual({
      accessToken: 'acc-2',
      refreshToken: 'ref-2',
      expiresAt: 8888888888,
    });

    await expect(adapter.refreshAccessToken(validConfig, 'ref-1')).rejects.toThrow(
      'Strava OAuth token refresh failed (401)',
    );
  });

  it('lists recent activities and strips all GPS polylines and lat/lng fields', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        okJson([
          {
            id: 5001,
            start_date_local: '2027-06-14T17:30:00Z',
            sport_type: 'MountainBikeRide',
            distance: 15234.6,
            total_elevation_gain: 412.2,
            moving_time: 3610,
            elapsed_time: 3800,
            average_heartrate: 154.6,
            max_heartrate: 182.1,
            average_watts: 195.4,
            suffer_score: 72.3,
            start_latlng: [40.39, -111.85],
            end_latlng: [40.39, -111.85],
            map: { summary_polyline: 'secret_gps_polyline' },
          },
          {
            id: 5002,
          },
        ]),
      )
      .mockResolvedValueOnce(okJson({}, 429));
    const adapter = new StravaApiAdapter(fetchMock as unknown as typeof fetch);

    const acts = await adapter.listRecentActivities('acc-1', 1700000000);
    expect(acts).toHaveLength(2);
    expect(acts[0]).toEqual({
      externalId: '5001',
      activityDate: '2027-06-14',
      sportType: 'MountainBikeRide',
      distanceMeters: 15235,
      elevationGainMeters: 412,
      movingTimeSeconds: 3610,
      elapsedTimeSeconds: 3800,
      averageHeartrate: 155,
      maxHeartrate: 182,
      averageWatts: 195,
      sufferScore: 72,
    });
    expect('map' in acts[0]).toBe(false);
    expect('start_latlng' in acts[0]).toBe(false);
    expect(acts[1].sportType).toBe('Ride');
    expect(acts[1].distanceMeters).toBe(0);

    await expect(adapter.listRecentActivities('acc-1', 0)).rejects.toThrow(
      'Strava list activities failed (429)',
    );
  });

  it('deauthorizes token and throws on failure', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okJson({}, 200))
      .mockResolvedValueOnce(okJson({}, 500));
    const adapter = new StravaApiAdapter(fetchMock as unknown as typeof fetch);

    await adapter.deauthorize('acc-1');
    await expect(adapter.deauthorize('acc-1')).rejects.toThrow('Strava deauthorize failed (500)');
  });
});
