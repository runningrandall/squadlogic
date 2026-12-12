import type { CreateBrandingDto, TeamBranding, UpdateBrandingDto } from '../domain/team-branding.js';

export interface TeamBrandingRepository {
  create(branding: CreateBrandingDto & { brandingId: string; organizationId: string }): Promise<TeamBranding>;
  getByOrganization(organizationId: string): Promise<TeamBranding | null>;
  update(
    organizationId: string,
    brandingId: string,
    data: UpdateBrandingDto & { logoUrl?: string | null },
  ): Promise<TeamBranding>;
}
