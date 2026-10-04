// JS shim for environment validation so it can be required by Node directly
// Mirrors the API of utils/envValidator.ts

// Load environment variables from .env
try {
  require('dotenv').config();
} catch (e) {
  // dotenv is optional for environments where vars are injected
}

/**
 * Validate required environment variables.
 * @returns {{ isValid: boolean, missingVars: string[], warnings: string[] }}
 */
function validateEnvironment() {
  const requiredEnvVars = [
    'FIREBASE_API_KEY',
    'FIREBASE_AUTH_DOMAIN',
    'FIREBASE_PROJECT_ID',
    'FIREBASE_APP_ID',
  ];

  const missingVars = [];
  const warnings = [];

  for (const key of requiredEnvVars) {
    if (!process.env[key]) missingVars.push(key);
  }

  if (!process.env.PINECONE_API_KEY) {
    warnings.push('PINECONE_API_KEY not set - vector search features will be disabled');
  }

  if (!process.env.API_BASE_URL) {
    warnings.push('API_BASE_URL not set - using default localhost:8000');
  }

  return {
    isValid: missingVars.length === 0,
    missingVars,
    warnings,
  };
}

function logEnvironmentStatus() {
  const { isValid, missingVars, warnings } = validateEnvironment();

  if (isValid) {
    console.log('✅ Environment validation passed');
  } else {
    console.error('❌ Environment validation failed');
    console.error('Missing required variables:', missingVars);
  }

  if (warnings.length > 0) {
    console.warn('⚠️ Environment warnings:');
    for (const w of warnings) console.warn(`  - ${w}`);
  }
}

module.exports = { validateEnvironment, logEnvironmentStatus };
