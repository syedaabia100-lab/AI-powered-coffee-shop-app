import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import { UserContext } from './UserContext';
import { db } from '../services/firebase';
import { doc, getDoc, onSnapshot, updateDoc } from 'firebase/firestore';

type Theme = 'light' | 'dark';

interface ThemeContextType {
  theme: Theme;
  isDark: boolean;
  colors: {
    background: string;
    surface: string;
    text: string;
    textSecondary: string;
    border: string;
    primary: string;
    card: string;
    header: string;
  };
  toggleDarkMode: () => Promise<void>;
}

const lightColors = {
  background: '#FFFFFF',
  surface: '#F9F9F9',
  text: '#333333',
  textSecondary: '#666666',
  border: '#E5E5E5',
  primary: '#C67C4E',
  card: '#FFFFFF',
  header: '#C67C4E',
};

const darkColors = {
  background: '#1C1C1E',
  surface: '#2C2C2E',
  text: '#FFFFFF',
  textSecondary: '#999999',
  border: '#3A3A3C',
  primary: '#C67C4E',
  card: '#2C2C2E',
  header: '#1C1C1E',
};

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (context === undefined) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};

interface ThemeProviderProps {
  children: ReactNode;
}

export const ThemeProvider: React.FC<ThemeProviderProps> = ({ children }) => {
  const systemColorScheme = useColorScheme();
  // Initialize with light mode - will update when user preference is loaded
  const [darkMode, setDarkMode] = useState<boolean>(false);
  
  // Safely get user context - handle case where UserProvider might not be ready yet
  // Use useContext directly to avoid throwing if context is undefined
  const userContext = useContext(UserContext);
  const user = userContext ? userContext.user : null;

  // Fetch dark mode preference from Firestore
  useEffect(() => {
    if (!user?.id) {
      // No user, use light mode as default
      setDarkMode(false);
      return;
    }

    // Set up listener for user's dark mode preference
    const userRef = doc(db, 'users', user.id);
    const unsubscribe = onSnapshot(
      userRef,
      (docSnapshot) => {
        if (docSnapshot.exists()) {
          const userData = docSnapshot.data();
          setDarkMode(userData.appSettings?.darkMode ?? false);
        } else {
          setDarkMode(false);
        }
      },
      (err) => {
        console.error('Error fetching dark mode preference:', err);
        setDarkMode(false);
      }
    );

    return () => unsubscribe();
  }, [user?.id]);

  const toggleDarkMode = async () => {
    if (!user?.id) return;
    
    const newDarkMode = !darkMode;
    setDarkMode(newDarkMode);
    
    try {
      const userRef = doc(db, 'users', user.id);
      const userDoc = await getDoc(userRef);
      
      if (userDoc.exists()) {
        await updateDoc(userRef, {
          appSettings: {
            ...(userDoc.data().appSettings || {}),
            darkMode: newDarkMode,
          },
        });
      } else {
        // Create user document if it doesn't exist
        await updateDoc(userRef, {
          appSettings: {
            darkMode: newDarkMode,
          },
        });
      }
    } catch (error) {
      console.error('Error updating dark mode preference:', error);
      // Revert on error
      setDarkMode(!newDarkMode);
    }
  };

  const theme: Theme = darkMode ? 'dark' : 'light';
  const isDark = theme === 'dark';
  const colors = isDark ? darkColors : lightColors;

  const value: ThemeContextType = {
    theme,
    isDark,
    colors,
    toggleDarkMode,
  };

  // Always provide a value, even during loading
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

