import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, Switch, Alert, Modal } from 'react-native';
import { ChevronLeft, Settings as SettingsIcon, Moon, Globe, Shield } from 'lucide-react-native';
import { router } from 'expo-router';
import { useUser } from '../contexts/UserContext';
import { useTheme } from '../contexts/ThemeContext';
import { db } from '../services/firebase';
import { doc, getDoc, setDoc, updateDoc, onSnapshot } from 'firebase/firestore';

export default function SettingsScreen() {
  const { user } = useUser();
  const { colors, isDark } = useTheme();
  const [loading, setLoading] = useState(true);
  const [showBiometricModal, setShowBiometricModal] = useState(false);
  const [appSettings, setAppSettings] = useState({
    darkMode: false,
    language: 'en',
    autoLogin: true,
    biometricAuth: false,
  });

  useEffect(() => {
    if (!user?.id) {
      setLoading(false);
      return;
    }

    const userRef = doc(db, 'users', user.id);
    const unsubscribe = onSnapshot(
      userRef,
      (docSnapshot) => {
        if (docSnapshot.exists()) {
          const userData = docSnapshot.data();
          setAppSettings({
            darkMode: userData.appSettings?.darkMode ?? false,
            language: userData.appSettings?.language ?? 'en',
            autoLogin: userData.appSettings?.autoLogin ?? true,
            biometricAuth: userData.appSettings?.biometricAuth ?? false,
          });
        }
        setLoading(false);
      },
      (err) => {
        console.error('Error fetching app settings:', err);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [user?.id]);

  const updateSetting = async (key: keyof typeof appSettings, value: any) => {
    if (!user?.id) return;

    // Handle biometric auth alert - show alert and prevent update
    if (key === 'biometricAuth' && value === true) {
      Alert.alert('Coming Soon', 'Biometric authentication feature is coming soon!');
      return; // Don't update the setting - switch will stay off
    }

    const newSettings = { ...appSettings, [key]: value };
    setAppSettings(newSettings);

    try {
      const userRef = doc(db, 'users', user.id);
      const userDoc = await getDoc(userRef);
      
      if (userDoc.exists()) {
        await updateDoc(userRef, {
          appSettings: newSettings,
        });
      } else {
        await setDoc(userRef, {
          id: user.id,
          appSettings: newSettings,
        }, { merge: true });
      }
    } catch (error) {
      console.error('Error updating app settings:', error);
      Alert.alert('Error', 'Failed to update settings. Please try again.');
      setAppSettings(appSettings);
    }
  };

  const handleBiometricToggle = (value: boolean) => {
    if (value === true) {
      // Show modal when trying to turn ON
      setShowBiometricModal(true);
      // Don't call updateSetting - switch will remain off
    } else {
      // Allow turning OFF
      updateSetting('biometricAuth', false);
    }
  };

  const dynamicStyles = StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingTop: 60,
      paddingHorizontal: 24,
      paddingBottom: 20,
      backgroundColor: colors.background,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    headerTitle: {
      fontSize: 18,
      fontWeight: '600',
      color: colors.text,
    },
    content: {
      flex: 1,
    },
    section: {
      padding: 24,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    sectionTitle: {
      fontSize: 20,
      fontWeight: '600',
      color: colors.text,
    },
    sectionDescription: {
      fontSize: 14,
      color: colors.textSecondary,
      marginTop: 4,
    },
    settingsList: {
      padding: 24,
    },
    settingItem: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 20,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    settingTitle: {
      fontSize: 16,
      fontWeight: '500',
      color: colors.text,
    },
    settingDescription: {
      fontSize: 14,
      color: colors.textSecondary,
      lineHeight: 20,
    },
    languageButton: {
      paddingHorizontal: 16,
      paddingVertical: 8,
      backgroundColor: colors.surface,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: colors.border,
    },
    languageText: {
      fontSize: 14,
      color: colors.text,
      fontWeight: '500',
    },
  });

  return (
    <View style={dynamicStyles.container}>
      <View style={dynamicStyles.header}>
        <Pressable style={styles.backButton} onPress={() => router.back()}>
          <ChevronLeft size={24} color={colors.text} />
        </Pressable>
        <Text style={dynamicStyles.headerTitle}>Settings</Text>
        <View style={styles.placeholder} />
      </View>

      <ScrollView style={dynamicStyles.content}>
        <View style={dynamicStyles.section}>
          <View style={styles.sectionHeader}>
            <SettingsIcon size={24} color={colors.primary} />
            <Text style={dynamicStyles.sectionTitle}>App Preferences</Text>
          </View>
          <Text style={dynamicStyles.sectionDescription}>
            Customize your app experience
          </Text>
        </View>

        <View style={dynamicStyles.settingsList}>
          <View style={dynamicStyles.settingItem}>
            <View style={styles.settingContent}>
              <View style={styles.settingTitleRow}>
                <Moon size={20} color={colors.primary} />
                <Text style={dynamicStyles.settingTitle}>Dark Mode</Text>
              </View>
              <Text style={dynamicStyles.settingDescription}>
                Switch to dark theme for better viewing in low light
              </Text>
            </View>
            <Switch
              value={appSettings.darkMode}
              onValueChange={(value) => updateSetting('darkMode', value)}
              trackColor={{ false: '#E5E5E5', true: colors.primary }}
              thumbColor="#fff"
            />
          </View>

          <View style={dynamicStyles.settingItem}>
            <View style={styles.settingContent}>
              <View style={styles.settingTitleRow}>
                <Globe size={20} color={colors.primary} />
                <Text style={dynamicStyles.settingTitle}>Language</Text>
              </View>
              <Text style={dynamicStyles.settingDescription}>
                Choose your preferred language
              </Text>
            </View>
            <Pressable 
              style={dynamicStyles.languageButton}
              onPress={() => Alert.alert('Language', 'Language selection coming soon!')}
            >
              <Text style={dynamicStyles.languageText}>{appSettings.language === 'en' ? 'English' : appSettings.language}</Text>
            </Pressable>
          </View>

          <View style={dynamicStyles.settingItem}>
            <View style={styles.settingContent}>
              <View style={styles.settingTitleRow}>
                <Shield size={20} color={colors.primary} />
                <Text style={dynamicStyles.settingTitle}>Auto Login</Text>
              </View>
              <Text style={dynamicStyles.settingDescription}>
                Automatically log in when you open the app
              </Text>
            </View>
            <Switch
              value={appSettings.autoLogin}
              onValueChange={(value) => updateSetting('autoLogin', value)}
              trackColor={{ false: '#E5E5E5', true: colors.primary }}
              thumbColor="#fff"
            />
          </View>

          <View style={dynamicStyles.settingItem}>
            <View style={styles.settingContent}>
              <View style={styles.settingTitleRow}>
                <Shield size={20} color={colors.primary} />
                <Text style={dynamicStyles.settingTitle}>Biometric Authentication</Text>
              </View>
              <Text style={dynamicStyles.settingDescription}>
                Use fingerprint or face ID for quick login
              </Text>
            </View>
            <Switch
              value={appSettings.biometricAuth}
              onValueChange={handleBiometricToggle}
              trackColor={{ false: '#E5E5E5', true: colors.primary }}
              thumbColor="#fff"
            />
          </View>
        </View>
      </ScrollView>

      <Modal
        visible={showBiometricModal}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowBiometricModal(false)}
      >
        <Pressable 
          style={styles.modalOverlay}
          onPress={() => setShowBiometricModal(false)}
        >
          <Pressable style={[styles.modalContent, { backgroundColor: colors.card }]} onPress={(e) => e.stopPropagation()}>
            <View style={styles.modalHeader}>
              <Shield size={32} color={colors.primary} />
              <Text style={[styles.modalTitle, { color: colors.text }]}>Coming Soon</Text>
            </View>
            <Text style={[styles.modalMessage, { color: colors.textSecondary }]}>
              Biometric authentication feature is coming soon! We're working on adding fingerprint and face ID support for quick and secure login.
            </Text>
            <Pressable 
              style={[styles.modalButton, { backgroundColor: colors.primary }]}
              onPress={() => setShowBiometricModal(false)}
            >
              <Text style={styles.modalButtonText}>OK</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 60,
    paddingHorizontal: 24,
    paddingBottom: 20,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F0',
  },
  backButton: {
    padding: 8,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#333',
  },
  placeholder: {
    width: 40,
  },
  content: {
    flex: 1,
  },
  section: {
    padding: 24,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F0',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '600',
    color: '#333',
  },
  sectionDescription: {
    fontSize: 14,
    color: '#666',
    marginTop: 4,
  },
  settingsList: {
    padding: 24,
  },
  settingItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F0',
  },
  settingContent: {
    flex: 1,
    marginRight: 16,
  },
  settingTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  settingTitle: {
    fontSize: 16,
    fontWeight: '500',
    color: '#333',
  },
  settingDescription: {
    fontSize: 14,
    color: '#666',
    lineHeight: 20,
  },
  languageButton: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: '#F9F9F9',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E5E5E5',
  },
  languageText: {
    fontSize: 14,
    color: '#333',
    fontWeight: '500',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalContent: {
    width: '100%',
    maxWidth: 400,
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 5,
  },
  modalHeader: {
    alignItems: 'center',
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: 22,
    fontWeight: '700',
    marginTop: 12,
  },
  modalMessage: {
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    marginBottom: 24,
  },
  modalButton: {
    width: '100%',
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  modalButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
});

