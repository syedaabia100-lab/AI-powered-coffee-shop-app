// Firebase Setup Script
// This script helps initialize your Firebase project with sample data

import { initializeApp } from 'firebase/app';
import { getFirestore, doc, setDoc, collection } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: "AIzaSyDyNm14ice206JhwUFuZj9z6yiPQQ1GnZk",
  authDomain: "ai-powered-coffee-shop-app.firebaseapp.com",
  projectId: "ai-powered-coffee-shop-app",
  storageBucket: "ai-powered-coffee-shop-app.firebasestorage.app",
  messagingSenderId: "607518552005",
  appId: "1:607518552005:web:f40538160e245f08e3a5ac",
  measurementId: "G-C1X8ZT6DP6"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

// Sample coffee products data
const sampleProducts = [
  {
    id: "1",
    name: "Espresso",
    type: "Coffee",
    price: 3.50,
    rating: 4.5,
    reviews: 120,
    category: "Hot Drinks",
    image: "https://images.unsplash.com/photo-1509042239860-f550ce710b93",
    description: "Strong, concentrated coffee served in small cups"
  },
  {
    id: "2",
    name: "Cappuccino",
    type: "Coffee",
    price: 4.50,
    rating: 4.7,
    reviews: 89,
    category: "Hot Drinks",
    image: "https://images.unsplash.com/photo-1578314674380-1fafbe9e3530",
    description: "Espresso topped with foamy milk and steamed milk"
  },
  {
    id: "3",
    name: "Latte",
    type: "Coffee",
    price: 4.00,
    rating: 4.6,
    reviews: 156,
    category: "Hot Drinks",
    image: "https://images.unsplash.com/photo-1655933143757-cb624d6ba031",
    description: "Smooth espresso with steamed milk and a light layer of foam"
  },
  {
    id: "4",
    name: "Americano",
    type: "Coffee",
    price: 3.00,
    rating: 4.3,
    reviews: 95,
    category: "Hot Drinks",
    image: "https://images.unsplash.com/photo-1559056199-641a0ac8b55e",
    description: "Espresso diluted with hot water for a milder taste"
  },
  {
    id: "5",
    name: "Mocha",
    type: "Coffee",
    price: 5.00,
    rating: 4.8,
    reviews: 67,
    category: "Hot Drinks",
    image: "https://images.unsplash.com/photo-1578314674380-1fafbe9e3530",
    description: "Espresso with chocolate and steamed milk"
  },
  {
    id: "6",
    name: "Iced Coffee",
    type: "Coffee",
    price: 4.50,
    rating: 4.4,
    reviews: 78,
    category: "Cold Drinks",
    image: "https://images.unsplash.com/photo-1461023058943-07fcbe16d735",
    description: "Chilled coffee served over ice"
  },
  {
    id: "7",
    name: "Green Tea",
    type: "Tea",
    price: 3.00,
    rating: 4.2,
    reviews: 45,
    category: "Hot Drinks",
    image: "https://images.unsplash.com/photo-1556909114-f6e7ad7d3136",
    description: "Refreshing green tea with natural antioxidants"
  },
  {
    id: "8",
    name: "Chai Latte",
    type: "Tea",
    price: 4.50,
    rating: 4.6,
    reviews: 89,
    category: "Hot Drinks",
    image: "https://images.unsplash.com/photo-1544787219-7f47ccb76574",
    description: "Spiced tea with steamed milk and honey"
  }
];

// Function to add sample products to Firestore
async function addSampleProducts() {
  console.log('Adding sample products to Firebase...');
  
  try {
    for (const product of sampleProducts) {
      await setDoc(doc(db, 'products', product.id), product);
      console.log(`Added product: ${product.name}`);
    }
    console.log('✅ All sample products added successfully!');
  } catch (error) {
    console.error('❌ Error adding products:', error);
  }
}

// Function to create Firestore security rules
function getFirestoreRules() {
  return `
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    // Users can only access their own data
    match /users/{userId} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
    
    // Products can be read by anyone, but only authenticated users can write
    match /products/{productId} {
      allow read: if true;
      allow write: if request.auth != null;
    }
    
    // Orders can only be accessed by the user who created them
    match /orders/{orderId} {
      // Allow create if the userId in the request matches the authenticated user
      allow create: if request.auth != null && 
        request.resource.data.userId == request.auth.uid;
      // Allow read, update, delete if the document's userId matches the authenticated user
      allow read, update, delete: if request.auth != null && 
        resource.data.userId == request.auth.uid;
    }
    
    // Chat sessions can only be accessed by the user who created them
    match /chat_sessions/{sessionId} {
      // Allow create if the userId in the request matches the authenticated user
      allow create: if request.auth != null && 
        request.resource.data.userId == request.auth.uid;
      // Allow read, update, delete if the document's userId matches the authenticated user
      allow read, update, delete: if request.auth != null && 
        resource.data.userId == request.auth.uid;
    }
  }
}
  `.trim();
}

// Function to create Storage security rules
function getStorageRules() {
  return `
rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    // Allow authenticated users to upload images
    match /images/{allPaths=**} {
      allow read: if true;
      allow write: if request.auth != null;
    }
    
    // Allow authenticated users to upload profile pictures
    match /profiles/{userId}/{allPaths=**} {
      allow read: if true;
      allow write: if request.auth != null && request.auth.uid == userId;
    }
  }
}
  `.trim();
}

// Main setup function
async function setupFirebase() {
  console.log('🚀 Setting up Firebase for Coffee Shop App...\n');
  
  // Add sample products
  await addSampleProducts();
  
  console.log('\n📋 Next Steps:');
  console.log('1. Go to Firebase Console: https://console.firebase.google.com/');
  console.log('2. Select your project: ai-powered-coffee-shop-app');
  console.log('3. Enable Authentication:');
  console.log('   - Go to Authentication > Sign-in method');
  console.log('   - Enable Email/Password authentication');
  console.log('4. Set up Firestore Database:');
  console.log('   - Go to Firestore Database');
  console.log('   - Create database in production mode');
  console.log('   - Apply the security rules below');
  
  console.log('\n💡 Storage Setup (Optional):');
  console.log('   - Firebase Storage requires Blaze plan (paid)');
  console.log('   - The app works perfectly without Storage');
  console.log('   - Uses Unsplash images as fallback');
  console.log('   - Only needed for custom image uploads');
  
  console.log('\n🔒 Firestore Security Rules:');
  console.log(getFirestoreRules());
  
  console.log('\n🔒 Storage Security Rules (Only if using Blaze plan):');
  console.log(getStorageRules());
  
  console.log('\n💰 Firebase Pricing:');
  console.log('   Free Plan (Spark): Perfect for development');
  console.log('   - Authentication: 10,000 users/month');
  console.log('   - Firestore: 1GB storage, 50K reads/day');
  console.log('   - No Storage (requires Blaze plan)');
  console.log('');
  console.log('   Paid Plan (Blaze): $0.026/GB/month for Storage');
  console.log('   - Pay-as-you-go pricing');
  console.log('   - Only needed for custom image uploads');
  
  console.log('\n✅ Firebase setup instructions completed!');
  console.log('🎉 Your app will work great with the free plan!');
}

// Export functions for use in other files
export { setupFirebase, addSampleProducts, getFirestoreRules, getStorageRules };

// Run setup if this file is executed directly
if (typeof window === 'undefined') {
  setupFirebase().catch(console.error);
}
