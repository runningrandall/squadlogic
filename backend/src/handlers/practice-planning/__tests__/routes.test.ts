import Fastify from 'fastify';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin from '../../../lib/errors.js';

const mockService = {
  getEvent: vi.fn(),
  listTemplates: vi.fn(),
  createTemplate: vi.fn(),
  cloneTemplate: vi.fn(),
  updateTemplate: vi.fn(),
  deleteTemplate: vi.fn(),
  applyTemplateToEvent: vi.fn(),
  getTeamAttendanceStreaks: vi.fn(),
  getTeamTurnoutForecast: vi.fn(),
};

vi.mock('../../../adapters/practice-template-dynamo-repository.js', () => ({
  PracticeTemplateDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/practice-event-dynamo-repository.js', () => ({
  PracticeEventDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/attendance-dynamo-repository.js', () => ({
  AttendanceDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/group-dynamo-repository.js', () => ({
  GroupDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/group-member-dynamo-repository.js', () => ({
  GroupMemberDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/athlete-dynamo-repository.js', () => ({
  AthleteDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/team-member-dynamo-repository.js', () => ({
  TeamMemberDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/league-ruleset-dynamo-repository.js', () => ({
  LeagueRulesetDynamoRepository: vi.fn(),
}));
vi.mock('../../../application/league-ruleset-service.js', () => ({
  LeagueRulesetService: vi.fn(),
}));
vi.mock('../../../application/practice-planning-service.js', () => ({
  PracticePlanningService: vi.fn(() => mockService),
}));
vi.mock('../../../lib/dynamodb.js', () => ({ tableConfig: { table: 'TestTable', client: {} } }));

const { default: practicePlanningRoutes } = await import('../routes.js');

const managerHeaders = {
  'x-user-role': 'TeamManager',
  'x-organization-id': 'org-1',
  'x-user-id': 'coach-1',
  'x-team-id': 'team-1',
};
const rideLeaderHeaders = {
  'x-user-role': 'RideLeader',
  'x-organization-id': 'org-1',
  'x-user-id': 'leader-1',
  'x-team-id': 'team-1',
};

const validTemplatePayload = {
  title: 'Custom Braking Lab',
  category: 'descending_braking',
  skillLevel: 'all',
  durationMinutes: 75,
  summary: 'Modulation box and corner entry braking',
  equipmentNeeded: ['12 cones'],
  drills: [
    {
      name: 'Brake Box',
      durationMinutes: 25,
      focus: 'Controlled stopping without skids',
      coachingCues: ['One finger on lever', 'Drop heels'],
    },
  ],
};

describe('PracticePlanning routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    mockService.getEvent.mockResolvedValue({ eventId: 'ev-1', teamId: 'team-1' });
    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    await app.register(practicePlanningRoutes);
  });

  it('lists templates with optional category & skillLevel filters and validates bad queries', async () => {
    mockService.listTemplates.mockResolvedValue({ items: [], customCount: 0, builtInCount: 6 });

    const res1 = await app.inject({
      method: 'GET',
      url: '/practice-templates?category=skills_fundamentals&skillLevel=beginner',
      headers: rideLeaderHeaders,
    });
    expect(res1.statusCode).toBe(200);
    expect(mockService.listTemplates).toHaveBeenCalledWith('org-1', {
      category: 'skills_fundamentals',
      skillLevel: 'beginner',
    });

    const bad = await app.inject({
      method: 'GET',
      url: '/practice-templates?category=invalid_cat',
      headers: rideLeaderHeaders,
    });
    expect(bad.statusCode).toBe(400);
  });

  it('creates, clones, updates, and deletes templates with manager RBAC', async () => {
    mockService.createTemplate.mockResolvedValue({ templateId: 'tpl-1', ...validTemplatePayload });
    const created = await app.inject({
      method: 'POST',
      url: '/practice-templates',
      headers: managerHeaders,
      payload: validTemplatePayload,
    });
    expect(created.statusCode).toBe(201);
    expect(mockService.createTemplate).toHaveBeenCalledWith(
      'org-1',
      'coach-1',
      expect.objectContaining({ title: 'Custom Braking Lab' }),
    );

    mockService.cloneTemplate.mockResolvedValue({ templateId: 'tpl-clone-1' });
    const cloned = await app.inject({
      method: 'POST',
      url: '/practice-templates',
      headers: managerHeaders,
      payload: { cloneFromTemplateId: 'nica-neutral-ready', title: 'Cloned Neutral' },
    });
    expect(cloned.statusCode).toBe(201);
    expect(mockService.cloneTemplate).toHaveBeenCalledWith('org-1', 'coach-1', {
      cloneFromTemplateId: 'nica-neutral-ready',
      title: 'Cloned Neutral',
    });

    const badBody = await app.inject({
      method: 'POST',
      url: '/practice-templates',
      headers: managerHeaders,
      payload: null,
    });
    expect(badBody.statusCode).toBe(400);

    const blockedCreate = await app.inject({
      method: 'POST',
      url: '/practice-templates',
      headers: rideLeaderHeaders,
      payload: validTemplatePayload,
    });
    expect(blockedCreate.statusCode).toBe(403);

    mockService.updateTemplate.mockResolvedValue({ templateId: 'tpl-1', title: 'Renamed' });
    const updated = await app.inject({
      method: 'PATCH',
      url: '/practice-templates/tpl-1',
      headers: managerHeaders,
      payload: { title: 'Renamed' },
    });
    expect(updated.statusCode).toBe(200);

    const blockedPatch = await app.inject({
      method: 'PATCH',
      url: '/practice-templates/tpl-1',
      headers: rideLeaderHeaders,
      payload: { title: 'Nope' },
    });
    expect(blockedPatch.statusCode).toBe(403);

    mockService.deleteTemplate.mockResolvedValue(undefined);
    const deleted = await app.inject({
      method: 'DELETE',
      url: '/practice-templates/tpl-1',
      headers: managerHeaders,
    });
    expect(deleted.statusCode).toBe(204);

    const blockedDelete = await app.inject({
      method: 'DELETE',
      url: '/practice-templates/tpl-1',
      headers: rideLeaderHeaders,
    });
    expect(blockedDelete.statusCode).toBe(403);
  });

  it('applies templates to events, fetches attendance streaks, and fetches turnout forecast', async () => {
    mockService.applyTemplateToEvent.mockResolvedValue({ eventId: 'ev-1' });
    const applied = await app.inject({
      method: 'POST',
      url: '/events/ev-1/apply-template',
      headers: managerHeaders,
      payload: { templateId: 'nica-neutral-ready' },
    });
    expect(applied.statusCode).toBe(200);
    expect(mockService.applyTemplateToEvent).toHaveBeenCalledWith(
      'org-1',
      'ev-1',
      'nica-neutral-ready',
    );

    const blockedApply = await app.inject({
      method: 'POST',
      url: '/events/ev-1/apply-template',
      headers: rideLeaderHeaders,
      payload: { templateId: 'nica-neutral-ready' },
    });
    expect(blockedApply.statusCode).toBe(403);

    mockService.getTeamAttendanceStreaks.mockResolvedValue({ teamId: 'team-1', riders: [] });
    const streaks = await app.inject({
      method: 'GET',
      url: '/teams/team-1/attendance-streaks',
      headers: rideLeaderHeaders,
    });
    expect(streaks.statusCode).toBe(200);
    expect(mockService.getTeamAttendanceStreaks).toHaveBeenCalledWith('org-1', 'team-1');

    mockService.getTeamTurnoutForecast.mockResolvedValue({ teamId: 'team-1', upcomingEvents: [] });
    const forecastDefault = await app.inject({
      method: 'GET',
      url: '/teams/team-1/turnout-forecast',
      headers: rideLeaderHeaders,
    });
    expect(forecastDefault.statusCode).toBe(200);
    expect(mockService.getTeamTurnoutForecast).toHaveBeenCalledWith('org-1', 'team-1', 21);

    const forecastCustomDays = await app.inject({
      method: 'GET',
      url: '/teams/team-1/turnout-forecast?days=14',
      headers: rideLeaderHeaders,
    });
    expect(forecastCustomDays.statusCode).toBe(200);
    expect(mockService.getTeamTurnoutForecast).toHaveBeenCalledWith('org-1', 'team-1', 14);

    const forecastBadDays = await app.inject({
      method: 'GET',
      url: '/teams/team-1/turnout-forecast?days=500',
      headers: rideLeaderHeaders,
    });
    expect(forecastBadDays.statusCode).toBe(400);
  });
});
