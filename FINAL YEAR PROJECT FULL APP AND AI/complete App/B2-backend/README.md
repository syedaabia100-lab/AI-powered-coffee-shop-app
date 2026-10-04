# Blissful Coffee - AI-Powered Coffee Shop App

A full-stack React Native application with AI-powered chat functionality for a coffee shop, featuring Firebase authentication, Pinecone vector search, and Python backend with multiple AI agents.

## 🏗️ Architecture

- **Frontend**: React Native with Expo
- **Backend**: Python FastAPI with AI agents
- **Database**: Firebase Firestore
- **Authentication**: Firebase Auth
- **Vector Search**: Pinecone
- **AI**: OpenAI GPT models via RunPod

## 🚀 Quick Start

### Prerequisites

- Node.js 18+
- Python 3.8+
- Expo CLI
- Firebase project
- Pinecone account (optional)
- RunPod account (optional)

### 1. Environment Setup

```bash
# Clone and navigate to project
cd B2-backend

# Copy environment template
cp env.example .env

# Install frontend dependencies
npm install

# Install Python dependencies
cd python_code/api
pip install -r requirements.txt
cd ../..
```

### 2. Configure Environment Variables

Edit `.env` file with your credentials:

```env
# Firebase Configuration (Required)
FIREBASE_API_KEY=your-firebase-api-key
FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
FIREBASE_PROJECT_ID=your-project-id
FIREBASE_STORAGE_BUCKET=your-project.firebasestorage.app
FIREBASE_MESSAGING_SENDER_ID=your-sender-id
FIREBASE_APP_ID=your-app-id
FIREBASE_MEASUREMENT_ID=your-measurement-id

# API Configuration
API_BASE_URL=http://localhost:8000
API_TIMEOUT=30000

# Optional: Pinecone (for vector search)
PINECONE_API_KEY=your-pinecone-api-key
PINECONE_INDEX_NAME=coffee-shop-index

# Optional: RunPod (for AI agents)
RUNPOD_API_URL=https://your-endpoint.runpod.net
RUNPOD_API_KEY=your-runpod-api-key
```

### 3. Firebase Setup

1. Create a Firebase project at [Firebase Console](https://console.firebase.google.com)
2. Enable Authentication (Email/Password)
3. Create Firestore database
4. Add your app configuration to `.env`

### 4. Run the Application

#### Start Frontend (React Native)
```bash
npm run dev
# or
expo start
```

#### Start Backend (Python API)
```bash
cd python_code/api
python start_server.py --mode fastapi
```

## 📱 Features

### Frontend Features
- **Authentication**: Login/Register with Firebase
- **Product Catalog**: Browse coffee and pastries
- **AI Chat**: Intelligent conversation with coffee shop assistant
- **Favorites**: Save favorite products
- **Orders**: Place and track orders
- **Profile Management**: Update user information

### Backend Features
- **AI Agents**: Multiple specialized agents for different tasks
  - Guard Agent: Content filtering
  - Classification Agent: Intent recognition
  - Details Agent: Product information
  - Order Taking Agent: Order processing
  - Recommendation Agent: Product suggestions
- **Vector Search**: Pinecone integration for semantic search
- **Firebase Integration**: User management and data storage
- **RESTful API**: Comprehensive endpoints for all features

## 🛠️ Development

### Project Structure

```
B2-backend/
├── app/                    # React Native screens
│   ├── (tabs)/            # Tab navigation screens
│   ├── _layout.tsx        # Root layout with error boundary
│   └── index.tsx          # App entry point
├── components/            # Reusable UI components
│   └── ErrorBoundary.tsx  # Error handling component
├── contexts/              # React contexts
│   └── UserContext.tsx    # User authentication state
├── hooks/                 # Custom React hooks
│   └── useFrameworkReady.ts # Platform-aware initialization
├── services/              # API and external services
│   ├── api.ts            # API client
│   ├── firebase.ts       # Firebase configuration
│   ├── chatService.ts    # Chat functionality
│   └── pinecone.ts       # Vector search
├── types/                 # TypeScript type definitions
├── utils/                 # Utility functions
│   └── envValidator.ts    # Environment validation
├── python_code/api/       # Python backend
│   ├── agents/           # AI agent implementations
│   ├── fastapi_app.py    # FastAPI application
│   ├── main.py           # RunPod serverless handler
│   └── start_server.py   # Development server
└── assets/               # Static assets
```

### Available Scripts

```bash
# Frontend
npm run dev          # Start Expo development server
npm run build:web    # Build for web
npm run lint         # Run ESLint

# Backend
cd python_code/api
python start_server.py --mode fastapi    # Development server
python start_server.py --mode runpod     # Production serverless
```

### Environment Validation

The app includes automatic environment validation:

```typescript
import { logEnvironmentStatus } from './utils/envValidator';

// Call during app initialization
logEnvironmentStatus();
```

## 🔧 Configuration

### Firebase Security Rules

```javascript
// Firestore Rules
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{userId} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
    match /products/{productId} {
      allow read: if true;
      allow write: if false; // Admin only
    }
    match /orders/{orderId} {
      allow read, write: if request.auth != null && 
        request.auth.uid == resource.data.userId;
    }
  }
}
```

### Pinecone Index Setup

```python
# Create index with 384 dimensions (adjust based on your embedding model)
import pinecone

pinecone.init(api_key="your-api-key", environment="your-env")
pinecone.create_index("coffee-shop-index", dimension=384, metric="cosine")
```

## 🚨 Troubleshooting

### Common Issues

1. **TypeScript Errors**
   - Ensure `nativewind-env.d.ts` exists
   - Check all imports are correct

2. **Firebase Connection Issues**
   - Verify all Firebase environment variables
   - Check Firebase project configuration

3. **Python Import Errors**
   - Ensure all agent files exist in `python_code/api/agents/`
   - Install all requirements: `pip install -r requirements.txt`

4. **Platform-Specific Issues**
   - The app uses platform detection for web-specific features
   - Test on both mobile and web platforms

### Error Handling

The app includes comprehensive error handling:
- React Error Boundaries for UI crashes
- Service-level error handling for API calls
- Environment validation on startup

## 📚 API Documentation

When running the FastAPI backend, visit:
- **API Docs**: http://localhost:8000/docs
- **Health Check**: http://localhost:8000/health

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests if applicable
5. Submit a pull request

## 📄 License

This project is licensed under the MIT License.

## 🆘 Support

For issues and questions:
1. Check the troubleshooting section
2. Review the existing documentation
3. Create an issue with detailed information about your problem
