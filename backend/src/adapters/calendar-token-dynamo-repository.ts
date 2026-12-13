import { randomBytes } from 'node:crypto';
import { PutCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { CalendarTokenEntity } from '../entities/calendar-token.js';
import { dynamoClient } from '../lib/dynamodb.js';
import type {
  CalendarTokenRecord,
  CalendarTokenRepository,
} from '../ports/calendar-token-repository.js';

function generateOpaqueCalendarToken(): string {
  return randomBytes(16).toString('base64url');
}

export class CalendarTokenDynamoRepository implements CalendarTokenRepository {
  async getByToken(calendarToken: string): Promise<CalendarTokenRecord | null> {
    if (!calendarToken) return null;
    const result = await CalendarTokenEntity.get({ calendarToken }).go();
    return (result.data as unknown as CalendarTokenRecord | null) ?? null;
  }

  async getByTeam(organizationId: string, teamId: string): Promise<CalendarTokenRecord | null> {
    const result = await CalendarTokenEntity.query
      .byTeam({ organizationId, teamId })
      .go({ limit: 1 });
    return (result.data[0] as unknown as CalendarTokenRecord | undefined) ?? null;
  }

  async getOrCreateForTeam(organizationId: string, teamId: string): Promise<CalendarTokenRecord> {
    const existing = await this.getByTeam(organizationId, teamId);
    if (existing) {
      return existing;
    }

    const calendarToken = generateOpaqueCalendarToken();
    const result = await CalendarTokenEntity.put({
      calendarToken,
      organizationId,
      teamId,
    }).go();

    return result.data as unknown as CalendarTokenRecord;
  }

  async rotateToken(organizationId: string, teamId: string): Promise<CalendarTokenRecord> {
    const existing = await this.getByTeam(organizationId, teamId);
    const calendarToken = generateOpaqueCalendarToken();
    const putParams = CalendarTokenEntity.put({
      calendarToken,
      organizationId,
      teamId,
    }).params() as { TableName: string; Item: Record<string, unknown> };

    if (existing) {
      const deleteParams = CalendarTokenEntity.delete({
        calendarToken: existing.calendarToken,
      }).params() as { TableName: string; Key: Record<string, unknown> };

      await dynamoClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Delete: {
                TableName: deleteParams.TableName,
                Key: deleteParams.Key,
              },
            },
            {
              Put: {
                TableName: putParams.TableName,
                Item: putParams.Item,
                ConditionExpression: 'attribute_not_exists(pk)',
              },
            },
          ],
        }),
      );
    } else {
      await dynamoClient.send(
        new PutCommand({
          TableName: putParams.TableName,
          Item: putParams.Item,
          ConditionExpression: 'attribute_not_exists(pk)',
        }),
      );
    }

    return {
      calendarToken,
      organizationId,
      teamId,
      createdAt: (putParams.Item.createdAt as string | undefined) ?? new Date().toISOString(),
    };
  }
}
