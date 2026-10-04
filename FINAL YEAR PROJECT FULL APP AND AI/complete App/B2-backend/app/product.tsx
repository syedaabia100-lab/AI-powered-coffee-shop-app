import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, Image } from 'react-native';
import { ChevronLeft, Heart, Star, Plus, Minus } from 'lucide-react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useUser } from '../contexts/UserContext';
import { useCart } from '../contexts/CartContext';
import { useNotifications } from '../contexts/NotificationContext';

export default function ProductScreen() {
  const { product } = useLocalSearchParams();
  const productData = product ? JSON.parse(product as string) : null;
  const [selectedSize, setSelectedSize] = useState('M');
  const [quantity, setQuantity] = useState(1);
  const { user, addFavorite, removeFavorite } = useUser();
  const { addToCart } = useCart();
  const { showToast } = useNotifications();
  const isFavorite = user?.favorites?.includes(productData?.id) || false;

  if (!productData) {
    return (
      <View style={styles.container}>
        <Text>Product not found</Text>
      </View>
    );
  }

  const sizes = ['S', 'M', 'L'];
  const sizePrice = {
    S: productData.price - 150, // PKR
    M: productData.price,
    L: productData.price + 150,
  };

  const handleBack = () => {
    router.back();
  };

  const handleBuyNow = () => {
    if (productData) {
      addToCart(productData, quantity, selectedSize);
      showToast({
        title: 'Added to cart',
        message: `${quantity} x ${productData.name} (${selectedSize}) added to cart`,
        type: 'success',
      });
      router.push('/(tabs)/orders');
    }
  };

  const handleAddToCart = () => {
    if (productData) {
      addToCart(productData, quantity, selectedSize);
      showToast({
        title: 'Added to cart',
        message: `${quantity} x ${productData.name} (${selectedSize}) added to cart`,
        type: 'success',
      });
    }
  };

  const handleToggleFavorite = () => {
    if (!user) return;
    if (isFavorite) {
      removeFavorite(productData.id);
    } else {
      addFavorite(productData.id);
    }
  };

  return (
    <ScrollView style={styles.container} showsVerticalScrollIndicator={false}>
      <View style={styles.header}>
        <Pressable style={styles.backButton} onPress={handleBack}>
          <ChevronLeft size={24} color="#333" />
        </Pressable>
        <Text style={styles.headerTitle}>Detail</Text>
        <Pressable 
          style={styles.favoriteButton}
          onPress={handleToggleFavorite}
        >
          <Heart 
            size={24} 
            color={isFavorite ? "#C67C4E" : "#333"} 
            fill={isFavorite ? "#C67C4E" : "transparent"}
          />
        </Pressable>
      </View>

      <Image source={{ uri: productData.image }} style={styles.productImage} />

      <View style={styles.content}>
        <Text style={styles.productName}>{productData.name}</Text>
        <Text style={styles.productType}>{productData.type}</Text>

        <View style={styles.ratingContainer}>
          <Star size={16} color="#FBBF24" fill="#FBBF24" />
          <Text style={styles.ratingText}>
            {productData.rating} ({productData.reviews})
          </Text>
        </View>

        <View style={styles.iconsContainer}>
          <View style={styles.iconItem}>
            <Text style={styles.iconEmoji}>🚲</Text>
          </View>
          <View style={styles.iconItem}>
            <Text style={styles.iconEmoji}>☕</Text>
          </View>
          <View style={styles.iconItem}>
            <Text style={styles.iconEmoji}>🥛</Text>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Description</Text>
          <Text style={styles.description}>
            A cappuccino is an approximately 150 ml (5 oz) beverage, with 25 ml of espresso coffee and 
            85ml of fresh milk the fo... <Text style={styles.readMore}>Read More</Text>
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Size</Text>
          <View style={styles.sizesContainer}>
            {sizes.map((size) => (
              <Pressable
                key={size}
                style={[
                  styles.sizeButton,
                  selectedSize === size && styles.sizeButtonActive,
                ]}
                onPress={() => setSelectedSize(size)}
              >
                <Text
                  style={[
                    styles.sizeText,
                    selectedSize === size && styles.sizeTextActive,
                  ]}
                >
                  {size}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Quantity</Text>
          <View style={styles.quantityContainer}>
            <Pressable
              style={[styles.quantityButton, quantity <= 1 && styles.quantityButtonDisabled]}
              onPress={() => quantity > 1 && setQuantity(quantity - 1)}
              disabled={quantity <= 1}
            >
              <Minus size={20} color={quantity <= 1 ? "#CCC" : "#333"} />
            </Pressable>
            <Text style={styles.quantityText}>{quantity}</Text>
            <Pressable
              style={styles.quantityButton}
              onPress={() => setQuantity(quantity + 1)}
            >
              <Plus size={20} color="#333" />
            </Pressable>
          </View>
        </View>

        <View style={styles.footer}>
          <View style={styles.priceContainer}>
            <Text style={styles.priceLabel}>Price</Text>
            <Text style={styles.price}>
              ₨{sizePrice[selectedSize as keyof typeof sizePrice] * quantity}
            </Text>
          </View>
          <View style={styles.buttonContainer}>
            <Pressable style={styles.addToCartButton} onPress={handleAddToCart}>
              <Text style={styles.addToCartButtonText}>Add to Cart</Text>
            </Pressable>
            <Pressable style={styles.buyButton} onPress={handleBuyNow}>
              <Text style={styles.buyButtonText}>Buy Now</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </ScrollView>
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
  },
  backButton: {
    padding: 8,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#333',
  },
  favoriteButton: {
    padding: 8,
  },
  productImage: {
    width: '100%',
    height: 250,
    borderRadius: 16,
    marginBottom: 24,
  },
  content: {
    paddingHorizontal: 24,
    paddingBottom: 32,
  },
  productName: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 4,
  },
  productType: {
    fontSize: 14,
    color: '#999',
    marginBottom: 16,
  },
  ratingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 20,
  },
  ratingText: {
    fontSize: 14,
    fontWeight: '500',
    color: '#333',
  },
  iconsContainer: {
    flexDirection: 'row',
    gap: 16,
    marginBottom: 24,
  },
  iconItem: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#F0F0F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconEmoji: {
    fontSize: 20,
  },
  section: {
    marginBottom: 24,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    marginBottom: 12,
  },
  description: {
    fontSize: 14,
    color: '#666',
    lineHeight: 20,
  },
  readMore: {
    color: '#C67C4E',
    fontWeight: '500',
  },
  sizesContainer: {
    flexDirection: 'row',
    gap: 12,
  },
  sizeButton: {
    flex: 1,
    paddingVertical: 12,
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5E5E5',
    backgroundColor: 'white',
  },
  sizeButtonActive: {
    borderColor: '#C67C4E',
    backgroundColor: '#FFF8F0',
  },
  sizeText: {
    fontSize: 16,
    fontWeight: '500',
    color: '#333',
  },
  sizeTextActive: {
    color: '#C67C4E',
  },
  quantityContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  quantityButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'white',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E5E5E5',
  },
  quantityButtonDisabled: {
    backgroundColor: '#F5F5F5',
  },
  quantityText: {
    fontSize: 18,
    fontWeight: '600',
    color: '#333',
    minWidth: 30,
    textAlign: 'center',
  },
  footer: {
    gap: 12,
  },
  priceContainer: {
    marginBottom: 8,
  },
  priceLabel: {
    fontSize: 14,
    color: '#999',
    marginBottom: 4,
  },
  price: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#C67C4E',
  },
  buttonContainer: {
    flexDirection: 'row',
    gap: 12,
  },
  addToCartButton: {
    flex: 1,
    backgroundColor: 'white',
    paddingVertical: 16,
    paddingHorizontal: 24,
    borderRadius: 16,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#C67C4E',
  },
  addToCartButtonText: {
    color: '#C67C4E',
    fontSize: 16,
    fontWeight: '600',
  },
  buyButton: {
    flex: 1,
    backgroundColor: '#C67C4E',
    paddingVertical: 16,
    paddingHorizontal: 24,
    borderRadius: 16,
    alignItems: 'center',
  },
  buyButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
  },
});