import React, { useEffect, useState, useRef } from 'react';
import { 
  View, 
  Text, 
  StyleSheet, 
  ScrollView, 
  Pressable, 
  Image, 
  Alert, 
  Animated, 
  Easing, 
  TouchableOpacity,
  Dimensions,
  StyleProp,
  ViewStyle,
  TextStyle
} from 'react-native';
import { 
  Gift, 
  Star, 
  Calendar, 
  Trophy, 
  Coffee, 
  Filter, 
  Clock, 
  CheckCircle, 
  RefreshCw,
  ChevronDown,
  ChevronUp
} from 'lucide-react-native';
import { useUser } from '../../contexts/UserContext';
import apiService from '../../services/api';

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
  const spinValue = useRef(new Animated.Value(0)).current;
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(50)).current;

  // Define styles using TypeScript type safety
  const styles = StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: '#fff',
    } as ViewStyle,
    header: {
      backgroundColor: '#C67C4E',
      paddingTop: 60,
      paddingHorizontal: 24,
      paddingBottom: 24,
      alignItems: 'center',
    } as ViewStyle,
    headerTitle: {
      fontSize: 24,
      fontWeight: 'bold',
      color: 'white',
      marginBottom: 4,
    } as TextStyle,
    headerSubtitle: {
      fontSize: 14,
      color: 'rgba(255, 255, 255, 0.8)',
    } as TextStyle,
    pointsCard: {
      marginBottom: 32,
      backgroundColor: '#fff',
      borderRadius: 16,
      padding: 16,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.05,
      shadowRadius: 8,
      elevation: 2,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: '#F3F4F6',
    } as ViewStyle,
  section: {
    marginBottom: 32,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#333',
    marginBottom: 16,
    paddingHorizontal: 24,
    marginTop: 2,
  },
  rewardsContainer: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 12,
  },
  lastUpdated: {
    fontSize: 12,
    color: '#666',
    marginTop: 2,
  },
  refreshButton: {
    color: '#C67C4E',
    fontWeight: '600',
    fontSize: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  refreshButtonDisabled: {
    opacity: 0.5,
  },
  loadingContainer: {
    padding: 16,
    alignItems: 'center',
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
  },
  loadingText: {
    color: '#666',
  },
  errorContainer: {
    padding: 16,
    alignItems: 'center',
  },
  errorText: {
    color: '#EF4444',
    marginBottom: 12,
    textAlign: 'center',
  },
  retryButton: {
    backgroundColor: '#C67C4E',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
    minWidth: 80,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryButtonText: {
    color: 'white',
    fontWeight: '600',
  },
  retryButtonDisabled: {
    backgroundColor: '#E5E7EB',
    opacity: 0.7,
  },
  retryButtonTextDisabled: {
    color: '#666',
  },
  pointsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
    gap: 12,
  },
  pointsIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFF8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pointsTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
  },
  pointsValue: {
    fontSize: 40,
    fontWeight: '800',
    color: '#111827',
    marginBottom: 12,
    fontVariant: ['tabular-nums'],
    letterSpacing: -0.5,
  },
  progressContainer: {
    gap: 8,
  },
  progressBar: {
    height: 8,
    backgroundColor: '#F0F0F0',
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#C67C4E',
    borderRadius: 4,
  },
  progressText: {
    fontSize: 12,
    color: '#666',
    textAlign: 'center',
  },
  rewardsScrollContent: {
    paddingHorizontal: 24,
    gap: 16,
  },
  rewardCard: {
    width: 200,
    backgroundColor: '#fff',
    borderRadius: 12,
    overflow: 'hidden',
    marginRight: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
    borderWidth: 1,
    borderColor: '#F3F4F6',
    transform: [{ scale: 1 }],
    transition: 'transform 0.2s ease',
  },
  rewardImage: {
    width: '100%',
    height: 100,
    resizeMode: 'cover',
  },
  disabledRewardImage: {
    opacity: 0.5,
  },
  rewardContent: {
    padding: 12,
  },
  rewardTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    marginBottom: 4,
  },
  rewardDescription: {
    fontSize: 12,
    color: '#666',
    marginBottom: 12,
  },
  rewardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rewardPoints: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 12,
    alignSelf: 'flex-start',
  },
  rewardPointsText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#92400E',
  },
  redeemButton: {
    backgroundColor: '#C67C4E',
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#C67C4E',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 3,
  },
  redeemButtonText: {
    fontSize: 12,
    fontWeight: '600',
    color: 'white',
  },
  redeemButtonDisabled: {
    backgroundColor: '#E5E7EB',
    opacity: 0.7,
  },
  redeemButtonTextDisabled: {
    color: '#666',
  },
  earnPointsContainer: {
    paddingHorizontal: 24,
    gap: 16,
  },
  earnPointsItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    padding: 16,
    backgroundColor: '#F8F8F8',
    borderRadius: 12,
  },
  earnPointsIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'white',
    alignItems: 'center',
    justifyContent: 'center',
  },
  earnPointsText: {
    flex: 1,
  },
  earnPointsTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    marginBottom: 2,
  },
  earnPointsDescription: {
    fontSize: 12,
    color: '#666',
  },
  activityContainer: {
    paddingHorizontal: 16,
    gap: 12,
  },
  activityItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#fff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
    marginBottom: 8,
  },
  activityIconContainer: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#F3F4F6',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  activityContent: {
    flex: 1,
  },
  activityDescription: {
    fontSize: 14,
    color: '#111827',
    marginBottom: 4,
    fontWeight: '500',
  },
  activityDate: {
    fontSize: 12,
    color: '#6B7280',
  },
  activityPoints: {
    fontSize: 14,
    fontWeight: '600',
    marginLeft: 8,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    padding: 8,
    borderRadius: 12,
    backgroundColor: '#F9FAFB',
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111827',
    letterSpacing: -0.3,
  },
  filterButton: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 16,
  },
  filterButtonText: {
    fontSize: 14,
    color: '#6B7280',
    fontWeight: '500',
  },
  activeFilter: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  activeFilterText: {
    color: '#111827',
    fontWeight: '600',
  },
  filterContainer: {
    marginBottom: 12,
  },
  filterScrollContainer: {
    paddingHorizontal: 4,
  },
  filterChip: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: '#F3F4F6',
    marginRight: 8,
  },
  activeFilterChip: {
    backgroundColor: '#1F2937',
  },
  filterChipText: {
    fontSize: 14,
    color: '#6B7280',
    fontWeight: '500',
  },
  activeFilterChipText: {
    color: '#FFFFFF',
  },
  activityContent: {
    flex: 1,
  },
  activityDescription: {
    fontSize: 14,

          <View style={styles.section}>
            <Pressable 
              style={styles.sectionHeader}
              onPress={() => toggleSection('activity')}
            >
              <Text style={styles.sectionTitle}>Recent Activity</Text>
              {expandedSections.activity ? <ChevronUp size={20} color="#6B7280" /> : <ChevronDown size={20} color="#6B7280" />}
            </Pressable>
            
            {expandedSections.activity && (
              <View style={styles.activitySection}>
                <View style={styles.filterContainer}>
                  <ScrollView 
                    horizontal 
                    showsHorizontalScrollIndicator={false}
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
                  
                  <View style={styles.filterControls}>
                    <Pressable 
                      style={({ pressed }) => [
                        styles.filterButton, 
                        sortBy === 'newest' && styles.activeFilter,
                        pressed && { opacity: 0.8 }
                      ]}
                      onPress={() => setSortBy('newest')}
                    >
                      <Text style={[
                        styles.filterButtonText, 
                        sortBy === 'newest' && styles.activeFilterText
                      ]}>
                        Newest
                      </Text>
                    </Pressable>
                    
                    <Pressable 
                      style={({ pressed }) => [
                        styles.filterButton, 
                        sortBy === 'oldest' && styles.activeFilter,
                        pressed && { opacity: 0.8 }
                      ]}
                      onPress={() => setSortBy('oldest')}
                    >
                      <Text style={[
                        styles.filterButtonText, 
                        sortBy === 'oldest' && styles.activeFilterText
                      ]}>
                        Oldest
                      </Text>
                    </Pressable>
                  </View>
                </View>
                
                <View style={styles.activityContainer}>
                  {filteredActivity.length > 0 ? (
                    filteredActivity.map((item) => (
                      <View key={item.id} style={styles.activityItem}>
                        <View style={styles.activityIconContainer}>
                          {item.type === 'earned' || item.type === 'bonus' ? (
                            <Star size={16} color="#22C55E" />
                          ) : (
                            <Gift size={16} color="#EF4444" />
                          )}
                        </View>
                        <View style={styles.activityContent}>
                          <Text style={styles.activityDescription}>{item.description}</Text>
                          <Text style={styles.activityDate}>{formatRelativeTime(item.date)}</Text>
                        </View>
                        <Text
                          style={[
                            styles.activityPoints,
                            { color: (item.type === 'earned' || item.type === 'bonus') ? '#22C55E' : '#EF4444' }
                          ]}
                        >
                          {item.points > 0 ? '+' : ''}{item.points}
                        </Text>
                      </View>
                    ))
                  ) : (
                    <Text style={styles.emptyStateText}>No activity found</Text>
                  )}
                </View>
              </View>
            )}
          </View>

// ... (rest of the code remains the same)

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
      // Simulate API call
      await new Promise(resolve => setTimeout(resolve, 1000));
      // Fetch fresh data here
    } finally {
      setRefreshing(false);
    }
  };

  // Toggle section expansion
  const toggleSection = (section: 'rewards' | 'howToEarn' | 'activity') => {
    setExpandedSections(prev => ({
  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Loyalty Points</Text>
        <Text style={styles.headerSubtitle}>Earn points and get rewards</Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollViewContentContainer}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />
        }
      >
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
              <View style={styles.filterContainer}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.filterScrollContainer}
                >
                  {(['all', 'earned', 'redeemed', 'bonus'] as const).map(
                    (filterType) => (
                      <Pressable
                        key={filterType}
                        style={({ pressed }) => [
                          styles.filterChip,
                          filter === filterType && styles.activeFilterChip,
                          pressed && { opacity: 0.8 },
                        ]}
                        onPress={() => setFilter(filterType)}
                      >
                        <Text
                          style={[
                            styles.filterChipText,
                            filter === filterType &&
                              styles.activeFilterChipText,
                          ]}
                        >
                          {filterType.charAt(0).toUpperCase() + filterType.slice(1)}
                        </Text>
                      </Pressable>
                    )
                  )}
                </ScrollView>

                <View style={styles.filterControls}>
                  <Pressable
                    style={({ pressed }) => [
                      styles.filterButton,
                      sortBy === 'newest' && styles.activeFilter,
                      pressed && { opacity: 0.8 },
                    ]}
                    onPress={() => setSortBy('newest')}
                  >
                    <Text
                      style={[
                        styles.filterButtonText,
                        sortBy === 'newest' && styles.activeFilterText,
                      ]}
                    >
                      Newest
                    </Text>
                  </Pressable>

                  <Pressable
                    style={({ pressed }) => [
                      styles.filterButton,
                      sortBy === 'oldest' && styles.activeFilter,
                      pressed && { opacity: 0.8 },
                    ]}
                    onPress={() => setSortBy('oldest')}
                  >
                    <Text
                      style={[
                        styles.filterButtonText,
                        sortBy === 'oldest' && styles.activeFilterText,
                      ]}
                    >
                      Oldest
                    </Text>
                  </Pressable>
                </View>
              </View>

              <View style={styles.activityContainer}>
                {filteredActivity.length > 0 ? (
                  filteredActivity.map((item) => (
                    <View key={item.id} style={styles.activityItem}>
                      <View style={styles.activityIconContainer}>
                        {item.type === 'earned' || item.type === 'bonus' ? (
                          <Star size={16} color="#22C55E" />
                        ) : (
                          <Gift size={16} color="#EF4444" />
                        )}
                      </View>
                      <View style={styles.activityContent}>
                        <Text style={styles.activityDescription}>
                          {item.description}
                        </Text>
                        <Text style={styles.activityDate}>
                          {formatRelativeTime(item.date)}
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.activityPoints,
                          {
                            color:
                              item.type === 'earned' || item.type === 'bonus'
                                ? '#22C55E'
                                : '#EF4444',
                          },
                        ]}
                      >
                        {item.points > 0 ? '+' : ''} {item.points}
                      </Text>
                    </View>
                  ))
                ) : (
                  <Text style={styles.emptyStateText}>No activity found</Text>
                )}
              </View>
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
};

export default LoyaltyScreen;
}