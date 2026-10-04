import React, { useState, useEffect, useMemo } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, Image, Alert, Modal, TextInput, ActivityIndicator, Switch } from 'react-native';
import { User, Settings, CircleHelp as HelpCircle, MessageSquare, Heart, Star, Bell, Shield, LogOut, ChevronRight, CreditCard as Edit3, Lock, Moon, Sun } from 'lucide-react-native';
import { router } from 'expo-router';
import { useUser } from '../../contexts/UserContext';
import { useOrders } from '../../contexts/OrderContext';
import { useTheme } from '../../contexts/ThemeContext';
import { db } from '../../services/firebase';
import { doc, getDoc, collection, query, where, getDocs, addDoc, Timestamp, onSnapshot } from 'firebase/firestore';

export default function ProfileScreen() {
  const [showFeedbackForm, setShowFeedbackForm] = useState(false);
  const [rating, setRating] = useState(0);
  const [selectedOptions, setSelectedOptions] = useState<string[]>([]);
  const [feedbackText, setFeedbackText] = useState('');
  const { user, logout } = useUser();
  const { adminPasswordSet, setAdminPassword, verifyAdminPassword, orders } = useOrders();
  const { colors, isDark, toggleDarkMode } = useTheme();
  const [adminModalVisible, setAdminModalVisible] = useState(false);
  const [adminMode, setAdminMode] = useState<'enter' | 'set'>('enter');
  const [adminPasswordInput, setAdminPasswordInput] = useState('');
  const [adminNewPassword, setAdminNewPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');
  const [adminError, setAdminError] = useState('');
  const [userPoints, setUserPoints] = useState(0);
  const [reviewsCount, setReviewsCount] = useState(0);
  const [loadingStats, setLoadingStats] = useState(true);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  // Calculate real-time stats
  const userStats = useMemo(() => {
    const userOrders = orders.filter(order => order.userId === user?.id);
    return {
      orders: userOrders.length,
      reviews: reviewsCount,
      points: userPoints,
    };
  }, [orders, user?.id, reviewsCount, userPoints]);

  // Fetch user points in real-time
  useEffect(() => {
    if (!user?.id) {
      setLoadingStats(false);
      return;
    }

    const userRef = doc(db, 'users', user.id);
    const unsubscribe = onSnapshot(
      userRef,
      (docSnapshot) => {
        if (docSnapshot.exists()) {
          const userData = docSnapshot.data();
          setUserPoints(userData.loyaltyPoints || userData.points || 0);
        } else {
          setUserPoints(0);
        }
        setLoadingStats(false);
      },
      (err) => {
        console.error('Error fetching user points:', err);
        setLoadingStats(false);
      }
    );

    return () => unsubscribe();
  }, [user?.id]);

  // Fetch reviews count
  useEffect(() => {
    if (!user?.id) {
      return;
    }

    const reviewsQuery = query(
      collection(db, 'feedback'),
      where('userId', '==', user.id)
    );

    const unsubscribe = onSnapshot(
      reviewsQuery,
      (querySnapshot) => {
        setReviewsCount(querySnapshot.size);
      },
      (err) => {
        console.error('Error fetching reviews count:', err);
      }
    );

    return () => unsubscribe();
  }, [user?.id]);

  const menuItems = [
    {
      icon: User,
      title: 'Edit Profile',
      subtitle: 'Update your personal information',
      action: () => router.push('/edit-profile'),
    },
    {
      icon: Bell,
      title: 'Notifications',
      subtitle: 'Manage your notification preferences',
      action: () => router.push('/notifications'),
    },
    {
      icon: Heart,
      title: 'Favorites',
      subtitle: 'View your favorite coffee items',
      action: () => router.push('/favorites'),
    },
    {
      icon: MessageSquare,
      title: 'Leave Feedback',
      subtitle: 'Help us improve our service',
      action: () => setShowFeedbackForm(true),
    },
    {
      icon: HelpCircle,
      title: 'Help & Support',
      subtitle: 'Get help with your orders',
      action: () => setShowHelpModal(true),
    },
    {
      icon: Shield,
      title: 'Privacy Policy',
      subtitle: 'Read our privacy policy',
      action: () => setShowPrivacyModal(true),
    },
    {
      icon: Settings,
      title: 'Settings',
      subtitle: 'App preferences and settings',
      action: () => setShowSettingsModal(true),
    },
  ];

  const handleLogout = () => {
    setShowLogoutModal(true);
  };

  const confirmLogout = async () => {
    setIsLoggingOut(true);
    try {
      console.log('🔥 Logout confirmed, calling logout function');
      await logout();
      console.log('🔥 Logout completed successfully');
      setShowLogoutModal(false);
      // Navigation will be handled automatically by RootLayoutNav when user becomes null
    } catch (error) {
      console.error('🔥 Logout error:', error);
      setIsLoggingOut(false);
      Alert.alert('Error', 'Failed to logout. Please try again.');
    }
  };

  const resetAdminModal = () => {
    setAdminPasswordInput('');
    setAdminNewPassword('');
    setAdminConfirmPassword('');
    setAdminError('');
  };

  const closeAdminModal = () => {
    setAdminModalVisible(false);
    resetAdminModal();
  };

  const handleAdminPress = () => {
    setAdminMode(adminPasswordSet ? 'enter' : 'set');
    setAdminModalVisible(true);
  };

  const handleAdminLogin = () => {
    if (!adminPasswordInput.trim()) {
      setAdminError('Please enter your admin password.');
      return;
    }
    if (verifyAdminPassword(adminPasswordInput.trim())) {
      closeAdminModal();
      router.push('/(tabs)/admin');
    } else {
      setAdminError('Incorrect password. Try again.');
    }
  };

  const handleAdminPasswordSave = async () => {
    if (adminNewPassword.length < 4) {
      setAdminError('Password must be at least 4 characters.');
      return;
    }
    if (adminNewPassword !== adminConfirmPassword) {
      setAdminError('Passwords do not match.');
      return;
    }
    await setAdminPassword(adminNewPassword);
    Alert.alert('Admin password saved', 'Use this password to open the dashboard.', [
      { text: 'OK', onPress: () => {
        closeAdminModal();
        router.push('/(tabs)/admin');
      } },
    ]);
  };

  const handleFeedbackSubmit = async () => {
    if (rating === 0) {
      Alert.alert('Rating Required', 'Please select a rating before submitting.');
      return;
    }

    if (!user?.id) {
      Alert.alert('Error', 'Please log in to submit feedback.');
      return;
    }

    try {
      await addDoc(collection(db, 'feedback'), {
        userId: user.id,
        userName: user.name || 'Anonymous',
        rating,
        selectedOptions,
        feedbackText: feedbackText.trim() || null,
        createdAt: Timestamp.now(),
        timestamp: Timestamp.now(),
      });

      Alert.alert(
        'Thank You!',
        'Your feedback has been submitted successfully. We appreciate your input!',
        [{ text: 'OK', onPress: () => {
          setShowFeedbackForm(false);
          setRating(0);
          setSelectedOptions([]);
          setFeedbackText('');
        }}]
      );
    } catch (error) {
      console.error('Error submitting feedback:', error);
      Alert.alert('Error', 'Failed to submit feedback. Please try again.');
    }
  };

  const toggleOption = (option: string) => {
    setSelectedOptions(prev => 
      prev.includes(option) 
        ? prev.filter(o => o !== option)
        : [...prev, option]
    );
  };

  if (showFeedbackForm) {
    return (
      <View style={styles.container}>
        <View style={styles.feedbackHeader}>
          <Pressable onPress={() => setShowFeedbackForm(false)}>
            <Text style={styles.backText}>Cancel</Text>
          </Pressable>
          <Text style={styles.feedbackTitle}>Feedback</Text>
          <View style={styles.placeholder} />
        </View>

        <ScrollView style={styles.feedbackContent}>
          <View style={styles.feedbackCard}>
            <View style={styles.feedbackIcon}>
              <MessageSquare size={32} color="#C67C4E" />
            </View>
            <Text style={styles.feedbackHeading}>How was your experience?</Text>
            <Text style={styles.feedbackSubheading}>
              Your feedback helps us improve our coffee and service quality.
            </Text>

            <View style={styles.ratingContainer}>
              <Text style={styles.ratingLabel}>Rate your experience:</Text>
              <View style={styles.starsContainer}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <Pressable
                    key={star}
                    onPress={() => setRating(star)}
                    style={styles.starButton}
                  >
                    <Star
                      size={32}
                      color={star <= rating ? "#FBBF24" : "#E5E5E5"}
                      fill={star <= rating ? "#FBBF24" : "transparent"}
                    />
                  </Pressable>
                ))}
              </View>
              {rating > 0 && (
                <Text style={styles.ratingText}>
                  {rating === 1 && "Poor"}
                  {rating === 2 && "Fair"}
                  {rating === 3 && "Good"}
                  {rating === 4 && "Very Good"}
                  {rating === 5 && "Excellent"}
                </Text>
              )}
            </View>

            <View style={styles.feedbackOptions}>
              <Text style={styles.optionsLabel}>What can we improve?</Text>
              <View style={styles.optionsGrid}>
                {['Coffee Quality', 'Service Speed', 'Staff Friendliness', 'Cleanliness', 'Price Value', 'Atmosphere'].map((option) => (
                  <Pressable 
                    key={option} 
                    style={[
                      styles.optionButton,
                      selectedOptions.includes(option) && styles.optionButtonSelected
                    ]}
                    onPress={() => toggleOption(option)}
                  >
                    <Text style={[
                      styles.optionText,
                      selectedOptions.includes(option) && styles.optionTextSelected
                    ]}>
                      {option}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            <View style={styles.feedbackTextContainer}>
              <Text style={styles.feedbackTextLabel}>Additional Comments (Optional)</Text>
              <TextInput
                style={styles.feedbackTextInput}
                placeholder="Share any additional thoughts..."
                placeholderTextColor="#999"
                value={feedbackText}
                onChangeText={setFeedbackText}
                multiline
                numberOfLines={4}
                textAlignVertical="top"
              />
            </View>

            <Pressable style={styles.submitButton} onPress={handleFeedbackSubmit}>
              <Text style={styles.submitButtonText}>Submit Feedback</Text>
            </Pressable>
          </View>
        </ScrollView>
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} showsVerticalScrollIndicator={false}>
      <View style={styles.header}>
        <View style={styles.profileSection}>
          <Image
            source={{ uri: 'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQ4PAXdWACHWV9m9IJ7kgivPQ7TcldoSk6XYQ&s' }}
            style={styles.profileImage}
          />
          <View style={styles.profileInfo}>
            <Text style={styles.profileName}>{user?.name || 'User'}</Text>
            <Text style={styles.profileEmail}>{user?.email || 'user@example.com'}</Text>
          </View>
          <Pressable style={styles.editButton} onPress={() => router.push('/edit-profile')}>
            <Edit3 size={16} color="#C67C4E" />
          </Pressable>
        </View>

        <Pressable style={styles.adminCard} onPress={handleAdminPress}>
          <View style={styles.adminCardLeft}>
            <View style={styles.adminIcon}>
              <Lock size={20} color="#fff" />
            </View>
            <View>
              <Text style={styles.adminTitle}>Admin Dashboard</Text>
              <Text style={styles.adminSubtitle}>
                {adminPasswordSet ? 'Enter password to unlock' : 'Secure your dashboard with a password'}
              </Text>
            </View>
          </View>
          <ChevronRight size={20} color="white" />
        </Pressable>

        <View style={styles.statsContainer}>
          <View style={styles.statItem}>
            {loadingStats ? (
              <ActivityIndicator size="small" color="white" />
            ) : (
              <Text style={styles.statValue}>{userStats.orders}</Text>
            )}
            <Text style={styles.statLabel}>Orders</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statItem}>
            {loadingStats ? (
              <ActivityIndicator size="small" color="white" />
            ) : (
              <Text style={styles.statValue}>{userStats.reviews}</Text>
            )}
            <Text style={styles.statLabel}>Reviews</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statItem}>
            {loadingStats ? (
              <ActivityIndicator size="small" color="white" />
            ) : (
              <Text style={styles.statValue}>{userStats.points}</Text>
            )}
            <Text style={styles.statLabel}>Points</Text>
          </View>
        </View>
      </View>

      <View style={styles.menuContainer}>
        {menuItems.map((item, index) => (
          <Pressable
            key={index}
            style={styles.menuItem}
            onPress={item.action}
          >
            <View style={styles.menuItemLeft}>
              <View style={styles.menuItemIcon}>
                <item.icon size={20} color="#C67C4E" />
              </View>
              <View style={styles.menuItemText}>
                <Text style={styles.menuItemTitle}>{item.title}</Text>
                <Text style={styles.menuItemSubtitle}>{item.subtitle}</Text>
              </View>
            </View>
            <ChevronRight size={20} color="#999" />
          </Pressable>
        ))}

        <Pressable 
          style={styles.logoutButton} 
          onPress={() => {
            console.log('🔥 Logout button pressed');
            handleLogout();
          }}
          android_ripple={{ color: '#FEE2E2' }}
        >
          <View style={styles.menuItemLeft} pointerEvents="none">
            <View style={[styles.menuItemIcon, styles.logoutIcon]}>
              <LogOut size={20} color="#EF4444" />
            </View>
            <Text style={[styles.menuItemTitle, styles.logoutText]}>Logout</Text>
          </View>
        </Pressable>
      </View>

      <Modal visible={adminModalVisible} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {adminMode === 'enter' ? 'Enter Admin Password' : 'Set Admin Password'}
            </Text>
            <Text style={styles.modalSubtitle}>
              {adminMode === 'enter'
                ? 'Only authorized staff can view operational data.'
                : 'Create a secure password to protect your dashboard.'}
            </Text>

            {adminMode === 'enter' ? (
              <>
                <TextInput
                  placeholder="Password"
                  placeholderTextColor="#9CA3AF"
                  secureTextEntry
                  value={adminPasswordInput}
                  onChangeText={text => {
                    setAdminPasswordInput(text);
                    if (adminError) setAdminError('');
                  }}
                  style={styles.modalInput}
                />
                {adminError ? <Text style={styles.modalError}>{adminError}</Text> : null}
                <Pressable style={styles.modalPrimaryButton} onPress={handleAdminLogin}>
                  <Text style={styles.modalPrimaryText}>Unlock Dashboard</Text>
                </Pressable>
                <Pressable style={styles.modalSecondaryButton} onPress={() => {
                  setAdminMode('set');
                  resetAdminModal();
                }}>
                  <Text style={styles.modalSecondaryText}>Set or update password</Text>
                </Pressable>
              </>
            ) : (
              <>
                <TextInput
                  placeholder="New password"
                  placeholderTextColor="#9CA3AF"
                  secureTextEntry
                  value={adminNewPassword}
                  onChangeText={text => {
                    setAdminNewPassword(text);
                    if (adminError) setAdminError('');
                  }}
                  style={styles.modalInput}
                />
                <TextInput
                  placeholder="Confirm password"
                  placeholderTextColor="#9CA3AF"
                  secureTextEntry
                  value={adminConfirmPassword}
                  onChangeText={text => {
                    setAdminConfirmPassword(text);
                    if (adminError) setAdminError('');
                  }}
                  style={styles.modalInput}
                />
                {adminError ? <Text style={styles.modalError}>{adminError}</Text> : null}
                <Pressable style={styles.modalPrimaryButton} onPress={handleAdminPasswordSave}>
                  <Text style={styles.modalPrimaryText}>Save Password & Continue</Text>
                </Pressable>
                {adminPasswordSet ? (
                  <Pressable style={styles.modalSecondaryButton} onPress={() => {
                    setAdminMode('enter');
                    resetAdminModal();
                  }}>
                    <Text style={styles.modalSecondaryText}>Back to unlock</Text>
                  </Pressable>
                ) : null}
              </>
            )}

            <Pressable style={styles.modalDismiss} onPress={closeAdminModal}>
              <Text style={styles.modalDismissText}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Privacy Policy Modal */}
      <Modal
        visible={showPrivacyModal}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowPrivacyModal(false)}
      >
        <Pressable 
          style={styles.modalBackdrop}
          onPress={() => setShowPrivacyModal(false)}
        >
          <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
            <View style={styles.modalHeader}>
              <View style={styles.modalIconContainer}>
                <Shield size={32} color="#C67C4E" />
              </View>
              <Text style={styles.modalTitle}>Privacy Policy</Text>
            </View>
            <ScrollView style={styles.modalScrollContent} showsVerticalScrollIndicator={false}>
              <Text style={styles.modalSubtitle}>
                At Blissful Coffee, we take your privacy seriously.
              </Text>
              <View style={styles.privacyList}>
                <View style={styles.privacyItem}>
                  <Text style={styles.privacyBullet}>•</Text>
                  <Text style={styles.privacyText}>
                    We collect only necessary information to provide our services
                  </Text>
                </View>
                <View style={styles.privacyItem}>
                  <Text style={styles.privacyBullet}>•</Text>
                  <Text style={styles.privacyText}>
                    Your data is securely stored and never shared with third parties
                  </Text>
                </View>
                <View style={styles.privacyItem}>
                  <Text style={styles.privacyBullet}>•</Text>
                  <Text style={styles.privacyText}>
                    You can request to delete your data at any time
                  </Text>
                </View>
                <View style={styles.privacyItem}>
                  <Text style={styles.privacyBullet}>•</Text>
                  <Text style={styles.privacyText}>
                    We use encryption to protect your personal information
                  </Text>
                </View>
              </View>
              <Text style={styles.privacyFooter}>
                For more details, visit: blissfulcoffee.com/privacy
              </Text>
            </ScrollView>
            <Pressable 
              style={styles.modalPrimaryButton}
              onPress={() => setShowPrivacyModal(false)}
            >
              <Text style={styles.modalPrimaryText}>OK</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Settings Modal */}
      <Modal
        visible={showSettingsModal}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowSettingsModal(false)}
      >
        <Pressable 
          style={styles.modalBackdrop}
          onPress={() => setShowSettingsModal(false)}
        >
          <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
            <View style={styles.modalHeader}>
              <View style={styles.modalIconContainer}>
                <Settings size={32} color="#C67C4E" />
              </View>
              <Text style={styles.modalTitle}>Settings</Text>
            </View>
            <Text style={styles.modalSubtitle}>
              Manage your app preferences and settings to customize your experience.
            </Text>
            <View style={styles.settingsModalContent}>
              <Text style={styles.settingsModalText}>
                You can adjust:
              </Text>
              
              {/* Dark Mode Toggle */}
              <Pressable
                style={styles.darkModeToggle}
                onPress={toggleDarkMode}
              >
                <View style={styles.darkModeToggleLeft}>
                  {isDark ? (
                    <Moon size={20} color={colors.primary} />
                  ) : (
                    <Sun size={20} color={colors.primary} />
                  )}
                  <View style={styles.darkModeToggleTextContainer}>
                    <Text style={styles.darkModeToggleTitle}>Dark Mode</Text>
                    <Text style={styles.darkModeToggleSubtitle}>
                      {isDark ? 'Currently enabled' : 'Currently disabled'}
                    </Text>
                  </View>
                </View>
                <Switch
                  value={isDark}
                  onValueChange={toggleDarkMode}
                  trackColor={{ false: colors.border, true: colors.primary }}
                  thumbColor={isDark ? '#fff' : '#f4f3f4'}
                />
              </Pressable>

              <View style={styles.settingsList}>
                <View style={styles.settingsListItem}>
                  <Text style={styles.settingsBullet}>•</Text>
                  <Text style={styles.settingsText}>Notification settings</Text>
                </View>
                <View style={styles.settingsListItem}>
                  <Text style={styles.settingsBullet}>•</Text>
                  <Text style={styles.settingsText}>Language preferences</Text>
                </View>
                <View style={styles.settingsListItem}>
                  <Text style={styles.settingsBullet}>•</Text>
                  <Text style={styles.settingsText}>Auto-login options</Text>
                </View>
              </View>
            </View>
            <View style={styles.modalButtonRow}>
              <Pressable 
                style={styles.modalSecondaryButton}
                onPress={() => setShowSettingsModal(false)}
              >
                <Text style={styles.modalSecondaryText}>Cancel</Text>
              </Pressable>
              <Pressable 
                style={styles.modalPrimaryButton}
                onPress={() => {
                  setShowSettingsModal(false);
                  router.push('/settings');
                }}
              >
                <Text style={styles.modalPrimaryText}>Open Settings</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Help & Support Modal */}
      <Modal
        visible={showHelpModal}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowHelpModal(false)}
      >
        <Pressable 
          style={styles.modalBackdrop}
          onPress={() => setShowHelpModal(false)}
        >
          <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
            <View style={styles.modalHeader}>
              <View style={styles.modalIconContainer}>
                <HelpCircle size={32} color="#C67C4E" />
              </View>
              <Text style={styles.modalTitle}>Help & Support</Text>
            </View>
            <Text style={styles.modalSubtitle}>
              Need assistance? We're here to help!
            </Text>
            <View style={styles.helpContent}>
              <View style={styles.helpItem}>
                <Text style={styles.helpLabel}>Email Support</Text>
                <Pressable 
                  style={styles.helpValueContainer}
                  onPress={() => {
                    // In a real app, you'd open email client
                    Alert.alert('Email', 'support@blissfulcoffee.com');
                  }}
                >
                  <Text style={styles.helpValue}>support@blissfulcoffee.com</Text>
                </Pressable>
              </View>
              <View style={styles.helpItem}>
                <Text style={styles.helpLabel}>Phone</Text>
                <Text style={styles.helpValue}>+92 300 1234567</Text>
              </View>
              <View style={styles.helpItem}>
                <Text style={styles.helpLabel}>Business Hours</Text>
                <Text style={styles.helpValue}>7:00 AM - 11:00 PM</Text>
              </View>
            </View>
            <Pressable 
              style={styles.modalPrimaryButton}
              onPress={() => setShowHelpModal(false)}
            >
              <Text style={styles.modalPrimaryText}>OK</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Logout Confirmation Modal */}
      <Modal
        visible={showLogoutModal}
        transparent={true}
        animationType="fade"
        onRequestClose={() => !isLoggingOut && setShowLogoutModal(false)}
      >
        <Pressable 
          style={styles.modalBackdrop}
          onPress={() => !isLoggingOut && setShowLogoutModal(false)}
        >
          <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
            <View style={styles.modalHeader}>
              <View style={[styles.modalIconContainer, { backgroundColor: '#FFF0F0' }]}>
                <LogOut size={32} color="#EF4444" />
              </View>
              <Text style={styles.modalTitle}>Logout</Text>
              <Text style={styles.modalSubtitle}>
                Are you sure you want to logout?
              </Text>
            </View>

            <View style={styles.modalActions}>
              <Pressable
                style={[styles.modalButton, styles.modalButtonSecondary]}
                onPress={() => setShowLogoutModal(false)}
                disabled={isLoggingOut}
              >
                <Text style={styles.modalButtonSecondaryText}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[styles.modalButton, styles.modalButtonPrimary, { backgroundColor: '#EF4444' }]}
                onPress={confirmLogout}
                disabled={isLoggingOut}
              >
                {isLoggingOut ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalButtonPrimaryText}>Logout</Text>
                )}
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  header: {
    backgroundColor: '#C67C4E',
    paddingTop: 60,
    paddingHorizontal: 24,
    paddingBottom: 24,
  },
  profileSection: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 24,
    gap: 16,
  },
  profileImage: {
    width: 60,
    height: 60,
    borderRadius: 30,
  },
  profileInfo: {
    flex: 1,
  },
  profileName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: 'white',
    marginBottom: 4,
  },
  profileEmail: {
    fontSize: 14,
    color: 'rgba(255, 255, 255, 0.8)',
  },
  editButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  statsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 16,
    paddingVertical: 16,
  },
  adminCard: {
    marginTop: 12,
    marginBottom: 16,
    backgroundColor: 'rgba(0,0,0,0.25)',
    borderRadius: 16,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  adminCardLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  adminIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  adminTitle: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
  },
  adminSubtitle: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 12,
  },
  statItem: {
    flex: 1,
    alignItems: 'center',
  },
  statValue: {
    fontSize: 20,
    fontWeight: 'bold',
    color: 'white',
    marginBottom: 4,
  },
  statLabel: {
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.8)',
  },
  statDivider: {
    width: 1,
    height: 30,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
  },
  menuContainer: {
    padding: 24,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F0',
  },
  menuItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  menuItemIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFF8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuItemText: {
    flex: 1,
  },
  menuItemTitle: {
    fontSize: 16,
    fontWeight: '500',
    color: '#333',
    marginBottom: 2,
  },
  menuItemSubtitle: {
    fontSize: 12,
    color: '#666',
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 16,
    marginTop: 16,
  },
  logoutIcon: {
    backgroundColor: '#FFF0F0',
  },
  logoutText: {
    color: '#EF4444',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 24,
    gap: 12,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111827',
  },
  modalSubtitle: {
    fontSize: 14,
    color: '#6B7280',
  },
  modalInput: {
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: '#111827',
  },
  modalError: {
    color: '#DC2626',
    fontSize: 13,
  },
  modalPrimaryButton: {
    backgroundColor: '#C67C4E',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 4,
  },
  modalPrimaryText: {
    color: 'white',
    fontWeight: '600',
    fontSize: 15,
  },
  modalSecondaryButton: {
    paddingVertical: 12,
    alignItems: 'center',
  },
  modalSecondaryText: {
    color: '#C67C4E',
    fontWeight: '600',
  },
  modalDismiss: {
    paddingVertical: 8,
    alignItems: 'center',
  },
  modalDismissText: {
    color: '#6B7280',
    fontWeight: '500',
  },
  // Feedback form styles
  feedbackHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 60,
    paddingHorizontal: 24,
    paddingBottom: 20,
    backgroundColor: '#C67C4E',
  },
  backText: {
    fontSize: 16,
    color: 'white',
  },
  feedbackTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: 'white',
  },
  placeholder: {
    width: 60,
  },
  feedbackContent: {
    flex: 1,
    padding: 24,
  },
  feedbackCard: {
    backgroundColor: 'white',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  feedbackIcon: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#FFF8F0',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  feedbackHeading: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 8,
  },
  feedbackSubheading: {
    fontSize: 14,
    color: '#666',
    textAlign: 'center',
    marginBottom: 32,
    lineHeight: 20,
  },
  ratingContainer: {
    alignItems: 'center',
    marginBottom: 32,
  },
  ratingLabel: {
    fontSize: 16,
    fontWeight: '500',
    color: '#333',
    marginBottom: 16,
  },
  starsContainer: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  starButton: {
    padding: 4,
  },
  ratingText: {
    fontSize: 14,
    fontWeight: '500',
    color: '#C67C4E',
  },
  feedbackOptions: {
    width: '100%',
    marginBottom: 32,
  },
  optionsLabel: {
    fontSize: 16,
    fontWeight: '500',
    color: '#333',
    marginBottom: 16,
  },
  optionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  optionButton: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: '#F0F0F0',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  optionButtonSelected: {
    backgroundColor: '#FFF7ED',
    borderColor: '#C67C4E',
  },
  optionText: {
    fontSize: 14,
    color: '#333',
  },
  optionTextSelected: {
    color: '#C67C4E',
    fontWeight: '600',
  },
  feedbackTextContainer: {
    width: '100%',
    marginBottom: 24,
  },
  feedbackTextLabel: {
    fontSize: 16,
    fontWeight: '500',
    color: '#333',
    marginBottom: 12,
  },
  feedbackTextInput: {
    borderWidth: 1,
    borderColor: '#E5E5E5',
    borderRadius: 12,
    padding: 16,
    fontSize: 14,
    color: '#333',
    minHeight: 100,
    backgroundColor: '#FAFAFA',
  },
  submitButton: {
    backgroundColor: '#C67C4E',
    paddingVertical: 16,
    paddingHorizontal: 32,
    borderRadius: 16,
    width: '100%',
    alignItems: 'center',
  },
  submitButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
  },
  modalHeader: {
    alignItems: 'center',
    marginBottom: 16,
  },
  modalIconContainer: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#FFF7ED',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  modalScrollContent: {
    maxHeight: 300,
    marginBottom: 16,
  },
  privacyList: {
    marginTop: 16,
    marginBottom: 16,
  },
  privacyItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  privacyBullet: {
    fontSize: 18,
    color: '#C67C4E',
    marginRight: 12,
    marginTop: 2,
  },
  privacyText: {
    flex: 1,
    fontSize: 14,
    color: '#666',
    lineHeight: 20,
  },
  privacyFooter: {
    fontSize: 13,
    color: '#999',
    textAlign: 'center',
    marginTop: 8,
    fontStyle: 'italic',
  },
  settingsModalContent: {
    marginBottom: 16,
  },
  settingsModalText: {
    fontSize: 15,
    color: '#333',
    fontWeight: '500',
    marginBottom: 12,
  },
  settingsList: {
    marginLeft: 8,
  },
  settingsListItem: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  settingsBullet: {
    fontSize: 16,
    color: '#C67C4E',
    marginRight: 12,
  },
  settingsText: {
    fontSize: 14,
    color: '#666',
    flex: 1,
  },
  darkModeToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 16,
    paddingHorizontal: 16,
    backgroundColor: '#F9FAFB',
    borderRadius: 12,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  darkModeToggleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  darkModeToggleTextContainer: {
    flex: 1,
  },
  darkModeToggleTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#111827',
    marginBottom: 2,
  },
  darkModeToggleSubtitle: {
    fontSize: 13,
    color: '#6B7280',
  },
  modalButtonRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 8,
  },
  helpContent: {
    marginBottom: 16,
  },
  helpItem: {
    marginBottom: 20,
  },
  helpLabel: {
    fontSize: 13,
    color: '#999',
    marginBottom: 6,
    fontWeight: '500',
  },
  helpValue: {
    fontSize: 15,
    color: '#333',
    fontWeight: '500',
  },
  helpValueContainer: {
    paddingVertical: 4,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 24,
  },
  modalButton: {
    flex: 1,
    paddingVertical: 14,
    paddingHorizontal: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalButtonPrimary: {
    backgroundColor: '#C67C4E',
  },
  modalButtonSecondary: {
    backgroundColor: '#F5F5F5',
  },
  modalButtonPrimaryText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
  modalButtonSecondaryText: {
    color: '#666',
    fontSize: 16,
    fontWeight: '600',
  },
});