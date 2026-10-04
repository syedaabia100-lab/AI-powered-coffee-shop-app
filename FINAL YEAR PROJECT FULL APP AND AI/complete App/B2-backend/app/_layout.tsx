// CRITICAL: Fix getDevServer error before any other imports
// This must be at the very top of the file
if (typeof global !== 'undefined') {
  // Patch getDevServer to always be a function
  const original = global.getDevServer;
  if (typeof original === 'object' && original !== null) {
    global.getDevServer = function() { return original; };
  } else if (typeof original !== 'function') {
    global.getDevServer = function() {
      return { url: null, bundleLoadedFromServer: false };
    };
  }
  if (!global.__getDevServer || typeof global.__getDevServer !== 'function') {
    global.__getDevServer = global.getDevServer;
  }
}

import React, { useEffect, useRef } from 'react';
import { Stack, useRouter, useSegments, type RelativePathString } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { UserProvider, useUser } from '../contexts/UserContext';
import { OrderProvider } from '../contexts/OrderContext';
import { NotificationProvider } from '../contexts/NotificationContext';
import { CartProvider } from '../contexts/CartContext';
import { ThemeProvider } from '../contexts/ThemeContext';
import { ErrorBoundary } from '../components/ErrorBoundary';

function RootLayoutNav() {
  const { user, isLoading } = useUser();
  const segments = useSegments();
  const router = useRouter();
  const navigationInProgress = useRef(false);
  const lastAuthWasLoggedIn = useRef<boolean | null>(null);

  // Handle navigation with debounce to prevent rapid navigation
  const safeNavigate = (route: RelativePathString) => {
    if (navigationInProgress.current) return;
    
    navigationInProgress.current = true;
    router.replace(route as any); // Type assertion needed due to expo-router type limitations
    
    // Reset navigation lock after 1 second
    const timer = setTimeout(() => {
      navigationInProgress.current = false;
    }, 1000);
    
    return () => clearTimeout(timer);
  };

  // Navigate based on UserContext state only (single source of truth)
  // Trigger navigation only once per auth-state transition to prevent flicker
  useEffect(() => {
    if (isLoading) return;
    const inGroup = segments[0]; // e.g., '(tabs)', 'auth', 'onboarding'
    const isLoggedIn = Boolean(user);

    // Only act when auth state actually changes
    if (lastAuthWasLoggedIn.current === isLoggedIn) {
      return;
    }
    lastAuthWasLoggedIn.current = isLoggedIn;

    if (isLoggedIn) {
      // If authenticated, and currently on auth/onboarding/root, go to tabs once
      if (inGroup === 'auth' || inGroup === 'onboarding' || !inGroup) {
        console.log('🚀 Authenticated: navigating to tabs once after login');
        safeNavigate('/(tabs)' as RelativePathString);
      }
    } else {
      // If not authenticated and currently inside tabs, send to auth once
      if (inGroup === '(tabs)') {
        console.log('🚀 Logged out: navigating to auth once');
        safeNavigate('/auth' as RelativePathString);
      }
    }
  }, [isLoading, user, segments]);

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="onboarding" />
      <Stack.Screen name="auth" />
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="+not-found" />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <ErrorBoundary>
      <NotificationProvider>
        <UserProvider>
          <ThemeProvider>
            <CartProvider>
              <OrderProvider>
                <RootLayoutNav />
                <StatusBar style="auto" />
              </OrderProvider>
            </CartProvider>
          </ThemeProvider>
        </UserProvider>
      </NotificationProvider>
    </ErrorBoundary>
  );
}