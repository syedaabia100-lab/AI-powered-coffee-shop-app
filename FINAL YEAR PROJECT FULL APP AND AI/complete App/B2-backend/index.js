/**
 * Custom entry point that loads polyfills before the app
 * This fixes the getDevServer error on Android devices
 * 
 * CRITICAL: The polyfill setup must happen synchronously before any modules load
 */

// Immediately set up getDevServer polyfill (runs before any imports)
if (typeof global !== 'undefined') {
  // Store the original value
  const originalGetDevServer = global.getDevServer;
  
  // Create a safe wrapper function that always returns a valid object
  const safeGetDevServer = function getDevServer() {
    try {
      // If the original was an object, return it
      if (typeof originalGetDevServer === 'object' && originalGetDevServer !== null) {
        return originalGetDevServer;
      }
    } catch (e) {
      // Ignore errors
    }
    // Return a safe mock object that won't cause WebSocket connection attempts
    return {
      url: null,
      bundleLoadedFromServer: false,
    };
  };

  // Force getDevServer to always be a function
  try {
    Object.defineProperty(global, 'getDevServer', {
      value: safeGetDevServer,
      writable: true,
      configurable: true,
      enumerable: false,
    });
  } catch (e) {
    // Fallback to direct assignment
    global.getDevServer = safeGetDevServer;
  }

  // Also set __getDevServer and other variants
  global.__getDevServer = safeGetDevServer;
  
  // Disable WebSocket connection attempts by patching createWebSocketConnection if it exists
  if (typeof global.createWebSocketConnection === 'function') {
    const originalCreateWS = global.createWebSocketConnection;
    global.createWebSocketConnection = function(...args) {
      try {
        // Try to call original, but catch any getDevServer errors
        return originalCreateWS.apply(this, args);
      } catch (e) {
        if (e.message && e.message.includes('getDevServer')) {
          // Silently fail if it's a getDevServer error
          return null;
        }
        throw e;
      }
    };
  }
}

// Now import the polyfill module (for any additional setup)
import './polyfills/getDevServer';

// Import the Expo Router entry point
import 'expo-router/entry';

