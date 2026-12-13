import { createHmac } from 'node:crypto';
import {
  aggregateRiderVolume,
  CompleteStravaConnectSchema,
  computeAgeYears,
  CreateConnectLinkSchema,
  RevokeConnectLinkSchema,
  SaveStravaConfigSchema,
  signConnectToken,
  StravaWebhookEventSchema,
  verifyConnectToken,
} from '../strava-sync.js';

describe('strava-sync domain', () => {
  it('validates Strava schemas', () => {
    expect(SaveStravaConfigSchema.parse({})).toEqual({ enabled: true });
    expect(CreateConnectLinkSchema.parse({ athleteId: 'a1' })).toEqual({ athleteId: 'a1' });
    expect(
      CompleteStravaConnectSchema.parse({
        organizationId: 'org-1',
        token: '1234567890.sig',
        code: 'oauth-code',
        guardianName: ' Jane Doe ',
        guardianConfirmed: true,
      }).guardianName,
    ).toBe('Jane Doe');
    expect(
      StravaWebhookEventSchema.parse({
        object_type: 'activity',
        object_id: 42,
        aspect_type: 'create',
        owner_id: 99,
      }).owner_id,
    ).toBe(99);
    expect(RevokeConnectLinkSchema.parse({ jti: 'jti-1' })).toEqual({ jti: 'jti-1' });
    expect(RevokeConnectLinkSchema.parse({ athleteId: 'a1' })).toEqual({ athleteId: 'a1' });
    expect(() => RevokeConnectLinkSchema.parse({})).toThrow();
  });

  it('computes age accurately across birthday boundaries and handles invalid/missing DOB', () => {
    const now = new Date('2027-06-15T12:00:00Z');
    expect(computeAgeYears(null, now)).toBeNull();
    expect(computeAgeYears('', now)).toBeNull();
    expect(computeAgeYears('bad-date', now)).toBeNull();
    expect(computeAgeYears('2012-13-01', now)).toBeNull();
    expect(computeAgeYears('2012-02-30', now)).toBeNull();
    expect(computeAgeYears('2014-06-15', now)).toBe(13); // exact birthday
    expect(computeAgeYears('2014-06-16', now)).toBe(12); // day before birthday
    expect(computeAgeYears('2014-07-01', now)).toBe(12); // month after
    expect(computeAgeYears('2012-01-01', now)).toBe(15);
  });

  it('signs and verifies HMAC connect tokens with jti/iat and rejects tampered, expired, or malformed tokens', () => {
    const secret = 'test-hmac-secret';
    const token = signConnectToken(
      { jti: 'jti-1', iat: 1000, exp: 2000, organizationId: 'org-1', teamId: 't1', athleteId: 'a1' },
      secret,
    );

    expect(verifyConnectToken(token, secret, 1500)).toEqual({
      jti: 'jti-1',
      iat: 1000,
      exp: 2000,
      organizationId: 'org-1',
      teamId: 't1',
      athleteId: 'a1',
    });
    // Expired
    expect(verifyConnectToken(token, secret, 2500)).toBeNull();
    // Tampered signature
    expect(verifyConnectToken(`${token}x`, secret, 1500)).toBeNull();
    // Missing dot
    expect(verifyConnectToken('nodot', secret, 1500)).toBeNull();
    // Missing jti/iat
    const legacyEncoded = Buffer.from(
      JSON.stringify({ organizationId: 'org-1', teamId: 't1', athleteId: 'a1', exp: 2000 }),
      'utf8',
    ).toString('base64url');
    const legacySig = createHmac('sha256', secret).update(legacyEncoded).digest('base64url');
    expect(verifyConnectToken(`${legacyEncoded}.${legacySig}`, secret, 1500)).toBeNull();
    // Valid HMAC over non-JSON payload
    const badEncoded = Buffer.from('{bad-json', 'utf8').toString('base64url');
    const badSig = createHmac('sha256', secret).update(badEncoded).digest('base64url');
    expect(verifyConnectToken(`${badEncoded}.${badSig}`, secret, 1500)).toBeNull();
  });

  it('aggregates 7-day and 30-day mileage and elevation gain', () => {
    const now = new Date('2027-06-15T12:00:00Z');
    const metrics = aggregateRiderVolume(
      [
        { activityDate: '2027-06-14', distanceMeters: 16093.44, elevationGainMeters: 304.8 }, // 10 mi, 1000 ft (7d & 30d)
        { activityDate: '2027-05-25', distanceMeters: 8046.72, elevationGainMeters: 152.4 }, // 5 mi, 500 ft (30d only)
        { activityDate: '2027-04-01', distanceMeters: 50000, elevationGainMeters: 1000 }, // >30d ignored
      ],
      now,
    );

    expect(metrics).toEqual({
      miles7d: 10,
      elevationFeet7d: 1000,
      rides7d: 1,
      miles30d: 15,
      elevationFeet30d: 1500,
      rides30d: 2,
    });
  });
});
