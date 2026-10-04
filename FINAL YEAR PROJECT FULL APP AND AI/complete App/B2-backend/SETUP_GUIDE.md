# Quick Setup Guide

## 🚀 Get Started in 5 Minutes

### Step 1: Environment Setup
```bash
# Copy environment template
cp env.example .env

# Install dependencies
npm run setup
```

### Step 2: Configure Firebase
1. Go to [Firebase Console](https://console.firebase.google.com)
2. Create new project or use existing
3. Get your config from Project Settings > General > Your apps
4. Update `.env` with your Firebase credentials:

```env
FIREBASE_API_KEY=your-api-key-here
FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
FIREBASE_PROJECT_ID=your-project-id
FIREBASE_STORAGE_BUCKET=your-project.firebasestorage.app
FIREBASE_MESSAGING_SENDER_ID=123456789
FIREBASE_APP_ID=1:123456789:web:abcdef123456
```

### Step 3: Enable Firebase Services
1. **Authentication**: Go to Authentication > Sign-in method > Enable Email/Password
2. **Firestore**: Go to Firestore Database > Create database > Start in test mode

### Step 4: Run the App
```bash
# Terminal 1: Start frontend
npm run dev

# Terminal 2: Start backend (optional for basic features)
npm run backend
```

### Step 5: Test the App
- Scan QR code with Expo Go app on your phone
- Or press 'w' to open in web browser
- Create an account and start exploring!

## 🔧 Optional: AI Features Setup

For full AI chat functionality:

1. **Get RunPod Account**: Sign up at [RunPod.io](https://runpod.io)
2. **Deploy AI Model**: Use their serverless GPU instances
3. **Add to .env**:
```env
RUNPOD_API_URL=https://your-endpoint.runpod.net
RUNPOD_API_KEY=your-runpod-key
```

4. **Pinecone (Vector Search)**:
```env
PINECONE_API_KEY=your-pinecone-key
PINECONE_INDEX_NAME=coffee-shop-index
```

## ✅ Verification

Run environment validation:
```bash
npm run validate-env
```

You should see: `✅ Environment validation passed`

## 🆘 Need Help?

- Check the main [README.md](./README.md) for detailed documentation
- Common issues are covered in the troubleshooting section
- All features work without AI services (they'll show fallback responses)
