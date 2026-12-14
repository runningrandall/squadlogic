/**
 * Tactile haptic feedback adapter for Race Day Lap Tapper and offline sync
 * notifications (`FR-030`, `FR-030-AC-3`).
 *
 * Delivers distinct haptic cues coaches can feel through cycling gloves without
 * taking their eyes off the finish chute, respects user preferences, and
 * swallows unsupported-hardware errors safely.
 */

import type { ExpoHapticsModule } from '../types/expo-modules.js';
import { loadExpoModule } from './expo-module-loader.js';

export type HapticImpactStyle = 'light' | 'medium' | 'heavy';
export type HapticNotificationType = 'success' | 'warning' | 'error';

export interface HapticsProvider {
  impactAsync(style: HapticImpactStyle): Promise<void>;
  notificationAsync(type: HapticNotificationType): Promise<void>;
}

export interface LapHapticsOptions {
  enabled?: boolean;
}

export function createExpoHapticsProvider(): HapticsProvider {
  let cachedModule: ExpoHapticsModule | null = null;

  async function getModule(): Promise<ExpoHapticsModule> {
    if (!cachedModule) {
      cachedModule = await loadExpoModule<ExpoHapticsModule>('expo-haptics');
    }
    return cachedModule;
  }

  return {
    async impactAsync(style: HapticImpactStyle): Promise<void> {
      const mod = await getModule();
      const mapped =
        style === 'heavy'
          ? mod.ImpactFeedbackStyle.Heavy
          : style === 'medium'
            ? mod.ImpactFeedbackStyle.Medium
            : mod.ImpactFeedbackStyle.Light;
      await mod.impactAsync(mapped);
    },
    async notificationAsync(type: HapticNotificationType): Promise<void> {
      const mod = await getModule();
      const mapped =
        type === 'success'
          ? mod.NotificationFeedbackType.Success
          : type === 'warning'
            ? mod.NotificationFeedbackType.Warning
            : mod.NotificationFeedbackType.Error;
      await mod.notificationAsync(mapped);
    },
  };
}

export class LapHaptics {
  private readonly provider: HapticsProvider;
  private enabled: boolean;

  constructor(provider: HapticsProvider, options: LapHapticsOptions = {}) {
    this.provider = provider;
    this.enabled = options.enabled ?? true;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  async onLapTap(): Promise<void> {
    if (!this.enabled) {
      return;
    }
    try {
      await this.provider.impactAsync('heavy');
    } catch {
      // Unsupported hardware (simulators, tablets without Taptic Engine) must never interrupt lap timing.
    }
  }

  async onLapUndo(): Promise<void> {
    if (!this.enabled) {
      return;
    }
    try {
      await this.provider.impactAsync('light');
    } catch {
      // Ignore unsupported-hardware haptic errors.
    }
  }

  async onSyncSuccess(): Promise<void> {
    if (!this.enabled) {
      return;
    }
    try {
      await this.provider.notificationAsync('success');
    } catch {
      // Ignore unsupported-hardware haptic errors.
    }
  }

  async onQuarantineWarning(): Promise<void> {
    if (!this.enabled) {
      return;
    }
    try {
      await this.provider.notificationAsync('warning');
    } catch {
      // Ignore unsupported-hardware haptic errors.
    }
  }
}
