/**
 * Minimal ambient type declarations for Expo SDK 53 native modules loaded
 * dynamically at runtime by SquadLogic's hexagonal mobile adapters.
 *
 * Keeps TypeScript strict mode and Node 26 Vitest runs completely decoupled
 * from React Native Metro / native binary installations in monorepo CI.
 */

export interface ExpoLocalAuthenticationModule {
  hasHardwareAsync(): Promise<boolean>;
  isEnrolledAsync(): Promise<boolean>;
  authenticateAsync(options?: {
    promptMessage?: string;
    cancelLabel?: string;
    fallbackLabel?: string;
    disableDeviceFallback?: boolean;
  }): Promise<{ success: boolean; error?: string; warning?: string }>;
}

export interface ExpoHapticsModule {
  ImpactFeedbackStyle: {
    Light: string;
    Medium: string;
    Heavy: string;
  };
  NotificationFeedbackType: {
    Success: string;
    Warning: string;
    Error: string;
  };
  impactAsync(style?: string): Promise<void>;
  notificationAsync(type?: string): Promise<void>;
}

export interface ExpoNotificationsModule {
  getPermissionsAsync(): Promise<{ status: 'granted' | 'denied' | 'undetermined' }>;
  requestPermissionsAsync(): Promise<{ status: 'granted' | 'denied' | 'undetermined' }>;
  getExpoPushTokenAsync(options?: { projectId?: string }): Promise<{ data: string }>;
  addNotificationResponseReceivedListener(
    listener: (response: {
      notification?: {
        request?: {
          content?: {
            data?: Record<string, unknown>;
          };
        };
      };
    }) => void,
  ): { remove(): void };
}

export interface ExpoSecureStoreModule {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

export interface ExpoWebBrowserModule {
  openAuthSessionAsync(
    url: string,
    redirectUrl?: string,
  ): Promise<
    | { type: 'success'; url: string }
    | { type: 'cancel' | 'dismiss' | 'locked' }
  >;
}

export interface ExpoSqliteDatabase {
  execAsync(source: string): Promise<void>;
  runAsync(
    source: string,
    ...params: (string | number | null)[]
  ): Promise<unknown>;
  getFirstAsync<T>(
    source: string,
    ...params: (string | number | null)[]
  ): Promise<T | null>;
  getAllAsync<T>(
    source: string,
    ...params: (string | number | null)[]
  ): Promise<T[]>;
}

export interface ExpoSqliteModule {
  openDatabaseAsync(databaseName: string): Promise<ExpoSqliteDatabase>;
}
