import React, { useEffect, useState, useRef } from 'react';
import { 
  View, 
  Text, 
  StyleSheet, 
  ScrollView, 
  Pressable, 
  RefreshControl,
  ActivityIndicator,
  Animated,
  Easing,
  Alert,
  Modal
} from 'react-native';
import { 
  Gift, 
  Star, 
  ChevronDown,
  ChevronUp,
  RefreshCw
} from 'lucide-react-native';
import { useUser } from '../../contexts/UserContext';
import { useOrders } from '../../contexts/OrderContext';
import { useTheme } from '../../contexts/ThemeContext';
import { db } from '../../services/firebase';
import { 
  doc, 
  getDoc, 
  collection, 
  query, 
  where, 
  orderBy, 
  limit, 
  onSnapshot,
  Timestamp 
} from 'firebase/firestore';

// Types
type ActivityType = 'earned' | 'redeemed' | 'bonus';

interface ActivityItem {
  id: string;
  type: ActivityType;
  description: string;
  date: Date;
  points: number;
  status?: string;
  orderId?: string;
  rewardId?: string;
}

const LoyaltyScreen = () => {
  const { user } = useUser();
  const { redeemPoints } = useOrders();
  const { colors } = useTheme();
  
  // State
  const [filter, setFilter] = useState<ActivityType | 'all'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest'>('newest');
  const [expandedSections, setExpandedSections] = useState({
    rewards: true,
    howToEarn: true,
    activity: true
  });
  const [filteredActivity, setFilteredActivity] = useState<ActivityItem[]>([]);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [currentPoints, setCurrentPoints] = useState(0);
  const [tier, setTier] = useState<string>('Bronze');
  const spinValue = useRef(new Animated.Value(0)).current;
  const [redeemModalVisible, setRedeemModalVisible] = useState(false);
  const [selectedReward, setSelectedReward] = useState<{ name: string; points: number } | null>(null);
  const [redeeming, setRedeeming] = useState(false);

  // Calculate tier from points
  const tierFromPoints = (points: number): string => {
    if (points >= 800) return 'Platinum';
    if (points >= 500) return 'Gold';
    if (points >= 250) return 'Silver';
    return 'Bronze';
  };

  // Fetch user points in real-time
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
          const points = userData.loyaltyPoints || userData.points || 0;
          setCurrentPoints(points);
          setTier(userData.tier || tierFromPoints(points));
        } else {
          setCurrentPoints(0);
          setTier('Bronze');
        }
        setLoading(false);
        setError(null);
      },
      (err) => {
        console.error('Error fetching user points:', err);
        setError('Failed to load points');
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [user?.id]);

  // Fetch loyalty activity in real-time
  useEffect(() => {
    if (!user?.id) {
      setActivity([]);
      return;
    }

    const activityQuery = query(
      collection(db, 'loyalty_activity'),
      where('userId', '==', user.id),
      orderBy('createdAt', 'desc'),
      limit(50)
    );

    const unsubscribe = onSnapshot(
      activityQuery,
      (querySnapshot) => {
        const activities: ActivityItem[] = [];
        
        querySnapshot.forEach((docSnapshot) => {
          const data = docSnapshot.data();
          const timestamp = data.createdAt || data.timestamp;
          const date = timestamp?.toDate ? timestamp.toDate() : new Date(timestamp?.seconds * 1000 || Date.now());
          
          activities.push({
            id: docSnapshot.id,
            type: data.type || 'earned',
            description: data.description || 'Loyalty activity',
            date,
            points: data.points || 0,
            orderId: data.orderId || undefined,
            rewardId: data.rewardId || undefined,
          });
        });

        setActivity(activities);
        setError(null);
      },
      (err) => {
        console.error('Error fetching loyalty activity:', err);
        setError('Failed to load activity');
      }
    );

    return () => unsubscribe();
  }, [user?.id]);

  // Filter and sort activities
  useEffect(() => {
    if (!activity.length) {
      setFilteredActivity([]);
      return;
    }
    
    try {
      let result = [...activity];
      
      // Apply filter
      if (filter !== 'all') {
        result = result.filter(item => item.type === filter);
      }
      
      // Apply sort
      const sortedResult = [...result].sort((a, b) => {
        try {
          if (sortBy === 'newest') {
            return b.date.getTime() - a.date.getTime();
          } else {
            return a.date.getTime() - b.date.getTime();
          }
        } catch (err) {
          console.error('Error sorting activities:', err);
          return 0;
        }
      });
      
      setFilteredActivity(sortedResult);
    } catch (err) {
      console.error('Error processing activities:', err);
      setError('Error processing activities. Please try refreshing.');
    }
  }, [filter, sortBy, activity]);

  // Format date to relative time
  const formatRelativeTime = (date: Date): string => {
    const now = new Date();
    const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);
    
    if (diffInSeconds < 60) return 'Just now';
    if (diffInSeconds < 3600) return `${Math.floor(diffInSeconds / 60)}m ago`;
    if (diffInSeconds < 86400) return `${Math.floor(diffInSeconds / 3600)}h ago`;
    return `${Math.floor(diffInSeconds / 86400)}d ago`;
  };

  // Handle refresh
  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      // Real-time listeners will automatically update
      await new Promise(resolve => setTimeout(resolve, 500));
      setError(null);
    } catch (err) {
      console.error('Refresh failed:', err);
      setError('Failed to refresh. Please try again.');
    } finally {
      setRefreshing(false);
    }
  };

  // Handle reward redemption - show modal
  const handleRedeemReward = (rewardName: string, pointsCost: number) => {
    if (!user?.id) {
      Alert.alert('Error', 'Please log in to redeem rewards');
      return;
    }

    if (currentPoints < pointsCost) {
      Alert.alert(
        'Insufficient Points', 
        `You need ${pointsCost} points to redeem this reward. You currently have ${currentPoints} points.`
      );
      return;
    }

    // Set selected reward and show modal
    setSelectedReward({ name: rewardName, points: pointsCost });
    setRedeemModalVisible(true);
  };

  // Confirm redemption and deduct points
  const confirmRedeem = async () => {
    if (!user?.id || !selectedReward) {
      return;
    }

    try {
      setRedeeming(true);
      const success = await redeemPoints(
        user.id,
        selectedReward.points,
        `Redeemed ${selectedReward.name}`,
        selectedReward.name
      );
      
      if (success) {
        // Close modal and show success
        setRedeemModalVisible(false);
        Alert.alert(
          'Success! 🎉', 
          `You've successfully claimed your ${selectedReward.name}!\n\nYour remaining points: ${currentPoints - selectedReward.points}`,
          [{ text: 'OK' }]
        );
        // Refresh points (real-time listener will update automatically)
        await handleRefresh();
        setSelectedReward(null);
      } else {
        Alert.alert(
          'Error', 
          'Failed to redeem reward. Please check your connection and try again.',
          [{ text: 'OK' }]
        );
      }
    } catch (error) {
      console.error('Error redeeming reward:', error);
      Alert.alert(
        'Error', 
        'An unexpected error occurred. Please try again.',
        [{ text: 'OK' }]
      );
    } finally {
      setRedeeming(false);
    }
  };

  // Cancel redemption
  const cancelRedeem = () => {
    setRedeemModalVisible(false);
    setSelectedReward(null);
  };

  // Toggle section expansion
  const toggleSection = (section: 'rewards' | 'howToEarn' | 'activity') => {
    setExpandedSections(prev => ({
      ...prev,
      [section]: !prev[section]
    }));
  };

  // Spin animation for refresh icon
  useEffect(() => {
    if (refreshing) {
      Animated.loop(
        Animated.timing(spinValue, {
          toValue: 1,
          duration: 1000,
          easing: Easing.linear,
          useNativeDriver: true,
        })
      ).start();
    } else {
      spinValue.setValue(0);
    }
  }, [refreshing, spinValue]);
  
  const spin = spinValue.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg']
  });

  // Rewards data
  const rewards = [
    { id: '1', name: 'Free Coffee', points: 100, description: 'Get a free coffee of your choice' },
    { id: '2', name: 'Free Pastry', points: 150, description: 'Get a free pastry with your order' },
    { id: '3', name: '20% Discount', points: 200, description: 'Get 20% off your next order' },
    { id: '4', name: 'Free Meal', points: 300, description: 'Get a free meal combo' },
  ];

  const styles = StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    header: {
      backgroundColor: colors.primary,
      paddingTop: 60,
      paddingHorizontal: 24,
      paddingBottom: 24,
      alignItems: 'center',
    },
    headerTitle: {
      fontSize: 24,
      fontWeight: 'bold',
      color: 'white',
      marginBottom: 4,
    },
    headerSubtitle: {
      fontSize: 14,
      color: 'rgba(255, 255, 255, 0.8)',
    },
    scrollView: {
      flex: 1,
    },
    pointsCard: {
      margin: 24,
      padding: 20,
      backgroundColor: colors.surface,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
    },
    pointsHeader: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    pointsIcon: {
      width: 60,
      height: 60,
      borderRadius: 30,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 16,
    },
    pointsContent: {
      flex: 1,
    },
    pointsLabel: {
      fontSize: 14,
      color: colors.textSecondary,
      marginBottom: 4,
    },
    pointsValue: {
      fontSize: 32,
      fontWeight: 'bold',
      color: colors.text,
      marginBottom: 4,
    },
    pointsTier: {
      fontSize: 14,
      color: colors.primary,
      fontWeight: '600',
    },
    section: {
      marginBottom: 32,
    },
    sectionHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: 24,
      paddingVertical: 12,
    },
    sectionTitle: {
      fontSize: 18,
      fontWeight: '600',
      color: colors.text,
    },
    rewardsContainer: {
      paddingHorizontal: 24,
      gap: 12,
    },
    rewardCard: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: 16,
      backgroundColor: colors.surface,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
    },
    rewardContent: {
      flex: 1,
    },
    rewardName: {
      fontSize: 16,
      fontWeight: '600',
      color: colors.text,
      marginBottom: 4,
    },
    rewardDescription: {
      fontSize: 14,
      color: colors.textSecondary,
      marginBottom: 4,
    },
    rewardPoints: {
      fontSize: 14,
      color: colors.primary,
      fontWeight: '600',
    },
    redeemButton: {
      paddingHorizontal: 20,
      paddingVertical: 10,
      backgroundColor: colors.primary,
      borderRadius: 8,
    },
    redeemButtonDisabled: {
      backgroundColor: colors.border,
    },
    redeemButtonText: {
      color: 'white',
      fontSize: 14,
      fontWeight: '600',
    },
    redeemButtonTextDisabled: {
      color: colors.textSecondary,
    },
    earnPointsContainer: {
      paddingHorizontal: 24,
      gap: 16,
    },
    earnPointsItem: {
      flexDirection: 'row',
      alignItems: 'flex-start',
    },
    earnPointsIcon: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 12,
    },
    earnPointsText: {
      flex: 1,
    },
    earnPointsTitle: {
      fontSize: 16,
      fontWeight: '600',
      color: colors.text,
      marginBottom: 4,
    },
    earnPointsDescription: {
      fontSize: 14,
      color: colors.textSecondary,
    },
    activitySection: {
      marginTop: 8,
    },
    filterScrollView: {
      marginBottom: 16,
    },
    filterScrollContainer: {
      paddingHorizontal: 20,
      paddingBottom: 8,
    },
    filterChip: {
      paddingHorizontal: 16,
      paddingVertical: 8,
      borderRadius: 20,
      backgroundColor: colors.surface,
      marginRight: 8,
    },
    activeFilterChip: {
      backgroundColor: colors.primary,
    },
    filterChipText: {
      fontSize: 14,
      color: colors.textSecondary,
      fontWeight: '500',
    },
    activeFilterChipText: {
      color: 'white',
    },
    filterControls: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 24,
      marginBottom: 16,
    },
    sortLabel: {
      fontSize: 14,
      color: colors.textSecondary,
      marginRight: 12,
    },
    sortButton: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 16,
      marginRight: 8,
      backgroundColor: colors.surface,
    },
    activeSortButton: {
      backgroundColor: colors.primary,
    },
    sortButtonText: {
      fontSize: 14,
      color: colors.textSecondary,
      fontWeight: '500',
    },
    activeSortButtonText: {
      color: 'white',
    },
    activityList: {
      paddingHorizontal: 24,
    },
    activityItem: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 12,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    activityIconContainer: {
      width: 36,
      height: 36,
      borderRadius: 18,
      justifyContent: 'center',
      alignItems: 'center',
      marginRight: 12,
    },
    earnedIcon: {
      backgroundColor: '#D1FAE5',
    },
    redeemedIcon: {
      backgroundColor: '#FEE2E2',
    },
    activityContent: {
      flex: 1,
    },
    activityDescription: {
      fontSize: 14,
      color: colors.text,
      marginBottom: 2,
    },
    activityDate: {
      fontSize: 12,
      color: colors.textSecondary,
    },
    activityPoints: {
      fontSize: 14,
      fontWeight: '600',
    },
    earnedPoints: {
      color: '#10B981',
    },
    redeemedPoints: {
      color: '#EF4444',
    },
    loadingContainer: {
      padding: 24,
      alignItems: 'center',
      justifyContent: 'center',
    },
    loadingText: {
      marginTop: 8,
      color: colors.textSecondary,
      fontSize: 14,
    },
    errorContainer: {
      padding: 24,
      alignItems: 'center',
      justifyContent: 'center',
    },
    errorText: {
      color: '#EF4444',
      marginBottom: 12,
      textAlign: 'center',
    },
    retryButton: {
      backgroundColor: colors.surface,
      paddingHorizontal: 16,
      paddingVertical: 8,
      borderRadius: 8,
    },
    retryButtonText: {
      color: colors.text,
      fontWeight: '500',
    },
    emptyState: {
      padding: 24,
      alignItems: 'center',
      justifyContent: 'center',
    },
    emptyStateText: {
      fontSize: 16,
      fontWeight: '600',
      color: colors.text,
      marginBottom: 4,
    },
    emptyStateSubtext: {
      fontSize: 14,
      color: colors.textSecondary,
      textAlign: 'center',
    },
    modalOverlay: {
      flex: 1,
      backgroundColor: 'rgba(0, 0, 0, 0.5)',
      justifyContent: 'center',
      alignItems: 'center',
      padding: 20,
    },
    modalContent: {
      backgroundColor: colors.card,
      borderRadius: 16,
      padding: 24,
      width: '100%',
      maxWidth: 400,
      alignItems: 'center',
    },
    modalTitle: {
      fontSize: 24,
      fontWeight: 'bold',
      color: colors.text,
      marginBottom: 16,
    },
    modalMessage: {
      fontSize: 18,
      color: colors.text,
      textAlign: 'center',
      marginBottom: 12,
      fontWeight: '600',
    },
    modalPoints: {
      fontSize: 16,
      color: colors.primary,
      fontWeight: '600',
      marginBottom: 8,
    },
    modalRemaining: {
      fontSize: 14,
      color: colors.textSecondary,
      marginBottom: 24,
    },
    modalButtons: {
      flexDirection: 'row',
      width: '100%',
      gap: 12,
    },
    modalButton: {
      flex: 1,
      paddingVertical: 14,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
    },
    modalCancelButton: {
      backgroundColor: colors.surface,
    },
    modalCancelButtonText: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '600',
    },
    modalConfirmButton: {
      backgroundColor: colors.primary,
    },
    modalConfirmButtonText: {
      color: 'white',
      fontSize: 16,
      fontWeight: '600',
    },
    modalButtonDisabled: {
      opacity: 0.6,
    },
  });

  return (
    <View style={styles.container}>
      <ScrollView 
        style={styles.scrollView}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor="#C67C4E"
          />
        }
      >
        <View style={styles.header}>
          <Text style={styles.headerTitle}>Loyalty Points</Text>
          <Text style={styles.headerSubtitle}>Earn points and get rewards</Text>
        </View>
        {/* Points Card */}
        <View style={styles.pointsCard}>
          <View style={styles.pointsHeader}>
            <View style={styles.pointsIcon}>
              <Star size={24} color="#C67C4E" fill="#C67C4E" />
            </View>
            <View style={styles.pointsContent}>
              <Text style={styles.pointsLabel}>Your Points</Text>
              {loading ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <Text style={styles.pointsValue}>{currentPoints}</Text>
              )}
              <Text style={styles.pointsTier}>{tier} Member</Text>
            </View>
          </View>
        </View>

        {/* Rewards Section */}
        <View style={styles.section}>
          <Pressable 
            style={styles.sectionHeader}
            onPress={() => toggleSection('rewards')}
          >
            <Text style={styles.sectionTitle}>Available Rewards</Text>
            {expandedSections.rewards ? (
              <ChevronUp size={20} color="#6B7280" />
            ) : (
              <ChevronDown size={20} color="#6B7280" />
            )}
          </Pressable>
          
          {expandedSections.rewards && (
            <View style={styles.rewardsContainer}>
              {rewards.map((reward) => (
                <View key={reward.id} style={styles.rewardCard}>
                  <View style={styles.rewardContent}>
                    <Text style={styles.rewardName}>{reward.name}</Text>
                    <Text style={styles.rewardDescription}>{reward.description}</Text>
                    <Text style={styles.rewardPoints}>{reward.points} points</Text>
                  </View>
                  <Pressable
                    style={[
                      styles.redeemButton,
                      currentPoints < reward.points && styles.redeemButtonDisabled
                    ]}
                    onPress={() => handleRedeemReward(reward.name, reward.points)}
                    disabled={currentPoints < reward.points || loading}
                  >
                    <Text style={[
                      styles.redeemButtonText,
                      currentPoints < reward.points && styles.redeemButtonTextDisabled
                    ]}>
                      Redeem
                    </Text>
                  </Pressable>
                </View>
              ))}
            </View>
          )}
        </View>

        {/* How to Earn Section */}
        <View style={styles.section}>
          <Pressable 
            style={styles.sectionHeader}
            onPress={() => toggleSection('howToEarn')}
          >
            <Text style={styles.sectionTitle}>How to Earn Points</Text>
            {expandedSections.howToEarn ? (
              <ChevronUp size={20} color="#6B7280" />
            ) : (
              <ChevronDown size={20} color="#6B7280" />
            )}
          </Pressable>
          
          {expandedSections.howToEarn && (
            <View style={styles.earnPointsContainer}>
              <View style={styles.earnPointsItem}>
                <View style={styles.earnPointsIcon}>
                  <Star size={20} color="#C67C4E" />
                </View>
                <View style={styles.earnPointsText}>
                  <Text style={styles.earnPointsTitle}>Make a Purchase</Text>
                  <Text style={styles.earnPointsDescription}>Earn 1 point for every ₨100 spent</Text>
                </View>
              </View>
              <View style={styles.earnPointsItem}>
                <View style={styles.earnPointsIcon}>
                  <Gift size={20} color="#C67C4E" />
                </View>
                <View style={styles.earnPointsText}>
                  <Text style={styles.earnPointsTitle}>Refer a Friend</Text>
                  <Text style={styles.earnPointsDescription}>Earn 50 bonus points when your friend makes their first order</Text>
                </View>
              </View>
            </View>
          )}
        </View>

        {/* Activity Section */}
        <View style={styles.section}>
          <Pressable 
            style={styles.sectionHeader}
            onPress={() => toggleSection('activity')}
          >
            <Text style={styles.sectionTitle}>Recent Activity</Text>
            {expandedSections.activity ? (
              <ChevronUp size={20} color="#6B7280" />
            ) : (
              <ChevronDown size={20} color="#6B7280" />
            )}
          </Pressable>
          
          {expandedSections.activity && (
            <View style={styles.activitySection}>
              {/* Filter Chips */}
              <ScrollView 
                horizontal 
                showsHorizontalScrollIndicator={false}
                style={styles.filterScrollView}
                contentContainerStyle={styles.filterScrollContainer}
              >
                {(['all', 'earned', 'redeemed', 'bonus'] as const).map((filterType) => (
                  <Pressable
                    key={filterType}
                    style={({ pressed }) => [
                      styles.filterChip,
                      filter === filterType && styles.activeFilterChip,
                      pressed && { opacity: 0.8 }
                    ]}
                    onPress={() => setFilter(filterType)}
                  >
                    <Text style={[
                      styles.filterChipText, 
                      filter === filterType && styles.activeFilterChipText
                    ]}>
                      {filterType.charAt(0).toUpperCase() + filterType.slice(1)}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
              
              {/* Sort Controls */}
              <View style={styles.filterControls}>
                <Text style={styles.sortLabel}>Sort by:</Text>
                <Pressable 
                  style={({ pressed }) => [
                    styles.sortButton, 
                    sortBy === 'newest' && styles.activeSortButton,
                    pressed && { opacity: 0.8 }
                  ]}
                  onPress={() => setSortBy('newest')}
                >
                  <Text style={[
                    styles.sortButtonText,
                    sortBy === 'newest' && styles.activeSortButtonText
                  ]}>
                    Newest
                  </Text>
                </Pressable>
                <Pressable 
                  style={({ pressed }) => [
                    styles.sortButton, 
                    sortBy === 'oldest' && styles.activeSortButton,
                    pressed && { opacity: 0.8 }
                  ]}
                  onPress={() => setSortBy('oldest')}
                >
                  <Text style={[
                    styles.sortButtonText,
                    sortBy === 'oldest' && styles.activeSortButtonText
                  ]}>
                    Oldest
                  </Text>
                </Pressable>
              </View>
              
              {/* Activity List */}
              <View style={styles.activityList}>
                {loading ? (
                  <View style={styles.loadingContainer}>
                    <ActivityIndicator size="small" color={colors.primary} />
                    <Text style={styles.loadingText}>Loading activities...</Text>
                  </View>
                ) : error ? (
                  <View style={styles.errorContainer}>
                    <Text style={styles.errorText}>{error}</Text>
                    <Pressable 
                      style={styles.retryButton}
                      onPress={handleRefresh}
                    >
                      <Text style={styles.retryButtonText}>Retry</Text>
                    </Pressable>
                  </View>
                ) : filteredActivity.length > 0 ? (
                  filteredActivity.map((item) => (
                    <View key={item.id} style={styles.activityItem}>
                      <View style={[
                        styles.activityIconContainer,
                        (item.type === 'earned' || item.type === 'bonus') 
                          ? styles.earnedIcon 
                          : styles.redeemedIcon
                      ]}>
                        {item.type === 'earned' || item.type === 'bonus' ? (
                          <Star size={16} color="white" />
                        ) : (
                          <Gift size={16} color="white" />
                        )}
                      </View>
                      <View style={styles.activityContent}>
                        <Text style={styles.activityDescription}>
                          {item.description}
                        </Text>
                        <Text style={styles.activityDate}>
                          {formatRelativeTime(item.date)}
                          {item.orderId && ` • Order #${item.orderId.slice(-6)}`}
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.activityPoints,
                          (item.type === 'earned' || item.type === 'bonus')
                            ? styles.earnedPoints
                            : styles.redeemedPoints
                        ]}
                      >
                        {item.points > 0 ? '+' : ''}{item.points}
                      </Text>
                    </View>
                  ))
                ) : (
                  <View style={styles.emptyState}>
                    <Text style={styles.emptyStateText}>No activities found</Text>
                    <Text style={styles.emptyStateSubtext}>
                      {filter === 'all' 
                        ? 'Your activity will appear here' 
                        : 'No activities match your current filter'}
                    </Text>
                  </View>
                )}
              </View>
            </View>
          )}
        </View>
      </ScrollView>

      {/* Redeem Confirmation Modal */}
      <Modal
        visible={redeemModalVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={cancelRedeem}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Claim Your Reward</Text>
            {selectedReward && (
              <>
                <Text style={styles.modalMessage}>
                  Claim your {selectedReward.name}
                </Text>
                <Text style={styles.modalPoints}>
                  This will cost {selectedReward.points} points
                </Text>
                <Text style={styles.modalRemaining}>
                  Remaining points: {currentPoints - selectedReward.points}
                </Text>
              </>
            )}
            
            <View style={styles.modalButtons}>
              <Pressable
                style={[styles.modalButton, styles.modalCancelButton]}
                onPress={cancelRedeem}
                disabled={redeeming}
              >
                <Text style={styles.modalCancelButtonText}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[
                  styles.modalButton, 
                  styles.modalConfirmButton,
                  redeeming && styles.modalButtonDisabled
                ]}
                onPress={confirmRedeem}
                disabled={redeeming}
              >
                {redeeming ? (
                  <ActivityIndicator size="small" color="white" />
                ) : (
                  <Text style={styles.modalConfirmButtonText}>Claim</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

export default LoyaltyScreen;
