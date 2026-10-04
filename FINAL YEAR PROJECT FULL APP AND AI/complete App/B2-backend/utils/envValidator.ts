/**
 * Environment variable validation utility
 * Ensures all required environment variables are present
 */

interface EnvConfig {
  // API Configuration
  API_BASE_URL?: string;
  API_TIMEOUT?: string;
  
  // Firebase Configuration
  FIREBASE_API_KEY?: string;
  FIREBASE_AUTH_DOMAIN?: string;
  FIREBASE_PROJECT_ID?: string;
  FIREBASE_STORAGE_BUCKET?: string;
  FIREBASE_MESSAGING_SENDER_ID?: string;
  FIREBASE_APP_ID?: string;
  FIREBASE_MEASUREMENT_ID?: string;
  
  // Optional services
  PINECONE_API_KEY?: string;
  PINECONE_INDEX_NAME?: string;
  RUNPOD_API_URL?: string;
  RUNPOD_API_KEY?: string;
}

const requiredEnvVars: (keyof EnvConfig)[] = [
  'FIREBASE_API_KEY',
  'FIREBASE_AUTH_DOMAIN',
  'FIREBASE_PROJECT_ID',
  'FIREBASE_APP_ID'
];

export function validateEnvironment(): { isValid: boolean; missingVars: string[]; warnings: string[] } {
  const missingVars: string[] = [];
  const warnings: string[] = [];
  
  // Check required variables
  requiredEnvVars.forEach(varName => {
    if (!process.env[varName]) {
      missingVars.push(varName);
    }
  });
  
  // Check optional but recommended variables
  if (!process.env.PINECONE_API_KEY) {
    warnings.push('PINECONE_API_KEY not set - vector search features will be disabled');
  }
  
  if (!process.env.API_BASE_URL) {
    warnings.push('API_BASE_URL not set - using default localhost:8000');
  }

  // RunPod configuration (optional)
  const hasRunpodUrl = Boolean(process.env.RUNPOD_API_URL);
  const hasRunpodKey = Boolean(process.env.RUNPOD_API_KEY);
  if (hasRunpodUrl !== hasRunpodKey) {
    warnings.push('Partial RunPod config detected - set both RUNPOD_API_URL and RUNPOD_API_KEY to enable cloud model');
  }
  
  return {
    isValid: missingVars.length === 0,
    missingVars,
    warnings
  };
}

export function logEnvironmentStatus(): void {
  const { isValid, missingVars, warnings } = validateEnvironment();
  
  if (isValid) {
    console.log('✅ Environment validation passed');
  } else {
    console.error('❌ Environment validation failed');
    console.error('Missing required variables:', missingVars);
  }
  
  if (warnings.length > 0) {
    console.warn('⚠️ Environment warnings:');
    warnings.forEach(warning => console.warn(`  - ${warning}`));
  }
}
