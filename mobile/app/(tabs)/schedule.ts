/**
 * Expo Router Schedule tab entry (`mobile/app/(tabs)/schedule.ts`).
 */

import {
  ScheduleScreenController,
  type ScheduleScreenControllerDeps,
} from '../../src/screens/schedule-screen.js';

export const scheduleTabRoute = {
  id: 'schedule' as const,
  route: '/(tabs)/schedule' as const,
  title: 'Schedule',
  requiresFieldOps: false,
  createController(
    deps: ScheduleScreenControllerDeps,
  ): ScheduleScreenController {
    return new ScheduleScreenController(deps);
  },
} as const;

export default scheduleTabRoute;
