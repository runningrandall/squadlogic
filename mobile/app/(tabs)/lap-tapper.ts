/**
 * Expo Router Race Day Lap Tapper tab entry (`mobile/app/(tabs)/lap-tapper.ts`).
 */

import {
  LapTapperScreenController,
  type LapTapperScreenControllerDeps,
} from '../../src/screens/lap-tapper-screen.js';
import { MOBILE_TOUCH_TARGETS } from '../../src/theme/theme.js';

export const lapTapperTabRoute = {
  id: 'lap-tapper' as const,
  route: '/(tabs)/lap-tapper' as const,
  title: 'Lap Tapper',
  requiresFieldOps: true,
  minTouchTargetPt: MOBILE_TOUCH_TARGETS.glovedAction,
  createController(
    deps: LapTapperScreenControllerDeps,
  ): LapTapperScreenController {
    return new LapTapperScreenController(deps);
  },
} as const;

export default lapTapperTabRoute;
