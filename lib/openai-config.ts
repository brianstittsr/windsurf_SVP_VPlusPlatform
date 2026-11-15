import OpenAI from "openai";
import type { PlatformSettingsDoc } from "@/lib/schema";

type StoredLLMConfig = NonNullable<PlatformSettingsDoc["llmConfig"]> & {
  baseUrl?: string;
  apiKeyStoredSeparately?: boolean;
  migratedFromPlatformSettings?: boolean;
};

interface SecretSettingsDoc {
  llmConfig?: StoredLLMConfig;
}

// Cache settings to avoid repeated Firebase reads
let cachedSettings: PlatformSettingsDoc | null = null;
let cacheTimestamp: number = 0;
const CACHE_DURATION = 60000; // 1 minute cache

/**
 * Get all platform settings from Firebase (cached)
 * Uses dynamic import to avoid issues with Firebase in API routes
 * Falls back to Firebase Admin SDK for server-side access
 */
async function getSettings(): Promise<PlatformSettingsDoc | null> {
  if (cachedSettings && Date.now() - cacheTimestamp < CACHE_DURATION) {
    return cachedSettings;
  }

  if (typeof window === "undefined") {
    try {
      const { adminDb } = await import("@/lib/firebase-admin");
      const { COLLECTIONS } = await import("@/lib/schema");

      if (adminDb) {
        const docSnap = await adminDb.collection(COLLECTIONS.PLATFORM_SETTINGS).doc("global").get();
        if (docSnap.exists) {
          cachedSettings = docSnap.data() as PlatformSettingsDoc;
          cacheTimestamp = Date.now();
          return cachedSettings;
        }
      }
    } catch (adminError) {
      console.error("[openai-config] Error fetching settings via Admin SDK:", adminError);
    }
    return null;
  }

  try {
    const { db } = await import("@/lib/firebase");
    const { doc, getDoc } = await import("firebase/firestore");
    const { COLLECTIONS } = await import("@/lib/schema");

    if (db) {
      const docRef = doc(db, COLLECTIONS.PLATFORM_SETTINGS, "global");
      const docSnap = await getDoc(docRef);
      if (docSnap.exists()) {
        cachedSettings = docSnap.data() as PlatformSettingsDoc;
        cacheTimestamp = Date.now();
        return cachedSettings;
      }
    }
  } catch (error) {
    console.error("[openai-config] Error fetching from Firebase Client SDK:", error);
  }

  return null;
}

/**
 * Server-side LLM settings: `platformSecrets/global.llmConfig` (preferred), with
 * one-time migration of a legacy `platformSettings/global.llmConfig.apiKey` into
 * platformSecrets and a scrub of the plaintext key.
 */
async function getServerLLMSettings(): Promise<SecretSettingsDoc | null> {
  try {
    const { adminDb } = await import("@/lib/firebase-admin");
    if (!adminDb) return null;

    const secretSnap = await adminDb.collection("platformSecrets").doc("global").get();
    if (secretSnap.exists) {
      return (secretSnap.data() || null) as SecretSettingsDoc | null;
    }

    const settingsSnap = await adminDb.collection("platformSettings").doc("global").get();
    if (!settingsSnap.exists) return null;
    const settings = settingsSnap.data() as PlatformSettingsDoc;
    const legacyConfig = settings.llmConfig;
    if (!legacyConfig?.apiKey) return { llmConfig: legacyConfig };

    const secretConfig: StoredLLMConfig = { ...legacyConfig, migratedFromPlatformSettings: true };
    await adminDb.collection("platformSecrets").doc("global").set(
      { llmConfig: secretConfig, updatedAt: new Date() },
      { merge: true }
    );
    await adminDb.collection("platformSettings").doc("global").set(
      {
        llmConfig: {
          ...legacyConfig,
          apiKey: "",
          apiKeyStoredSeparately: true,
        },
      },
      { merge: true }
    );
    return { llmConfig: secretConfig };
  } catch (error) {
    console.error("[openai-config] Error fetching server-side LLM settings:", error);
    return null;
  }
}

/**
 * Get LLM configuration from Firebase settings (Settings > LLM Configuration, primary) or
 * environment variables (fallback). Returns full configuration including provider, API key,
 * and base URL for OpenAI-compatible endpoints.
 */
export async function getLLMConfig(): Promise<{
  provider: string;
  apiKey: string;
  baseUrl?: string;
  model?: string;
} | null> {
  try {
    const settings = await getServerLLMSettings();
    const llmConfig = settings?.llmConfig;
    if (llmConfig?.apiKey && llmConfig.apiKey.trim().length > 0) {
      return {
        provider: llmConfig.provider || "openai",
        apiKey: llmConfig.apiKey,
        baseUrl: llmConfig.baseUrl || llmConfig.ollamaUrl,
        model: llmConfig.model || "gpt-4o",
      };
    }
  } catch (error) {
    console.error("[getLLMConfig] Error fetching from Firebase:", error);
  }

  const envKey = process.env.OPENAI_API_KEY;
  const envProvider = process.env.LLM_PROVIDER || "openai";
  const envBaseUrl = process.env.LLM_BASE_URL;
  const envModel = process.env.LLM_MODEL || "gpt-4o";

  if (envKey && envKey.trim().length > 0) {
    return {
      provider: envProvider,
      apiKey: envKey,
      baseUrl: envBaseUrl,
      model: envModel,
    };
  }

  return null;
}

/**
 * Get OpenAI API key (legacy function for backward compatibility)
 * @deprecated Use getLLMConfig instead
 */
export async function getOpenAIApiKey(): Promise<string | null> {
  const config = await getLLMConfig();
  return config?.apiKey || null;
}

/**
 * Create an OpenAI client with the configured API key and base URL
 */
export async function createOpenAIClient(): Promise<OpenAI | null> {
  try {
    const config = await getLLMConfig();

    if (!config) {
      console.log("No LLM configuration found");
      return null;
    }

    const clientConfig: {
      apiKey: string;
      baseURL?: string;
      defaultHeaders?: Record<string, string>;
    } = { apiKey: config.apiKey };

    if (config.baseUrl && config.provider !== "openai") {
      clientConfig.baseURL = config.baseUrl;
    }

    if (config.provider === "ollama") {
      clientConfig.defaultHeaders = {
        "HTTP-Referer": "https://svp-platform.com",
        "User-Agent": "SVP-Platform/1.0",
      };
    }

    return new OpenAI(clientConfig);
  } catch (error) {
    console.error("Error creating OpenAI client:", error);
    return null;
  }
}

/**
 * Clear the cached settings (call this when settings are updated)
 */
export function clearSettingsCache(): void {
  cachedSettings = null;
  cacheTimestamp = 0;
}
