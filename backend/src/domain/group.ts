import { z } from 'zod';

export interface GroupCoverage {
  riderCount: number;
  leaderCount: number;
  targetRatio: number;
  minLeaders: number;
  requiredLeaders: number;
  ratio: number | null;
  meetsRatio: boolean;
  meetsTwoAdultRule: boolean;
  headcountForTrailSync: number;
}

export function computeGroupCoverage(
  riderCount: number,
  leaderCount: number,
  targetRatio: number,
  minLeaders: number,
): GroupCoverage {
  const safeRatio = Math.max(2, Math.min(20, targetRatio));
  const safeMinLeaders = Math.max(2, minLeaders);
  const ratioNeeded = riderCount > 0 ? Math.ceil(riderCount / safeRatio) : 0;
  const requiredLeaders = Math.max(safeMinLeaders, ratioNeeded);
  const ratio = leaderCount > 0 ? Number((riderCount / leaderCount).toFixed(1)) : null;

  return {
    riderCount,
    leaderCount,
    targetRatio: safeRatio,
    minLeaders: safeMinLeaders,
    requiredLeaders,
    ratio,
    meetsRatio: leaderCount >= requiredLeaders,
    meetsTwoAdultRule: leaderCount >= safeMinLeaders,
    headcountForTrailSync: riderCount + leaderCount,
  };
}

export interface Group {
  groupId: string;
  teamId: string;
  organizationId: string;
  name: string;
  description: string;
  aliases: string[];
  sortOrder?: number;
  targetRatio?: number;
  minLeaders?: number;
  leaderCoachIds?: string[];
  teamsChannelId?: string | null;
  teamsChannelName?: string | null;
  status: 'active' | 'inactive';
  createdAt: string;
  updatedAt: string;
}

export const CreateGroupSchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().max(1000).default(''),
  aliases: z.string().array().default([]),
  sortOrder: z.number().int().min(0).max(100).optional(),
  targetRatio: z.number().int().min(2).max(20).optional(),
  minLeaders: z.number().int().min(2).max(6).optional(),
  leaderCoachIds: z.array(z.string().min(1)).optional(),
  teamsChannelId: z.string().max(200).optional(),
  teamsChannelName: z.string().max(200).optional(),
  teamId: z.string().min(1),
});

export type CreateGroupDto = z.output<typeof CreateGroupSchema>;

export const UpdateGroupSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  description: z.string().max(1000).optional(),
  aliases: z.string().array().optional(),
  sortOrder: z.number().int().min(0).max(100).optional(),
  targetRatio: z.number().int().min(2).max(20).optional(),
  minLeaders: z.number().int().min(2).max(6).optional(),
  leaderCoachIds: z.array(z.string().min(1)).optional(),
  teamsChannelId: z.string().max(200).optional(),
  teamsChannelName: z.string().max(200).optional(),
  status: z.enum(['active', 'inactive']).optional(),
});

export type UpdateGroupDto = z.infer<typeof UpdateGroupSchema>;
