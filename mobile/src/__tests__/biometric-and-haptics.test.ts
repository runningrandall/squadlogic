import { describe, expect, it, vi } from 'vitest';
import {
  BiometricLockError,
  BiometricMedicalGate,
  LapHaptics,
  type BiometricAuthOptions,
  type BiometricAuthResult,
  type BiometricProvider,
  type HapticsProvider,
} from '../adapters/index.js';
import { trace } from '../test-utils/trace.js';

function createMockBiometricProvider(overrides?: {
  hasHardware?: boolean;
  isEnrolled?: boolean;
  authResult?: BiometricAuthResult;
  authError?: Error;
}) {
  const hasHardwareAsync = vi
    .fn<() => Promise<boolean>>()
    .mockResolvedValue(overrides?.hasHardware ?? true);
  const isEnrolledAsync = vi
    .fn<() => Promise<boolean>>()
    .mockResolvedValue(overrides?.isEnrolled ?? true);
  const authenticateAsync = vi
    .fn<(options: BiometricAuthOptions) => Promise<BiometricAuthResult>>()
    .mockImplementation(async () => {
      if (overrides?.authError) {
        throw overrides.authError;
      }
      return overrides?.authResult ?? { success: true };
    });

  const provider: BiometricProvider = {
    hasHardwareAsync,
    isEnrolledAsync,
    authenticateAsync,
  };

  return {
    provider,
    hasHardwareAsync,
    isEnrolledAsync,
    authenticateAsync,
  };
}

function createMockHapticsProvider(overrides?: {
  impactError?: Error;
  notificationError?: Error;
}) {
  const impactAsync = vi.fn(async () => {
    if (overrides?.impactError) {
      throw overrides.impactError;
    }
  });
  const notificationAsync = vi.fn(async () => {
    if (overrides?.notificationError) {
      throw overrides.notificationError;
    }
  });

  const provider: HapticsProvider = {
    impactAsync,
    notificationAsync,
  };

  return { provider, impactAsync, notificationAsync };
}

describe('BiometricMedicalGate', () => {
  const scopeA = { userId: 'coach-1', teamId: 'team-wasatch' };
  const scopeB = { userId: 'coach-1', teamId: 'team-park-city' };

  it('blocks cached youth medical card reads while locked and unlocks on biometric approval with OS passcode fallback enabled', async () => {
    trace("FR-030-AC-3");

    const { provider, authenticateAsync } = createMockBiometricProvider();
    let now = 1_700_000_000_000;
    const gate = new BiometricMedicalGate(provider, {
      idleTimeoutMs: 5 * 60 * 1000,
      now: () => now,
    });

    const readSpy = vi.fn(() => ({ allergies: 'Peanuts', emergencyPhone: '801-555-0199' }));

    expect(gate.isUnlocked(scopeA)).toBe(false);
    await expect(gate.readProtectedMedicalCard(scopeA, readSpy)).rejects.toBeInstanceOf(
      BiometricLockError,
    );
    expect(readSpy).not.toHaveBeenCalled();

    const unlocked = await gate.unlock(scopeA);
    expect(unlocked).toBe(true);
    expect(gate.isUnlocked(scopeA)).toBe(true);
    expect(authenticateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        disableDeviceFallback: false,
      }),
    );

    const card = await gate.readProtectedMedicalCard(scopeA, readSpy);
    expect(card).toEqual({ allergies: 'Peanuts', emergencyPhone: '801-555-0199' });
    expect(readSpy).toHaveBeenCalledTimes(1);

    // Different team scope remains locked even while scopeA is unlocked.
    expect(gate.isUnlocked(scopeB)).toBe(false);
    await expect(gate.readProtectedMedicalCard(scopeB, readSpy)).rejects.toBeInstanceOf(
      BiometricLockError,
    );

    // Idle timeout automatically re-locks access.
    now += 5 * 60 * 1000 + 1;
    expect(gate.isUnlocked(scopeA)).toBe(false);
    await expect(gate.readProtectedMedicalCard(scopeA, readSpy)).rejects.toBeInstanceOf(
      BiometricLockError,
    );
  });

  it('rejects unlock when biometric auth is cancelled, fails, or hardware/enrollment is unavailable', async () => {
    trace("FR-030-AC-3");

    const cancelled = createMockBiometricProvider({
      authResult: { success: false, error: 'user_cancel' },
    });
    const cancelledGate = new BiometricMedicalGate(cancelled.provider);
    expect(await cancelledGate.unlock(scopeA)).toBe(false);
    expect(cancelledGate.isUnlocked(scopeA)).toBe(false);

    const noHardware = createMockBiometricProvider({
      hasHardware: false,
      isEnrolled: false,
    });
    const noHardwareGate = new BiometricMedicalGate(noHardware.provider);
    expect(await noHardwareGate.unlock(scopeA)).toBe(false);
    expect(noHardware.authenticateAsync).not.toHaveBeenCalled();

    const throwing = createMockBiometricProvider({
      authError: new Error('Biometry lockout'),
    });
    const throwingGate = new BiometricMedicalGate(throwing.provider);
    expect(await throwingGate.unlock(scopeA)).toBe(false);
    expect(throwingGate.isUnlocked(scopeA)).toBe(false);
  });

  it('auto-relocks immediately on background, inactive, team switch, and explicit lock', async () => {
    trace("FR-030-AC-3");

    const { provider } = createMockBiometricProvider();
    const gate = new BiometricMedicalGate(provider);

    // Background transition re-locks.
    expect(await gate.unlock(scopeA)).toBe(true);
    gate.onAppStateChange('active');
    expect(gate.isUnlocked(scopeA)).toBe(true);
    gate.onAppStateChange('background');
    expect(gate.isUnlocked(scopeA)).toBe(false);

    // Inactive transition (app switcher / Control Center) re-locks.
    expect(await gate.unlock(scopeA)).toBe(true);
    gate.onAppStateChange('inactive');
    expect(gate.isUnlocked(scopeA)).toBe(false);

    // Team switch re-locks.
    expect(await gate.unlock(scopeA)).toBe(true);
    gate.onTeamSwitch('team-park-city');
    expect(gate.isUnlocked(scopeA)).toBe(false);

    // Explicit lock re-locks.
    expect(await gate.unlock(scopeA)).toBe(true);
    gate.lock();
    expect(gate.isUnlocked(scopeA)).toBe(false);
  });
});

describe('LapHaptics', () => {
  it('triggers heavy impact on lap tap, light impact on undo, and success/warning notifications', async () => {
    trace("FR-030-AC-3");

    const { provider, impactAsync, notificationAsync } = createMockHapticsProvider();
    const haptics = new LapHaptics(provider);

    await haptics.onLapTap();
    await haptics.onLapUndo();
    await haptics.onSyncSuccess();
    await haptics.onQuarantineWarning();

    expect(impactAsync).toHaveBeenNthCalledWith(1, 'heavy');
    expect(impactAsync).toHaveBeenNthCalledWith(2, 'light');
    expect(notificationAsync).toHaveBeenNthCalledWith(1, 'success');
    expect(notificationAsync).toHaveBeenNthCalledWith(2, 'warning');
  });

  it('respects enabled toggle and swallows unsupported-hardware errors safely', async () => {
    trace("FR-030-AC-3");

    const { provider, impactAsync, notificationAsync } = createMockHapticsProvider();
    const haptics = new LapHaptics(provider, { enabled: false });

    expect(haptics.isEnabled()).toBe(false);
    await haptics.onLapTap();
    await haptics.onLapUndo();
    await haptics.onSyncSuccess();
    await haptics.onQuarantineWarning();
    expect(impactAsync).not.toHaveBeenCalled();
    expect(notificationAsync).not.toHaveBeenCalled();

    haptics.setEnabled(true);
    expect(haptics.isEnabled()).toBe(true);
    await haptics.onLapTap();
    expect(impactAsync).toHaveBeenCalledWith('heavy');

    const failing = createMockHapticsProvider({
      impactError: new Error('Taptic Engine unavailable'),
      notificationError: new Error('Haptics unavailable'),
    });
    const resilientHaptics = new LapHaptics(failing.provider);
    await expect(resilientHaptics.onLapTap()).resolves.toBeUndefined();
    await expect(resilientHaptics.onLapUndo()).resolves.toBeUndefined();
    await expect(resilientHaptics.onSyncSuccess()).resolves.toBeUndefined();
    await expect(resilientHaptics.onQuarantineWarning()).resolves.toBeUndefined();
  });
});
