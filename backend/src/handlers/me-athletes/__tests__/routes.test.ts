import Fastify from 'fastify';
import type { Athlete } from '../../../domain/athlete.js';
import type { GuardianLink } from '../../../domain/guardian-link.js';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin from '../../../lib/errors.js';
import type { AthleteRepository } from '../../../ports/athlete-repository.js';
import type { GuardianLinkRepository } from '../../../ports/guardian-link-repository.js';
import { trace } from '../../../test-utils/trace.js';

vi.mock('../../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: { send: vi.fn() } },
}));

const { default: meAthletesRoutes } = await import('../routes.js');

function makeAthlete(overrides: Partial<Athlete> = {}): Athlete {
  return {
    athleteId: 'ath-1',
    organizationId: 'org-1',
    firstName: 'Liam',
    lastName: 'Rider',
    email: 'liam@example.com',
    phone: '',
    dateOfBirth: '2011-05-01',
    grade: 9,
    positions: [],
    jerseyNumber: null,
    status: 'active',
    emergencyContactName: null,
    emergencyContactPhone: null,
    notes: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeLink(overrides: Partial<GuardianLink> = {}): GuardianLink {
  return {
    organizationId: 'org-1',
    parentUserId: 'u-parent-1',
    athleteId: 'ath-1',
    relationship: 'parent',
    status: 'active',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('GET /me/athletes (FR-026-AC-4)', () => {
  let app: ReturnType<typeof Fastify>;
  let guardianLinkRepo: { [K in keyof GuardianLinkRepository]: ReturnType<typeof vi.fn> };
  let athleteRepo: { [K in keyof AthleteRepository]: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    vi.clearAllMocks();
    guardianLinkRepo = {
      upsert: vi.fn(),
      get: vi.fn(),
      listByParent: vi.fn().mockResolvedValue([]),
      listByAthlete: vi.fn().mockResolvedValue([]),
      softRevoke: vi.fn(),
    };
    athleteRepo = {
      create: vi.fn(),
      getById: vi.fn().mockResolvedValue(null),
      listByOrganization: vi.fn().mockResolvedValue({ items: [] }),
      update: vi.fn(),
      delete: vi.fn(),
    };

    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    await app.register(meAthletesRoutes, {
      guardianLinkRepository: guardianLinkRepo,
      athleteRepository: athleteRepo,
    });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it('requires organization context (403 without org)', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/me/athletes',
      headers: { 'x-user-id': 'u-parent-1', 'x-user-role': 'Parent' },
    });
    expect(res.statusCode).toBe(403);
  });

  it('returns strictly active GuardianLink athletes for a Parent, excluding revoked links and other families', async () => {
    trace("FR-026-AC-4");
    const kidA = makeAthlete({ athleteId: 'ath-a', firstName: 'Maya' });
    const kidB = makeAthlete({ athleteId: 'ath-b', firstName: 'Noah' });
    const revokedKid = makeAthlete({ athleteId: 'ath-revoked', firstName: 'Revoked' });
    const otherFamilyKid = makeAthlete({
      athleteId: 'ath-other',
      firstName: 'Other',
      userId: 'u-other-teen',
    });

    guardianLinkRepo.listByParent.mockResolvedValueOnce([
      makeLink({ athleteId: 'ath-a', status: 'active' }),
      makeLink({ athleteId: 'ath-b', status: 'active' }),
      makeLink({ athleteId: 'ath-revoked', status: 'revoked' }),
      makeLink({ athleteId: 'ath-missing', status: 'active' }),
    ]);

    athleteRepo.getById.mockImplementation(async (_orgId: string, athleteId: string) => {
      if (athleteId === 'ath-a') return kidA;
      if (athleteId === 'ath-b') return kidB;
      return null;
    });
    athleteRepo.listByOrganization.mockResolvedValueOnce({
      items: [kidA, kidB, revokedKid, otherFamilyKid],
    });

    const res = await app.inject({
      method: 'GET',
      url: '/me/athletes',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-id': 'u-parent-1',
        'x-user-role': 'Parent',
      },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.items.map((a: Athlete) => a.athleteId)).toEqual(['ath-a', 'ath-b']);
    expect(athleteRepo.getById).not.toHaveBeenCalledWith('org-1', 'ath-revoked');
  });

  it('returns strictly the Athlete own linked profile when caller has Athlete.userId match', async () => {
    trace("FR-026-AC-4");
    const teenSelf = makeAthlete({
      athleteId: 'ath-teen',
      firstName: 'Chloe',
      userId: 'u-teen-1',
    });
    const otherAthlete = makeAthlete({
      athleteId: 'ath-other',
      firstName: 'Other',
      userId: 'u-teen-2',
    });

    guardianLinkRepo.listByParent.mockResolvedValueOnce([]);
    athleteRepo.listByOrganization
      .mockResolvedValueOnce({ items: [otherAthlete], cursor: 'page-2' })
      .mockResolvedValueOnce({ items: [teenSelf] });

    const res = await app.inject({
      method: 'GET',
      url: '/me/athletes',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-id': 'u-teen-1',
        'x-user-role': 'Athlete',
      },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().items).toEqual([teenSelf]);
  });

  it('deduplicates athletes when linked both as guardian and by userId, and returns empty for unlinked users', async () => {
    trace("FR-026-AC-4");
    const shared = makeAthlete({
      athleteId: 'ath-1',
      userId: 'u-dual',
    });
    guardianLinkRepo.listByParent.mockResolvedValueOnce([
      makeLink({ parentUserId: 'u-dual', athleteId: 'ath-1', status: 'active' }),
    ]);
    athleteRepo.getById.mockResolvedValueOnce(shared);
    athleteRepo.listByOrganization.mockResolvedValueOnce({ items: [shared] });

    const dualRes = await app.inject({
      method: 'GET',
      url: '/me/athletes',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-id': 'u-dual',
        'x-user-role': 'Parent',
      },
    });
    expect(dualRes.statusCode).toBe(200);
    expect(dualRes.json().items).toHaveLength(1);

    // Unlinked user gets empty items
    guardianLinkRepo.listByParent.mockResolvedValueOnce([]);
    athleteRepo.listByOrganization.mockResolvedValueOnce({
      items: [makeAthlete({ athleteId: 'ath-other', userId: 'u-someone-else' })],
    });
    const emptyRes = await app.inject({
      method: 'GET',
      url: '/me/athletes',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-id': 'u-unlinked',
        'x-user-role': 'Parent',
      },
    });
    expect(emptyRes.statusCode).toBe(200);
    expect(emptyRes.json()).toEqual({ items: [] });
  });

  it('returns empty items when userId is empty and supports default repository wiring', async () => {
    const emptyUserApp = Fastify();
    await emptyUserApp.register(errorHandlerPlugin);
    emptyUserApp.decorateRequest('organizationId', '');
    emptyUserApp.decorateRequest('userId', '');
    emptyUserApp.addHook('onRequest', async (request) => {
      request.organizationId = 'org-1';
      request.userId = '';
    });
    await emptyUserApp.register(meAthletesRoutes);
    await emptyUserApp.ready();

    const res = await emptyUserApp.inject({
      method: 'GET',
      url: '/me/athletes',
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ items: [] });
    await emptyUserApp.close();
  });
});
