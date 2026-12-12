import type {
  LeagueRuleset,
  UpsertLeagueRulesetDto,
} from '../domain/league-ruleset.js';

export interface LeagueRulesetRepository {
  get(organizationId: string, teamId: string): Promise<LeagueRuleset | null>;
  listByOrganization(organizationId: string): Promise<LeagueRuleset[]>;
  upsert(
    organizationId: string,
    teamId: string,
    dto: UpsertLeagueRulesetDto,
  ): Promise<LeagueRuleset>;
  delete(organizationId: string, teamId: string): Promise<void>;
}
