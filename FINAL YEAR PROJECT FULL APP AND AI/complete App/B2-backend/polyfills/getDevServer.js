/**
 * Polyfill for getDevServer function
 * Fixes the "getDevServer is not a function" error in React Native 0.79+
 * This error occurs when React DevTools tries to connect to the development server
 * 
 * This must be loaded before any React Native modules that use getDevServer
 */

// Check if we're in a React Native environment
const isReactNative = typeof navigator !== 'undefined' && navigator.product === 'ReactNative';
const isAndroid = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);

// Polyfill getDevServer before any modules try to use it
if (typeof global !== 'undefined') {
  // Create a safe getDevServer function
  const safeGetDevServer = function() {
    if (__DEV__) {
      try {
        // On device, we might not have a dev server connection
        // Return a safe mock that won't cause errors
        return {
          url: isAndroid ? null : 'localhost:8081',
          bundleLoadedFromServer: false,
        };
      } catch (e) {
        return {
          url: null,
          bundleLoadedFromServer: false,
        };
      }
    }
    return {
      url: null,
      bundleLoadedFromServer: false,
    };
  };

  // Replace getDevServer if it's an object (the problematic case)
  if (typeof global.getDevServer === 'object' && global.getDevServer !== null) {
    global.getDevServer = safeGetDevServer;
  }

  // Set up __getDevServer as well
  if (!global.__getDevServer || typeof global.__getDevServer !== 'function') {
    global.__getDevServer = safeGetDevServer;
  }

  // Also set getDevServer if it doesn't exist or is not a function
  if (!global.getDevServer || typeof global.getDevServer !== 'function') {
    global.getDevServer = safeGetDevServer;
  }
}

// Export a safe getDevServer function for modules that import it
export function getDevServer() {
  if (typeof global !== 'undefined' && typeof global.getDevServer === 'function') {
    try {
      return global.getDevServer();
    } catch (e) {
      // Fallback if it still fails
    }
  }
  
  return {
    url: __DEV__ && !isAndroid ? 'localhost:8081' : null,
    bundleLoadedFromServer: false,
  };
}

// Make it available as default export too
export default getDevServer;

