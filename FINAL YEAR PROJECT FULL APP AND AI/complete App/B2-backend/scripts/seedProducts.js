/*
  Seed Firestore `products` collection from `data/products.json`.

  Usage:
    1) Put your Firebase service account JSON on disk.
    2) Set env var GOOGLE_APPLICATION_CREDENTIALS to its absolute path.
    3) npm run seed:products
*/

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const admin = require('firebase-admin');

function initAdmin() {
  let credsPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!credsPath) {
    // Fallback to local file in project root
    const fallback = path.resolve(__dirname, '..', 'coffee-shop-app-firebase-ServiceAccount.json');
    if (fs.existsSync(fallback)) {
      console.warn('GOOGLE_APPLICATION_CREDENTIALS not set. Using fallback service account at:', fallback);
      credsPath = fallback;
    } else {
      console.error('ERROR: GOOGLE_APPLICATION_CREDENTIALS is not set and no fallback service account found.');
      console.error('Set it to the absolute path of your Firebase service account JSON, or place it at project root as coffee-shop-app-firebase-ServiceAccount.json');
      process.exit(1);
    }
  }
  let serviceAccount;
  try {
    const json = fs.readFileSync(credsPath, 'utf8');
    serviceAccount = JSON.parse(json);
  } catch (err) {
    console.error('Failed to read service account file:', err.message);
    process.exit(1);
  }

  try {
    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
      projectId: serviceAccount.project_id || process.env.FIREBASE_PROJECT_ID,
    });
  } catch (err) {
    if (!/already exists/.test(err.message)) {
      console.error('Failed to initialize Firebase Admin:', err.message);
      process.exit(1);
    }
  }
}

async function loadProductsJson() {
  const productsPath = path.resolve(__dirname, '..', 'data', 'products.json');
  if (!fs.existsSync(productsPath)) {
    throw new Error(`products.json not found at ${productsPath}`);
  }
  const raw = fs.readFileSync(productsPath, 'utf8');
  const data = JSON.parse(raw);
  if (!Array.isArray(data)) {
    throw new Error('products.json must be an array');
  }
  return data;
}

function normalizeProduct(p) {
  return {
    id: p.id !== undefined && p.id !== null ? String(p.id) : undefined,
    name: String(p.name || ''),
    type: String(p.type || ''),
    price: Number(p.price || 0),
    rating: Number(p.rating || 0),
    reviews: Number(p.reviews || 0),
    category: String(p.category || ''),
    image: String(p.image || ''),
  };
}

async function upsertProducts(products) {
  const db = admin.firestore();
  const batchSize = 400; // keep under 500 docs per batch

  for (let i = 0; i < products.length; i += batchSize) {
    const slice = products.slice(i, i + batchSize);
    const batch = db.batch();

    for (const original of slice) {
      const p = normalizeProduct(original);
      const docRef = p.id
        ? db.collection('products').doc(p.id)
        : db.collection('products').doc();
      const { id, ...data } = p; // store id in doc id, not field
      batch.set(docRef, data, { merge: true });
    }

    await batch.commit();
    console.log(`Committed batch ${Math.floor(i / batchSize) + 1} (${slice.length} docs)`);
  }
}

(async function main() {
  try {
    initAdmin();
    const products = await loadProductsJson();
    console.log(`Loaded ${products.length} products from data/products.json`);
    await upsertProducts(products);
    console.log('Seeding complete.');
    process.exit(0);
  } catch (err) {
    console.error('Seeding failed:', err);
    process.exit(1);
  }
})();
