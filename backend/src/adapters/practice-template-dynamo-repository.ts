import type { ListOptions, ListResult } from '../domain/pagination.js';
import type {
  CreatePracticeTemplateDto,
  PracticeTemplate,
  PracticeTemplateCategory,
  UpdatePracticeTemplateDto,
} from '../domain/practice-template.js';
import { PracticeTemplateEntity } from '../entities/practice-template.js';
import { NotFoundError } from '../lib/errors.js';
import type { PracticeTemplateRepository } from '../ports/practice-template-repository.js';

function toDomainTemplate(item: unknown): PracticeTemplate {
  return {
    ...(item as Omit<PracticeTemplate, 'isBuiltIn'>),
    isBuiltIn: false,
  };
}

export class PracticeTemplateDynamoRepository implements PracticeTemplateRepository {
  async create(
    template: CreatePracticeTemplateDto & {
      organizationId: string;
      templateId: string;
      createdBy: string;
    },
  ): Promise<PracticeTemplate> {
    const result = await PracticeTemplateEntity.create({
      organizationId: template.organizationId,
      templateId: template.templateId,
      title: template.title,
      category: template.category,
      skillLevel: template.skillLevel,
      durationMinutes: template.durationMinutes,
      summary: template.summary,
      equipmentNeeded: template.equipmentNeeded,
      drills: template.drills,
      createdBy: template.createdBy,
      ...(template.safetyNotes !== undefined && { safetyNotes: template.safetyNotes }),
    }).go();

    return toDomainTemplate(result.data);
  }

  async getById(organizationId: string, templateId: string): Promise<PracticeTemplate | null> {
    const result = await PracticeTemplateEntity.get({ organizationId, templateId }).go();
    return result.data ? toDomainTemplate(result.data) : null;
  }

  async listByOrganization(
    organizationId: string,
    options?: ListOptions & { category?: PracticeTemplateCategory },
  ): Promise<ListResult<PracticeTemplate>> {
    const key = options?.category
      ? { organizationId, category: options.category }
      : { organizationId };

    const result = await PracticeTemplateEntity.query
      .byOrganization(key)
      .go({
        limit: options?.limit ?? 100,
        ...(options?.cursor && { cursor: options.cursor }),
      });

    return {
      items: result.data.map(toDomainTemplate),
      cursor: result.cursor ?? undefined,
    };
  }

  async update(
    organizationId: string,
    templateId: string,
    data: UpdatePracticeTemplateDto,
  ): Promise<PracticeTemplate> {
    const result = await PracticeTemplateEntity.patch({ organizationId, templateId })
      .set(data)
      .go({ response: 'all_new' });

    if (!result.data) {
      throw new NotFoundError(`PracticeTemplate ${templateId} not found`);
    }

    return toDomainTemplate(result.data);
  }

  async delete(organizationId: string, templateId: string): Promise<void> {
    await PracticeTemplateEntity.delete({ organizationId, templateId }).go();
  }
}
