import React, { useEffect, useMemo, useState, useRef } from 'react';
import { View, Text, StyleSheet, ScrollView, TextInput, Pressable, Image, FlatList, ActivityIndicator } from 'react-native';
import { Search, Star, Plus } from 'lucide-react-native';
import { router } from 'expo-router';
import { FirestoreService } from '../../services/firebase';
import { useCart } from '../../contexts/CartContext';
import { useNotifications } from '../../contexts/NotificationContext';
import { useTheme } from '../../contexts/ThemeContext';

type Product = {
  id: string | number;
  name: string;
  type: string;
  price: number;
  rating: number;
  reviews: number;
  category: string;
  image: string;
};

const defaultCategories = ['All', 'Hot Coffee', 'Cold Coffee', 'Latte', 'Macchiato', 'Pastries'];

export default function HomeScreen() {
  const { colors } = useTheme();
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { addToCart } = useCart();
  const { showToast } = useNotifications();
  const searchInputRef = useRef<TextInput>(null);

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
      paddingHorizontal: 0,
      marginBottom: 24,
    },
    welcomeText: {
      fontSize: 28,
      color: 'white',
      fontWeight: 'bold',
      marginBottom: 4,
    },
    subText: {
      fontSize: 16,
      color: 'rgba(255, 255, 255, 0.9)',
    },
    searchContainer: {
      flexDirection: 'row',
      paddingHorizontal: 24,
      marginBottom: 24,
      gap: 12,
    },
    searchBar: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderRadius: 16,
      paddingHorizontal: 16,
      paddingVertical: 12,
      gap: 12,
    },
    searchInput: {
      flex: 1,
      fontSize: 16,
      color: colors.text,
    },
    promoContainer: {
      marginHorizontal: 24,
      marginBottom: 24,
      borderRadius: 16,
      overflow: 'hidden',
      height: 140,
    },
    promoImage: {
      width: '100%',
      height: '100%',
    },
    promoOverlay: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: 'rgba(139, 69, 19, 0.7)',
      padding: 20,
      justifyContent: 'center',
    },
    promoTag: {
      backgroundColor: '#DC2626',
      paddingHorizontal: 12,
      paddingVertical: 4,
      borderRadius: 8,
      alignSelf: 'flex-start',
      marginBottom: 8,
    },
    promoTagText: {
      color: 'white',
      fontSize: 12,
      fontWeight: '600',
    },
    promoTitle: {
      color: 'white',
      fontSize: 24,
      fontWeight: 'bold',
    },
    categoriesContainer: {
      marginBottom: 16,
      paddingLeft: 24,
    },
    categoriesContent: {
      alignItems: 'center',
      paddingRight: 24,
    },
    categoryButton: {
      paddingVertical: 8,
      paddingHorizontal: 20,
      borderRadius: 20,
      backgroundColor: colors.surface,
      marginRight: 12,
    },
    categoryButtonActive: {
      backgroundColor: colors.primary,
    },
    categoryText: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '500',
    },
    categoryTextActive: {
      color: '#fff',
      fontWeight: 'bold',
    },
    productsGrid: {
      paddingBottom: 24,
    },
    productCard: {
      backgroundColor: colors.card,
      borderRadius: 16,
      marginBottom: 20,
      overflow: 'hidden',
      flex: 1,
      maxWidth: '50%',
      shadowColor: '#000',
      shadowOffset: {
        width: 0,
        height: 2,
      },
      shadowOpacity: 0.1,
      shadowRadius: 4,
      elevation: 3,
    },
    productImage: {
      width: '100%',
      height: 120,
      borderTopLeftRadius: 16,
      borderTopRightRadius: 16,
    },
    ratingBadge: {
      position: 'absolute',
      top: 10,
      right: 10,
      backgroundColor: colors.card,
      borderRadius: 12,
      paddingHorizontal: 6,
      paddingVertical: 2,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
      elevation: 2,
    },
    ratingText: {
      fontSize: 12,
      color: colors.primary,
      fontWeight: 'bold',
      marginLeft: 2,
    },
    productInfo: {
      padding: 12,
    },
    productName: {
      fontSize: 16,
      fontWeight: 'bold',
      color: colors.text,
      marginBottom: 2,
    },
    productType: {
      fontSize: 12,
      color: colors.textSecondary,
      marginBottom: 8,
    },
    productFooter: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    productPrice: {
      fontSize: 16,
      fontWeight: 'bold',
      color: colors.primary,
    },
    addButton: {
      backgroundColor: colors.primary,
      borderRadius: 16,
      padding: 8,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const result = await FirestoreService.getProducts();
        if (!mounted) return;
        // Normalize: ensure id exists and fields are in expected types
        const normalized = result.map((p: any) => ({
          id: p.id ?? Math.random().toString(36).slice(2),
          name: p.name ?? 'Untitled',
          type: p.type ?? '',
          price: Number(p.price ?? 0),
          rating: Number(p.rating ?? 0),
          reviews: Number(p.reviews ?? 0),
          category: p.category ?? 'Other',
          image: p.image ?? 'https://via.placeholder.com/300x300?text=No+Image',
        })) as Product[];
        setProducts(normalized);
      } catch (e: any) {
        setError(e?.message || 'Failed to load products');
      } finally {
        if (mounted) setLoading(false);
      }
    };
    load();
    return () => {
      mounted = false;
    };
  }, []);

  const categories = useMemo(() => {
    const cats = Array.from(new Set(products.map(p => p.category)));
    return ['All', ...(cats.length ? cats : defaultCategories.slice(1))];
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.toLowerCase();
    return products.filter(product => {
      const matchesCategory = selectedCategory === 'All' || product.category === selectedCategory;
      const matchesSearch = product.name.toLowerCase().includes(q) || product.type.toLowerCase().includes(q);
      return matchesCategory && matchesSearch;
    });
  }, [products, selectedCategory, searchQuery]);

  const handleProductPress = (product: any) => {
    router.push({
      pathname: '/product',
      params: { product: JSON.stringify(product) }
    });
  };

  const handleAddToCart = (product: any) => {
    addToCart(product, 1, 'M');
    showToast({
      title: 'Added to cart',
      message: `${product.name} has been added to your cart`,
      type: 'success',
    });
  };

  const renderHeader = () => (
    <>
      <View style={styles.headerBar}>
        <View style={styles.header}>
          <Text style={styles.welcomeText}>Blissful Coffee</Text>
          <Text style={styles.subText}>What would you like to drink today?</Text>
        </View>
      </View>

      <View style={styles.searchContainer}>
        <View style={styles.searchBar} collapsable={false}>
          <Search size={20} color={colors.textSecondary} />
          <TextInput
            ref={searchInputRef}
            style={styles.searchInput}
            placeholder="Search"
            placeholderTextColor={colors.textSecondary}
            value={searchQuery}
            onChangeText={setSearchQuery}
            autoFocus={false}
            blurOnSubmit={false}
            returnKeyType="search"
            autoCorrect={false}
            autoCapitalize="none"
            editable={true}
            selectTextOnFocus={false}
            onSubmitEditing={() => {
              // Keep focus after submitting
              searchInputRef.current?.focus();
            }}
          />
        </View>
      </View>

      <View style={styles.promoContainer}>
        <Image
          source={{ uri: 'https://www.creativefabrica.com/wp-content/uploads/2022/07/01/Coffee-shop-quotes-Graphics-33395158-5.jpg' }}
          style={styles.promoImage}
        />
      </View>

      <FlatList
        data={categories}
        horizontal
        showsHorizontalScrollIndicator={false}
        keyExtractor={item => item}
        contentContainerStyle={styles.categoriesContent}
        style={styles.categoriesContainer}
        renderItem={({ item: category }) => (
          <Pressable
            key={category}
            style={[
              styles.categoryButton,
              selectedCategory === category && styles.categoryButtonActive,
            ]}
            onPress={() => setSelectedCategory(category)}
          >
            <Text
              style={[
                styles.categoryText,
                selectedCategory === category && styles.categoryTextActive,
              ]}
            >
              {category}
            </Text>
          </Pressable>
        )}
      />
      <View style={{ height: 12 }} />
    </>
  );

  return (
    <View style={styles.container}>

      {loading ? (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={{ color: colors.text, marginTop: 8 }}>Loading products...</Text>
        </View>
      ) : error ? (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 }}>
          <Text style={{ color: colors.text, marginBottom: 8 }}>Failed to load products.</Text>
          <Text style={{ color: colors.textSecondary, textAlign: 'center' }}>{error}</Text>
          <Pressable style={{ backgroundColor: colors.primary, borderRadius: 16, padding: 12, alignItems: 'center', justifyContent: 'center', marginTop: 16 }} onPress={() => {
            setLoading(true);
            setError(null);
            // retry
            (async () => {
              try {
                const result = await FirestoreService.getProducts();
                const normalized = result.map((p: any) => ({
                  id: p.id ?? Math.random().toString(36).slice(2),
                  name: p.name ?? 'Untitled',
                  type: p.type ?? '',
                  price: Number(p.price ?? 0),
                  rating: Number(p.rating ?? 0),
                  reviews: Number(p.reviews ?? 0),
                  category: p.category ?? 'Other',
                  image: p.image ?? 'https://via.placeholder.com/300x300?text=No+Image',
                })) as Product[];
                setProducts(normalized);
              } catch (e: any) {
                setError(e?.message || 'Failed to load products');
              } finally {
                setLoading(false);
              }
            })();
          }}>
            <Text style={{ color: '#fff' }}>Retry</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={filteredProducts}
          keyExtractor={item => item.id.toString()}
          numColumns={2}
          style={{ flex: 1 }}
          contentContainerStyle={styles.productsGrid}
          columnWrapperStyle={{ marginBottom: 20 }}
          keyboardShouldPersistTaps="always"
          keyboardDismissMode="on-drag"
          renderItem={({ item: product, index }) => (
            <Pressable
              key={product.id}
              style={[
                styles.productCard,
                index % 2 === 0 ? { marginRight: 12 } : null,
              ]}
              onPress={() => handleProductPress(product)}
            >
              <Image source={{ uri: product.image }} style={styles.productImage} />
              <View style={styles.ratingBadge}>
                <Star size={12} color="#FBBF24" fill="#FBBF24" />
                <Text style={styles.ratingText}>{product.rating}</Text>
              </View>
              <View style={styles.productInfo}>
                <Text style={styles.productName}>{product.name}</Text>
                <Text style={styles.productType}>{product.type}</Text>
                <View style={styles.productFooter}>
                  <Text style={styles.productPrice}>₨{product.price}</Text>
                  <Pressable 
                    style={styles.addButton}
                    onPress={() => handleAddToCart(product)}
                  >
                    <Plus size={16} color="white" />
                  </Pressable>
                </View>
              </View>
            </Pressable>
          )}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={renderHeader}
        />
      )}
    </View>
  );
}