import { z } from 'zod';
import type { ObligationThresholds } from './obligation.js';

export const ORG_DEFAULT_TEAM_ID = 'ORG_DEFAULT';
export const MIN_LEADERS_FLOOR = 2;

const timeFormatRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

export const SportDisciplineSchema = z.enum([
  'mtb_nica',
  'cyclocross',
  'gravel',
  'road',
  'other',
]);
export type SportDiscipline = z.infer<typeof SportDisciplineSchema>;

export const CategoryDivisionSchema = z.enum([
  'middle_school',
  'high_school',
  'junior',
  'open',
]);
export type CategoryDivision = z.infer<typeof CategoryDivisionSchema>;

export const LeagueCategorySchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(120),
  division: CategoryDivisionSchema,
  rank: z.number().int().min(1).max(100),
  defaultLaps: z.number().int().positive().max(50).nullable().default(null),
});
export type LeagueCategory = z.output<typeof LeagueCategorySchema>;

export const LeagueSeriesStageSchema = z.object({
  key: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1).max(120),
  order: z.number().int().min(1).max(100),
  isChampionship: z.boolean().default(false),
});
export type LeagueSeriesStage = z.output<typeof LeagueSeriesStageSchema>;

export const LeagueWaveTemplateEntrySchema = z.object({
  categoryName: z.string().trim().min(1).max(255),
  stageTime: z
    .string()
    .regex(timeFormatRegex, 'stageTime must be in HH:MM 24-hour format'),
  startTime: z
    .string()
    .regex(timeFormatRegex, 'startTime must be in HH:MM 24-hour format'),
  laps: z.number().int().positive().max(50).nullable().default(null),
});
export type LeagueWaveTemplateEntry = z.output<typeof LeagueWaveTemplateEntrySchema>;

export const LeagueWaveTemplateSchema = z.object({
  waveName: z.string().trim().min(1).max(255),
  entries: z.array(LeagueWaveTemplateEntrySchema).min(1),
});
export type LeagueWaveTemplate = z.output<typeof LeagueWaveTemplateSchema>;

export const LeagueScoringRulesSchema = z.object({
  topScorersCount: z.number().int().min(1).max(50).default(4),
  requireMixedGender: z.boolean().default(true),
  notes: z.string().max(1000).optional(),
});
export type LeagueScoringRules = z.output<typeof LeagueScoringRulesSchema>;

export const UpsertLeagueRulesetSchema = z.object({
  presetId: z.string().trim().min(1).max(80).nullable().optional().default(null),
  leagueName: z.string().trim().min(1).max(160),
  sportDiscipline: SportDisciplineSchema,
  registrationSystemLabel: z.string().trim().min(1).max(80).default('PitZone'),
  requireRegistrationVerified: z.boolean().default(true),
  requiredTrailWorkHours: z.number().min(0).max(100).default(3),
  requiredTeamShifts: z.number().int().min(0).max(20).default(1),
  requiredLeagueShifts: z.number().int().min(0).max(20).default(1),
  maxRiderToLeaderRatio: z.number().int().min(2).max(20).default(6),
  minLeadersPerGroup: z
    .number()
    .int()
    .min(
      MIN_LEADERS_FLOOR,
      'Two-Adult Rule requires at least 2 leaders per group',
    )
    .max(6)
    .default(MIN_LEADERS_FLOOR),
  categoryLadder: z.array(LeagueCategorySchema).min(1).max(50),
  seriesStages: z.array(LeagueSeriesStageSchema).min(1).max(30),
  defaultWaveTemplates: z.array(LeagueWaveTemplateSchema).max(20).default([]),
  scoringRules: LeagueScoringRulesSchema.default({
    topScorersCount: 4,
    requireMixedGender: true,
  }),
});
export type UpsertLeagueRulesetDto = z.output<typeof UpsertLeagueRulesetSchema>;

export const ApplyLeaguePresetSchema = z.object({
  presetId: z.string().trim().min(1).max(80),
  seedWaveConfigs: z.boolean().optional().default(false),
});
export type ApplyLeaguePresetDto = z.output<typeof ApplyLeaguePresetSchema>;

export interface LeagueRuleset {
  organizationId: string;
  teamId: string;
  presetId: string | null;
  leagueName: string;
  sportDiscipline: SportDiscipline;
  registrationSystemLabel: string;
  requireRegistrationVerified: boolean;
  requiredTrailWorkHours: number;
  requiredTeamShifts: number;
  requiredLeagueShifts: number;
  maxRiderToLeaderRatio: number;
  minLeadersPerGroup: number;
  categoryLadder: LeagueCategory[];
  seriesStages: LeagueSeriesStage[];
  defaultWaveTemplates: LeagueWaveTemplate[];
  scoringRules: LeagueScoringRules;
  createdAt: string;
  updatedAt: string;
}

export interface LeagueRulesetPreset {
  presetId: string;
  description: string;
  leagueName: string;
  sportDiscipline: SportDiscipline;
  registrationSystemLabel: string;
  requireRegistrationVerified: boolean;
  requiredTrailWorkHours: number;
  requiredTeamShifts: number;
  requiredLeagueShifts: number;
  maxRiderToLeaderRatio: number;
  minLeadersPerGroup: number;
  categoryLadder: LeagueCategory[];
  seriesStages: LeagueSeriesStage[];
  defaultWaveTemplates: LeagueWaveTemplate[];
  scoringRules: LeagueScoringRules;
}

export type EffectiveRulesetSource = 'team' | 'organization' | 'default';

export interface EffectiveLeagueRulesetResult {
  ruleset: LeagueRuleset;
  source: EffectiveRulesetSource;
}

export const BUILT_IN_LEAGUE_PRESETS: readonly LeagueRulesetPreset[] = [
  {
    presetId: 'utah-nica',
    description:
      'Default Utah NICA mountain bike league configuration with 3 trail work hours, team & league volunteer shifts, PitZone verification, 6:1 ratio, and Utah Region 1–4 + State series.',
    leagueName: 'Utah High School Cycling League (NICA)',
    sportDiscipline: 'mtb_nica',
    registrationSystemLabel: 'PitZone',
    requireRegistrationVerified: true,
    requiredTrailWorkHours: 3,
    requiredTeamShifts: 1,
    requiredLeagueShifts: 1,
    maxRiderToLeaderRatio: 6,
    minLeadersPerGroup: 2,
    categoryLadder: [
      { id: 'utah-6th', name: '6th Grade', division: 'middle_school', rank: 1, defaultLaps: 1 },
      { id: 'utah-7th', name: '7th Grade', division: 'middle_school', rank: 2, defaultLaps: 1 },
      { id: 'utah-8th', name: '8th Grade', division: 'middle_school', rank: 3, defaultLaps: 2 },
      { id: 'utah-frosh', name: 'Freshman', division: 'high_school', rank: 4, defaultLaps: 2 },
      { id: 'utah-jv2', name: 'JV2', division: 'high_school', rank: 5, defaultLaps: 2 },
      { id: 'utah-jv1', name: 'JV1', division: 'high_school', rank: 6, defaultLaps: 3 },
      { id: 'utah-varsity', name: 'Varsity', division: 'high_school', rank: 7, defaultLaps: 4 },
    ],
    seriesStages: [
      { key: 'region_1', label: 'Region 1', order: 1, isChampionship: false },
      { key: 'region_2', label: 'Region 2', order: 2, isChampionship: false },
      { key: 'region_3', label: 'Region 3', order: 3, isChampionship: false },
      { key: 'region_4', label: 'Region 4', order: 4, isChampionship: false },
      { key: 'state', label: 'State Championships', order: 5, isChampionship: true },
    ],
    defaultWaveTemplates: [
      {
        waveName: 'Middle School Morning Wave',
        entries: [
          { categoryName: '6th Grade', stageTime: '07:45', startTime: '08:00', laps: 1 },
          { categoryName: '7th Grade', stageTime: '08:15', startTime: '08:30', laps: 1 },
          { categoryName: '8th Grade', stageTime: '08:45', startTime: '09:00', laps: 2 },
        ],
      },
      {
        waveName: 'High School Midday Wave',
        entries: [
          { categoryName: 'Freshman', stageTime: '10:00', startTime: '10:15', laps: 2 },
          { categoryName: 'JV2', stageTime: '11:00', startTime: '11:15', laps: 2 },
        ],
      },
      {
        waveName: 'JV1 & Varsity Afternoon Wave',
        entries: [
          { categoryName: 'JV1', stageTime: '12:30', startTime: '12:45', laps: 3 },
          { categoryName: 'Varsity', stageTime: '13:45', startTime: '14:00', laps: 4 },
        ],
      },
    ],
    scoringRules: {
      topScorersCount: 4,
      requireMixedGender: true,
      notes: 'Utah NICA team scoring counts the top 4 point-earners including mixed-gender participation.',
    },
  },
  {
    presetId: 'nica-standard',
    description:
      'General NICA league template with 2 trail work hours, 1 team volunteer shift, PitZone verification, and standard MS/HS categories.',
    leagueName: 'Standard NICA League',
    sportDiscipline: 'mtb_nica',
    registrationSystemLabel: 'PitZone',
    requireRegistrationVerified: true,
    requiredTrailWorkHours: 2,
    requiredTeamShifts: 1,
    requiredLeagueShifts: 0,
    maxRiderToLeaderRatio: 6,
    minLeadersPerGroup: 2,
    categoryLadder: [
      { id: 'nica-ms', name: 'Middle School', division: 'middle_school', rank: 1, defaultLaps: 1 },
      { id: 'nica-frosh', name: 'Freshman', division: 'high_school', rank: 2, defaultLaps: 2 },
      { id: 'nica-soph', name: 'Sophomore', division: 'high_school', rank: 3, defaultLaps: 2 },
      { id: 'nica-jv', name: 'JV', division: 'high_school', rank: 4, defaultLaps: 3 },
      { id: 'nica-varsity', name: 'Varsity', division: 'high_school', rank: 5, defaultLaps: 4 },
    ],
    seriesStages: [
      { key: 'race_1', label: 'Race 1', order: 1, isChampionship: false },
      { key: 'race_2', label: 'Race 2', order: 2, isChampionship: false },
      { key: 'race_3', label: 'Race 3', order: 3, isChampionship: false },
      { key: 'race_4', label: 'Race 4', order: 4, isChampionship: false },
      { key: 'state', label: 'State Championships', order: 5, isChampionship: true },
    ],
    defaultWaveTemplates: [
      {
        waveName: 'Middle School & Freshman Wave',
        entries: [
          { categoryName: 'Middle School', stageTime: '08:15', startTime: '08:30', laps: 1 },
          { categoryName: 'Freshman', stageTime: '09:30', startTime: '09:45', laps: 2 },
        ],
      },
      {
        waveName: 'Sophomore, JV & Varsity Wave',
        entries: [
          { categoryName: 'Sophomore', stageTime: '10:45', startTime: '11:00', laps: 2 },
          { categoryName: 'JV', stageTime: '12:00', startTime: '12:15', laps: 3 },
          { categoryName: 'Varsity', stageTime: '13:30', startTime: '13:45', laps: 4 },
        ],
      },
    ],
    scoringRules: {
      topScorersCount: 4,
      requireMixedGender: true,
      notes: 'Standard NICA team scoring counts the top 4 finishers with at least one rider of each gender.',
    },
  },
  {
    presetId: 'colorado-nica',
    description:
      'Colorado High School Cycling League preset with 4 trail work hours, team & league shifts, PitZone verification, and HS racing ladder.',
    leagueName: 'Colorado High School Cycling League',
    sportDiscipline: 'mtb_nica',
    registrationSystemLabel: 'PitZone',
    requireRegistrationVerified: true,
    requiredTrailWorkHours: 4,
    requiredTeamShifts: 1,
    requiredLeagueShifts: 1,
    maxRiderToLeaderRatio: 6,
    minLeadersPerGroup: 2,
    categoryLadder: [
      { id: 'co-frosh', name: 'Freshman', division: 'high_school', rank: 1, defaultLaps: 2 },
      { id: 'co-soph', name: 'Sophomore', division: 'high_school', rank: 2, defaultLaps: 2 },
      { id: 'co-jv', name: 'JV', division: 'high_school', rank: 3, defaultLaps: 3 },
      { id: 'co-varsity', name: 'Varsity', division: 'high_school', rank: 4, defaultLaps: 4 },
    ],
    seriesStages: [
      { key: 'race_1', label: 'Race 1', order: 1, isChampionship: false },
      { key: 'race_2', label: 'Race 2', order: 2, isChampionship: false },
      { key: 'race_3', label: 'Race 3', order: 3, isChampionship: false },
      { key: 'race_4', label: 'Race 4', order: 4, isChampionship: false },
      { key: 'state', label: 'State Championships', order: 5, isChampionship: true },
    ],
    defaultWaveTemplates: [
      {
        waveName: 'Freshman & Sophomore Wave',
        entries: [
          { categoryName: 'Freshman', stageTime: '08:45', startTime: '09:00', laps: 2 },
          { categoryName: 'Sophomore', stageTime: '10:00', startTime: '10:15', laps: 2 },
        ],
      },
      {
        waveName: 'JV & Varsity Wave',
        entries: [
          { categoryName: 'JV', stageTime: '11:30', startTime: '11:45', laps: 3 },
          { categoryName: 'Varsity', stageTime: '13:00', startTime: '13:15', laps: 4 },
        ],
      },
    ],
    scoringRules: {
      topScorersCount: 4,
      requireMixedGender: true,
      notes: 'Colorado League division scoring counts the top 4 scorers with mixed-gender representation.',
    },
  },
  {
    presetId: 'junior-cx',
    description:
      'USA Cycling & regional junior cyclocross club template with USA Cycling license verification, 8:1 coaching ratio, age/category ladder, and CX race waves.',
    leagueName: 'Junior Cyclocross (USA Cycling / Club)',
    sportDiscipline: 'cyclocross',
    registrationSystemLabel: 'USA Cycling',
    requireRegistrationVerified: true,
    requiredTrailWorkHours: 0,
    requiredTeamShifts: 1,
    requiredLeagueShifts: 0,
    maxRiderToLeaderRatio: 8,
    minLeadersPerGroup: 2,
    categoryLadder: [
      { id: 'cx-jr-9-12', name: 'Junior 9-12', division: 'junior', rank: 1, defaultLaps: 3 },
      { id: 'cx-jr-13-14', name: 'Junior 13-14', division: 'junior', rank: 2, defaultLaps: 4 },
      { id: 'cx-jr-15-16', name: 'Junior 15-16', division: 'junior', rank: 3, defaultLaps: 5 },
      { id: 'cx-jr-17-18', name: 'Junior 17-18', division: 'junior', rank: 4, defaultLaps: 6 },
      { id: 'cx-cat-5', name: 'Cat 5', division: 'open', rank: 5, defaultLaps: 4 },
      { id: 'cx-cat-4', name: 'Cat 4', division: 'open', rank: 6, defaultLaps: 5 },
      { id: 'cx-cat-3', name: 'Cat 3', division: 'open', rank: 7, defaultLaps: 6 },
    ],
    seriesStages: [
      { key: 'cx_1', label: 'CX Series 1', order: 1, isChampionship: false },
      { key: 'cx_2', label: 'CX Series 2', order: 2, isChampionship: false },
      { key: 'cx_3', label: 'CX Series 3', order: 3, isChampionship: false },
      { key: 'cx_4', label: 'CX Series 4', order: 4, isChampionship: false },
      { key: 'cx_5', label: 'CX Series 5', order: 5, isChampionship: false },
      { key: 'regionals', label: 'Regional Championships', order: 6, isChampionship: true },
    ],
    defaultWaveTemplates: [
      {
        waveName: 'Junior CX Morning Wave',
        entries: [
          { categoryName: 'Junior 9-12', stageTime: '08:15', startTime: '08:30', laps: 3 },
          { categoryName: 'Junior 13-14', stageTime: '09:00', startTime: '09:15', laps: 4 },
          { categoryName: 'Junior 15-16', stageTime: '09:45', startTime: '10:00', laps: 5 },
          { categoryName: 'Junior 17-18', stageTime: '10:30', startTime: '10:45', laps: 6 },
        ],
      },
      {
        waveName: 'Open CX Category Wave',
        entries: [
          { categoryName: 'Cat 5', stageTime: '11:30', startTime: '11:45', laps: 4 },
          { categoryName: 'Cat 4', stageTime: '12:30', startTime: '12:45', laps: 5 },
          { categoryName: 'Cat 3', stageTime: '13:30', startTime: '13:45', laps: 6 },
        ],
      },
    ],
    scoringRules: {
      topScorersCount: 3,
      requireMixedGender: false,
      notes: 'USA Cycling club standings count top 3 junior/club finishes per CX series event.',
    },
  },
  {
    presetId: 'junior-gravel',
    description:
      'Junior gravel & endurance cycling club preset with Club Waiver verification, 2 trail work hours, 8:1 coaching ratio, and Beginner-to-Elite progression.',
    leagueName: 'Junior Gravel & Endurance Club',
    sportDiscipline: 'gravel',
    registrationSystemLabel: 'Club Waiver',
    requireRegistrationVerified: true,
    requiredTrailWorkHours: 2,
    requiredTeamShifts: 1,
    requiredLeagueShifts: 0,
    maxRiderToLeaderRatio: 8,
    minLeadersPerGroup: 2,
    categoryLadder: [
      { id: 'gravel-beginner', name: 'Beginner', division: 'junior', rank: 1, defaultLaps: 1 },
      { id: 'gravel-sport', name: 'Sport', division: 'junior', rank: 2, defaultLaps: 1 },
      { id: 'gravel-comp', name: 'Comp', division: 'junior', rank: 3, defaultLaps: 2 },
      { id: 'gravel-elite', name: 'Elite', division: 'open', rank: 4, defaultLaps: 2 },
    ],
    seriesStages: [
      { key: 'gravel_1', label: 'Gravel Series 1', order: 1, isChampionship: false },
      { key: 'gravel_2', label: 'Gravel Series 2', order: 2, isChampionship: false },
      { key: 'gravel_3', label: 'Gravel Series 3', order: 3, isChampionship: false },
      { key: 'gravel_4', label: 'Gravel Series 4', order: 4, isChampionship: false },
      { key: 'finale', label: 'Season Finale', order: 5, isChampionship: true },
    ],
    defaultWaveTemplates: [
      {
        waveName: 'Gravel Short Course Wave',
        entries: [
          { categoryName: 'Beginner', stageTime: '08:15', startTime: '08:30', laps: 1 },
          { categoryName: 'Sport', stageTime: '08:45', startTime: '09:00', laps: 1 },
        ],
      },
      {
        waveName: 'Gravel Long Course Wave',
        entries: [
          { categoryName: 'Comp', stageTime: '09:30', startTime: '09:45', laps: 2 },
          { categoryName: 'Elite', stageTime: '10:00', startTime: '10:15', laps: 2 },
        ],
      },
    ],
    scoringRules: {
      topScorersCount: 4,
      requireMixedGender: false,
      notes: 'Club gravel series points accumulate across the top 4 team finishers per round.',
    },
  },
];

export const DEFAULT_LEAGUE_PRESET_ID = 'utah-nica';

export function getBuiltInLeaguePreset(presetId: string): LeagueRulesetPreset | null {
  const normalized = presetId.trim().toLowerCase();
  const preset = BUILT_IN_LEAGUE_PRESETS.find((item) => item.presetId === normalized);
  if (!preset) return null;
  return structuredClone(preset);
}

export function getDefaultLeaguePreset(): LeagueRulesetPreset {
  return getBuiltInLeaguePreset(DEFAULT_LEAGUE_PRESET_ID)!;
}

export function buildDefaultLeagueRuleset(
  organizationId: string,
  teamId: string = ORG_DEFAULT_TEAM_ID,
): LeagueRuleset {
  const utah = getDefaultLeaguePreset();
  return {
    organizationId,
    teamId,
    presetId: utah.presetId,
    leagueName: utah.leagueName,
    sportDiscipline: utah.sportDiscipline,
    registrationSystemLabel: utah.registrationSystemLabel,
    requireRegistrationVerified: utah.requireRegistrationVerified,
    requiredTrailWorkHours: utah.requiredTrailWorkHours,
    requiredTeamShifts: utah.requiredTeamShifts,
    requiredLeagueShifts: utah.requiredLeagueShifts,
    maxRiderToLeaderRatio: utah.maxRiderToLeaderRatio,
    minLeadersPerGroup: utah.minLeadersPerGroup,
    categoryLadder: utah.categoryLadder,
    seriesStages: utah.seriesStages,
    defaultWaveTemplates: utah.defaultWaveTemplates,
    scoringRules: utah.scoringRules,
    createdAt: '',
    updatedAt: '',
  };
}

export function toObligationThresholds(
  ruleset: Pick<
    LeagueRuleset,
    | 'requiredTrailWorkHours'
    | 'requiredTeamShifts'
    | 'requiredLeagueShifts'
    | 'requireRegistrationVerified'
    | 'registrationSystemLabel'
  >,
): ObligationThresholds {
  return {
    requiredTrailWorkHours: ruleset.requiredTrailWorkHours,
    requiredTeamShifts: ruleset.requiredTeamShifts,
    requiredLeagueShifts: ruleset.requiredLeagueShifts,
    requireRegistrationVerified: ruleset.requireRegistrationVerified,
    registrationSystemLabel: ruleset.registrationSystemLabel,
  };
}
