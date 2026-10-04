import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, FlatList, Pressable, Image, ActivityIndicator, Alert } from 'react-native';
import { useUser } from '../contexts/UserContext';
import { Heart, Trash2, ChevronLeft } from 'lucide-react-native';
import { router } from 'expo-router';
import { db } from '../services/firebase';
import { collection, getDocs, doc, getDoc } from 'firebase/firestore';

interface Product {
  id: string;
  name: string;
  type?: string;
  price: number;
  rating?: number;
  reviews?: number;
  category?: string;
  image?: string;
}

export default function FavoritesScreen() {
  const { user, removeFavorite } = useUser();
  const [favoriteProducts, setFavoriteProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const favoriteIds = user?.favorites || [];

  useEffect(() => {
    const fetchFavoriteProducts = async () => {
      if (!user?.id || favoriteIds.length === 0) {
        setLoading(false);
        return;
      }

      try {
        const products: Product[] = [];
        
        // Fetch each favorite product
        for (const productId of favoriteIds) {
          try {
            // Try to get product from products collection
            const productDoc = await getDoc(doc(db, 'products', String(productId)));
            if (productDoc.exists()) {
              const data = productDoc.data();
              products.push({
                id: productDoc.id,
                name: data.name || 'Unknown Product',
                type: data.type,
                price: data.price || 0,
                rating: data.rating,
                reviews: data.reviews,
                category: data.category,
                image: data.image || data.image_path,
              });
            }
          } catch (error) {
            console.error(`Error fetching product ${productId}:`, error);
          }
        }

        setFavoriteProducts(products);
      } catch (error) {
        console.error('Error fetching favorite products:', error);
        Alert.alert('Error', 'Failed to load favorite products');
      } finally {
        setLoading(false);
      }
    };

    fetchFavoriteProducts();
  }, [user?.id, favoriteIds]);

  const handleRemove = async (id: number) => {
    Alert.alert(
      'Remove Favorite',
      'Are you sure you want to remove this product from your favorites?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            const result = await removeFavorite(id);
            if (result.success) {
              setFavoriteProducts(prev => prev.filter(p => p.id !== String(id)));
            } else {
              Alert.alert('Error', result.error || 'Failed to remove favorite');
            }
          }
        }
      ]
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Pressable style={styles.backButton} onPress={() => router.back()}>
          <ChevronLeft size={24} color="#333" />
        </Pressable>
        <Text style={styles.headerTitle}>Your Favorites</Text>
        <View style={styles.placeholder} />
      </View>

      {loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#C67C4E" />
          <Text style={styles.loadingText}>Loading favorites...</Text>
        </View>
      ) : favoriteProducts.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Heart size={64} color="#E5E5E5" />
          <Text style={styles.emptyTitle}>No Favorites Yet</Text>
          <Text style={styles.emptyText}>
            Start adding products to your favorites to see them here
          </Text>
          <Pressable style={styles.browseButton} onPress={() => router.push('/(tabs)')}>
            <Text style={styles.browseButtonText}>Browse Products</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={favoriteProducts}
          keyExtractor={item => item.id}
          contentContainerStyle={styles.listContent}
          renderItem={({ item }) => (
            <View style={styles.item}>
              <Image
                source={{ uri: item.image || 'https://via.placeholder.com/300x300?text=No+Image' }}
                style={styles.itemImage}
              />
              <View style={styles.itemInfo}>
                <Text style={styles.itemName}>{item.name}</Text>
                {item.type && (
                  <Text style={styles.itemType}>{item.type}</Text>
                )}
                <Text style={styles.itemPrice}>₨{item.price}</Text>
              </View>
              <Pressable 
                style={styles.removeButton}
                onPress={() => handleRemove(Number(item.id))}
              >
                <Trash2 size={20} color="#EF4444" />
              </Pressable>
            </View>
          )}
        />
      )}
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
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
  },
  loadingText: {
    fontSize: 14,
    color: '#666',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: '600',
    color: '#333',
    marginTop: 16,
    marginBottom: 8,
  },
  emptyText: {
    fontSize: 14,
    color: '#666',
    textAlign: 'center',
    marginBottom: 24,
  },
  browseButton: {
    backgroundColor: '#C67C4E',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
  },
  browseButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  listContent: {
    padding: 24,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F0',
    gap: 16,
  },
  itemImage: {
    width: 60,
    height: 60,
    borderRadius: 12,
    backgroundColor: '#F0F0F0',
  },
  itemInfo: {
    flex: 1,
  },
  itemName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    marginBottom: 4,
  },
  itemType: {
    fontSize: 12,
    color: '#666',
    marginBottom: 4,
  },
  itemPrice: {
    fontSize: 14,
    fontWeight: '600',
    color: '#C67C4E',
  },
  removeButton: {
    padding: 8,
  },
});
