import type { FastifyInstance } from 'fastify';
import { AthleteDynamoRepository } from '../../adapters/athlete-dynamo-repository.js';
import { GuardianLinkDynamoRepository } from '../../adapters/guardian-link-dynamo-repository.js';
import type { Athlete } from '../../domain/athlete.js';
import { requireOrgContext } from '../../lib/middleware.js';
import { success } from '../../lib/response.js';
import { loadAllPages } from '../../lib/team-scoping.js';
import type { AthleteRepository } from '../../ports/athlete-repository.js';
import type { GuardianLinkRepository } from '../../ports/guardian-link-repository.js';

export interface MeAthletesRoutesOptions {
  guardianLinkRepository?: GuardianLinkRepository;
  athleteRepository?: AthleteRepository;
}

export default async function meAthletesRoutes(
  fastify: FastifyInstance,
  options: MeAthletesRoutesOptions = {},
): Promise<void> {
  const guardianLinkRepository =
    options.guardianLinkRepository ?? new GuardianLinkDynamoRepository();
  const athleteRepository =
    options.athleteRepository ?? new AthleteDynamoRepository();

  fastify.get(
    '/me/athletes',
    { preHandler: [requireOrgContext()] },
    async (request, reply) => {
      const organizationId = request.organizationId;
      const userId = request.userId;

      if (!userId) {
        return success(reply, { items: [] });
      }

      const [guardianLinks, orgAthletes] = await Promise.all([
        guardianLinkRepository.listByParent(organizationId, userId),
        loadAllPages((cursor) =>
          athleteRepository.listByOrganization(organizationId, {
            limit: 100,
            cursor,
          }),
        ),
      ]);

      const activeLinkedIds = Array.from(
        new Set(
          guardianLinks
            .filter((link) => link.status === 'active')
            .map((link) => link.athleteId),
        ),
      );

      const resultById = new Map<string, Athlete>();

      if (activeLinkedIds.length > 0) {
        const linkedAthletes = await Promise.all(
          activeLinkedIds.map((athleteId) =>
            athleteRepository.getById(organizationId, athleteId),
          ),
        );
        for (const athlete of linkedAthletes) {
          if (athlete) {
            resultById.set(athlete.athleteId, athlete);
          }
        }
      }

      for (const athlete of orgAthletes) {
        if (athlete.userId === userId && !resultById.has(athlete.athleteId)) {
          resultById.set(athlete.athleteId, athlete);
        }
      }

      return success(reply, { items: Array.from(resultById.values()) });
    },
  );
}
