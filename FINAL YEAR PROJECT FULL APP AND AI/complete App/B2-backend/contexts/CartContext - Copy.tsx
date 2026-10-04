import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Storage } from '../utils/storage';
import { OrderItem } from '../types/types';

type CartItem = OrderItem & {
  size?: string;
};

type CartContextValue = {
  items: CartItem[];
  addToCart: (product: any, quantity?: number, size?: string) => void;
  removeFromCart: (itemId: string) => void;
  updateQuantity: (itemId: string, quantity: number) => void;
  clearCart: () => void;
  getTotal: () => number;
  getItemCount: () => number;
};

const CartContext = createContext<CartContextValue | undefined>(undefined);
const CART_STORAGE_KEY = 'blissful.cart.v1';

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<CartItem[]>([]);
  const [hydrated, setHydrated] = useState(false);

  // Load cart from storage on mount
  useEffect(() => {
    const loadCart = async () => {
      try {
        const cartData = await Storage.getItem(CART_STORAGE_KEY);
        if (cartData) {
          setItems(JSON.parse(cartData));
        }
      } catch (error) {
        console.warn('Failed to load cart from storage:', error);
      } finally {
        setHydrated(true);
      }
    };
    loadCart();
  }, []);

  // Save cart to storage whenever it changes
  useEffect(() => {
    if (!hydrated) return;
    Storage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
  }, [items, hydrated]);

  const addToCart = useCallback((product: any, quantity: number = 1, size: string = 'M') => {
    setItems(prev => {
      // Check if product already exists in cart (same product ID and size)
      const existingIndex = prev.findIndex(
        item => String(item.productId) === String(product.id) && item.size === size
      );

      if (existingIndex >= 0) {
        // Update quantity of existing item
        const updated = [...prev];
        updated[existingIndex] = {
          ...updated[existingIndex],
          quantity: updated[existingIndex].quantity + quantity,
        };
        return updated;
      } else {
        // Add new item to cart
        const newItem: CartItem = {
          id: `${product.id}-${size}-${Date.now()}`,
          productId: String(product.id),
          name: product.name,
          price: product.price,
          quantity,
          image: product.image,
          size,
        };
        return [...prev, newItem];
      }
    });
  }, []);

  const removeFromCart = useCallback((itemId: string) => {
    setItems(prev => prev.filter(item => item.id !== itemId));
  }, []);

  const updateQuantity = useCallback((itemId: string, quantity: number) => {
    if (quantity <= 0) {
      removeFromCart(itemId);
      return;
    }
    setItems(prev =>
      prev.map(item => (item.id === itemId ? { ...item, quantity } : item))
    );
  }, [removeFromCart]);

  const clearCart = useCallback(() => {
    setItems([]);
  }, []);

  const getTotal = useCallback(() => {
    return items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  }, [items]);

  const getItemCount = useCallback(() => {
    return items.reduce((sum, item) => sum + item.quantity, 0);
  }, [items]);

  const value = useMemo<CartContextValue>(
    () => ({
      items,
      addToCart,
      removeFromCart,
      updateQuantity,
      clearCart,
      getTotal,
      getItemCount,
    }),
    [items, addToCart, removeFromCart, updateQuantity, clearCart, getTotal, getItemCount]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
};

export const useCart = () => {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart must be used inside CartProvider');
  }
  return ctx;
};

