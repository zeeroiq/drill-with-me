import {
  EXECUTION_TIMEOUT_MS,
  MAX_EXECUTION_TIMEOUT_MS,
  COMPILE_TIMEOUT_MS,
} from '../config.js';
import { getDb } from '../db/index.js';
import type { DatabaseInstance } from '../db/schema.js';
import type { ExecutionOptions } from '../runner/types.js';
import type { StandaloneExecutionOptions } from '../runner/standalone.js';

export const EXTENDED_TIMEOUT_SETTING_KEY = 'extended_timeout_enabled';

export interface ExtendedTimeoutPolicy {
  enabled: boolean;
  dbEnabled: boolean;
  lockedByEnv: boolean;
  defaultTimeoutMs: number;
  maxTimeoutMs: number;
}

/**
 * Parses boolean-like request fields consistently across routes.
 * Returns null if the input cannot be coerced cleanly to a boolean.
 */
export function parseBooleanFlag(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === '1' || value === 'true') return true;
  if (value === 0 || value === '0' || value === 'false') return false;
  return null;
}

/**
 * Checks if server environment config hard-disables extended timeout.
 */
export function isExtendedTimeoutDisabledByEnv(): boolean {
  const flag = process.env.EXTENDED_TIMEOUT_ENABLED?.trim().toLowerCase();
  if (flag === 'false' || flag === '0' || flag === 'no' || flag === 'off') {
    return true;
  }
  return MAX_EXECUTION_TIMEOUT_MS <= EXECUTION_TIMEOUT_MS;
}

/**
 * Reads the global extended-timeout policy from environment + app_settings table.
 * When disabled by backend env or admin setting, extended 3m timeout is disabled for everyone.
 */
export function getExtendedTimeoutPolicy(
  dbOverride?: DatabaseInstance
): ExtendedTimeoutPolicy {
  const lockedByEnv = isExtendedTimeoutDisabledByEnv();
  let dbEnabled = true;

  try {
    const db = dbOverride ?? getDb();
    const row = db
      .prepare('SELECT value FROM app_settings WHERE key = ?')
      .get(EXTENDED_TIMEOUT_SETTING_KEY) as { value: string } | undefined;
    if (row && (row.value === '0' || row.value === 'false')) {
      dbEnabled = false;
    }
  } catch {
    // Fallback gracefully if DB is not initialized
    dbEnabled = true;
  }

  const enabled = !lockedByEnv && dbEnabled;
  return {
    enabled,
    dbEnabled,
    lockedByEnv,
    defaultTimeoutMs: EXECUTION_TIMEOUT_MS,
    maxTimeoutMs: enabled ? MAX_EXECUTION_TIMEOUT_MS : EXECUTION_TIMEOUT_MS,
  };
}

/**
 * Persists the admin toggle for platform-wide extended 3m execution timeout.
 */
export function setExtendedTimeoutEnabled(
  enabled: boolean,
  dbOverride?: DatabaseInstance
): ExtendedTimeoutPolicy {
  const db = dbOverride ?? getDb();
  db.prepare(`
    INSERT INTO app_settings (key, value, updated_at)
    VALUES (?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value,
      updated_at = datetime('now')
  `).run(EXTENDED_TIMEOUT_SETTING_KEY, enabled ? '1' : '0');

  return getExtendedTimeoutPolicy(db);
}

/**
 * Computes effective time_limit_enabled flag (true = strict 3s bound, false = 3m extended wait).
 * Global disable or per-session admin lock forces strict 3s bound.
 */
export function resolveEffectiveTimeLimitEnabled(
  storedOrRequestedTimeLimitEnabled: boolean,
  extendedTimeoutAllowed: boolean,
  lockedByAdmin = false
): boolean {
  if (!extendedTimeoutAllowed || lockedByAdmin) {
    return true;
  }
  return storedOrRequestedTimeLimitEnabled;
}

/**
 * Builds timeout options for both standard harness runs and standalone custom runs.
 * When effective timeLimitEnabled is false and extendedTimeoutAllowed is true, allows up to 3m max.
 */
export function buildExecutionTimeoutOptions(
  timeLimitEnabled: boolean,
  extendedTimeoutAllowed = true
): Pick<
  ExecutionOptions & StandaloneExecutionOptions,
  'timeoutMs' | 'compileTimeoutMs' | 'disableTimeLimit' | 'maxTotalTimeoutMs'
> {
  const effectiveTimeLimitEnabled = resolveEffectiveTimeLimitEnabled(
    timeLimitEnabled,
    extendedTimeoutAllowed
  );
  if (effectiveTimeLimitEnabled) {
    return {
      timeoutMs: EXECUTION_TIMEOUT_MS,
      compileTimeoutMs: COMPILE_TIMEOUT_MS,
    };
  }
  return {
    disableTimeLimit: true,
    maxTotalTimeoutMs: MAX_EXECUTION_TIMEOUT_MS,
    compileTimeoutMs: COMPILE_TIMEOUT_MS,
  };
}
