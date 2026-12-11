import type { Organization } from '../domain/organization.js';
import type { PracticeEvent } from '../domain/practice-event.js';
import type { StravaOrgConfig } from '../domain/strava-sync.js';
import type { Team } from '../domain/team.js';
import type { EventPublisher } from '../ports/event-publisher.js';
import type { OrgSecretsPort } from '../ports/org-secrets-port.js';
import type { OrganizationRepository } from '../ports/organization-repository.js';
import type { PracticeEventRepository } from '../ports/practice-event-repository.js';
import type { TeamRepository } from '../ports/team-repository.js';
import type { AthleteTrainingService, TeamWatchlistRow } from './athlete-training-service.js';
import type { StravaSyncService } from './strava-sync-service.js';

export type ScheduledJobType = 'daily_strava_sync' | 'weekly_coaches_brief';

export interface ScheduledJobError {
  organizationId: string;
  teamId?: string;
  athleteId?: string;
  message: string;
}

export interface DailyStravaSyncResult {
  jobType: 'daily_strava_sync';
  organizationsProcessed: number;
  teamsProcessed: number;
  syncedAthletes: number;
  activitiesUpserted: number;
  errors: ScheduledJobError[];
}

export interface WeeklyCoachesBriefResult {
  jobType: 'weekly_coaches_brief';
  organizationsProcessed: number;
  teamsProcessed: number;
  briefsSent: number;
  skipped: number;
  errors: ScheduledJobError[];
}

export type ScheduledJobResult = DailyStravaSyncResult | WeeklyCoachesBriefResult;

export interface ScheduledJobsServiceDeps {
  organizationRepo: Pick<OrganizationRepository, 'list'>;
  teamRepo: Pick<TeamRepository, 'listByOrganization'>;
  orgSecrets: Pick<OrgSecretsPort, 'getStravaConfig' | 'getTeamsConfig'>;
  stravaSyncService: Pick<StravaSyncService, 'syncTeamActivities' | 'getTeamVolumeSummary'>;
  athleteTrainingService: Pick<AthleteTrainingService, 'getTeamWatchlist'>;
  practiceEventRepo: Pick<PracticeEventRepository, 'listByTeam'>;
  eventPublisher: EventPublisher;
}

const DEFAULT_DAILY_SYNC_DAYS = 14;
const UPCOMING_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

async function loadAllPages<T>(
  fetchPage: (cursor?: string) => Promise<{ items: T[]; cursor?: string }>,
): Promise<T[]> {
  const all: T[] = [];
  let cursor: string | undefined;
  do {
    const page = await fetchPage(cursor);
    all.push(...page.items);
    cursor = page.cursor;
  } while (cursor);
  return all;
}

function hasEnabledStravaOAuth(config: StravaOrgConfig | null): config is StravaOrgConfig {
  return Boolean(config && config.enabled && config.clientId && config.clientSecret);
}

function formatErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown scheduled job error';
}

function formatWatchlistSummary(flaggedRiders: TeamWatchlistRow[], connectedCount: number): string {
  if (connectedCount === 0) {
    return 'No Strava-connected riders';
  }
  if (flaggedRiders.length === 0) {
    return 'All connected riders in optimal/fresh range';
  }
  const preview = flaggedRiders
    .slice(0, 5)
    .map((r) => `${r.firstName} ${r.lastName} (${r.status.replace(/_/g, ' ')})`)
    .join(', ');
  const overflow = flaggedRiders.length > 5 ? ` +${flaggedRiders.length - 5} more` : '';
  return `${preview}${overflow}`;
}

function formatUpcomingPracticesSummary(upcomingEvents: PracticeEvent[]): string {
  if (upcomingEvents.length === 0) {
    return 'No practices scheduled in the next 7 days';
  }

  const next = upcomingEvents[0];
  const nextDate = next.startsAt.slice(0, 10);
  const parts: string[] = [`${upcomingEvents.length} event(s) — Next: ${next.title} (${nextDate})`];

  const weatherAlerts = upcomingEvents.filter((ev) => ev.weatherStatus !== 'scheduled').length;
  if (weatherAlerts > 0) {
    parts.push(`${weatherAlerts} weather alert(s)`);
  }

  const pendingTrailSync = upcomingEvents.filter(
    (ev) => !ev.trailSyncBooked && ev.weatherStatus !== 'cancelled',
  ).length;
  if (pendingTrailSync > 0) {
    parts.push(`${pendingTrailSync} pending TrailSync`);
  }

  return parts.join('; ');
}

export class ScheduledJobsService {
  constructor(private readonly deps: ScheduledJobsServiceDeps) {}

  private async listActiveOrganizations(): Promise<Organization[]> {
    const orgs = await loadAllPages((cursor) =>
      this.deps.organizationRepo.list({ limit: 100, cursor }),
    );
    return orgs.filter((org) => org.status === 'active');
  }

  private async listActiveTeams(organizationId: string): Promise<Team[]> {
    const teams = await loadAllPages((cursor) =>
      this.deps.teamRepo.listByOrganization(organizationId, { limit: 100, cursor }),
    );
    return teams.filter((team) => team.status === 'active');
  }

  async runDailyStravaSync(days = DEFAULT_DAILY_SYNC_DAYS): Promise<DailyStravaSyncResult> {
    const activeOrgs = await this.listActiveOrganizations();

    let organizationsProcessed = 0;
    let teamsProcessed = 0;
    let syncedAthletes = 0;
    let activitiesUpserted = 0;
    const errors: ScheduledJobError[] = [];

    for (const org of activeOrgs) {
      organizationsProcessed++;
      try {
        const stravaConfig = await this.deps.orgSecrets.getStravaConfig(org.organizationId);
        if (!hasEnabledStravaOAuth(stravaConfig)) {
          continue;
        }

        const connectedCount = Object.keys(stravaConfig.riderTokens ?? {}).length;
        if (connectedCount === 0) {
          continue;
        }

        const activeTeams = await this.listActiveTeams(org.organizationId);
        for (const team of activeTeams) {
          teamsProcessed++;
          try {
            const syncResult = await this.deps.stravaSyncService.syncTeamActivities(
              org.organizationId,
              team.teamId,
              days,
            );
            syncedAthletes += syncResult.syncedRiders;
            activitiesUpserted += syncResult.activitiesUpserted;
            for (const athleteErr of syncResult.errors) {
              errors.push({
                organizationId: org.organizationId,
                teamId: team.teamId,
                athleteId: athleteErr.athleteId,
                message: athleteErr.message,
              });
            }
          } catch (teamErr) {
            errors.push({
              organizationId: org.organizationId,
              teamId: team.teamId,
              message: formatErrorMessage(teamErr),
            });
          }
        }
      } catch (orgErr) {
        errors.push({
          organizationId: org.organizationId,
          message: formatErrorMessage(orgErr),
        });
      }
    }

    return {
      jobType: 'daily_strava_sync',
      organizationsProcessed,
      teamsProcessed,
      syncedAthletes,
      activitiesUpserted,
      errors,
    };
  }

  async runWeeklyCoachesBrief(now: Date = new Date()): Promise<WeeklyCoachesBriefResult> {
    const activeOrgs = await this.listActiveOrganizations();
    const nowIso = now.toISOString();
    const sevenDaysLaterIso = new Date(now.getTime() + UPCOMING_WINDOW_MS).toISOString();

    let organizationsProcessed = 0;
    let teamsProcessed = 0;
    let briefsSent = 0;
    let skipped = 0;
    const errors: ScheduledJobError[] = [];

    for (const org of activeOrgs) {
      organizationsProcessed++;
      try {
        const [teamsConfig, stravaConfig, activeTeams] = await Promise.all([
          this.deps.orgSecrets.getTeamsConfig(org.organizationId),
          this.deps.orgSecrets.getStravaConfig(org.organizationId),
          this.listActiveTeams(org.organizationId),
        ]);

        const coachesWebhookConfigured = Boolean(
          teamsConfig?.enabled && teamsConfig.webhooks?.coaches,
        );

        if (!coachesWebhookConfigured) {
          teamsProcessed += activeTeams.length;
          skipped += activeTeams.length;
          continue;
        }

        const stravaEnabled = Boolean(stravaConfig?.enabled);

        for (const team of activeTeams) {
          teamsProcessed++;
          try {
            const [summary, watchlist, allEvents] = await Promise.all([
              this.deps.stravaSyncService.getTeamVolumeSummary(
                org.organizationId,
                team.teamId,
                now,
              ),
              this.deps.athleteTrainingService.getTeamWatchlist(
                org.organizationId,
                team.teamId,
                {},
                now,
              ),
              loadAllPages((cursor) =>
                this.deps.practiceEventRepo.listByTeam(org.organizationId, team.teamId, {
                  limit: 100,
                  cursor,
                }),
              ),
            ]);

            const upcomingEvents = allEvents
              .filter((ev) => ev.startsAt >= nowIso && ev.startsAt <= sevenDaysLaterIso)
              .sort((a, b) => a.startsAt.localeCompare(b.startsAt));

            const hasBriefData =
              stravaEnabled ||
              summary.connectedRiders > 0 ||
              watchlist.flaggedCount > 0 ||
              upcomingEvents.length > 0;

            if (!hasBriefData) {
              skipped++;
              continue;
            }

            const topRiders = summary.riders
              .filter((r) => r.miles7d > 0)
              .slice(0, 5)
              .map((r) => `${r.firstName} ${r.lastName} (${r.miles7d} mi)`)
              .join(', ');

            await this.deps.eventPublisher.publish('WeeklySummaryGenerated', {
              organizationId: org.organizationId,
              teamId: team.teamId,
              teamName: team.name,
              connectedRiders: summary.connectedRiders,
              totalMiles7d: summary.totalMiles7d,
              totalElevationFeet7d: summary.totalElevationFeet7d,
              totalMiles30d: summary.totalMiles30d,
              topRiders: topRiders || 'No Strava rides logged in the last 7 days',
              flaggedWatchlistCount: watchlist.flaggedCount,
              flaggedWatchlistSummary: formatWatchlistSummary(
                watchlist.flaggedRiders,
                watchlist.connectedCount,
              ),
              upcomingPracticesCount: upcomingEvents.length,
              upcomingPracticesSummary: formatUpcomingPracticesSummary(upcomingEvents),
            });

            briefsSent++;
          } catch (teamErr) {
            errors.push({
              organizationId: org.organizationId,
              teamId: team.teamId,
              message: formatErrorMessage(teamErr),
            });
          }
        }
      } catch (orgErr) {
        errors.push({
          organizationId: org.organizationId,
          message: formatErrorMessage(orgErr),
        });
      }
    }

    return {
      jobType: 'weekly_coaches_brief',
      organizationsProcessed,
      teamsProcessed,
      briefsSent,
      skipped,
      errors,
    };
  }
}
