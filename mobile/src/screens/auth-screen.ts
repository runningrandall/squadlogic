/**
 * Mobile Auth & Onboarding screen controller (`FR-029`, `FR-030`, Apple Guidelines 4.8 & 5.1.1).
 *
 * Encapsulates:
 * - Sign in with Apple (`SignInWithApple`) and Sign in with Google (`Google`) via system browser
 * - Invite code redemption (`POST /onboarding/join`)
 * - Unauthenticated legal links (`/privacy`, `/terms`)
 * - Post-login bootstrap: fetches onboarding status, registers push device,
 *   and purges unauthorized offline team packs/outbox records
 */

import {
  getEffectiveTeamRole,
  isOrgWideRole,
  type DevicePlatform,
  type DeviceToken,
  type JoinInvitationInput,
  type JoinInvitationResult,
  type OfflineStoreEngine,
  type OnboardingStatus,
  type SquadLogicApiClient,
  type UserRole,
} from '@squadlogic/shared';
import type {
  MobileAuthClient,
  MobileOAuthSignInResult,
} from '../adapters/mobile-auth-client.js';
import type { MobilePushClient } from '../adapters/mobile-push-client.js';
import {
  getVisibleTabs,
  type MobileTabDefinition,
} from '../navigation/tabs.js';

export const SQUADLOGIC_PRIVACY_URL = 'https://squadlogic.io/privacy';
export const SQUADLOGIC_TERMS_URL = 'https://squadlogic.io/terms';

export interface MobileLegalLinks {
  readonly privacyPolicyUrl: string;
  readonly termsOfServiceUrl: string;
}

export const MOBILE_LEGAL_LINKS: MobileLegalLinks = {
  privacyPolicyUrl: SQUADLOGIC_PRIVACY_URL,
  termsOfServiceUrl: SQUADLOGIC_TERMS_URL,
} as const;

export type AuthScreenApiClient = Pick<
  SquadLogicApiClient,
  'getOnboardingStatus' | 'joinInvitation' | 'registerDevice' | 'deleteDevice'
>;

export interface AuthScreenControllerDeps {
  mobileAuthClient: Pick<
    MobileAuthClient,
    'signInWithProvider' | 'getSession' | 'saveSession' | 'clearSession'
  >;
  apiClient: AuthScreenApiClient;
  mobilePushClient?: Pick<MobilePushClient, 'registerDevice' | 'unregisterDevice'>;
  offlineStore?: Pick<OfflineStoreEngine, 'purgeUnauthorizedTeams' | 'wipeAll'>;
}

export interface BootstrapSessionOptions {
  userId?: string;
  activeTeamId?: string;
  platform?: DevicePlatform;
  deviceName?: string;
  registerPush?: boolean;
}

export interface BootstrapSessionResult {
  onboardingStatus: OnboardingStatus;
  activeTeamId: string | undefined;
  effectiveRole: UserRole | undefined;
  visibleTabs: MobileTabDefinition[];
  registeredDevice: DeviceToken | null;
  purgedOfflineItems: number;
  pushRegistrationError?: string;
}

export class AuthScreenController {
  private readonly mobileAuthClient: AuthScreenControllerDeps['mobileAuthClient'];
  private readonly apiClient: AuthScreenApiClient;
  private readonly mobilePushClient?: AuthScreenControllerDeps['mobilePushClient'];
  private readonly offlineStore?: AuthScreenControllerDeps['offlineStore'];

  readonly legalLinks: MobileLegalLinks = MOBILE_LEGAL_LINKS;

  constructor(deps: AuthScreenControllerDeps) {
    this.mobileAuthClient = deps.mobileAuthClient;
    this.apiClient = deps.apiClient;
    this.mobilePushClient = deps.mobilePushClient;
    this.offlineStore = deps.offlineStore;
  }

  getLegalLinks(): MobileLegalLinks {
    return this.legalLinks;
  }

  signInWithApple(): Promise<MobileOAuthSignInResult> {
    return this.mobileAuthClient.signInWithProvider('SignInWithApple');
  }

  signInWithGoogle(): Promise<MobileOAuthSignInResult> {
    return this.mobileAuthClient.signInWithProvider('Google');
  }

  async joinWithInviteCode(code: string): Promise<JoinInvitationResult> {
    const trimmed = code.trim();
    if (!trimmed) {
      throw new Error('Invite code is required.');
    }
    const payload: JoinInvitationInput = { code: trimmed };
    return this.apiClient.joinInvitation(payload);
  }

  async bootstrapSession(
    options: BootstrapSessionOptions = {},
  ): Promise<BootstrapSessionResult> {
    const onboardingStatus = await this.apiClient.getOnboardingStatus();
    const session = await this.mobileAuthClient.getSession();
    const userId = options.userId ?? session?.userId;

    const activeTeamId =
      options.activeTeamId ??
      onboardingStatus.teamId ??
      onboardingStatus.teamMemberships[0]?.teamId;

    const matchedMembership = activeTeamId
      ? onboardingStatus.teamMemberships.find(
          (membership) => membership.teamId === activeTeamId,
        )
      : onboardingStatus.teamMemberships[0];

    const effectiveRole = getEffectiveTeamRole(
      onboardingStatus.orgRole,
      matchedMembership?.role ?? onboardingStatus.role,
    );

    const activeTeamIds = new Set<string>(
      onboardingStatus.teamMemberships.map((membership) => membership.teamId),
    );
    if (onboardingStatus.teamId) {
      activeTeamIds.add(onboardingStatus.teamId);
    }

    let purgedOfflineItems = 0;
    if (this.offlineStore && userId && onboardingStatus.organizationId) {
      purgedOfflineItems = await this.offlineStore.purgeUnauthorizedTeams(
        userId,
        onboardingStatus.organizationId,
        Array.from(activeTeamIds),
        { allowAllOrgTeams: isOrgWideRole(onboardingStatus.orgRole) },
      );
    }

    let registeredDevice: DeviceToken | null = null;
    let pushRegistrationError: string | undefined;

    if (
      this.mobilePushClient &&
      options.registerPush !== false &&
      options.platform
    ) {
      try {
        registeredDevice = await this.mobilePushClient.registerDevice(
          this.apiClient,
          options.platform,
          options.deviceName,
        );
      } catch (error: unknown) {
        pushRegistrationError =
          error instanceof Error ? error.message : 'Push registration failed';
      }
    }

    return {
      onboardingStatus,
      activeTeamId,
      effectiveRole,
      visibleTabs: getVisibleTabs(effectiveRole),
      registeredDevice,
      purgedOfflineItems,
      ...(pushRegistrationError ? { pushRegistrationError } : {}),
    };
  }
}
