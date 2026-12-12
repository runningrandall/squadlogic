import type { ListOptions, ListResult } from '../domain/pagination.js';
import type {
  CreatePracticeTemplateDto,
  PracticeTemplate,
  PracticeTemplateCategory,
  UpdatePracticeTemplateDto,
} from '../domain/practice-template.js';

export interface PracticeTemplateRepository {
  create(
    template: CreatePracticeTemplateDto & {
      organizationId: string;
      templateId: string;
      createdBy: string;
    },
  ): Promise<PracticeTemplate>;
  getById(organizationId: string, templateId: string): Promise<PracticeTemplate | null>;
  listByOrganization(
    organizationId: string,
    options?: ListOptions & { category?: PracticeTemplateCategory },
  ): Promise<ListResult<PracticeTemplate>>;
  update(
    organizationId: string,
    templateId: string,
    data: UpdatePracticeTemplateDto,
  ): Promise<PracticeTemplate>;
  delete(organizationId: string, templateId: string): Promise<void>;
}
