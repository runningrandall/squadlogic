import fastify from 'fastify';
import cors from '@fastify/cors';
import sensible from '@fastify/sensible';
import errorHandlerPlugin, { ValidationError } from './lib/errors.js';
import authPlugin from './lib/auth.js';
import { CognitoIdentityAdapter } from './adapters/cognito-identity-adapter.js';
import { TeamDynamoRepository } from './adapters/team-dynamo-repository.js';
import { UserTeamAccessDynamoRepository } from './adapters/user-team-access-dynamo-repository.js';
import { TeamAuthorizationService } from './application/team-authorization-service.js';
import organizationRoutes from './handlers/organizations/routes.js';
import teamRoutes from './handlers/teams/routes.js';
import teamAccessRoutes from './handlers/team-access/routes.js';
import orgAccessRoutes from './handlers/org-access/routes.js';
import accountRoutes from './handlers/account/routes.js';
import meAthletesRoutes from './handlers/me-athletes/routes.js';
import deviceRoutes from './handlers/devices/routes.js';
import athleteRoutes from './handlers/athletes/routes.js';
import coachRoutes from './handlers/coaches/routes.js';
import groupRoutes from './handlers/groups/routes.js';
import teamMemberRoutes from './handlers/team-members/routes.js';
import groupMemberRoutes from './handlers/group-members/routes.js';
import challengeRoutes from './handlers/challenges/routes.js';
import raceEventRoutes from './handlers/race-events/routes.js';
import waveConfigRoutes from './handlers/wave-config/routes.js';
import brandingRoutes from './handlers/branding/routes.js';
import teamBrandRoutes from './handlers/branding/team-brand-routes.js';
import exportRoutes from './handlers/exports/routes.js';
import obligationRoutes from './handlers/obligations/routes.js';
import rosterSyncRoutes from './handlers/roster-sync/routes.js';
import timeTrialRoutes from './handlers/time-trials/routes.js';
import skillAssessmentRoutes from './handlers/skill-assessments/routes.js';
import rideGroupBoardRoutes from './handlers/ride-group-board/routes.js';
import practiceEventRoutes from './handlers/practice-events/routes.js';
import practicePlanningRoutes from './handlers/practice-planning/routes.js';
import attendanceRoutes from './handlers/attendance/routes.js';
import incidentRoutes from './handlers/incidents/routes.js';
import teamsSyncRoutes from './handlers/teams-sync/routes.js';
import integrationsRoutes from './handlers/integrations/routes.js';
import stravaSyncRoutes from './handlers/strava-sync/routes.js';
import raceEligibilityRoutes from './handlers/race-eligibility/routes.js';
import athleteTrainingRoutes from './handlers/athlete-training/routes.js';
import athleteGoalRoutes from './handlers/athlete-goals/routes.js';
import onboardingRoutes from './handlers/onboarding/routes.js';
import setupChecklistRoutes from './handlers/setup-checklist/routes.js';
import petitionRoutes from './handlers/petitions/routes.js';
import raceResultRoutes from './handlers/race-results/routes.js';
import leagueRulesetRoutes from './handlers/league-rulesets/routes.js';
import chatRoutes from './handlers/chat/routes.js';

export interface BuildAppOptions {
  teamAuthorizationService?: TeamAuthorizationService;
}

export async function buildApp(options?: BuildAppOptions) {
  const app = fastify({ logger: false });

  // Allow empty bodies with Content-Type: application/json (e.g. DELETE or bodyless POST)
  // instead of throwing FST_ERR_CTP_EMPTY_JSON_BODY, and map malformed JSON to 400.
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser(
    'application/json',
    { parseAs: 'string' },
    (_request, body, done) => {
      const text = typeof body === 'string' ? body.trim() : '';
      if (!text) {
        done(null, undefined);
        return;
      }
      try {
        done(null, JSON.parse(text));
      } catch {
        done(new ValidationError('Invalid JSON payload'));
      }
    },
  );

  const teamAuthorizationService =
    options?.teamAuthorizationService ??
    new TeamAuthorizationService(
      new UserTeamAccessDynamoRepository(),
      new TeamDynamoRepository(),
      new CognitoIdentityAdapter(),
    );

  await app.register(cors, { origin: true });
  await app.register(sensible);
  await app.register(errorHandlerPlugin);
  await app.register(authPlugin, { teamAuthorizationService });

  await app.register(organizationRoutes);
  await app.register(teamRoutes);
  await app.register(teamAccessRoutes, { service: teamAuthorizationService });
  await app.register(orgAccessRoutes);
  await app.register(accountRoutes);
  await app.register(meAthletesRoutes);
  await app.register(deviceRoutes);
  await app.register(athleteRoutes);
  await app.register(coachRoutes);
  await app.register(groupRoutes);
  await app.register(teamMemberRoutes);
  await app.register(groupMemberRoutes);
  await app.register(challengeRoutes);
  await app.register(raceEventRoutes);
  await app.register(waveConfigRoutes);
  await app.register(brandingRoutes);
  await app.register(teamBrandRoutes);
  await app.register(exportRoutes);
  await app.register(obligationRoutes);
  await app.register(rosterSyncRoutes);
  await app.register(timeTrialRoutes);
  await app.register(skillAssessmentRoutes);
  await app.register(rideGroupBoardRoutes);
  await app.register(practiceEventRoutes);
  await app.register(practicePlanningRoutes);
  await app.register(attendanceRoutes);
  await app.register(incidentRoutes);
  await app.register(teamsSyncRoutes);
  await app.register(integrationsRoutes);
  await app.register(stravaSyncRoutes);
  await app.register(raceEligibilityRoutes);
  await app.register(athleteTrainingRoutes);
  await app.register(athleteGoalRoutes);
  await app.register(onboardingRoutes, { teamAuthorizationService });
  await app.register(setupChecklistRoutes);
  await app.register(petitionRoutes);
  await app.register(raceResultRoutes);
  await app.register(leagueRulesetRoutes);
  await app.register(chatRoutes);

  app.get('/health', async () => ({ status: 'ok' }));

  return app;
}
