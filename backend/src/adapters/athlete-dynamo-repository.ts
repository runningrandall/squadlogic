import type { CreateAthleteDto, Athlete, UpdateAthleteDto } from '../domain/athlete.js';
import type { ListOptions, ListResult } from '../domain/pagination.js';
import { AthleteEntity } from '../entities/athlete.js';
import { NotFoundError } from '../lib/errors.js';
import type { AthleteRepository } from '../ports/athlete-repository.js';

function omitUndefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(obj).filter(([, value]) => value !== undefined && value !== null),
  ) as Partial<T>;
}

export class AthleteDynamoRepository implements AthleteRepository {
  async create(
    athlete: CreateAthleteDto & { athleteId: string; organizationId: string },
  ): Promise<Athlete> {
    const optionalFields = omitUndefined({
      dateOfBirth: athlete.dateOfBirth,
      grade: athlete.grade,
      jerseyNumber: athlete.jerseyNumber,
      emergencyContactName: athlete.emergencyContactName,
      emergencyContactPhone: athlete.emergencyContactPhone,
      guardians: athlete.guardians,
      medicalConditions: athlete.medicalConditions,
      allergies: athlete.allergies,
      medications: athlete.medications,
      dietaryNotes: athlete.dietaryNotes,
      seasonYear: athlete.seasonYear,
      pitzoneStatus: athlete.pitzoneStatus,
      duesStatus: athlete.duesStatus,
      kitOrdered: athlete.kitOrdered,
      kitPickedUp: athlete.kitPickedUp,
      teamsGuestUserId: athlete.teamsGuestUserId,
      userId: athlete.userId,
      stravaAthleteId: athlete.stravaAthleteId,
      notes: athlete.notes,
    });

    const result = await AthleteEntity.create({
      athleteId: athlete.athleteId,
      organizationId: athlete.organizationId,
      firstName: athlete.firstName,
      lastName: athlete.lastName,
      email: athlete.email,
      phone: athlete.phone ?? '',
      status: 'active',
      positions: athlete.positions ?? [],
      ...optionalFields,
    }).go();

    return result.data as unknown as Athlete;
  }

  async getById(organizationId: string, athleteId: string): Promise<Athlete | null> {
    const result = await AthleteEntity.get({
      organizationId,
      athleteId,
    }).go();

    return (result.data as unknown as Athlete) ?? null;
  }

  async listByOrganization(
    organizationId: string,
    options?: ListOptions,
  ): Promise<ListResult<Athlete>> {
    const query = AthleteEntity.query
      .byOrganization({ organizationId })
      .go({
        limit: options?.limit ?? 25,
        ...(options?.cursor && { cursor: options.cursor }),
      });

    const result = await query;

    return {
      items: result.data as unknown as Athlete[],
      cursor: result.cursor ?? undefined,
    };
  }

  async update(
    organizationId: string,
    athleteId: string,
    data: UpdateAthleteDto,
  ): Promise<Athlete> {
    const { userId, ...rest } = data;
    const setData: Record<string, unknown> = { ...rest };
    if (userId !== undefined && userId !== null) {
      setData.userId = userId;
    }

    const patch = AthleteEntity.patch({
      organizationId,
      athleteId,
    });

    const result =
      userId === null
        ? Object.keys(setData).length > 0
          ? await patch.set(setData).remove(['userId']).go({ response: 'all_new' })
          : await patch.remove(['userId']).go({ response: 'all_new' })
        : await patch.set(setData).go({ response: 'all_new' });

    if (!result.data) {
      throw new NotFoundError(`Athlete ${athleteId} not found`);
    }

    return result.data as unknown as Athlete;
  }

  async delete(organizationId: string, athleteId: string): Promise<void> {
    await AthleteEntity.delete({
      organizationId,
      athleteId,
    }).go();
  }
}
