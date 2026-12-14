/**
 * Expo Router Chat tab entry (`mobile/app/(tabs)/chat.ts`).
 */

import {
  ChatScreenController,
  type ChatScreenControllerDeps,
} from '../../src/screens/chat-screen.js';

export const chatTabRoute = {
  id: 'chat' as const,
  route: '/(tabs)/chat' as const,
  title: 'Chat',
  requiresFieldOps: false,
  createController(deps: ChatScreenControllerDeps): ChatScreenController {
    return new ChatScreenController(deps);
  },
} as const;

export default chatTabRoute;
