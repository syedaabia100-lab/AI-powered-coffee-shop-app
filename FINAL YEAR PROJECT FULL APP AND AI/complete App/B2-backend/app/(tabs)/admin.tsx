import React, { useMemo, useState, useEffect } from 'react';
import { ScrollView, View, Text, StyleSheet, Pressable, Modal, TextInput, Alert, ActivityIndicator } from 'react-native';
import { Activity, Bell, DollarSign, RefreshCcw, Shield, Gift, X, ChevronRight, Plus, Trash2, MessageSquare, Star } from 'lucide-react-native';
import { useOrders } from '../../contexts/OrderContext';
import { useNotifications } from '../../contexts/NotificationContext';
import { useUser } from '../../contexts/UserContext';
import { useTheme } from '../../contexts/ThemeContext';
import { LoyaltyProfile, OrderStatus, Order, ProductInventory } from '../../types/types';
import { db } from '../../services/firebase';
import { collection, query, orderBy, getDocs, Timestamp } from 'firebase/firestore';

const statusCycle: OrderStatus[] = ['pending', 'preparing', 'ready', 'completed'];

const roleCycle: LoyaltyProfile['role'][] = ['customer', 'staff', 'manager', 'admin'];

const formatCurrency = (value: number) => `₨${value.toLocaleString('en-PK')}`;

export default function AdminScreen() {
  const { orders, products, loyaltyProfiles, metrics, updateOrderStatus, toggleProductAvailability, restockProduct, addProduct, removeProduct, updateUserRole, awardPoints, hydrated } =
    useOrders();
  const { showToast } = useNotifications();
  const { user } = useUser();
  const { colors } = useTheme();
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [orderModalVisible, setOrderModalVisible] = useState(false);
  const [addProductModalVisible, setAddProductModalVisible] = useState(false);
  const [feedbackModalVisible, setFeedbackModalVisible] = useState(false);
  const [feedbacks, setFeedbacks] = useState<any[]>([]);
  const [loadingFeedbacks, setLoadingFeedbacks] = useState(false);
  const [newProduct, setNewProduct] = useState<Partial<ProductInventory>>({
    name: '',
    type: 'coffee',
    price: 0,
    rating: 0,
    reviews: 0,
    category: 'coffee',
    image: '',
    stock: 0,
    isAvailable: true,
  });

  const liveOrders = useMemo(() => {
    console.log('📦 Admin: Total orders from context:', orders.length);
    const filtered = orders.filter(order => order.status !== 'completed' && order.status !== 'cancelled');
    console.log('📦 Admin: Active orders (not completed/cancelled):', filtered.length);
    return filtered.slice(0, 4);
  }, [orders]);
  const manageableProducts = useMemo(() => products.slice(0, 6), [products]);
  // Show all users, sorted by points (highest first), then by name
  const allUsers = useMemo(
    () => [...loyaltyProfiles].sort((a, b) => {
      // First sort by points (descending)
      if (b.points !== a.points) {
        return b.points - a.points;
      }
      // Then sort by name (ascending)
      return a.name.localeCompare(b.name);
    }),
    [loyaltyProfiles]
  );

  const advanceStatus = (orderId: string, current: OrderStatus) => {
    const currentIndex = statusCycle.indexOf(current);
    const nextStatus = statusCycle[(currentIndex + 1) % statusCycle.length];
    updateOrderStatus(orderId, nextStatus);
    showToast({
      title: `Order ${nextStatus}`,
      message: `Ticket updated to ${nextStatus.toUpperCase()}`,
      type: 'success',
    });
  };

  const toggleAvailability = (productId: string) => {
    toggleProductAvailability(productId);
    showToast({
      title: 'Product updated',
      message: 'Visibility toggled successfully',
      type: 'info',
    });
  };

  const handleRestock = (productId: string) => {
    restockProduct(productId);
    showToast({
      title: 'Stock increased',
      message: 'Added 12 more units',
      type: 'success',
    });
  };

  const handleAddProduct = async () => {
    if (!newProduct.name || !newProduct.price || newProduct.price <= 0) {
      showToast({
        title: 'Validation Error',
        message: 'Please fill in product name and price',
        type: 'error',
      });
      return;
    }

    try {
      await addProduct({
        name: newProduct.name,
        type: newProduct.type || 'coffee',
        price: newProduct.price,
        rating: newProduct.rating || 0,
        reviews: newProduct.reviews || 0,
        category: newProduct.category || 'coffee',
        image: newProduct.image || '',
        stock: newProduct.stock ?? 0,
        isAvailable: newProduct.isAvailable !== undefined ? newProduct.isAvailable : true,
      });
      
      showToast({
        title: 'Product Added',
        message: `${newProduct.name} has been added successfully`,
        type: 'success',
      });
      
      // Reset form
      setNewProduct({
        name: '',
        type: 'coffee',
        price: 0,
        rating: 0,
        reviews: 0,
        category: 'coffee',
        image: '',
        stock: 0,
        isAvailable: true,
      });
      setAddProductModalVisible(false);
    } catch (error) {
      showToast({
        title: 'Error',
        message: 'Failed to add product. Please try again.',
        type: 'error',
      });
    }
  };

  const handleRemoveProduct = (productId: string, productName: string) => {
    Alert.alert(
      'Remove Product',
      `Are you sure you want to remove "${productName}"? This action cannot be undone.`,
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            try {
              await removeProduct(productId);
              showToast({
                title: 'Product Removed',
                message: `${productName} has been removed`,
                type: 'success',
              });
            } catch (error) {
              showToast({
                title: 'Error',
                message: 'Failed to remove product. Please try again.',
                type: 'error',
              });
            }
          },
        },
      ]
    );
  };

  const handleRoleCycle = (profile: LoyaltyProfile) => {
    const currentIndex = roleCycle.indexOf(profile.role);
    const nextRole = roleCycle[(currentIndex + 1) % roleCycle.length];
    updateUserRole(profile.id, nextRole);
    showToast({
      title: 'Role updated',
      message: `${profile.name} is now ${nextRole}`,
      type: 'info',
    });
  };

  const handleRefreshOrders = () => {
    // Data is already real-time via Firestore, but we can show feedback
    showToast({
      title: 'Data refreshed',
      message: 'Orders are synced in real-time',
      type: 'success',
    });
  };

  const handleAwardPoints = async () => {
    if (!loyaltyProfiles || loyaltyProfiles.length === 0) {
      showToast({
        title: 'No users found',
        message: 'There are no loyalty profiles to award points to',
        type: 'error',
      });
      return;
    }

    const firstProfile = loyaltyProfiles[0];
    try {
      await awardPoints(firstProfile.id, 50);
      showToast({
        title: 'Points awarded',
        message: `50 points sent to ${firstProfile.name}`,
        type: 'success',
      });
    } catch (error) {
      console.error('Error awarding points:', error);
      showToast({
        title: 'Error',
        message: 'Failed to award points. Please try again.',
        type: 'error',
      });
    }
  };

  const handleOrderPress = (order: Order) => {
    setSelectedOrder(order);
    setOrderModalVisible(true);
  };

  const handleViewFeedbacks = async () => {
    setFeedbackModalVisible(true);
    setLoadingFeedbacks(true);
    try {
      const feedbacksRef = collection(db, 'feedback');
      const feedbacksQuery = query(feedbacksRef, orderBy('createdAt', 'desc'));
      const snapshot = await getDocs(feedbacksQuery);
      const feedbacksData = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data(),
      }));
      setFeedbacks(feedbacksData);
    } catch (error) {
      console.error('Error fetching feedbacks:', error);
      showToast({
        title: 'Error',
        message: 'Failed to load feedbacks. Please try again.',
        type: 'error',
      });
    } finally {
      setLoadingFeedbacks(false);
    }
  };

  const handleStatusChange = (order: Order) => {
    advanceStatus(order.id, order.status);
    setOrderModalVisible(false);
    setSelectedOrder(null);
  };

  const closeOrderModal = () => {
    setOrderModalVisible(false);
    setSelectedOrder(null);
  };

  const styles = createStyles(colors);

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ paddingBottom: 48 }}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Operations Dashboard</Text>
          <Text style={styles.subtitle}>
            {user?.name ? `Signed in as ${user.name}` : 'Sign in to sync real-time data'}
          </Text>
        </View>
        <Shield size={28} color={colors.primary} />
      </View>

      <View style={styles.kpiGrid}>
        <StatCard
          icon={<DollarSign size={18} color={colors.primary} />}
          label="Total sales"
          value={formatCurrency(metrics.totalSales)}
          styles={styles}
        />
        <StatCard
          icon={<Activity size={18} color="#2563EB" />}
          label="Active orders"
          value={String(metrics.activeOrders)}
          styles={styles}
        />
        <StatCard
          icon={<Bell size={18} color="#16A34A" />}
          label="Pickup ready"
          value={String(metrics.pickupReady)}
          styles={styles}
        />
        <StatCard
          icon={<Gift size={18} color="#F97316" />}
          label="Loyalty issued"
          value={`${metrics.loyaltyPointsIssued} pts`}
          styles={styles}
        />
      </View>

      <Section title="Live orders" actionLabel="Refresh" onAction={handleRefreshOrders} styles={styles}>
        {!hydrated ? (
          <View style={styles.emptyState}>
            <ActivityIndicator size="small" color={colors.primary} />
            <Text style={styles.emptyStateText}>Loading orders...</Text>
          </View>
        ) : liveOrders.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyStateText}>No active orders</Text>
            <Text style={styles.emptyStateSubtext}>Orders will appear here when customers place them</Text>
            {orders.length > 0 && (
              <Text style={styles.emptyStateSubtext}>
                {orders.length} total order(s) found (showing only active)
              </Text>
            )}
          </View>
        ) : (
          liveOrders.map(order => {
          // Calculate total from items if order.total is 0 or missing
          const calculatedTotal = order.total > 0 
            ? order.total 
            : order.items.reduce((sum, item) => sum + (item.price * item.quantity), 0);
          
          return (
          <Pressable key={order.id} style={styles.orderCard} onPress={() => handleOrderPress(order)}>
            <View style={styles.orderHeader}>
              <Text style={styles.orderTicket}>{order.ticketNumber}</Text>
              <View style={[styles.badge, statusStyling(order.status)]}>
                <Text style={[styles.badgeText, statusStyling(order.status)]}>{order.status}</Text>
              </View>
            </View>
            <Text style={styles.orderCustomer}>{order.customerName}</Text>
            <Text style={styles.orderMeta}>
              {order.serviceType} • {order.items.length} item{order.items.length > 1 ? 's' : ''}
            </Text>
            <View style={styles.orderFooter}>
              <View style={styles.totalContainer}>
                <Text style={styles.orderTotalLabel}>Total:</Text>
                <Text style={styles.orderTotal}>{formatCurrency(calculatedTotal)}</Text>
              </View>
              <Pressable
                style={styles.statusButton}
                onPress={(e) => {
                  e.stopPropagation();
                  handleStatusChange(order);
                }}
              >
                <Text style={styles.statusButtonText}>Change Status</Text>
                <ChevronRight size={14} color={colors.primary} />
              </Pressable>
            </View>
            <Text style={styles.orderHint}>Tap to view details</Text>
          </Pressable>
          );
        })
        )}
      </Section>

      {/* Order Details Modal */}
      <Modal
        visible={orderModalVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={closeOrderModal}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            {selectedOrder && (
              <>
                <View style={styles.modalHeader}>
                  <Text style={styles.modalTitle}>Order Details</Text>
                  <Pressable onPress={closeOrderModal} style={styles.closeButton}>
                    <X size={24} color={colors.textSecondary} />
                  </Pressable>
                </View>

                <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
                  {(() => {
                    // Calculate total from items if order.total is 0 or missing
                    const calculatedTotal = selectedOrder.total > 0 
                      ? selectedOrder.total 
                      : selectedOrder.items.reduce((sum, item) => sum + (item.price * item.quantity), 0);
                    const subtotal = calculatedTotal - (selectedOrder.discount || 0) + (selectedOrder.serviceCharge || 0);
                    
                    return (
                      <>
                        <View style={styles.orderInfoSection}>
                          <View style={styles.infoRow}>
                            <Text style={styles.infoLabel}>Ticket Number</Text>
                            <Text style={styles.infoValue}>{selectedOrder.ticketNumber}</Text>
                          </View>
                          <View style={styles.infoRow}>
                            <Text style={styles.infoLabel}>Customer</Text>
                            <Text style={styles.infoValue}>{selectedOrder.customerName}</Text>
                          </View>
                          <View style={styles.infoRow}>
                            <Text style={styles.infoLabel}>Service Type</Text>
                            <Text style={styles.infoValue}>{selectedOrder.serviceType}</Text>
                          </View>
                          <View style={styles.infoRow}>
                            <Text style={styles.infoLabel}>Payment Method</Text>
                            <Text style={styles.infoValue}>{selectedOrder.paymentMethod}</Text>
                          </View>
                          <View style={styles.infoRow}>
                            <Text style={styles.infoLabel}>Status</Text>
                            <View style={[styles.badge, statusStyling(selectedOrder.status)]}>
                              <Text style={[styles.badgeText, statusStyling(selectedOrder.status)]}>
                                {selectedOrder.status}
                              </Text>
                            </View>
                          </View>
                          {selectedOrder.notes && (
                            <View style={styles.infoRow}>
                              <Text style={styles.infoLabel}>Notes</Text>
                              <Text style={styles.infoValue}>{selectedOrder.notes}</Text>
                            </View>
                          )}
                        </View>

                        <View style={styles.itemsSection}>
                          <Text style={styles.modalSectionTitle}>Items</Text>
                          {selectedOrder.items.map((item, index) => (
                            <View key={item.id || index} style={styles.itemRow}>
                              <View style={styles.itemInfo}>
                                <Text style={styles.itemName}>{item.name}</Text>
                                <Text style={styles.itemQuantity}>Qty: {item.quantity}</Text>
                              </View>
                              <Text style={styles.itemPrice}>
                                {formatCurrency(item.price * item.quantity)}
                              </Text>
                            </View>
                          ))}
                        </View>

                        <View style={styles.totalSection}>
                          {(selectedOrder.discount > 0 || selectedOrder.serviceCharge > 0) && (
                            <View style={styles.totalRow}>
                              <Text style={styles.totalLabel}>Subtotal</Text>
                              <Text style={styles.totalValue}>
                                {formatCurrency(subtotal)}
                              </Text>
                            </View>
                          )}
                          {selectedOrder.discount > 0 && (
                            <View style={styles.totalRow}>
                              <Text style={styles.totalLabel}>Discount</Text>
                              <Text style={[styles.totalValue, styles.discountValue]}>
                                -{formatCurrency(selectedOrder.discount)}
                              </Text>
                            </View>
                          )}
                          {selectedOrder.serviceCharge > 0 && (
                            <View style={styles.totalRow}>
                              <Text style={styles.totalLabel}>Service Charge</Text>
                              <Text style={styles.totalValue}>
                                {formatCurrency(selectedOrder.serviceCharge)}
                              </Text>
                            </View>
                          )}
                          <View style={[styles.totalRow, styles.finalTotalRow]}>
                            <Text style={styles.finalTotalLabel}>Total</Text>
                            <Text style={styles.finalTotalValue}>
                              {formatCurrency(calculatedTotal)}
                            </Text>
                          </View>
                        </View>
                      </>
                    );
                  })()}
                </ScrollView>

                <View style={styles.modalFooter}>
                  <Pressable
                    style={styles.changeStatusButton}
                    onPress={() => handleStatusChange(selectedOrder)}
                  >
                    <Text style={styles.changeStatusButtonText}>
                      Change to {statusCycle[(statusCycle.indexOf(selectedOrder.status) + 1) % statusCycle.length]}
                    </Text>
                    <ChevronRight size={18} color="white" />
                  </Pressable>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>

      <Section title="Product Management" actionLabel="Add Product" onAction={() => setAddProductModalVisible(true)} styles={styles}>
        {manageableProducts.map(product => (
          <View key={product.id} style={styles.productRow}>
            <View style={styles.productInfo}>
              <Text style={styles.productName}>{product.name}</Text>
              <Text style={styles.productMeta}>
                {formatCurrency(product.price)} • {product.category}
              </Text>
            </View>
            <Pressable
              style={styles.removeButton}
              onPress={() => handleRemoveProduct(String(product.id), product.name)}
            >
              <Trash2 size={18} color="#DC2626" />
            </Pressable>
          </View>
        ))}
      </Section>

      {/* Add Product Modal */}
      <Modal
        visible={addProductModalVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setAddProductModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Add New Product</Text>
              <Pressable onPress={() => setAddProductModalVisible(false)} style={styles.closeButton}>
                <X size={24} color="#6B7280" />
              </Pressable>
            </View>

            <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Product Name *</Text>
                  <TextInput
                    style={styles.formInput}
                    value={newProduct.name}
                    onChangeText={(text: string) => setNewProduct({ ...newProduct, name: text })}
                    placeholder="e.g., Espresso"
                    placeholderTextColor="#9CA3AF"
                  />
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Category *</Text>
                  <TextInput
                    style={styles.formInput}
                    value={newProduct.category}
                    onChangeText={(text: string) => setNewProduct({ ...newProduct, category: text })}
                    placeholder="e.g., coffee, pastry, beverage"
                    placeholderTextColor="#9CA3AF"
                  />
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Type</Text>
                  <TextInput
                    style={styles.formInput}
                    value={newProduct.type}
                    onChangeText={(text: string) => setNewProduct({ ...newProduct, type: text })}
                    placeholder="e.g., coffee, pastry"
                    placeholderTextColor="#9CA3AF"
                  />
              </View>

              <View style={styles.formRow}>
                <View style={[styles.formGroup, { flex: 1, marginRight: 8 }]}>
                  <Text style={styles.formLabel}>Price (Rs) *</Text>
                  <TextInput
                    style={styles.formInput}
                    value={newProduct.price?.toString() || ''}
                    onChangeText={(text: string) => setNewProduct({ ...newProduct, price: parseFloat(text) || 0 })}
                    placeholder="0"
                    keyboardType="numeric"
                    placeholderTextColor="#9CA3AF"
                  />
                </View>

                <View style={[styles.formGroup, { flex: 1, marginLeft: 8 }]}>
                  <Text style={styles.formLabel}>Stock</Text>
                  <TextInput
                    style={styles.formInput}
                    value={newProduct.stock?.toString() || ''}
                    onChangeText={(text: string) => setNewProduct({ ...newProduct, stock: parseInt(text) || 0 })}
                    placeholder="0"
                    keyboardType="numeric"
                    placeholderTextColor="#9CA3AF"
                  />
                </View>
              </View>

              <View style={styles.formRow}>
                <View style={[styles.formGroup, { flex: 1, marginRight: 8 }]}>
                  <Text style={styles.formLabel}>Rating</Text>
                  <TextInput
                    style={styles.formInput}
                    value={newProduct.rating?.toString() || ''}
                    onChangeText={(text: string) => setNewProduct({ ...newProduct, rating: parseFloat(text) || 0 })}
                    placeholder="0.0"
                    keyboardType="numeric"
                    placeholderTextColor="#9CA3AF"
                  />
                </View>

                <View style={[styles.formGroup, { flex: 1, marginLeft: 8 }]}>
                  <Text style={styles.formLabel}>Reviews</Text>
                  <TextInput
                    style={styles.formInput}
                    value={newProduct.reviews?.toString() || ''}
                    onChangeText={(text: string) => setNewProduct({ ...newProduct, reviews: parseInt(text) || 0 })}
                    placeholder="0"
                    keyboardType="numeric"
                    placeholderTextColor="#9CA3AF"
                  />
                </View>
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Image URL</Text>
                <TextInput
                  style={styles.formInput}
                  value={newProduct.image}
                  onChangeText={(text: string) => setNewProduct({ ...newProduct, image: text })}
                  placeholder="https://example.com/image.jpg"
                  placeholderTextColor="#9CA3AF"
                />
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              <Pressable
                style={[styles.modalButton, styles.cancelButton]}
                onPress={() => setAddProductModalVisible(false)}
              >
                <Text style={styles.cancelButtonText}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[styles.modalButton, styles.addButton]}
                onPress={handleAddProduct}
              >
                <Plus size={18} color="white" />
                <Text style={styles.addButtonText}>Add Product</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Feedbacks Modal */}
      <Modal
        visible={feedbackModalVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setFeedbackModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Customer Feedbacks</Text>
              <Pressable onPress={() => setFeedbackModalVisible(false)} style={styles.closeButton}>
                <X size={24} color={colors.textSecondary} />
              </Pressable>
            </View>

            <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
              {loadingFeedbacks ? (
                <View style={styles.loadingContainer}>
                  <ActivityIndicator size="large" color={colors.primary} />
                  <Text style={styles.loadingText}>Loading feedbacks...</Text>
                </View>
              ) : feedbacks.length === 0 ? (
                <View style={styles.emptyContainer}>
                  <MessageSquare size={48} color={colors.textSecondary} />
                  <Text style={styles.emptyText}>No feedbacks yet</Text>
                  <Text style={styles.emptySubtext}>Customer feedbacks will appear here</Text>
                </View>
              ) : (
                feedbacks.map((feedback) => {
                  const createdAt = feedback.createdAt?.toDate?.() || feedback.timestamp?.toDate?.() || new Date();
                  const rating = feedback.rating || 0;
                  const selectedOptions = feedback.selectedOptions || [];
                  const feedbackText = feedback.feedbackText || '';
                  const userName = feedback.userName || 'Anonymous';

                  return (
                    <View key={feedback.id} style={styles.feedbackCard}>
                      <View style={styles.feedbackCardHeader}>
                        <View style={styles.feedbackUserInfo}>
                          <Text style={styles.feedbackUserName}>{userName}</Text>
                          <Text style={styles.feedbackDate}>
                            {createdAt.toLocaleDateString()} {createdAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </Text>
                        </View>
                        <View style={styles.ratingContainer}>
                          {[1, 2, 3, 4, 5].map((star) => (
                            <Star
                              key={star}
                              size={16}
                              color={star <= rating ? '#FBBF24' : colors.border}
                              fill={star <= rating ? '#FBBF24' : 'none'}
                            />
                          ))}
                          <Text style={styles.ratingText}>{rating}/5</Text>
                        </View>
                      </View>

                      {selectedOptions.length > 0 && (
                        <View style={styles.optionsContainer}>
                          {selectedOptions.map((option: string, index: number) => (
                            <View key={index} style={styles.optionChip}>
                              <Text style={styles.optionChipText}>{option}</Text>
                            </View>
                          ))}
                        </View>
                      )}

                      {feedbackText && (
                        <View style={styles.feedbackTextContainer}>
                          <Text style={styles.feedbackText}>{feedbackText}</Text>
                        </View>
                      )}
                    </View>
                  );
                })
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Section title="Feedbacks" actionLabel="View Feedbacks" onAction={handleViewFeedbacks} styles={styles}>
        <View style={styles.infoBox}>
          <MessageSquare size={20} color={colors.primary} />
          <Text style={styles.infoText}>View customer feedbacks and ratings</Text>
        </View>
      </Section>

      <Section title="Loyalty & roles" actionLabel="Award 50 pts" onAction={handleAwardPoints} styles={styles}>
        {allUsers.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyStateText}>No users found</Text>
            <Text style={styles.emptyStateSubtext}>Users will appear here once they sign up</Text>
          </View>
        ) : (
          allUsers.map(profile => (
            <Pressable key={profile.id} style={styles.loyaltyRow} onPress={() => handleRoleCycle(profile)}>
              <View>
                <Text style={styles.loyaltyName}>{profile.name}</Text>
                <Text style={styles.loyaltyMeta}>
                  {profile.tier} • {profile.points} pts • {profile.visits} visits
                </Text>
              </View>
              <View style={[styles.roleChip, roleColors(profile.role)]}>
                <Text style={[styles.roleChipText, roleColors(profile.role)]}>{profile.role}</Text>
              </View>
            </Pressable>
          ))
        )}
      </Section>
    </ScrollView>
  );
}

const StatCard = ({
  icon,
  label,
  value,
  styles: cardStyles,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  styles: any;
}) => (
  <View style={cardStyles.statCard}>
    <View style={cardStyles.statIcon}>{icon}</View>
    <Text style={cardStyles.statLabel}>{label}</Text>
    <Text style={cardStyles.statValue}>{value}</Text>
  </View>
);

const Section = ({
  title,
  children,
  actionLabel,
  onAction,
  styles: sectionStyles,
}: {
  title: string;
  children: React.ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  styles: any;
}) => (
  <View style={sectionStyles.section}>
    <View style={sectionStyles.sectionHeader}>
      <Text style={sectionStyles.sectionTitle}>{title}</Text>
      {actionLabel && onAction ? (
        <Pressable onPress={onAction} style={sectionStyles.sectionAction}>
          <Text style={sectionStyles.sectionActionText}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
    {children}
  </View>
);

const statusStyling = (status: OrderStatus) => {
  switch (status) {
    case 'pending':
      return { backgroundColor: '#F3F4F6', color: '#374151' };
    case 'preparing':
      return { backgroundColor: '#DBEAFE', color: '#1D4ED8' };
    case 'ready':
      return { backgroundColor: '#DCFCE7', color: '#15803D' };
    case 'completed':
      return { backgroundColor: '#E5E7EB', color: '#6B7280' };
    default:
      return { backgroundColor: '#F3F4F6', color: '#374151' };
  }
};

const roleColors = (role: LoyaltyProfile['role']) => {
  switch (role) {
    case 'admin':
      return { backgroundColor: '#FEE2E2', color: '#B91C1C' };
    case 'manager':
      return { backgroundColor: '#FEF3C7', color: '#B45309' };
    case 'staff':
      return { backgroundColor: '#DBEAFE', color: '#1D4ED8' };
    default:
      return { backgroundColor: '#E5E7EB', color: '#374151' };
  }
};

const createStyles = (colors: any) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    paddingHorizontal: 24,
    paddingTop: 60,
    paddingBottom: 20,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.text,
  },
  subtitle: {
    fontSize: 14,
    color: colors.textSecondary,
    marginTop: 4,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
    paddingHorizontal: 24,
  },
  statCard: {
    flexBasis: '47%',
    backgroundColor: colors.card,
    borderRadius: 16,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2,
  },
  statIcon: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: colors.surface,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  statLabel: {
    fontSize: 12,
    textTransform: 'uppercase',
    letterSpacing: 1,
    color: colors.textSecondary,
  },
  statValue: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
    marginTop: 4,
  },
  section: {
    marginTop: 32,
    paddingHorizontal: 24,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text,
  },
  sectionAction: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.surface,
  },
  sectionActionText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text,
  },
  orderCard: {
    backgroundColor: colors.card,
    borderRadius: 18,
    padding: 16,
    marginBottom: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  orderHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
    alignItems: 'center',
  },
  orderTicket: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '600',
  },
  orderCustomer: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text,
  },
  orderMeta: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  orderFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
  },
  totalContainer: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
  },
  orderTotalLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  orderTotal: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.primary,
  },
  statusButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: colors.surface,
    gap: 4,
  },
  statusButtonText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primary,
  },
  orderHint: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 8,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: colors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '90%',
    paddingBottom: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.text,
  },
  closeButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBody: {
    padding: 20,
  },
  orderInfoSection: {
    marginBottom: 24,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  infoLabel: {
    fontSize: 14,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  infoValue: {
    fontSize: 14,
    color: colors.text,
    fontWeight: '600',
  },
  itemsSection: {
    marginBottom: 24,
  },
  modalSectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 16,
  },
  itemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  itemInfo: {
    flex: 1,
  },
  itemName: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
    marginBottom: 4,
  },
  itemQuantity: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  itemPrice: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  totalSection: {
    marginTop: 8,
    paddingTop: 16,
    borderTopWidth: 2,
    borderTopColor: colors.border,
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  totalLabel: {
    fontSize: 14,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  totalValue: {
    fontSize: 14,
    color: colors.text,
    fontWeight: '600',
  },
  discountValue: {
    color: '#16A34A',
  },
  finalTotalRow: {
    marginTop: 8,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  finalTotalLabel: {
    fontSize: 18,
    color: colors.text,
    fontWeight: '700',
  },
  finalTotalValue: {
    fontSize: 20,
    color: colors.primary,
    fontWeight: '700',
  },
  modalFooter: {
    padding: 20,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  changeStatusButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderRadius: 12,
    gap: 8,
  },
  changeStatusButtonText: {
    fontSize: 16,
    fontWeight: '700',
    color: 'white',
  },
  productRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  productInfo: {
    flex: 1,
  },
  productName: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
  },
  productMeta: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  removeButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  formGroup: {
    marginBottom: 20,
  },
  formRow: {
    flexDirection: 'row',
    marginBottom: 20,
  },
  formLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
    marginBottom: 8,
  },
  formInput: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: colors.text,
  },
  modalButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 8,
    gap: 8,
  },
  cancelButton: {
    backgroundColor: colors.surface,
    flex: 1,
    marginRight: 8,
  },
  cancelButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
  },
  addButton: {
    backgroundColor: colors.primary,
    flex: 1,
    marginLeft: 8,
  },
  addButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: 'white',
  },
  loyaltyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  loyaltyName: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
  },
  loyaltyMeta: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  roleChip: {
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  roleChipText: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'capitalize',
  },
  infoBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  infoText: {
    fontSize: 14,
    color: colors.textSecondary,
    flex: 1,
  },
  loadingContainer: {
    padding: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: colors.textSecondary,
  },
  emptyContainer: {
    padding: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    marginTop: 16,
    fontSize: 16,
    fontWeight: '600',
    color: colors.text,
  },
  emptySubtext: {
    marginTop: 8,
    fontSize: 14,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  feedbackCard: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  feedbackCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  feedbackUserInfo: {
    flex: 1,
  },
  feedbackUserName: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text,
    marginBottom: 4,
  },
  feedbackDate: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  ratingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  ratingText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
    marginLeft: 4,
  },
  optionsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  optionChip: {
    backgroundColor: colors.card,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  optionChipText: {
    fontSize: 12,
    color: colors.text,
    fontWeight: '500',
  },
  feedbackTextContainer: {
    marginTop: 8,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  feedbackText: {
    fontSize: 14,
    color: colors.text,
    lineHeight: 20,
  },
  emptyState: {
    padding: 40,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptyStateText: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text,
    marginBottom: 8,
  },
  emptyStateSubtext: {
    fontSize: 14,
    color: colors.textSecondary,
    textAlign: 'center',
  },
});

