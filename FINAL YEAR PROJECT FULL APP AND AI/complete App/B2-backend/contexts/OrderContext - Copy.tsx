import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  deleteDoc,
  DocumentData,
  onSnapshot,
  orderBy,
  query,
  QueryDocumentSnapshot,
  Timestamp,
  updateDoc,
  getDoc,
  getDocs,
  setDoc,
} from 'firebase/firestore';
import { Storage } from '../utils/storage';
import {
  AdminMetrics,
  LoyaltyProfile,
  Order,
  OrderItem,
  OrderServiceType,
  OrderStatus,
  ProductInventory,
} from '../types/types';
import { db, auth } from '../services/firebase';

const ORDER_STORAGE_KEY = 'blissful.orders.v1';
const PRODUCT_STORAGE_KEY = 'blissful.products.v1';
const LOYALTY_STORAGE_KEY = 'blissful.loyalty.v1';
const ADMIN_PASS_STORAGE_KEY = 'blissful.admin.secret.v1';

type PlaceOrderInput = {
  userId: string;
  customerName: string;
  serviceType: OrderServiceType;
  paymentMethod: string;
  items: OrderItem[];
  discount?: number;
  serviceCharge?: number;
  notes?: string | null;
};

type OrderContextValue = {
  hydrated: boolean;
  orders: Order[];
  products: ProductInventory[];
  loyaltyProfiles: LoyaltyProfile[];
  metrics: AdminMetrics;
  placeOrder: (payload: PlaceOrderInput) => Promise<Order>;
  updateOrderStatus: (orderId: string, status: OrderStatus) => void;
  toggleProductAvailability: (productId: string) => void;
  restockProduct: (productId: string, amount?: number) => void;
  addProduct: (product: Omit<ProductInventory, 'id'>) => Promise<void>;
  removeProduct: (productId: string) => Promise<void>;
  updateUserRole: (userId: string, role: LoyaltyProfile['role']) => void;
  awardPoints: (userId: string, points: number) => void;
  redeemPoints: (userId: string, points: number, description: string, rewardId?: string) => Promise<boolean>;
  adminPasswordSet: boolean;
  setAdminPassword: (password: string) => Promise<void>;
  verifyAdminPassword: (attempt: string) => boolean;
};

const OrderContext = createContext<OrderContextValue | undefined>(undefined);

const mapFirestoreProduct = (doc: QueryDocumentSnapshot<DocumentData>): ProductInventory => {
  const data = doc.data();
  return {
    id: Number(data.id || doc.id),
    name: data.name || 'Unknown Product',
    type: data.type || 'coffee',
    price: data.price || 0,
    rating: data.rating || 0,
    reviews: data.reviews || 0,
    category: data.category || 'coffee',
    image: data.image || '',
    stock: data.stock ?? 0,
    isAvailable: data.isAvailable !== undefined ? data.isAvailable : true,
  };
};

const mapFirestoreLoyaltyProfile = (doc: QueryDocumentSnapshot<DocumentData>): LoyaltyProfile => {
  const data = doc.data();
  const points = data.loyaltyPoints || data.points || 0;
  const tierFromPoints = (pts: number): LoyaltyProfile['tier'] => {
    if (pts >= 800) return 'Platinum';
    if (pts >= 500) return 'Gold';
    if (pts >= 250) return 'Silver';
    return 'Bronze';
  };
  
  return {
    id: doc.id,
    name: data.name || 'Unknown User',
    email: data.email || '',
    points,
    tier: data.tier || tierFromPoints(points),
    visits: data.visits || 0,
    role: data.role || 'customer',
  };
};

const mapFirestoreOrder = (doc: QueryDocumentSnapshot<DocumentData>): Order => {
  const data = doc.data();
  const placedAtValue = data.placedAt || data.createdAt || data.created_at || Timestamp.now();
  const placedDate =
    placedAtValue instanceof Timestamp
      ? placedAtValue.toDate()
      : placedAtValue instanceof Date
        ? placedAtValue
        : new Date();

  // Handle different item formats from different sources
  let items: OrderItem[] = [];
  if (Array.isArray(data.items)) {
    items = data.items.map((item: any, index: number) => {
      // Handle chat agent format with 'item' field
      if (item.item && typeof item.item === 'string') {
        return {
          id: item.id ?? `${doc.id}-${index}`,
          productId: item.productId ?? '',
          name: item.item,
          price: item.price ?? item.price_pkr ?? 0,
          quantity: item.quantity ?? 1,
          image: item.image ?? '',
        };
      }
      // Handle standard format
      return {
        id: item.id ?? `${doc.id}-${index}`,
        productId: item.productId ?? '',
        name: item.name ?? 'Menu Item',
        price: item.price ?? 0,
        quantity: item.quantity ?? 1,
        image: item.image ?? '',
      };
    });
  }

  // Calculate total from items if total is missing or 0
  const calculatedTotal = data.total > 0 
    ? data.total 
    : items.reduce((sum, item) => sum + (item.price * item.quantity), 0);

  return {
    id: doc.id,
    ticketNumber: data.ticketNumber ?? data.order_number ?? `T-${doc.id.slice(-4).toUpperCase()}`,
    userId: data.userId ?? data.user_id ?? 'unknown',
    customerName: data.customerName ?? 'Guest User',
    serviceType: data.serviceType ?? 'Pickup',
    paymentMethod: data.paymentMethod ?? 'Cash/Wallet',
    total: calculatedTotal,
    discount: data.discount ?? 0,
    serviceCharge: data.serviceCharge ?? 0,
    status: data.status ?? 'pending',
    placedAt: placedDate.toISOString(),
    etaMinutes: data.etaMinutes ?? 10,
    pickupCode: data.pickupCode ?? '----',
    items,
    notes: data.notes ?? undefined,
  };
};

const tierFromPoints = (points: number): LoyaltyProfile['tier'] => {
  if (points >= 800) return 'Platinum';
  if (points >= 500) return 'Gold';
  if (points >= 250) return 'Silver';
  return 'Bronze';
};

export const OrderProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [hydrated, setHydrated] = useState(false);
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<ProductInventory[]>([]);
  const [loyaltyProfiles, setLoyaltyProfiles] = useState<LoyaltyProfile[]>([]);
  const [adminSecret, setAdminSecret] = useState<{ value: string | null; updatedAt: string | null }>({
    value: null,
    updatedAt: null,
  });

  useEffect(() => {
    const hydrate = async () => {
      try {
        const adminRaw = await Storage.getItem(ADMIN_PASS_STORAGE_KEY);
        if (adminRaw) setAdminSecret(JSON.parse(adminRaw));
      } catch (error) {
        console.warn('OrderContext hydrate error', error);
      }
    };

    hydrate();
  }, []);

  // Real-time subscription for orders
  useEffect(() => {
    const ordersRef = collection(db, 'orders');
    
    // Use a basic query first to avoid index issues, then sort in-memory
    const ordersQuery = query(ordersRef);

    const unsubscribe = onSnapshot(
      ordersQuery,
      snapshot => {
        try {
          const remoteOrders = snapshot.docs.map(mapFirestoreOrder);
          // Sort orders by createdAt/placedAt if available, otherwise by document ID
          remoteOrders.sort((a, b) => {
            const aDate = new Date(a.placedAt || 0).getTime();
            const bDate = new Date(b.placedAt || 0).getTime();
            if (aDate === bDate) {
              // If dates are the same or invalid, sort by ID (newer docs typically have larger IDs)
              return b.id.localeCompare(a.id);
            }
            return bDate - aDate; // Descending order (newest first)
          });
          setOrders(remoteOrders);
          if (!hydrated) setHydrated(true);
          console.log(`🔥 Loaded ${remoteOrders.length} orders from Firestore`);
        } catch (mappingError) {
          console.error('🔥 Error mapping orders:', mappingError);
          setOrders([]);
        }
      },
      error => {
        console.error('🔥 Firestore orders subscription error:', error);
        console.error('   Error code:', error.code);
        console.error('   Error message:', error.message);
        // Set empty orders array on error so UI doesn't hang
        setOrders([]);
        if (!hydrated) setHydrated(true);
      }
    );

    return () => unsubscribe();
  }, [hydrated]);

  // Real-time subscription for products
  useEffect(() => {
    const productsRef = collection(db, 'products');
    const productsQuery = query(productsRef, orderBy('name', 'asc'));

    const unsubscribe = onSnapshot(
      productsQuery,
      snapshot => {
        const remoteProducts = snapshot.docs.map(mapFirestoreProduct);
        setProducts(remoteProducts);
        if (!hydrated) setHydrated(true);
      },
      error => {
        console.error('🔥 Firestore products subscription error:', error);
      }
    );

    return () => unsubscribe();
  }, [hydrated]);

  // Real-time subscription for loyalty profiles (from users collection)
  useEffect(() => {
    const usersRef = collection(db, 'users');
    const usersQuery = query(usersRef);

    const unsubscribe = onSnapshot(
      usersQuery,
      snapshot => {
        // Show ALL users from Firestore, not just those with loyalty data
        const profiles = snapshot.docs.map(mapFirestoreLoyaltyProfile);
        setLoyaltyProfiles(profiles);
        if (!hydrated) setHydrated(true);
        console.log(`🔥 Loaded ${profiles.length} users from Firestore`);
      },
      error => {
        console.error('🔥 Firestore loyalty profiles subscription error:', error);
      }
    );

    return () => unsubscribe();
  }, [hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    Storage.setItem(ADMIN_PASS_STORAGE_KEY, JSON.stringify(adminSecret));
  }, [adminSecret, hydrated]);

  const awardPointsInternal = useCallback(async (userId: string, points: number, fallbackName?: string, orderId?: string) => {
    if (!points) return;
    
    try {
      const userRef = doc(db, 'users', userId);
      const userDoc = await getDoc(userRef);
      
      if (userDoc.exists()) {
        const userData = userDoc.data();
        const currentPoints = userData.loyaltyPoints || userData.points || 0;
        const currentVisits = userData.visits || 0;
        const updatedPoints = currentPoints + points;
        const updatedTier = tierFromPoints(updatedPoints);
        
        await updateDoc(userRef, {
          loyaltyPoints: updatedPoints,
          points: updatedPoints, // Keep both for compatibility
          visits: currentVisits + 1,
          tier: updatedTier,
        });
      } else {
        // Create new user document with loyalty data
        await setDoc(userRef, {
          id: userId,
          name: fallbackName || 'Guest User',
          email: 'guest@blissful.coffee',
          loyaltyPoints: points,
          points,
          tier: tierFromPoints(points),
          visits: 1,
          role: 'customer',
        });
      }

      // Create activity record for points earned
      await addDoc(collection(db, 'loyalty_activity'), {
        userId,
        type: 'earned',
        points,
        description: `Earned ${points} points for your purchase`,
        orderId: orderId || null,
        createdAt: Timestamp.now(),
        timestamp: Timestamp.now(),
      });
    } catch (error) {
      console.error('🔥 Failed to award points:', error);
    }
  }, []);

  const placeOrder = useCallback(
    async (payload: PlaceOrderInput): Promise<Order> => {
      try {
        // Validate db is initialized
        if (!db) {
          throw new Error('Firebase Firestore is not initialized');
        }

        // Check if user is authenticated (required by security rules)
        const currentUser = auth.currentUser;
        if (!currentUser && payload.userId !== 'guest') {
          console.warn('🔥 User not authenticated, but userId is not "guest"');
        }
        if (payload.userId === 'guest' && !currentUser) {
          throw new Error('Please sign in to place an order. Guest orders are not allowed.');
        }

        const baseTotal = payload.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
        const total = baseTotal + (payload.serviceCharge ?? 0) - (payload.discount ?? 0);
        const ticketNumber = `${payload.serviceType === 'Pickup' ? 'P' : 'D'}-${Math.floor(Math.random() * 900) + 100}`;
        const pickupCode = Math.random().toString(36).slice(2, 6).toUpperCase();
        const etaMinutes = payload.serviceType === 'Pickup' ? Math.floor(Math.random() * 6) + 8 : 3;

        const timestamp = Timestamp.now();
        
        console.log('🔥 Attempting to save order to Firebase:', {
          userId: payload.userId,
          customerName: payload.customerName,
          total,
          itemsCount: payload.items.length,
        });

        const orderData = {
          ticketNumber,
          userId: payload.userId,
          customerName: payload.customerName,
          serviceType: payload.serviceType,
          paymentMethod: payload.paymentMethod,
          total,
          discount: payload.discount ?? 0,
          serviceCharge: payload.serviceCharge ?? 0,
          status: 'pending',
          placedAt: timestamp,
          createdAt: timestamp,
          etaMinutes,
          pickupCode,
          items: payload.items,
          notes: payload.notes ?? null,
        };

        const docRef = await addDoc(collection(db, 'orders'), orderData);
        
        console.log('🔥 Order saved successfully to Firebase:', docRef.id);

        const newOrder: Order = {
          id: docRef.id,
          ticketNumber,
          userId: payload.userId,
          customerName: payload.customerName,
          serviceType: payload.serviceType,
          paymentMethod: payload.paymentMethod,
          total,
          discount: payload.discount ?? 0,
          serviceCharge: payload.serviceCharge ?? 0,
          status: 'pending',
          placedAt: new Date().toISOString(),
          etaMinutes,
          pickupCode,
          items: payload.items,
          notes: payload.notes ?? undefined,
        };

        // Award points (don't fail the order if this fails)
        try {
          await awardPointsInternal(payload.userId, Math.round(total / 100), payload.customerName, docRef.id);
        } catch (pointsError) {
          console.error('🔥 Failed to award points, but order was saved:', pointsError);
        }

        return newOrder;
      } catch (error: any) {
        console.error('🔥 Failed to create order in Firebase:', {
          error: error,
          code: error?.code,
          message: error?.message,
          stack: error?.stack,
          payload: {
            userId: payload.userId,
            customerName: payload.customerName,
            itemsCount: payload.items.length,
          },
        });
        throw new Error(`Failed to save order: ${error?.message || 'Unknown error'}`);
      }
    },
    [awardPointsInternal]
  );

  const updateOrderStatus = useCallback(async (orderId: string, status: OrderStatus) => {
    try {
      await updateDoc(doc(db, 'orders', orderId), { status });
      // State will update automatically via the real-time subscription
    } catch (error) {
      console.error('🔥 Failed to update order status:', error);
    }
  }, []);

  const toggleProductAvailability = useCallback(async (productId: string) => {
    try {
      // Find the product to get its current availability
      const product = products.find(p => String(p.id) === productId);
      if (!product) {
        console.error('Product not found:', productId);
        return;
      }

      // Try to find the document by product ID field first, then by document ID
      const productsRef = collection(db, 'products');
      const productsQuery = query(productsRef);
      const snapshot = await getDocs(productsQuery);
      let productDoc = snapshot.docs.find(doc => {
        const data = doc.data();
        return String(data.id) === String(productId);
      });

      // If not found by id field, try document ID
      if (!productDoc) {
        productDoc = snapshot.docs.find(doc => doc.id === productId);
      }

      if (productDoc) {
        await updateDoc(productDoc.ref, {
          isAvailable: !product.isAvailable,
        });
        // State will update automatically via the real-time subscription
      } else {
        console.error('Product document not found in Firestore:', productId);
      }
    } catch (error) {
      console.error('🔥 Failed to toggle product availability:', error);
    }
  }, [products]);

  const restockProduct = useCallback(async (productId: string, amount = 12) => {
    try {
      // Find the product to get its current stock
      const product = products.find(p => String(p.id) === productId);
      if (!product) {
        console.error('Product not found:', productId);
        return;
      }

      // Try to find the document by product ID field first, then by document ID
      const productsRef = collection(db, 'products');
      const productsQuery = query(productsRef);
      const snapshot = await getDocs(productsQuery);
      let productDoc = snapshot.docs.find(doc => {
        const data = doc.data();
        return String(data.id) === String(productId);
      });

      // If not found by id field, try document ID
      if (!productDoc) {
        productDoc = snapshot.docs.find(doc => doc.id === productId);
      }

      if (productDoc) {
        const newStock = product.stock + amount;
        await updateDoc(productDoc.ref, {
          stock: newStock,
        });
        // State will update automatically via the real-time subscription
      } else {
        console.error('Product document not found in Firestore:', productId);
      }
    } catch (error) {
      console.error('🔥 Failed to restock product:', error);
    }
  }, [products]);

  const addProduct = useCallback(async (product: Omit<ProductInventory, 'id'>) => {
    try {
      const productsRef = collection(db, 'products');
      
      // Get the next available ID by finding the max ID
      const snapshot = await getDocs(productsRef);
      let maxId = 0;
      snapshot.docs.forEach(doc => {
        const data = doc.data();
        const productId = data.id ? Number(data.id) : Number(doc.id);
        if (productId > maxId) {
          maxId = productId;
        }
      });
      const nextId = maxId + 1;

      // Create the product document
      const productData = {
        id: nextId,
        name: product.name,
        type: product.type || 'coffee',
        price: product.price,
        rating: product.rating || 0,
        reviews: product.reviews || 0,
        category: product.category || 'coffee',
        image: product.image || '',
        stock: product.stock ?? 0,
        isAvailable: product.isAvailable !== undefined ? product.isAvailable : true,
      };

      // Use the ID as the document ID for easier lookup
      const productDocRef = doc(productsRef, String(nextId));
      await setDoc(productDocRef, productData);
      
      // State will update automatically via the real-time subscription
    } catch (error) {
      console.error('🔥 Failed to add product:', error);
      throw error;
    }
  }, []);

  const removeProduct = useCallback(async (productId: string) => {
    try {
      // Find the product document
      const productsRef = collection(db, 'products');
      const productsQuery = query(productsRef);
      const snapshot = await getDocs(productsQuery);
      
      let productDoc = snapshot.docs.find(doc => {
        const data = doc.data();
        return String(data.id) === String(productId);
      });

      // If not found by id field, try document ID
      if (!productDoc) {
        productDoc = snapshot.docs.find(doc => doc.id === productId);
      }

      if (productDoc) {
        await deleteDoc(productDoc.ref);
        // State will update automatically via the real-time subscription
      } else {
        console.error('Product document not found in Firestore:', productId);
        throw new Error('Product not found');
      }
    } catch (error) {
      console.error('🔥 Failed to remove product:', error);
      throw error;
    }
  }, []);

  const updateUserRole = useCallback(async (userId: string, role: LoyaltyProfile['role']) => {
    try {
      const userRef = doc(db, 'users', userId);
      await updateDoc(userRef, { role });
      // State will update automatically via the real-time subscription
    } catch (error) {
      console.error('🔥 Failed to update user role:', error);
    }
  }, []);

  const awardPoints = useCallback(async (userId: string, points: number) => {
    await awardPointsInternal(userId, points);
  }, [awardPointsInternal]);

  const redeemPoints = useCallback(async (userId: string, points: number, description: string, rewardId?: string) => {
    if (!points || points <= 0) return false;
    
    try {
      const userRef = doc(db, 'users', userId);
      const userDoc = await getDoc(userRef);
      
      if (!userDoc.exists()) {
        console.error('🔥 User not found for redemption');
        return false;
      }
      
      const userData = userDoc.data();
      const currentPoints = userData.loyaltyPoints || userData.points || 0;
      
      if (currentPoints < points) {
        console.error('🔥 Insufficient points for redemption');
        return false;
      }
      
      const updatedPoints = currentPoints - points;
      const updatedTier = tierFromPoints(updatedPoints);
      
      await updateDoc(userRef, {
        loyaltyPoints: updatedPoints,
        points: updatedPoints, // Keep both for compatibility
        tier: updatedTier,
      });

      // Create activity record for points redeemed
      await addDoc(collection(db, 'loyalty_activity'), {
        userId,
        type: 'redeemed',
        points: -points,
        description,
        rewardId: rewardId || null,
        createdAt: Timestamp.now(),
        timestamp: Timestamp.now(),
      });
      
      return true;
    } catch (error) {
      console.error('🔥 Failed to redeem points:', error);
      return false;
    }
  }, []);

  const setAdminPassword = useCallback(async (password: string) => {
    const next = { value: password, updatedAt: new Date().toISOString() };
    setAdminSecret(next);
  }, []);

  const verifyAdminPassword = useCallback(
    (attempt: string) => {
      if (!adminSecret.value) return false;
      return adminSecret.value === attempt;
    },
    [adminSecret]
  );

  const metrics = useMemo<AdminMetrics>(() => {
    if (!orders.length) {
      return {
        totalSales: 0,
        todaySales: 0,
        avgOrderValue: 0,
        activeOrders: 0,
        pickupReady: 0,
        loyaltyPointsIssued: loyaltyProfiles.reduce((sum, profile) => sum + profile.points, 0),
      };
    }

    const today = new Date().toDateString();
    const totalSales = orders.reduce((sum, order) => sum + order.total, 0);
    const todaySales = orders
      .filter(order => new Date(order.placedAt).toDateString() === today)
      .reduce((sum, order) => sum + order.total, 0);
    const activeOrders = orders.filter(order => !['completed', 'cancelled'].includes(order.status)).length;
    const pickupReady = orders.filter(order => order.serviceType === 'Pickup' && order.status === 'ready').length;

    return {
      totalSales,
      todaySales,
      avgOrderValue: totalSales / orders.length,
      activeOrders,
      pickupReady,
      loyaltyPointsIssued: loyaltyProfiles.reduce((sum, profile) => sum + profile.points, 0),
    };
  }, [orders, loyaltyProfiles]);

  const value = useMemo<OrderContextValue>(
    () => ({
      hydrated,
      orders,
      products,
      loyaltyProfiles,
      metrics,
      placeOrder,
      updateOrderStatus,
      toggleProductAvailability,
      restockProduct,
      addProduct,
      removeProduct,
      updateUserRole,
      awardPoints,
      redeemPoints,
      adminPasswordSet: Boolean(adminSecret.value),
      setAdminPassword,
      verifyAdminPassword,
    }),
    [
      hydrated,
      orders,
      products,
      loyaltyProfiles,
      metrics,
      placeOrder,
      updateOrderStatus,
      toggleProductAvailability,
      restockProduct,
      addProduct,
      removeProduct,
      updateUserRole,
      awardPoints,
      redeemPoints,
      adminSecret.value,
      setAdminPassword,
      verifyAdminPassword,
    ]
  );

  return <OrderContext.Provider value={value}>{children}</OrderContext.Provider>;
};

export const useOrders = () => {
  const ctx = useContext(OrderContext);
  if (!ctx) {
    throw new Error('useOrders must be used inside OrderProvider');
  }
  return ctx;
};

