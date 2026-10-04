export type RootStackParamList = {
  Login: undefined;
  Landing: undefined;
  Main: undefined; // or index if you're using expo-router tab as main
};

export interface User {
  id: string;
  name: string;
  email: string;
  favorites?: number[];
  loyaltyPoints?: number;
  role?: 'customer' | 'staff' | 'manager' | 'admin';
}

export interface CoffeeProduct {
  id: number;
  name: string;
  type: string;
  price: number;
  rating: number;
  reviews: number;
  category: string;
  image: string;
}

export type OrderServiceType = 'Pickup' | 'Dine In';
export type OrderStatus = 'pending' | 'preparing' | 'ready' | 'completed' | 'cancelled';

export interface OrderItem {
  id: string;
  productId?: string;
  name: string;
  price: number;
  quantity: number;
  image?: string;
}

export interface Order {
  id: string;
  ticketNumber: string;
  userId: string;
  customerName: string;
  serviceType: OrderServiceType;
  paymentMethod: string;
  total: number;
  discount: number;
  serviceCharge: number;
  status: OrderStatus;
  placedAt: string;
  etaMinutes: number;
  pickupCode: string;
  items: OrderItem[];
  notes?: string;
}

export interface LoyaltyProfile {
  id: string;
  name: string;
  email: string;
  points: number;
  tier: 'Bronze' | 'Silver' | 'Gold' | 'Platinum';
  visits: number;
  role: 'customer' | 'staff' | 'manager' | 'admin';
}

export interface ProductInventory extends CoffeeProduct {
  stock: number;
  isAvailable: boolean;
}

export interface AdminMetrics {
  totalSales: number;
  todaySales: number;
  avgOrderValue: number;
  activeOrders: number;
  pickupReady: number;
  loyaltyPointsIssued: number;
}
