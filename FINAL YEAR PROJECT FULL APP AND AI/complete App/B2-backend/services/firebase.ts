import { initializeApp } from 'firebase/app';
import { 
  getAuth, 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  User as FirebaseUser,
  updateProfile as updateFirebaseProfile
} from 'firebase/auth';
import { 
  getFirestore, 
  doc, 
  setDoc, 
  getDoc, 
  updateDoc, 
  collection, 
  query, 
  where, 
  getDocs,
  addDoc,
  deleteDoc,
  orderBy,
  limit,
  Timestamp
} from 'firebase/firestore';
import { getStorage as getFirebaseStorage, ref, uploadBytes, getDownloadURL, FirebaseStorage } from 'firebase/storage';
import { getAnalytics } from 'firebase/analytics';
import { User } from '../types/types';

// Firebase configuration from environment variables
const firebaseConfig = {
  apiKey: process.env.FIREBASE_API_KEY || "AIzaSyDyNm14ice206JhwUFuZj9z6yiPQQ1GnZk",
  authDomain: process.env.FIREBASE_AUTH_DOMAIN || "ai-powered-coffee-shop-app.firebaseapp.com",
  projectId: process.env.FIREBASE_PROJECT_ID || "ai-powered-coffee-shop-app",
  storageBucket: process.env.FIREBASE_STORAGE_BUCKET || "ai-powered-coffee-shop-app.firebasestorage.app",
  messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID || "607518552005",
  appId: process.env.FIREBASE_APP_ID || "1:607518552005:web:f40538160e245f08e3a5ac",
  measurementId: process.env.FIREBASE_MEASUREMENT_ID || "G-C1X8ZT6DP6"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Initialize Firebase services
export const auth = getAuth(app);
export const db = getFirestore(app);

// Initialize Storage only if available (requires Blaze plan)
let storage: FirebaseStorage | null = null;
try {
  storage = getFirebaseStorage(app);
} catch (error) {
  console.log('Firebase Storage not available (requires Blaze plan):', error);
}

// Initialize Analytics (only in web environment)
let analytics = null;
if (typeof window !== 'undefined') {
  try {
    analytics = getAnalytics(app);
  } catch (error) {
    console.log('Analytics not available:', error);
  }
}

// Authentication service
export class FirebaseAuthService {
  // Sign in with email and password
  static async signIn(email: string, password: string): Promise<{ user: User; token: string }> {
    try {
      console.log('🔥 Firebase signIn attempt for:', email);
      console.log('🔥 Firebase config check:', {
        apiKey: !!firebaseConfig.apiKey,
        authDomain: firebaseConfig.authDomain,
        projectId: firebaseConfig.projectId
      });
      
      const userCredential = await signInWithEmailAndPassword(auth, email, password);
      const firebaseUser = userCredential.user;
      console.log('🔥 Firebase user credential obtained:', !!firebaseUser);
      
      const token = await firebaseUser.getIdToken();
      console.log('🔥 Firebase token obtained:', !!token);
      
      // Create user data from Firebase Auth (skip Firestore for now)
      const userData = {
        id: firebaseUser.uid,
        name: firebaseUser.displayName || 'User',
        email: firebaseUser.email || '',
        favorites: []
      };
      console.log('🔥 User data created from Firebase Auth:', userData);
      
      return {
        user: userData,
        token
      };
    } catch (error: any) {
      console.error('🔥 Firebase signIn error:', {
        code: error?.code,
        message: error?.message,
        fullError: error
      });
      throw new Error(this.getAuthErrorMessage(error.code));
    }
  }

  // Create new user
  static async signUp(name: string, email: string, password: string): Promise<{ user: User; token: string }> {
    try {
      console.log('🔥 Firebase signUp attempt for:', email);
      const userCredential = await createUserWithEmailAndPassword(auth, email, password);
      const firebaseUser = userCredential.user;
      console.log('🔥 Firebase user created:', !!firebaseUser);
      
      // Update display name
      await updateFirebaseProfile(firebaseUser, { displayName: name });
      console.log('🔥 Display name updated');
      
      // Get token first to ensure auth is fully initialized
      const token = await firebaseUser.getIdToken();
      console.log('🔥 Token obtained for new user');
      
      // Wait a moment for auth state to propagate to Firestore
      await new Promise(resolve => setTimeout(resolve, 200));
      
      // Create user document in Firestore
      const userDocData = {
        id: firebaseUser.uid,
        name,
        email,
        favorites: [],
        loyaltyPoints: 0,
        points: 0, // Alias for compatibility
        visits: 0,
        role: 'customer',
        tier: 'Bronze',
        createdAt: Timestamp.now(),
      };
      
      const userDocRef = doc(db, 'users', firebaseUser.uid);
      
      try {
        await setDoc(userDocRef, userDocData);
        console.log('🔥 User document created in Firestore:', firebaseUser.uid);
        
        // Verify the document was created
        await new Promise(resolve => setTimeout(resolve, 100));
        const verifyDoc = await getDoc(userDocRef);
        if (verifyDoc.exists()) {
          console.log('✅ User document verified in Firestore');
        } else {
          console.error('❌ User document was not created despite no error');
          throw new Error('Document verification failed');
        }
      } catch (firestoreError: any) {
        console.error('🔥 Error creating user document in Firestore:', {
          code: firestoreError?.code,
          message: firestoreError?.message,
          stack: firestoreError?.stack,
          error: firestoreError
        });
        
        // Try again after a longer delay
        try {
          console.log('🔥 Retrying document creation after delay...');
          await new Promise(resolve => setTimeout(resolve, 1000));
          await setDoc(userDocRef, userDocData);
          const verifyDoc = await getDoc(userDocRef);
          if (verifyDoc.exists()) {
            console.log('✅ User document created on retry');
          } else {
            throw new Error('Retry verification failed');
          }
        } catch (retryError: any) {
          console.error('🔥 Retry also failed:', {
            code: retryError?.code,
            message: retryError?.message,
            error: retryError
          });
          // Document will be created later in UserContext if it doesn't exist
        }
      }
      
      // Create user data from Firebase Auth
      const userData: User = {
        id: firebaseUser.uid,
        name,
        email,
        favorites: [],
        loyaltyPoints: 0,
        role: 'customer'
      };
      console.log('🔥 User data created for registration:', userData);
      
      return {
        user: userData,
        token
      };
    } catch (error: any) {
      console.error('🔥 Firebase signUp error:', {
        code: error?.code,
        message: error?.message,
        fullError: error
      });
      throw new Error(this.getAuthErrorMessage(error.code));
    }
  }

  // Sign out
  static async signOut(): Promise<void> {
    try {
      await signOut(auth);
    } catch (error: any) {
      throw new Error('Failed to sign out');
    }
  }

  // Get current user
  static getCurrentUser(): FirebaseUser | null {
    return auth.currentUser;
  }

  // Listen to auth state changes
  static onAuthStateChange(callback: (user: FirebaseUser | null) => void) {
    return onAuthStateChanged(auth, callback);
  }

  // Get user data from Firestore
  static async getUserData(userId: string): Promise<User> {
    try {
      console.log('🔥 Getting user data for:', userId);
      const userDoc = await getDoc(doc(db, 'users', userId));
      if (userDoc.exists()) {
        const userData = userDoc.data() as User;
        console.log('🔥 User document found:', userData);
        return userData;
      } else {
        console.log('🔥 User document not found, will create default');
        throw new Error('User not found');
      }
    } catch (error: any) {
      console.error('🔥 getUserData error:', {
        message: error?.message,
        code: error?.code,
        fullError: error
      });
      throw new Error('Failed to get user data');
    }
  }

  // Create user document in Firestore
  static async createUserDocument(userId: string, userData: Partial<User> & { name: string; email: string }): Promise<void> {
    try {
      const userDocData = {
        id: userId,
        name: userData.name,
        email: userData.email,
        favorites: userData.favorites || [],
        loyaltyPoints: userData.loyaltyPoints || 0,
        points: userData.loyaltyPoints || 0, // Alias for compatibility
        visits: 0,
        role: userData.role || 'customer',
        tier: 'Bronze', // Default tier
        createdAt: Timestamp.now(),
      };
      
      await setDoc(doc(db, 'users', userId), userDocData);
      console.log('🔥 User document created in Firestore for:', userId);
    } catch (error: any) {
      console.error('🔥 Error creating user document:', error);
      throw new Error('Failed to create user document');
    }
  }

  // Update user profile
  static async updateUserProfile(userId: string, updates: { name?: string; email?: string }): Promise<User> {
    try {
      const userRef = doc(db, 'users', userId);
      await updateDoc(userRef, updates);
      
      // Get updated user data
      const updatedDoc = await getDoc(userRef);
      return updatedDoc.data() as User;
    } catch (error: any) {
      throw new Error('Failed to update user profile');
    }
  }

  // Helper method to get auth error messages
  private static getAuthErrorMessage(errorCode: string): string {
    switch (errorCode) {
      case 'auth/user-not-found':
        return 'No account found with this email address';
      case 'auth/wrong-password':
        return 'Incorrect password';
      case 'auth/email-already-in-use':
        return 'An account with this email already exists';
      case 'auth/weak-password':
        return 'Password should be at least 6 characters';
      case 'auth/invalid-email':
        return 'Invalid email address';
      default:
        return 'Authentication failed';
    }
  }
}

// Firestore service for data operations
export class FirestoreService {
  // Get user favorites
  static async getUserFavorites(userId: string): Promise<number[]> {
    try {
      const userDoc = await getDoc(doc(db, 'users', userId));
      if (userDoc.exists()) {
        return userDoc.data().favorites || [];
      }
      return [];
    } catch (error: any) {
      throw new Error('Failed to get favorites');
    }
  }

  // Add favorite
  static async addFavorite(userId: string, productId: number): Promise<void> {
    try {
      const userRef = doc(db, 'users', userId);
      const userDoc = await getDoc(userRef);
      
      if (userDoc.exists()) {
        const favorites = userDoc.data().favorites || [];
        if (!favorites.includes(productId)) {
          await updateDoc(userRef, {
            favorites: [...favorites, productId]
          });
        }
      }
    } catch (error: any) {
      throw new Error('Failed to add favorite');
    }
  }

  // Remove favorite
  static async removeFavorite(userId: string, productId: number): Promise<void> {
    try {
      const userRef = doc(db, 'users', userId);
      const userDoc = await getDoc(userRef);
      
      if (userDoc.exists()) {
        const favorites = userDoc.data().favorites || [];
        const updatedFavorites = favorites.filter((id: number) => id !== productId);
        
        await updateDoc(userRef, {
          favorites: updatedFavorites
        });
      }
    } catch (error: any) {
      throw new Error('Failed to remove favorite');
    }
  }

  // Create order
  static async createOrder(userId: string, orderData: any): Promise<string> {
    try {
      const orderRef = await addDoc(collection(db, 'orders'), {
        userId,
        ...orderData,
        createdAt: new Date(),
        status: 'pending'
      });
      return orderRef.id;
    } catch (error: any) {
      throw new Error('Failed to create order');
    }
  }

  // Get user orders
  static async getUserOrders(userId: string): Promise<any[]> {
    try {
      const ordersQuery = query(
        collection(db, 'orders'),
        where('userId', '==', userId),
        orderBy('createdAt', 'desc')
      );
      
      const querySnapshot = await getDocs(ordersQuery);
      return querySnapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));
    } catch (error: any) {
      throw new Error('Failed to get orders');
    }
  }

  // Get products
  static async getProducts(): Promise<any[]> {
    try {
      const productsQuery = query(collection(db, 'products'));
      const querySnapshot = await getDocs(productsQuery);
      return querySnapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));
    } catch (error: any) {
      console.error('🔥 Firestore getProducts error:', {
        message: error?.message,
        code: error?.code,
        fullError: error
      });
      throw new Error('Failed to get products');
    }
  }

  // Get product by ID
  static async getProductById(productId: string): Promise<any> {
    try {
      const productDoc = await getDoc(doc(db, 'products', productId));
      if (productDoc.exists()) {
        return {
          id: productDoc.id,
          ...productDoc.data()
        };
      } else {
        throw new Error('Product not found');
      }
    } catch (error: any) {
      throw new Error('Failed to get product');
    }
  }
}

// Storage service for file uploads (optional - requires Blaze plan)
export class StorageService {
  // Check if storage is available
  static isStorageAvailable(): boolean {
    return storage !== null;
  }

  // Upload image (with fallback)
  static async uploadImage(file: File, path: string): Promise<string> {
    if (!storage) {
      // Fallback: return a placeholder image URL
      console.warn('Firebase Storage not available. Using placeholder image.');
      return 'https://via.placeholder.com/300x300?text=Image+Not+Available';
    }

    try {
      const storageRef = ref(storage, path);
      await uploadBytes(storageRef, file);
      const downloadURL = await getDownloadURL(storageRef);
      return downloadURL;
    } catch (error: any) {
      console.error('Storage upload failed:', error);
      // Fallback: return a placeholder image URL
      return 'https://via.placeholder.com/300x300?text=Upload+Failed';
    }
  }

  // Get download URL (with fallback)
  static async getDownloadURL(path: string): Promise<string> {
    if (!storage) {
      console.warn('Firebase Storage not available. Using placeholder image.');
      return 'https://via.placeholder.com/300x300?text=Image+Not+Available';
    }

    try {
      const storageRef = ref(storage, path);
      return await getDownloadURL(storageRef);
    } catch (error: any) {
      console.error('Storage download failed:', error);
      return 'https://via.placeholder.com/300x300?text=Image+Not+Found';
    }
  }

  // Get storage status
  static getStorageStatus(): { available: boolean; message: string } {
    if (storage) {
      return {
        available: true,
        message: 'Firebase Storage is available'
      };
    } else {
      return {
        available: false,
        message: 'Firebase Storage requires Blaze plan (paid). Using fallback images.'
      };
    }
  }
}

export default app;
