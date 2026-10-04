import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, Image, Alert, ActivityIndicator, Modal, TextInput, Linking } from 'react-native';
import { ChevronLeft, FileText, Minus, Plus, ChevronDown, Percent, MapPin, Clock, Store, Trash2 } from 'lucide-react-native';
import { router } from 'expo-router';
import { useOrders } from '../../contexts/OrderContext';
import { useNotifications } from '../../contexts/NotificationContext';
import { useUser } from '../../contexts/UserContext';
import { useCart } from '../../contexts/CartContext';
import { useTheme } from '../../contexts/ThemeContext';
import { Order, OrderItem, OrderServiceType } from '../../types/types';

export default function OrdersScreen() {
  const { colors } = useTheme();
  const [serviceType, setServiceType] = useState('Pickup');
  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [specialNote, setSpecialNote] = useState<string | null>(null);
  const [isPlacing, setIsPlacing] = useState(false);
  const [recentOrder, setRecentOrder] = useState<Order | null>(null);
  const [showPaymentDropdown, setShowPaymentDropdown] = useState(false);
  const [showNoteModal, setShowNoteModal] = useState(false);
  const [showViewOrderModal, setShowViewOrderModal] = useState(false);
  const [noteInput, setNoteInput] = useState('');
  const { user } = useUser();
  const { placeOrder, orders, products } = useOrders();
  const { showToast, scheduleOrderReminder } = useNotifications();
  const { items: cartItems, updateQuantity, removeFromCart, getTotal, clearCart } = useCart();

  const serviceCharge = serviceType === 'Dine In' ? 150 : 0; // PKR for table service
  const discount = 0; // PKR
  const subtotal = getTotal();
  const total = subtotal + serviceCharge - discount;

  const styles = StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    headerBar: {
      backgroundColor: colors.primary,
      paddingTop: 60,
      paddingHorizontal: 24,
      paddingBottom: 20,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    backButton: {
      padding: 8,
    },
    headerTitle: {
      fontSize: 18,
      fontWeight: '600',
      color: 'white',
    },
    placeholder: {
      width: 40,
    },
    serviceTypeContainer: {
      flexDirection: 'row',
      marginHorizontal: 24,
      marginBottom: 32,
      backgroundColor: colors.surface,
      borderRadius: 14,
      padding: 4,
    },
    serviceTypeButton: {
      flex: 1,
      paddingVertical: 14,
      alignItems: 'center',
      borderRadius: 10,
    },
    serviceTypeActive: {
      backgroundColor: colors.primary,
    },
    serviceTypeText: {
      fontSize: 16,
      fontWeight: '500',
      color: colors.text,
    },
    serviceTypeTextActive: {
      color: 'white',
    },
    section: {
      marginBottom: 32,
      paddingHorizontal: 24,
    },
    sectionTitle: {
      fontSize: 16,
      fontWeight: '600',
      color: colors.text,
      marginBottom: 16,
    },
    storeContainer: {
      backgroundColor: colors.surface,
      borderRadius: 14,
      padding: 16,
    },
    storeHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBottom: 8,
    },
    storeTitle: {
      fontSize: 16,
      fontWeight: '600',
      color: colors.text,
    },
    storeSubtitle: {
      fontSize: 12,
      color: colors.textSecondary,
      marginBottom: 12,
      lineHeight: 18,
    },
    storeInfo: {
      marginBottom: 16,
      gap: 8,
    },
    storeInfoItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    storeInfoText: {
      fontSize: 12,
      color: colors.textSecondary,
      fontWeight: '500',
    },
    storeHours: {
      fontSize: 12,
      color: colors.textSecondary,
      marginLeft: 22,
    },
    storeActions: {
      flexDirection: 'row',
      gap: 16,
    },
    storeButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 8,
      backgroundColor: colors.card,
    },
    storeButtonText: {
      fontSize: 12,
      color: colors.text,
      fontWeight: '500',
    },
    noteBanner: {
      marginTop: 12,
      padding: 12,
      borderRadius: 12,
      backgroundColor: '#FFF7ED',
      borderWidth: 1,
      borderColor: '#FED7AA',
      gap: 6,
    },
    noteLabel: {
      fontSize: 12,
      fontWeight: '600',
      color: '#C2410C',
    },
    noteCopy: {
      fontSize: 13,
      color: '#7C2D12',
    },
    noteClear: {
      fontSize: 12,
      fontWeight: '600',
      color: '#EA580C',
    },
    orderItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 16,
      backgroundColor: colors.surface,
      borderRadius: 14,
      padding: 16,
    },
    itemImage: {
      width: 60,
      height: 60,
      borderRadius: 12,
    },
    itemInfo: {
      flex: 1,
    },
    itemName: {
      fontSize: 16,
      fontWeight: '600',
      color: colors.text,
      marginBottom: 4,
    },
    itemType: {
      fontSize: 12,
      color: colors.textSecondary,
      marginBottom: 4,
    },
    itemPrice: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.primary,
    },
    quantityControls: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    quantityButton: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: colors.card,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.border,
    },
    quantityButtonDisabled: {
      backgroundColor: colors.surface,
    },
    quantityText: {
      fontSize: 16,
      fontWeight: '600',
      color: colors.text,
      minWidth: 20,
      textAlign: 'center',
    },
    removeButton: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: '#FEE2E2',
      alignItems: 'center',
      justifyContent: 'center',
      marginLeft: 4,
    },
    emptyCart: {
      padding: 40,
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderRadius: 14,
    },
    emptyCartText: {
      fontSize: 16,
      color: colors.textSecondary,
      marginBottom: 16,
    },
    shopButton: {
      backgroundColor: colors.primary,
      paddingVertical: 12,
      paddingHorizontal: 24,
      borderRadius: 12,
    },
    shopButtonText: {
      color: 'white',
      fontSize: 14,
      fontWeight: '600',
    },
    discountContainer: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginHorizontal: 24,
      marginBottom: 32,
      padding: 16,
      backgroundColor: '#E8F5E8',
      borderRadius: 14,
      borderWidth: 1,
      borderColor: '#C8E6C9',
    },
    discountLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    discountIcon: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: 'white',
      alignItems: 'center',
      justifyContent: 'center',
    },
    discountText: {
      fontSize: 14,
      fontWeight: '500',
      color: '#2E7D32',
    },
    summaryContainer: {
      gap: 16,
    },
    summaryRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    summaryLabel: {
      fontSize: 14,
      color: colors.textSecondary,
    },
    summaryValue: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.text,
    },
    discountValue: {
      color: '#2E7D32',
    },
    divider: {
      height: 1,
      backgroundColor: colors.border,
      marginVertical: 8,
    },
    totalLabel: {
      fontSize: 16,
      fontWeight: '600',
      color: colors.text,
    },
    totalValue: {
      fontSize: 18,
      fontWeight: 'bold',
      color: colors.primary,
    },
    paymentMethod: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginHorizontal: 24,
      marginBottom: 32,
      padding: 16,
      backgroundColor: colors.surface,
      borderRadius: 14,
    },
    paymentLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    paymentIcon: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    paymentIconText: {
      fontSize: 18,
    },
    paymentType: {
      fontSize: 14,
      fontWeight: '500',
      color: colors.text,
    },
    paymentAmount: {
      fontSize: 12,
      color: colors.primary,
      fontWeight: '600',
    },
    orderButton: {
      backgroundColor: colors.primary,
      marginHorizontal: 24,
      marginBottom: 32,
      paddingVertical: 18,
      borderRadius: 16,
      alignItems: 'center',
      elevation: 4,
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.3,
      shadowRadius: 8,
    },
    orderButtonDisabled: {
      opacity: 0.7,
    },
    orderButtonText: {
      color: 'white',
      fontSize: 16,
      fontWeight: '600',
    },
    confirmationCard: {
      marginHorizontal: 24,
      marginBottom: 40,
      padding: 20,
      borderRadius: 18,
      backgroundColor: '#111827',
    },
    confirmationTitle: {
      color: '#F9FAFB',
      fontSize: 18,
      fontWeight: '700',
    },
    confirmationCopy: {
      color: '#E5E7EB',
      marginTop: 4,
    },
    confirmationCode: {
      color: '#FBBF24',
      fontWeight: '700',
    },
    confirmationEta: {
      color: '#C7D2FE',
      marginTop: 12,
      fontWeight: '600',
    },
    confirmationActions: {
      flexDirection: 'row',
      gap: 12,
      marginTop: 16,
      flexWrap: 'wrap',
    },
    secondaryButton: {
      flex: 1,
      borderWidth: 1,
      borderColor: '#F3F4F6',
      borderRadius: 12,
      paddingVertical: 10,
      alignItems: 'center',
    },
    secondaryButtonText: {
      color: '#F9FAFB',
      fontWeight: '600',
      fontSize: 13,
    },
    modalOverlay: {
      flex: 1,
      backgroundColor: 'rgba(0, 0, 0, 0.5)',
      justifyContent: 'center',
      alignItems: 'center',
    },
    dropdownContainer: {
      backgroundColor: colors.card,
      borderRadius: 16,
      padding: 20,
      width: '80%',
      maxWidth: 400,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.25,
      shadowRadius: 8,
      elevation: 5,
    },
    dropdownTitle: {
      fontSize: 18,
      fontWeight: '600',
      color: colors.text,
      marginBottom: 16,
      textAlign: 'center',
    },
    dropdownOption: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: 16,
      paddingHorizontal: 16,
      borderRadius: 12,
      marginBottom: 8,
      backgroundColor: colors.surface,
    },
    dropdownOptionText: {
      fontSize: 16,
      fontWeight: '500',
      color: colors.text,
    },
    checkmark: {
      fontSize: 18,
      color: colors.primary,
      fontWeight: 'bold',
    },
    dropdownCancel: {
      backgroundColor: colors.surface,
      marginTop: 8,
    },
    dropdownCancelText: {
      fontSize: 16,
      fontWeight: '500',
      color: colors.textSecondary,
    },
    noteModalContainer: {
      backgroundColor: colors.card,
      borderRadius: 16,
      padding: 24,
      width: '85%',
      maxWidth: 400,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.25,
      shadowRadius: 8,
      elevation: 5,
    },
    noteModalTitle: {
      fontSize: 20,
      fontWeight: '600',
      color: colors.text,
      marginBottom: 8,
      textAlign: 'center',
    },
    noteModalSubtitle: {
      fontSize: 14,
      color: colors.textSecondary,
      marginBottom: 20,
      textAlign: 'center',
    },
    noteInput: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      padding: 16,
      fontSize: 16,
      color: colors.text,
      backgroundColor: colors.surface,
      minHeight: 100,
      marginBottom: 20,
    },
    noteModalButtons: {
      flexDirection: 'row',
      gap: 12,
      marginBottom: 12,
    },
    noteModalButton: {
      flex: 1,
      paddingVertical: 14,
      borderRadius: 12,
      alignItems: 'center',
    },
    noteModalButtonPrimary: {
      backgroundColor: colors.primary,
    },
    noteModalButtonSecondary: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    noteModalButtonText: {
      fontSize: 16,
      fontWeight: '600',
    },
    noteModalButtonTextPrimary: {
      color: 'white',
    },
    noteModalButtonTextSecondary: {
      color: colors.text,
    },
    noteModalCancel: {
      paddingVertical: 12,
      alignItems: 'center',
    },
    noteModalCancelText: {
      color: colors.textSecondary,
      fontSize: 14,
      fontWeight: '500',
    },
    viewOrderButton: {
      backgroundColor: colors.primary,
      marginHorizontal: 24,
      marginBottom: 32,
      paddingVertical: 16,
      borderRadius: 16,
      alignItems: 'center',
      elevation: 2,
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.2,
      shadowRadius: 4,
    },
    viewOrderButtonText: {
      color: 'white',
      fontSize: 16,
      fontWeight: '600',
    },
    viewOrderModalContainer: {
      backgroundColor: colors.card,
      borderRadius: 20,
      padding: 24,
      width: '90%',
      maxWidth: 500,
      maxHeight: '80%',
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.3,
      shadowRadius: 12,
      elevation: 8,
    },
    viewOrderModalTitle: {
      fontSize: 24,
      fontWeight: 'bold',
      color: colors.text,
      marginBottom: 20,
      textAlign: 'center',
    },
    viewOrderHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 20,
      paddingBottom: 16,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    viewOrderTicketLabel: {
      fontSize: 12,
      color: colors.textSecondary,
      marginBottom: 4,
    },
    viewOrderTicketValue: {
      fontSize: 20,
      fontWeight: 'bold',
      color: colors.primary,
    },
    viewOrderStatusBadge: {
      backgroundColor: colors.primary,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 12,
    },
    viewOrderStatusText: {
      color: 'white',
      fontSize: 12,
      fontWeight: '600',
    },
    viewOrderInfo: {
      marginBottom: 20,
      gap: 12,
    },
    viewOrderInfoRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    viewOrderInfoLabel: {
      fontSize: 14,
      color: colors.textSecondary,
      fontWeight: '500',
    },
    viewOrderInfoValue: {
      fontSize: 14,
      color: colors.text,
      fontWeight: '600',
    },
    viewOrderItemsContainer: {
      marginBottom: 20,
      paddingTop: 16,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    viewOrderItemsTitle: {
      fontSize: 16,
      fontWeight: '600',
      color: colors.text,
      marginBottom: 12,
    },
    viewOrderItem: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: 12,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    viewOrderItemLeft: {
      flex: 1,
    },
    viewOrderItemName: {
      fontSize: 15,
      fontWeight: '600',
      color: colors.text,
      marginBottom: 4,
    },
    viewOrderItemDetails: {
      fontSize: 12,
      color: colors.textSecondary,
    },
    viewOrderItemPrice: {
      fontSize: 15,
      fontWeight: '600',
      color: colors.primary,
    },
    viewOrderSummary: {
      marginTop: 16,
      paddingTop: 16,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      gap: 8,
    },
    viewOrderSummaryRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    viewOrderSummaryLabel: {
      fontSize: 14,
      color: colors.textSecondary,
    },
    viewOrderSummaryValue: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.text,
    },
    viewOrderDiscount: {
      color: '#2E7D32',
    },
    viewOrderTotalLabel: {
      fontSize: 16,
      fontWeight: '600',
      color: colors.text,
    },
    viewOrderTotalValue: {
      fontSize: 18,
      fontWeight: 'bold',
      color: colors.primary,
    },
    viewOrderNoOrder: {
      fontSize: 16,
      color: colors.textSecondary,
      textAlign: 'center',
      paddingVertical: 40,
    },
    viewOrderCloseButton: {
      backgroundColor: colors.primary,
      paddingVertical: 14,
      borderRadius: 12,
      alignItems: 'center',
      marginTop: 20,
    },
    viewOrderCloseButtonText: {
      color: 'white',
      fontSize: 16,
      fontWeight: '600',
    },
  });

  const handleBack = () => {
    router.back();
  };

  const handleEditAddress = () => {
    const address = 'Comsats Dhamtour, Dhamtour, Abbottabad';
    const encodedAddress = encodeURIComponent(address);
    
    // Try to open in Google Maps first, then fallback to Apple Maps or web
    const googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodedAddress}`;
    const appleMapsUrl = `http://maps.apple.com/?q=${encodedAddress}`;
    
    Alert.alert(
      'Store Location',
      'Comsats Dhamtour, Dhamtour, Abbottabad\nOpen: 7:00 AM - 11:00 PM',
      [
        { text: 'Open in Maps', onPress: () => {
          Linking.canOpenURL(googleMapsUrl).then(supported => {
            if (supported) {
              Linking.openURL(googleMapsUrl);
            } else {
              Linking.openURL(appleMapsUrl).catch(() => {
                Alert.alert('Error', 'Could not open maps app');
              });
            }
          }).catch(() => {
            Linking.openURL(appleMapsUrl).catch(() => {
              Alert.alert('Error', 'Could not open maps app');
            });
          });
        }},
        { text: 'OK', style: 'cancel' }
      ]
    );
  };

  const handleAddNote = () => {
    setNoteInput(specialNote || '');
    setShowNoteModal(true);
  };

  const handleSaveNote = () => {
    if (noteInput.trim()) {
      setSpecialNote(noteInput.trim());
    } else {
      setSpecialNote(null);
    }
    setShowNoteModal(false);
  };

  const handleClearNote = () => {
    setSpecialNote(null);
    setNoteInput('');
    setShowNoteModal(false);
  };

  const handleDiscountPress = () => {
    Alert.alert('Discount Applied', 'You have a ₨200 discount applied to your order!');
  };

  const handlePaymentMethodSelect = (method: string) => {
    setPaymentMethod(method);
    setShowPaymentDropdown(false);
    
    if (method === 'Card') {
      // Show tax alert after a small delay to ensure dropdown closes first
      setTimeout(() => {
        Alert.alert(
          'Tax Information',
          'An 8% tax is applicable on card payments.',
          [{ text: 'OK' }]
        );
      }, 300);
    }
  };

  const handlePaymentMethodPress = () => {
    setShowPaymentDropdown(true);
  };

  // Get current active order for the user with enriched item names and correct total
  const currentOrder = useMemo(() => {
    if (!user?.id || !orders.length) return null;
    const activeOrders = orders.filter(
      order => order.userId === user.id && 
      !['completed', 'cancelled'].includes(order.status)
    );
    // Return the most recent active order
    const order = activeOrders.length > 0 ? activeOrders[0] : null;
    
    if (!order) return null;
    
    // Enrich order items with proper product names from products collection
    const enrichedItems = order.items.map(item => {
      // If item name is missing or is the default 'Menu Item', try to find it from products
      if (!item.name || item.name === 'Menu Item' || item.name.trim() === '') {
        if (item.productId) {
          const product = products.find(p => String(p.id) === String(item.productId));
          if (product) {
            return { ...item, name: product.name };
          }
        }
        // If still no name found, keep the original or use a fallback
        return { ...item, name: item.name || 'Unknown Item' };
      }
      return item;
    });
    
    // Calculate total from items if stored total seems incorrect (0 or doesn't match)
    const calculatedSubtotal = enrichedItems.reduce((sum, item) => sum + (item.price * item.quantity), 0);
    const calculatedTotal = calculatedSubtotal + (order.serviceCharge || 0) - (order.discount || 0);
    
    // Use calculated total if stored total is 0 or significantly different
    const finalTotal = (order.total === 0 || Math.abs(order.total - calculatedTotal) > 0.01) 
      ? calculatedTotal 
      : order.total;
    
    return {
      ...order,
      items: enrichedItems,
      total: finalTotal,
    };
  }, [orders, user?.id, products]);

  const handleViewOrder = () => {
    setShowViewOrderModal(true);
  };

  const orderItems: OrderItem[] = useMemo(
    () => cartItems.map(item => ({
      id: item.id,
      productId: item.productId,
      name: item.name,
      price: item.price,
      quantity: item.quantity,
      image: item.image,
    })),
    [cartItems]
  );

  const handlePlaceOrder = async () => {
    if (cartItems.length === 0) {
      showToast({
        title: 'Cart is empty',
        message: 'Please add items to your cart before placing an order',
        type: 'error',
      });
      return;
    }

    setIsPlacing(true);
    try {
      const order = await placeOrder({
        userId: user?.id ?? 'guest',
        customerName: user?.name ?? 'Guest User',
        serviceType: serviceType as OrderServiceType,
        paymentMethod,
        items: orderItems,
        discount,
        serviceCharge,
        notes: specialNote,
      });

      setRecentOrder(order);
      clearCart(); // Clear cart after successful order
      showToast({
        title: serviceType === 'Pickup' ? 'Pickup order confirmed' : 'Reservation booked',
        message: `Ticket ${order.ticketNumber} • ready in ${order.etaMinutes} min`,
        type: 'success',
      });
      // Schedule reminder separately to not affect order placement
      try {
        await scheduleOrderReminder({
          ticketNumber: order.ticketNumber,
          etaMinutes: order.etaMinutes,
          serviceType: order.serviceType,
        });
      } catch (reminderError) {
        // Silently fail reminder scheduling - order is already placed
        console.error('Reminder scheduling error:', reminderError);
      }
    } catch (error: any) {
      console.error('Order placement error:', error);
      showToast({
        title: 'Order failed',
        message: error?.message || 'Failed to save order. Please try again.',
        type: 'error',
      });
    } finally {
      setIsPlacing(false);
    }
  };


  return (
    <ScrollView style={styles.container} showsVerticalScrollIndicator={false}>
      <View style={styles.headerBar}>
        <View style={styles.header}>
          <Pressable style={styles.backButton} onPress={handleBack}>
            <ChevronLeft size={24} color="white" />
          </Pressable>
          <Text style={styles.headerTitle}>Order Details</Text>
          <View style={styles.placeholder} />
        </View>
      </View>

      <View style={styles.serviceTypeContainer}>
        <Pressable
          style={[
            styles.serviceTypeButton,
            serviceType === 'Pickup' && styles.serviceTypeActive
          ]}
          onPress={() => setServiceType('Pickup')}
        >
          <Text style={[
            styles.serviceTypeText,
            serviceType === 'Pickup' && styles.serviceTypeTextActive
          ]}>
            🛍️ Pickup
          </Text>
        </Pressable>
        <Pressable
          style={[
            styles.serviceTypeButton,
            serviceType === 'Dine In' && styles.serviceTypeActive
          ]}
          onPress={() => setServiceType('Dine In')}
        >
          <Text style={[
            styles.serviceTypeText,
            serviceType === 'Dine In' && styles.serviceTypeTextActive
          ]}>
            🍽️ Dine In
          </Text>
        </Pressable>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Store Location</Text>
        <View style={styles.storeContainer}>
          <View style={styles.storeHeader}>
            <Store size={20} color={colors.primary} />
            <Text style={styles.storeTitle}>Blissful Coffee - DTR</Text>
          </View>
          <Text style={styles.storeSubtitle}>Comsats Dhamtour, Dhamtour, Abbottabad\nOpen</Text>
          <View style={styles.storeInfo}>
            <View style={styles.storeInfoItem}>
              <Clock size={16} color={colors.textSecondary} />
              <Text style={styles.storeInfoText}>
                {serviceType === 'Pickup' ? 'Ready in 10-15 min' : 'Table available now'}
              </Text>
            </View>
            <View style={styles.storeInfoItem}>
              <Text style={styles.storeHours}>Open: 7:00 AM - 11:00 PM</Text>
            </View>
          </View>
          <View style={styles.storeActions}>
            <Pressable style={styles.storeButton} onPress={handleEditAddress}>
              <MapPin size={16} color="#333" />
              <Text style={styles.storeButtonText}>View Location</Text>
            </Pressable>
            <Pressable style={styles.storeButton} onPress={handleAddNote}>
              <FileText size={16} color="#333" />
              <Text style={styles.storeButtonText}>{specialNote ? 'Edit Note' : 'Add Note'}</Text>
            </Pressable>
          </View>
          {specialNote ? (
            <View style={styles.noteBanner}>
              <Text style={styles.noteLabel}>Special note</Text>
              <Text style={styles.noteCopy}>{specialNote}</Text>
              <Pressable onPress={() => setSpecialNote(null)}>
                <Text style={styles.noteClear}>Clear</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Order Items ({cartItems.length})</Text>
        {cartItems.length === 0 ? (
          <View style={styles.emptyCart}>
            <Text style={styles.emptyCartText}>Your cart is empty</Text>
            <Pressable style={styles.shopButton} onPress={() => router.push('/(tabs)' as any)}>
              <Text style={styles.shopButtonText}>Browse Products</Text>
            </Pressable>
          </View>
        ) : (
          cartItems.map((item) => (
            <View key={item.id} style={styles.orderItem}>
              <Image
                source={{ uri: item.image || 'https://via.placeholder.com/300x300?text=No+Image' }}
                style={styles.itemImage}
              />
              <View style={styles.itemInfo}>
                <Text style={styles.itemName}>{item.name}</Text>
                <Text style={styles.itemType}>
                  {item.size ? `Size: ${item.size} • ` : ''}₨{item.price} each
                </Text>
                <Text style={styles.itemPrice}>₨{item.price * item.quantity}</Text>
              </View>
              <View style={styles.quantityControls}>
                <Pressable
                  style={[styles.quantityButton, item.quantity <= 1 && styles.quantityButtonDisabled]}
                  onPress={() => updateQuantity(item.id, item.quantity - 1)}
                  disabled={item.quantity <= 1}
                >
                  <Minus size={16} color={item.quantity <= 1 ? colors.textSecondary : colors.text} />
                </Pressable>
                <Text style={styles.quantityText}>{item.quantity}</Text>
                <Pressable
                  style={styles.quantityButton}
                  onPress={() => updateQuantity(item.id, item.quantity + 1)}
                >
                  <Plus size={16} color="#333" />
                </Pressable>
                <Pressable
                  style={styles.removeButton}
                  onPress={() => removeFromCart(item.id)}
                >
                  <Trash2 size={16} color="#DC2626" />
                </Pressable>
              </View>
            </View>
          ))
        )}
      </View>

      {/* <Pressable style={styles.discountContainer} onPress={handleDiscountPress}>
        <View style={styles.discountLeft}>
          <View style={styles.discountIcon}>
            <Percent size={16} color={colors.primary} />
          </View>
          <Text style={styles.discountText}>1 Discount Applied • Save ₨200</Text>
        </View>
        <ChevronDown size={20} color={colors.text} />
      </Pressable> */}

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Payment Summary</Text>
        <View style={styles.summaryContainer}>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Subtotal ({cartItems.reduce((sum, item) => sum + item.quantity, 0)} item{cartItems.reduce((sum, item) => sum + item.quantity, 0) > 1 ? 's' : ''})</Text>
            <Text style={styles.summaryValue}>₨{subtotal}</Text>
          </View>
          {serviceType === 'Dine In' && (
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Table Service</Text>
              <Text style={styles.summaryValue}>₨{serviceCharge}</Text>
            </View>
          )}
          {/* <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Discount</Text>
            <Text style={[styles.summaryValue, styles.discountValue]}>-₨{discount}</Text>
          </View> */}
          <View style={styles.divider} />
          <View style={styles.summaryRow}>
            <Text style={styles.totalLabel}>Total</Text>
            <Text style={styles.totalValue}>₨{total}</Text>
          </View>
        </View>
      </View>

      <Pressable style={styles.paymentMethod} onPress={handlePaymentMethodPress}>
          <View style={styles.paymentLeft}>
          <View style={styles.paymentIcon}>
            <Text style={styles.paymentIconText}>
              {paymentMethod === 'Cash' ? '💵' : 
               paymentMethod === 'Card' ? '💳' : '📱'}
            </Text>
          </View>
          <View>
            <Text style={styles.paymentType}>{paymentMethod}</Text>
            <Text style={styles.paymentAmount}>₨{total}</Text>
          </View>
        </View>
        <ChevronDown size={20} color={colors.text} />
      </Pressable>

      <Modal
        visible={showPaymentDropdown}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowPaymentDropdown(false)}
      >
        <Pressable 
          style={styles.modalOverlay}
          onPress={() => setShowPaymentDropdown(false)}
        >
          <View style={styles.dropdownContainer}>
            <Text style={styles.dropdownTitle}>Select Payment Method</Text>
            <Pressable 
              style={styles.dropdownOption}
              onPress={() => handlePaymentMethodSelect('Cash')}
            >
              <Text style={styles.dropdownOptionText}>💵 Cash</Text>
              {paymentMethod === 'Cash' && <Text style={styles.checkmark}>✓</Text>}
            </Pressable>
            <Pressable 
              style={styles.dropdownOption}
              onPress={() => handlePaymentMethodSelect('Card')}
            >
              <Text style={styles.dropdownOptionText}>💳 Card</Text>
              {paymentMethod === 'Card' && <Text style={styles.checkmark}>✓</Text>}
            </Pressable>
            <Pressable 
              style={styles.dropdownOption}
              onPress={() => handlePaymentMethodSelect('Online Wallet')}
            >
              <Text style={styles.dropdownOptionText}>📱 Online Wallet</Text>
              {paymentMethod === 'Online Wallet' && <Text style={styles.checkmark}>✓</Text>}
            </Pressable>
            <Pressable 
              style={[styles.dropdownOption, styles.dropdownCancel]}
              onPress={() => setShowPaymentDropdown(false)}
            >
              <Text style={styles.dropdownCancelText}>Cancel</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>

      <Modal
        visible={showNoteModal}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowNoteModal(false)}
      >
        <Pressable 
          style={styles.modalOverlay}
          onPress={() => setShowNoteModal(false)}
        >
          <Pressable style={styles.noteModalContainer} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.noteModalTitle}>Special Instructions</Text>
            <Text style={styles.noteModalSubtitle}>Add any special instructions for your order</Text>
            <TextInput
              style={styles.noteInput}
              placeholder="e.g., Extra hot please, Less sugar, Almond milk..."
              placeholderTextColor="#999"
              value={noteInput}
              onChangeText={setNoteInput}
              multiline
              numberOfLines={4}
              textAlignVertical="top"
            />
            <View style={styles.noteModalButtons}>
              <Pressable 
                style={[styles.noteModalButton, styles.noteModalButtonSecondary]}
                onPress={handleClearNote}
              >
                <Text style={styles.noteModalButtonTextSecondary}>Clear</Text>
              </Pressable>
              <Pressable 
                style={[styles.noteModalButton, styles.noteModalButtonPrimary]}
                onPress={handleSaveNote}
              >
                <Text style={styles.noteModalButtonTextPrimary}>Save</Text>
              </Pressable>
            </View>
            <Pressable 
              style={styles.noteModalCancel}
              onPress={() => setShowNoteModal(false)}
            >
              <Text style={styles.noteModalCancelText}>Cancel</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

        <Pressable
        style={[styles.orderButton, (isPlacing || cartItems.length === 0) && styles.orderButtonDisabled]}
        onPress={handlePlaceOrder}
        disabled={isPlacing || cartItems.length === 0}
      >
        {isPlacing ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={styles.orderButtonText}>
            {serviceType === 'Pickup' ? 'Place Pickup Order' : 'Reserve Table & Order'} • ₨{total}
          </Text>
        )}
      </Pressable>

      {recentOrder ? (
        <View style={styles.confirmationCard}>
          <Text style={styles.confirmationTitle}>Ticket {recentOrder.ticketNumber}</Text>
          <Text style={styles.confirmationCopy}>
            {recentOrder.serviceType} • Pickup code{' '}
            <Text style={styles.confirmationCode}>{recentOrder.pickupCode}</Text>
          </Text>
          <Text style={styles.confirmationEta}>Ready in {recentOrder.etaMinutes} minutes</Text>
        </View>
      ) : null}

      {currentOrder && (
        <Pressable 
          style={styles.viewOrderButton}
          onPress={handleViewOrder}
        >
          <Text style={styles.viewOrderButtonText}>View Order</Text>
        </Pressable>
      )}

      <Modal
        visible={showViewOrderModal}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowViewOrderModal(false)}
      >
        <Pressable 
          style={styles.modalOverlay}
          onPress={() => setShowViewOrderModal(false)}
        >
          <Pressable style={styles.viewOrderModalContainer} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.viewOrderModalTitle}>Current Order</Text>
            
            {currentOrder ? (
              <>
                <View style={styles.viewOrderHeader}>
                  <View>
                    <Text style={styles.viewOrderTicketLabel}>Ticket Number</Text>
                    <Text style={styles.viewOrderTicketValue}>{currentOrder.ticketNumber}</Text>
                  </View>
                  <View style={styles.viewOrderStatusBadge}>
                    <Text style={styles.viewOrderStatusText}>{currentOrder.status.toUpperCase()}</Text>
                  </View>
                </View>

                <View style={styles.viewOrderInfo}>
                  <View style={styles.viewOrderInfoRow}>
                    <Text style={styles.viewOrderInfoLabel}>Service Type:</Text>
                    <Text style={styles.viewOrderInfoValue}>{currentOrder.serviceType}</Text>
                  </View>
                  <View style={styles.viewOrderInfoRow}>
                    <Text style={styles.viewOrderInfoLabel}>Payment Method:</Text>
                    <Text style={styles.viewOrderInfoValue}>{currentOrder.paymentMethod}</Text>
                  </View>
                  <View style={styles.viewOrderInfoRow}>
                    <Text style={styles.viewOrderInfoLabel}>Status:</Text>
                    <Text style={styles.viewOrderInfoValue}>{currentOrder.status}</Text>
                  </View>
                  <View style={styles.viewOrderInfoRow}>
                    <Text style={styles.viewOrderInfoLabel}>ETA:</Text>
                    <Text style={styles.viewOrderInfoValue}>{currentOrder.etaMinutes} minutes</Text>
                  </View>
                  {currentOrder.notes && (
                    <View style={styles.viewOrderInfoRow}>
                      <Text style={styles.viewOrderInfoLabel}>Notes:</Text>
                      <Text style={styles.viewOrderInfoValue}>{currentOrder.notes}</Text>
                    </View>
                  )}
                </View>

                <View style={styles.viewOrderItemsContainer}>
                  <Text style={styles.viewOrderItemsTitle}>Order Items</Text>
                  {currentOrder.items.map((item, index) => (
                    <View key={index} style={styles.viewOrderItem}>
                      <View style={styles.viewOrderItemLeft}>
                        <Text style={styles.viewOrderItemName}>{item.name}</Text>
                        <Text style={styles.viewOrderItemDetails}>
                          Quantity: {item.quantity} × ₨{item.price}
                        </Text>
                      </View>
                      <Text style={styles.viewOrderItemPrice}>₨{item.price * item.quantity}</Text>
                    </View>
                  ))}
                </View>

                <View style={styles.viewOrderSummary}>
                  {currentOrder.serviceCharge > 0 && (
                    <View style={styles.viewOrderSummaryRow}>
                      <Text style={styles.viewOrderSummaryLabel}>Service Charge:</Text>
                      <Text style={styles.viewOrderSummaryValue}>₨{currentOrder.serviceCharge}</Text>
                    </View>
                  )}
                  {currentOrder.discount > 0 && (
                    <View style={styles.viewOrderSummaryRow}>
                      <Text style={styles.viewOrderSummaryLabel}>Discount:</Text>
                      <Text style={[styles.viewOrderSummaryValue, styles.viewOrderDiscount]}>-₨{currentOrder.discount}</Text>
                    </View>
                  )}
                  <View style={styles.viewOrderSummaryRow}>
                    <Text style={styles.viewOrderTotalLabel}>Total:</Text>
                    <Text style={styles.viewOrderTotalValue}>₨{currentOrder.total}</Text>
                  </View>
                </View>
              </>
            ) : (
              <Text style={styles.viewOrderNoOrder}>No active order found</Text>
            )}

            <Pressable 
              style={styles.viewOrderCloseButton}
              onPress={() => setShowViewOrderModal(false)}
            >
              <Text style={styles.viewOrderCloseButtonText}>Close</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </ScrollView>
  );
}
