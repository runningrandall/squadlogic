/**
 * Expo Router Trailhead Check-In tab entry (`mobile/app/(tabs)/trailhead.ts`).
 */

import {
  TrailheadScreenController,
  type TrailheadScreenControllerDeps,
} from '../../src/screens/trailhead-screen.js';
import { MOBILE_TOUCH_TARGETS } from '../../src/theme/theme.js';

export const trailheadTabRoute = {
  id: 'trailhead' as const,
  route: '/(tabs)/trailhead' as const,
  title: 'Trailhead',
  requiresFieldOps: true,
  minTouchTargetPt: MOBILE_TOUCH_TARGETS.glovedAction,
  createController(
    deps: TrailheadScreenControllerDeps,
  ): TrailheadScreenController {
    return new TrailheadScreenController(deps);
  },
} as const;

export default trailheadTabRoute;
