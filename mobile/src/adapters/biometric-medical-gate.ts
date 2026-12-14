/**
 * Biometric access gate protecting cached youth athlete medical and emergency
 * cards on Trailhead Check-In (`FR-030`, `FR-030-AC-3`).
 *
 * Enforces:
 * - Face ID / Touch ID / Android Biometrics with OS device passcode fallback
 *   (`disableDeviceFallback: false`) so coaches wearing helmets/gloves can still
 *   authenticate safely at the trailhead.
 * - Strict `(userId, teamId)` scoped unlock with configurable idle timeout (default 5 min).
 * - Immediate auto-relock when the app moves to `background` or `inactive`,
 *   and whenever the active team changes.
 */

import type { ExpoLocalAuthenticationModule } from '../types/expo-modules.js';
import { loadExpoModule } from './expo-module-loader.js';

export const DEFAULT_MEDICAL_GATE_IDLE_TIMEOUT_MS = 5 * 60 * 1000;
export const DEFAULT_BIOMETRIC_PROMPT =
  'Unlock cached youth athlete medical & emergency cards';

export interface BiometricAuthOptions {
  promptMessage: string;
  cancelLabel?: string;
  fallbackLabel?: string;
  disableDeviceFallback?: boolean;
}

export interface BiometricAuthResult {
  success: boolean;
  error?: string;
  warning?: string;
}

export interface BiometricProvider {
  hasHardwareAsync(): Promise<boolean>;
  isEnrolledAsync(): Promise<boolean>;
  authenticateAsync(options: BiometricAuthOptions): Promise<BiometricAuthResult>;
}

export interface MedicalGateScope {
  userId: string;
  teamId: string;
}

export type AppLifecycleState = 'active' | 'background' | 'inactive';

export type BiometricLockErrorCode =
  | 'BIOMETRIC_LOCKED'
  | 'BIOMETRIC_UNAVAILABLE'
  | 'BIOMETRIC_CANCELLED';

export class BiometricLockError extends Error {
  readonly code: BiometricLockErrorCode;

  constructor(
    message = 'Biometric authentication is required to view cached youth medical cards.',
    code: BiometricLockErrorCode = 'BIOMETRIC_LOCKED',
  ) {
    super(message);
    this.name = 'BiometricLockError';
    this.code = code;
  }
}

export interface BiometricMedicalGateOptions {
  idleTimeoutMs?: number;
  now?: () => number;
  promptMessage?: string;
}

function normalizeScope(scope: MedicalGateScope): MedicalGateScope {
  const userId = scope.userId.trim();
  const teamId = scope.teamId.trim();
  if (!userId || !teamId) {
    throw new BiometricLockError(
      'BiometricMedicalGate requires non-empty userId and teamId.',
      'BIOMETRIC_LOCKED',
    );
  }
  return { userId, teamId };
}

export function createExpoBiometricProvider(): BiometricProvider {
  let cachedModule: ExpoLocalAuthenticationModule | null = null;

  async function getModule(): Promise<ExpoLocalAuthenticationModule> {
    if (!cachedModule) {
      cachedModule = await loadExpoModule<ExpoLocalAuthenticationModule>(
        'expo-local-authentication',
      );
    }
    return cachedModule;
  }

  return {
    async hasHardwareAsync(): Promise<boolean> {
      const mod = await getModule();
      return mod.hasHardwareAsync();
    },
    async isEnrolledAsync(): Promise<boolean> {
      const mod = await getModule();
      return mod.isEnrolledAsync();
    },
    async authenticateAsync(
      options: BiometricAuthOptions,
    ): Promise<BiometricAuthResult> {
      const mod = await getModule();
      return mod.authenticateAsync(options);
    },
  };
}

export class BiometricMedicalGate {
  private readonly provider: BiometricProvider;
  private readonly idleTimeoutMs: number;
  private readonly now: () => number;
  private readonly promptMessage: string;

  private unlockedScope: MedicalGateScope | null = null;
  private unlockedUntil = 0;

  constructor(
    provider: BiometricProvider,
    options: BiometricMedicalGateOptions = {},
  ) {
    this.provider = provider;
    this.idleTimeoutMs =
      options.idleTimeoutMs ?? DEFAULT_MEDICAL_GATE_IDLE_TIMEOUT_MS;
    this.now = options.now ?? (() => Date.now());
    this.promptMessage = options.promptMessage ?? DEFAULT_BIOMETRIC_PROMPT;
  }

  isUnlocked(scope: MedicalGateScope): boolean {
    if (!this.unlockedScope) {
      return false;
    }

    const currentTime = this.now();
    if (currentTime >= this.unlockedUntil) {
      this.lock();
      return false;
    }

    const normalized = normalizeScope(scope);
    return (
      this.unlockedScope.userId === normalized.userId &&
      this.unlockedScope.teamId === normalized.teamId
    );
  }

  async unlock(scope: MedicalGateScope): Promise<boolean> {
    const normalized = normalizeScope(scope);

    try {
      const [hasHardware, isEnrolled] = await Promise.all([
        this.provider.hasHardwareAsync(),
        this.provider.isEnrolledAsync(),
      ]);

      if (!hasHardware || !isEnrolled) {
        this.lock();
        return false;
      }

      const result = await this.provider.authenticateAsync({
        promptMessage: this.promptMessage,
        cancelLabel: 'Cancel',
        fallbackLabel: 'Use Passcode',
        disableDeviceFallback: false,
      });

      if (!result.success) {
        this.lock();
        return false;
      }

      this.unlockedScope = normalized;
      this.unlockedUntil = this.now() + this.idleTimeoutMs;
      return true;
    } catch {
      this.lock();
      return false;
    }
  }

  lock(): void {
    this.unlockedScope = null;
    this.unlockedUntil = 0;
  }

  onAppStateChange(nextState: AppLifecycleState): void {
    if (nextState === 'background' || nextState === 'inactive') {
      this.lock();
    }
  }

  onTeamSwitch(newTeamId: string): void {
    void newTeamId;
    this.lock();
  }

  async readProtectedMedicalCard<T>(
    scope: MedicalGateScope,
    readFn: () => T | Promise<T>,
  ): Promise<T> {
    if (!this.isUnlocked(scope)) {
      throw new BiometricLockError();
    }

    this.unlockedUntil = this.now() + this.idleTimeoutMs;
    return await readFn();
  }
}
