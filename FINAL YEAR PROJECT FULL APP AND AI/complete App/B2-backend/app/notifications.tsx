import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, Switch, Alert } from 'react-native';
import { ChevronLeft, Bell } from 'lucide-react-native';
import { router } from 'expo-router';
import { useUser } from '../contexts/UserContext';
import { db } from '../services/firebase';
import { doc, getDoc, setDoc, updateDoc, onSnapshot } from 'firebase/firestore';

export default function NotificationsScreen() {
  const { user } = useUser();
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState({
    orderUpdates: true,
    promotions: true,
    reminders: true,
    feedback: true,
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
          setSettings({
            orderUpdates: userData.notificationSettings?.orderUpdates ?? true,
            promotions: userData.notificationSettings?.promotions ?? true,
            reminders: userData.notificationSettings?.reminders ?? true,
            feedback: userData.notificationSettings?.feedback ?? true,
          });
        }
        setLoading(false);
      },
      (err) => {
        console.error('Error fetching notification settings:', err);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [user?.id]);

  const updateSetting = async (key: keyof typeof settings, value: boolean) => {
    if (!user?.id) return;

    const newSettings = { ...settings, [key]: value };
    setSettings(newSettings);

    try {
      const userRef = doc(db, 'users', user.id);
      const userDoc = await getDoc(userRef);
      
      if (userDoc.exists()) {
        await updateDoc(userRef, {
          notificationSettings: newSettings,
        });
      } else {
        await setDoc(userRef, {
          id: user.id,
          notificationSettings: newSettings,
        }, { merge: true });
      }
    } catch (error) {
      console.error('Error updating notification settings:', error);
      Alert.alert('Error', 'Failed to update settings. Please try again.');
      // Revert on error
      setSettings(settings);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Pressable style={styles.backButton} onPress={() => router.back()}>
          <ChevronLeft size={24} color="#333" />
        </Pressable>
        <Text style={styles.headerTitle}>Notifications</Text>
        <View style={styles.placeholder} />
      </View>

      <ScrollView style={styles.content}>
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Bell size={24} color="#C67C4E" />
            <Text style={styles.sectionTitle}>Notification Preferences</Text>
          </View>
          <Text style={styles.sectionDescription}>
            Choose which notifications you'd like to receive
          </Text>
        </View>

        <View style={styles.settingsList}>
          <View style={styles.settingItem}>
            <View style={styles.settingContent}>
              <Text style={styles.settingTitle}>Order Updates</Text>
              <Text style={styles.settingDescription}>
                Get notified about your order status and pickup reminders
              </Text>
            </View>
            <Switch
              value={settings.orderUpdates}
              onValueChange={(value) => updateSetting('orderUpdates', value)}
              trackColor={{ false: '#E5E5E5', true: '#C67C4E' }}
              thumbColor="#fff"
            />
          </View>

          <View style={styles.settingItem}>
            <View style={styles.settingContent}>
              <Text style={styles.settingTitle}>Promotions & Offers</Text>
              <Text style={styles.settingDescription}>
                Receive notifications about special offers and discounts
              </Text>
            </View>
            <Switch
              value={settings.promotions}
              onValueChange={(value) => updateSetting('promotions', value)}
              trackColor={{ false: '#E5E5E5', true: '#C67C4E' }}
              thumbColor="#fff"
            />
          </View>

          <View style={styles.settingItem}>
            <View style={styles.settingContent}>
              <Text style={styles.settingTitle}>Reminders</Text>
              <Text style={styles.settingDescription}>
                Get reminders for pickup times and order ready notifications
              </Text>
            </View>
            <Switch
              value={settings.reminders}
              onValueChange={(value) => updateSetting('reminders', value)}
              trackColor={{ false: '#E5E5E5', true: '#C67C4E' }}
              thumbColor="#fff"
            />
          </View>

          <View style={styles.settingItem}>
            <View style={styles.settingContent}>
              <Text style={styles.settingTitle}>Feedback Requests</Text>
              <Text style={styles.settingDescription}>
                Receive requests to rate your experience after orders
              </Text>
            </View>
            <Switch
              value={settings.feedback}
              onValueChange={(value) => updateSetting('feedback', value)}
              trackColor={{ false: '#E5E5E5', true: '#C67C4E' }}
              thumbColor="#fff"
            />
          </View>
        </View>
      </ScrollView>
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
  settingTitle: {
    fontSize: 16,
    fontWeight: '500',
    color: '#333',
    marginBottom: 4,
  },
  settingDescription: {
    fontSize: 14,
    color: '#666',
    lineHeight: 20,
  },
});

