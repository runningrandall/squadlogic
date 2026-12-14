import { describe, expect, it } from 'vitest';
import {
  FAMILY_TEAM_ROLES,
  FIELD_OPS_ROLES,
  getColorTokens,
  getEffectiveTeamRole,
  getHighestOrgRole,
  getHighestRole,
  getTeamCapabilityRank,
  isFamilyRole,
  isFieldOpsRole,
  isOrgWideRole,
  isStaffRole,
  ORG_ROLES,
  ROLE_PRIORITY,
  SQUADLOGIC_BRAND_META,
  SQUADLOGIC_PALETTE,
  SQUADLOGIC_SPACING,
  SQUADLOGIC_TOKENS,
  SQUADLOGIC_TYPOGRAPHY,
  STAFF_TEAM_ROLES,
  TEAM_CAPABILITY_PRIORITY,
} from '../index.js';
import { trace } from '../test-utils/trace.js';

describe('@squadlogic/shared tokens', () => {
  it('exports Uinta Pine & Sandstone light and dark tokens matching design guidelines 1:1', () => {
    trace("FR-030-AC-1");

    // Light mode (Warm Limestone)
    expect(SQUADLOGIC_TOKENS.light).toEqual({
      bg: '#F6F5F1',
      surface: '#FFFFFF',
      surfaceSubtle: '#ECEAE2',
      ink: '#181A1B',
      inkMuted: '#525855',
      border: '#D5D2C8',
      borderStrong: '#767A75',
      pine: '#1B5E3F',
      pineHover: '#144730',
      onPine: '#FFFFFF',
      pineSoft: '#E6F2EC',
      sandstone: '#C24A27',
      sandstoneHover: '#A23B1D',
      onSandstone: '#FFFFFF',
      sandstoneSoft: '#FDF1EC',
      success: '#1F6E4A',
      warning: '#B45309',
      danger: '#B91C1C',
    });

    // Dark mode (Charcoal Trail)
    expect(SQUADLOGIC_TOKENS.dark).toEqual({
      bg: '#131615',
      surface: '#1C201E',
      surfaceSubtle: '#262B28',
      ink: '#F4F3EE',
      inkMuted: '#B1B7B3',
      border: '#353C38',
      borderStrong: '#6E7772',
      pine: '#34A874',
      pineHover: '#47BC88',
      onPine: '#0A1F15',
      pineSoft: '#153325',
      sandstone: '#EF7B56',
      sandstoneHover: '#F49373',
      onSandstone: '#1B0B06',
      sandstoneSoft: '#3B1E14',
      success: '#34D399',
      warning: '#FBBF24',
      danger: '#F87171',
    });

    expect(SQUADLOGIC_PALETTE).toBe(SQUADLOGIC_TOKENS);
    expect(getColorTokens('light')).toBe(SQUADLOGIC_TOKENS.light);
    expect(getColorTokens('dark')).toBe(SQUADLOGIC_TOKENS.dark);
  });

  it('exports typography, 44px minimum touch target, and mobile brand metadata', () => {
    trace("FR-030-AC-1");

    expect(SQUADLOGIC_TYPOGRAPHY.families).toEqual({
      display: 'Barlow',
      body: 'Inter',
      mono: 'JetBrains Mono',
    });
    expect(SQUADLOGIC_SPACING.minTouchTarget).toBe(44);
    expect(SQUADLOGIC_BRAND_META.bundleId).toBe('io.squadlogic.app');
    expect(SQUADLOGIC_BRAND_META.scheme).toBe('squadlogic');
  });
});

describe('@squadlogic/shared roles & capability precedence', () => {
  it('matches backend ROLE_PRIORITY and TEAM_CAPABILITY_PRIORITY 1:1', () => {
    trace("FR-030-AC-1");

    expect(ROLE_PRIORITY).toEqual([
      'SuperAdmin',
      'OrgAdmin',
      'OrgManager',
      'OrgUser',
      'TeamAdmin',
      'TeamManager',
      'RideLeader',
      'TeamUser',
      'Parent',
      'Athlete',
    ]);

    expect(TEAM_CAPABILITY_PRIORITY).toEqual([
      'SuperAdmin',
      'OrgAdmin',
      'TeamAdmin',
      'OrgManager',
      'TeamManager',
      'RideLeader',
      'OrgUser',
      'TeamUser',
      'Parent',
      'Athlete',
    ]);

    expect(ORG_ROLES).toEqual(['SuperAdmin', 'OrgAdmin', 'OrgManager', 'OrgUser']);
    expect(STAFF_TEAM_ROLES).toEqual([
      'TeamAdmin',
      'TeamManager',
      'RideLeader',
      'TeamUser',
    ]);
    expect(FAMILY_TEAM_ROLES).toEqual(['Parent', 'Athlete']);
    expect(FIELD_OPS_ROLES).toEqual([
      'SuperAdmin',
      'OrgAdmin',
      'OrgManager',
      'TeamAdmin',
      'TeamManager',
      'RideLeader',
    ]);
  });

  it('resolves highest role, highest org role, and effective per-team role precedence', () => {
    trace("FR-030-AC-1");

    expect(getHighestRole(['Athlete', 'RideLeader', 'Parent'])).toBe('RideLeader');
    expect(getHighestRole(['TeamAdmin', 'OrgUser'])).toBe('OrgUser');
    expect(getHighestRole([])).toBe('Athlete');

    expect(getHighestOrgRole(['TeamAdmin', 'OrgManager', 'OrgUser'])).toBe(
      'OrgManager',
    );
    expect(getHighestOrgRole(['TeamAdmin', 'RideLeader'])).toBeUndefined();

    // Per-team capability precedence gives hybrid OrgUser + TeamAdmin -> TeamAdmin
    expect(getEffectiveTeamRole('OrgUser', 'TeamAdmin')).toBe('TeamAdmin');
    expect(getEffectiveTeamRole('OrgManager', 'TeamAdmin')).toBe('TeamAdmin');
    expect(getEffectiveTeamRole('OrgAdmin', 'RideLeader')).toBe('OrgAdmin');
    expect(getEffectiveTeamRole('OrgUser', 'Parent')).toBe('OrgUser');
    expect(getEffectiveTeamRole(undefined, 'RideLeader')).toBe('RideLeader');
    expect(getEffectiveTeamRole('OrgManager', undefined)).toBe('OrgManager');
    expect(getEffectiveTeamRole(undefined, undefined)).toBeUndefined();
    expect(getEffectiveTeamRole('UnknownRole', 'InvalidRole')).toBeUndefined();

    expect(getTeamCapabilityRank('TeamAdmin')).toBeLessThan(
      getTeamCapabilityRank('OrgManager'),
    );
    expect(getTeamCapabilityRank('RideLeader')).toBeLessThan(
      getTeamCapabilityRank('OrgUser'),
    );
    expect(getTeamCapabilityRank(undefined)).toBe(TEAM_CAPABILITY_PRIORITY.length);
  });

  it('classifies org, staff, field-ops (RideLeader+), and family roles accurately', () => {
    trace("FR-030-AC-1");

    for (const role of ORG_ROLES) {
      expect(isOrgWideRole(role)).toBe(true);
      expect(isStaffRole(role)).toBe(true);
      expect(isFamilyRole(role)).toBe(false);
    }

    for (const role of STAFF_TEAM_ROLES) {
      expect(isOrgWideRole(role)).toBe(false);
      expect(isStaffRole(role)).toBe(true);
      expect(isFamilyRole(role)).toBe(false);
    }

    for (const role of FAMILY_TEAM_ROLES) {
      expect(isOrgWideRole(role)).toBe(false);
      expect(isStaffRole(role)).toBe(false);
      expect(isFieldOpsRole(role)).toBe(false);
      expect(isFamilyRole(role)).toBe(true);
    }

    // Field ops strictly gates Trailhead & Lap Tapper to RideLeader+
    expect(isFieldOpsRole('SuperAdmin')).toBe(true);
    expect(isFieldOpsRole('OrgAdmin')).toBe(true);
    expect(isFieldOpsRole('OrgManager')).toBe(true);
    expect(isFieldOpsRole('TeamAdmin')).toBe(true);
    expect(isFieldOpsRole('TeamManager')).toBe(true);
    expect(isFieldOpsRole('RideLeader')).toBe(true);
    expect(isFieldOpsRole('OrgUser')).toBe(false);
    expect(isFieldOpsRole('TeamUser')).toBe(false);
    expect(isFieldOpsRole('Parent')).toBe(false);
    expect(isFieldOpsRole('Athlete')).toBe(false);
    expect(isFieldOpsRole(undefined)).toBe(false);
  });
});
