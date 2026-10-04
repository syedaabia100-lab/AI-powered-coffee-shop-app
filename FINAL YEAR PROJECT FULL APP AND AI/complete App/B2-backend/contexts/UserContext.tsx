import React, { createContext, useContext, useState, useEffect, ReactNode, useMemo, useCallback } from 'react';
import { User } from '../types/types';
import { FirebaseAuthService, FirestoreService } from '../services/firebase';
import { Storage } from '../utils/storage';
import { getAuth, updatePassword as updateFirebasePassword, User as FirebaseUser } from 'firebase/auth';

interface UserContextType {
  user: User | null;
  isLoading: boolean;
  setUser: (user: User | null) => Promise<void>;
  login: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  register: (name: string, email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => Promise<void>;
  updateProfile: (updates: { name: string; email: string }) => Promise<{ success: boolean; error?: string }>;
  updatePassword: (newPassword: string) => Promise<{ success: boolean; error?: string }>;
  addFavorite: (productId: number) => Promise<{ success: boolean; error?: string }>;
  removeFavorite: (productId: number) => Promise<{ success: boolean; error?: string }>;
  updateFavorites: (favorites: number[]) => void;
  loadFavorites: () => Promise<void>;
}

export const UserContext = createContext<UserContextType | undefined>(undefined);

export const useUser = () => {
  const context = useContext(UserContext);
  if (context === undefined) {
    throw new Error('useUser must be used within a UserProvider');
  }
  return context;
};

interface UserProviderProps {
  children: ReactNode;
}

export const UserProvider: React.FC<UserProviderProps> = ({ children }) => {
  const [user, setUserState] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  
  const setUser = useCallback(async (userData: User | null | ((prev: User | null) => User | null)) => {
    if (typeof userData === 'function') {
      // Handle functional update
      setUserState(prev => {
        const newUser = (userData as (prev: User | null) => User | null)(prev);
        // Only update if actually different
        if (prev?.id === newUser?.id && prev?.email === newUser?.email && 
            JSON.stringify(prev?.favorites) === JSON.stringify(newUser?.favorites)) {
          return prev; // No change
        }
        // Don't await in setState callback - do it after
        if (newUser) {
          Storage.setItem('userData', JSON.stringify(newUser)).catch(console.error);
        } else {
          Storage.removeItem('userData').catch(console.error);
        }
        return newUser;
      });
    } else {
      // Handle direct value update - only update if different
      setUserState(prev => {
        // Simple comparison without JSON.stringify to avoid issues
        if (prev === userData) return prev; // Same reference
        if (prev?.id === userData?.id && prev?.email === userData?.email && 
            prev?.name === userData?.name && 
            JSON.stringify(prev?.favorites || []) === JSON.stringify(userData?.favorites || [])) {
          return prev; // No change, return same reference
        }
        if (userData) {
          Storage.setItem('userData', JSON.stringify(userData)).catch(console.error);
        } else {
          Storage.removeItem('userData').catch(console.error);
        }
        return userData;
      });
    }
  }, []);

  const loadUserFromStorage = useMemo(() => {
    return async () => {
      try {
        const userData = await Storage.getItem('userData');
        if (userData) {
          const parsedUser = JSON.parse(userData);
          // Validate the parsed user data matches our User type
          if (parsedUser && typeof parsedUser === 'object' && 'id' in parsedUser) {
            const user: User = {
              id: parsedUser.id,
              name: parsedUser.name || '',
              email: parsedUser.email || '',
              favorites: Array.isArray(parsedUser.favorites) ? parsedUser.favorites : []
            };
            // Only set if different to avoid infinite loops
            setUserState(prev => {
              if (prev?.id === user.id) return prev;
              Storage.setItem('userData', JSON.stringify(user)).catch(console.error);
              return user;
            });
          }
        }
      } catch (error: any) {
        console.error('🔥 Error loading user from storage:', {
          message: error?.message,
          code: error?.code,
          fullError: error
        });
      }
    };
  }, []);

  useEffect(() => {
    console.log('🔥 UserContext initializing...');
    
    const unsubscribe = FirebaseAuthService.onAuthStateChange(async (firebaseUser) => {
      console.log('🔥 Firebase auth state changed:', !!firebaseUser);
      
      if (firebaseUser) {
        try {
          const userData = await FirebaseAuthService.getUserData(firebaseUser.uid);
          console.log('🔥 User data loaded:', userData);
          
          const user: User = {
            id: firebaseUser.uid,
            name: userData?.name || firebaseUser.displayName || 'User',
            email: firebaseUser.email || '',
            favorites: userData?.favorites || []
          };
          
          setUser(user);
          
          // Store token and user data in storage
          const token = await firebaseUser.getIdToken();
          await Storage.setItem('userToken', token);
          await Storage.setItem('userData', JSON.stringify(user));
        } catch (error: any) {
          console.error('🔥 Error loading user data:', error);
          if (error.message === 'User not found') {
            const newUser: User = {
              id: firebaseUser.uid,
              name: firebaseUser.displayName || 'User',
              email: firebaseUser.email || '',
              favorites: []
            };
            // Create user document in Firestore with the new user data
            await FirebaseAuthService.createUserDocument(firebaseUser.uid, newUser);
            // Update local state with the new user data
            setUser(newUser);
          }
        }
      } else {
        console.log('🔥 No user, clearing data');
        setUser(null);
        try {
          // Remove user token and data from storage
          await Storage.removeItem('userToken');
          await Storage.removeItem('userData');
        } catch (e) {
          // Ignore storage errors
        }
      }
      setIsLoading(false);
    });

    loadUserFromStorage();
    return () => unsubscribe();
  }, [loadUserFromStorage]);

  const login = async (email: string, password: string): Promise<{ success: boolean; error?: string }> => {
    setIsLoading(true);
    try {
      const { user: firebaseUser, token } = await FirebaseAuthService.signIn(email, password);
      
      if (!firebaseUser) {
        return { success: false, error: 'No user returned from authentication' };
      }

      // The signIn method already returns the user data we need
      const user: User = {
        id: firebaseUser.id,
        name: firebaseUser.name || '',
        email: firebaseUser.email || '',
        favorites: firebaseUser.favorites || []
      };

      await setUser(user);
      // Store the token for API requests
      await Storage.setItem('userToken', token);
      return { success: true };
    } catch (error: unknown) {
      console.error('Login error:', error);
      const errorMessage = error instanceof Error ? error.message : 'An unknown error occurred';
      return { success: false, error: errorMessage };
    } finally {
      setIsLoading(false);
    }
  };

  const register = async (name: string, email: string, password: string): Promise<{ success: boolean; error?: string }> => {
    setIsLoading(true);
    try {
      // Create user in Firebase Auth and Firestore
      const { user: firebaseUser, token } = await FirebaseAuthService.signUp(name, email, password);
      
      if (!firebaseUser) {
        return { success: false, error: 'Failed to create user' };
      }

      // Verify user document exists, create if it doesn't
      try {
        const userDoc = await FirebaseAuthService.getUserData(firebaseUser.id);
        console.log('✅ User document verified after signup');
      } catch (error: any) {
        if (error.message === 'User not found' || error.message === 'Failed to get user data') {
          console.log('⚠️ User document not found after signup, creating now...');
          // Create user document in Firestore
          await FirebaseAuthService.createUserDocument(firebaseUser.id, {
            id: firebaseUser.id,
            name,
            email,
            favorites: [],
            loyaltyPoints: 0,
            role: 'customer'
          });
          console.log('✅ User document created after signup');
        }
      }

      const user: User = {
        id: firebaseUser.id,
        name,
        email,
        favorites: []
      };

      await setUser(user);
      // Store the token for API requests
      await Storage.setItem('userToken', token);
      return { success: true };
    } catch (error: unknown) {
      console.error('Registration error:', error);
      const errorMessage = error instanceof Error ? error.message : 'An unknown error occurred';
      return { success: false, error: errorMessage };
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async (): Promise<void> => {
    setIsLoading(true);
    try {
      // Sign out from Firebase Auth
      await FirebaseAuthService.signOut();
      
      // Clear user state
      await setUser(null);
      
      // Clear storage
      await Promise.all([
        Storage.removeItem('userToken'),
        Storage.removeItem('userData')
      ]);
      
      console.log('🔥 User logged out successfully');
    } catch (error) {
      console.error('🔥 Logout error:', error);
      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  const updateProfile = async (updates: { name: string; email: string }): Promise<{ success: boolean; error?: string }> => {
    if (!user) return { success: false, error: 'No user logged in' };

    setIsLoading(true);
    try {
      // Update profile in Firebase Auth
      await FirebaseAuthService.updateUserProfile(user.id, updates);
      
      // Update local user state
      setUser(prev => {
        if (!prev) return null;
        return {
          ...prev,
          name: updates.name,
          email: updates.email
        };
      });
      
      return { success: true };
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'An unknown error occurred';
      return { success: false, error: errorMessage };
    } finally {
      setIsLoading(false);
    }
  };

  const updateUserPassword = async (newPassword: string): Promise<{ success: boolean; error?: string }> => {
    if (!user) return { success: false, error: 'No user logged in' };
    
    setIsLoading(true);
    try {
      const auth = getAuth();
      const currentUser = auth.currentUser;
      
      if (!currentUser) {
        return { success: false, error: 'No authenticated user found' };
      }
      
      // Update password in Firebase Auth
      await updateFirebasePassword(currentUser, newPassword);
      
      console.log('🔥 Password updated successfully');
      return { success: true };
    } catch (error: any) {  // Using 'any' here because Firebase Auth errors have a 'code' property
      console.error('🔥 Error updating password:', error);
      let errorMessage = 'Failed to update password';
      
      // Check if it's a Firebase Auth error with a code
      if (error?.code) {
        // Handle specific Firebase Auth errors
        switch (error.code) {
          case 'auth/requires-recent-login':
            errorMessage = 'Please log in again before changing your password';
            break;
          case 'auth/weak-password':
            errorMessage = 'Password is too weak';
            break;
          default:
            errorMessage = error.message || errorMessage;
        }
      } else if (error?.message) {
        // Handle other Error objects
        errorMessage = error.message;
      }
      
      return { success: false, error: errorMessage };
    } finally {
      setIsLoading(false);
    }
  };

  const addFavorite = async (productId: number): Promise<{ success: boolean; error?: string }> => {
    if (!user) return { success: false, error: 'User not logged in' };
    
    setIsLoading(true);
    try {
      await FirestoreService.addFavorite(user.id, productId);
      setUser(prev => {
        if (!prev) return null;
        return {
          ...prev,
          favorites: [...(prev.favorites || []), productId]
        };
      });
      return { success: true };
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to add favorite';
      return { success: false, error: errorMessage };
    } finally {
      setIsLoading(false);
    }
  };

  const removeFavorite = async (productId: number): Promise<{ success: boolean; error?: string }> => {
    if (!user) return { success: false, error: 'No user logged in' };
    
    setIsLoading(true);
    try {
      await FirestoreService.removeFavorite(user.id, productId);
      setUser(prev => {
        if (!prev) return null;
        return {
          ...prev,
          favorites: (prev.favorites || []).filter(id => id !== productId)
        };
      });
      return { success: true };
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to remove favorite';
      return { success: false, error: errorMessage };
    } finally {
      setIsLoading(false);
    }
  };

  const updateFavorites = (favorites: number[]) => {
    setUser(prev => {
      if (!prev) return null;
      return {
        ...prev,
        favorites
      };
    });
  };


  // Memoize loadFavorites to prevent recreating on every render
  const loadFavoritesMemo = useMemo(() => {
    return async () => {
      if (!user) return;
      
      setIsLoading(true);
      try {
        const favorites = await FirestoreService.getUserFavorites(user.id);
        updateFavorites(favorites);
      } catch (error) {
        console.error('Failed to load favorites:', error);
      } finally {
        setIsLoading(false);
      }
    };
  }, [user]);

  useEffect(() => {
    if (user && user.id) {
      loadFavoritesMemo();
    }
  }, [user?.id, loadFavoritesMemo]);

  const contextValue = useMemo(() => ({
    user,
    isLoading,
    setUser,
    login,
    register,
    logout,
    updateProfile,
    updatePassword: updateUserPassword,
    addFavorite,
    removeFavorite,
    updateFavorites,
    loadFavorites: loadFavoritesMemo,
  }), [user, isLoading, loadFavoritesMemo]);

  return (
    <UserContext.Provider value={contextValue}>
      {children}
    </UserContext.Provider>
  );
};