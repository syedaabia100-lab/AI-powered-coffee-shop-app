from fastapi import FastAPI, HTTPException, Depends, Header
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import List, Optional, Dict, Any
from contextlib import asynccontextmanager
import uvicorn
from agent_controller import AgentController
import json
import os
from dotenv import load_dotenv
import requests
import firebase_admin
from firebase_admin import credentials, firestore, auth
from pinecone import Pinecone, ServerlessSpec
import numpy as np
import random
from datetime import datetime

# Load environment variables
load_dotenv()

# --- Prompt engineering hooks (files + env) ---
PROMPTS_DIR = os.path.join(os.path.dirname(__file__), "..", "prompts")
PROMPTS_DIR = os.path.abspath(PROMPTS_DIR)

def _read_text_file(path: str) -> str:
    try:
        with open(path, "r", encoding="utf-8") as f:
            return f.read().strip()
    except Exception:
        return ""

# Load optional system prompt from file if provided; else fallback to env; else None
SYSTEM_PROMPT_FILE = os.getenv("RUNPOD_SYSTEM_PROMPT_FILE")
SYSTEM_PROMPT_TEXT = _read_text_file(SYSTEM_PROMPT_FILE) if SYSTEM_PROMPT_FILE else ""

# Load optional few-shots from file (default: python_code/prompts/fewshots.md)
DEFAULT_FEWSHOTS_PATH = os.path.join(PROMPTS_DIR, "fewshots.md")
FEWSHOTS_FILE = os.getenv("RUNPOD_FEWSHOTS_FILE", DEFAULT_FEWSHOTS_PATH)
FEWSHOTS_TEXT = _read_text_file(FEWSHOTS_FILE)

# Stop tokens (comma-separated list in env), default to 'User:'
def _load_stop_tokens() -> list[str]:
    raw = os.getenv("RUNPOD_STOP_TOKENS", "User:")
    parts = [p.strip() for p in raw.split(",")]
    return [p for p in parts if p]

RUNPOD_STOP_LIST = _load_stop_tokens()

# Optional server-side clamp for conciseness
def _clamp_response(text: str) -> str:
    try:
        if not text:
            return text
        clamp_enabled = os.getenv("RUNPOD_CLAMP", "1").lower() in ("1", "true", "yes")
        if not clamp_enabled:
            return text
        max_sentences = int(os.getenv("RUNPOD_CLAMP_SENTENCES", "2"))
        max_chars = int(os.getenv("RUNPOD_CLAMP_CHARS", "220"))

        # Basic sentence split
        import re
        sentences = re.split(r"(?<=[.!?])\s+", text.strip())
        clipped = " ".join(sentences[:max_sentences]).strip()
        if len(clipped) > max_chars:
            clipped = clipped[:max_chars].rstrip() + "…"
        return clipped
    except Exception:
        return text

def _tidy_response(text: str) -> str:
    """Tidy up minor truncations: close unmatched parentheses and ensure ending punctuation."""
    try:
        if not text:
            return text
        s = text.strip()
        # Close a lone opening parenthesis
        if s.count("(") > s.count(")"):
            s = s + ")"
        # Ensure ends with terminal punctuation
        if not s.endswith((".", "!", "?", "…")):
            s = s + "."
        return s
    except Exception:
        return text

# Initialize Firebase Admin SDK
try:
    cred = None
    
    # Method 1: Try FIREBASE_SERVICE_ACCOUNT_KEY environment variable (JSON string)
    raw_key = os.getenv("FIREBASE_SERVICE_ACCOUNT_KEY")
    if raw_key:
        try:
            # Allow value to be optionally wrapped in single/double quotes in .env
            s = raw_key.strip()
            if (s.startswith('"') and s.endswith('"')) or (s.startswith("'") and s.endswith("'")):
                s = s[1:-1]
            # Parse JSON
            cred_json = json.loads(s)
            cred = credentials.Certificate(cred_json)
            print("Firebase credentials loaded from FIREBASE_SERVICE_ACCOUNT_KEY environment variable")
        except Exception as parse_err:
            print(f"FIREBASE_SERVICE_ACCOUNT_KEY parse failed: {parse_err}")
    
    # Method 2: Try GOOGLE_APPLICATION_CREDENTIALS environment variable (file path)
    if not cred:
        creds_path = os.getenv("GOOGLE_APPLICATION_CREDENTIALS")
        if creds_path and os.path.exists(creds_path):
            try:
                cred = credentials.Certificate(creds_path)
                print(f"Firebase credentials loaded from GOOGLE_APPLICATION_CREDENTIALS: {creds_path}")
            except Exception as file_err:
                print(f"Failed to load credentials from {creds_path}: {file_err}")
    
    # Method 3: Try common local service account file locations
    if not cred:
        possible_paths = [
            os.path.join(os.path.dirname(__file__), "firebase-admin.json"),
            os.path.join(os.path.dirname(__file__), "..", "..", "coffee-shop-app-firebase-ServiceAccount.json"),
            os.path.join(os.path.dirname(__file__), "..", "firebase-admin.json"),
            "coffee-shop-app-firebase-ServiceAccount.json",
        ]
        for path in possible_paths:
            abs_path = os.path.abspath(path)
            if os.path.exists(abs_path):
                try:
                    cred = credentials.Certificate(abs_path)
                    print(f"Firebase credentials loaded from local file: {abs_path}")
                    break
                except Exception as file_err:
                    print(f"Failed to load credentials from {abs_path}: {file_err}")
    
    # Method 4: Fall back to Application Default Credentials (only works on GCP or with gcloud auth)
    if not cred:
        try:
            cred = credentials.ApplicationDefault()
            print("Firebase credentials loaded using Application Default Credentials")
        except Exception as adc_err:
            print(f"Application Default Credentials not available: {adc_err}")
            raise Exception("No Firebase credentials found. Please set FIREBASE_SERVICE_ACCOUNT_KEY, GOOGLE_APPLICATION_CREDENTIALS, or place a service account JSON file in the project.")
    
    if cred:
        firebase_admin.initialize_app(cred)
        db = firestore.client()
        print("Firebase Admin SDK initialized successfully")
    else:
        raise Exception("Failed to initialize Firebase credentials")
        
except Exception as e:
    print(f"Firebase initialization failed: {e}")
    print("Firebase features will be disabled. To enable Firebase:")
    print("1. Set FIREBASE_SERVICE_ACCOUNT_KEY environment variable with your service account JSON")
    print("2. Set GOOGLE_APPLICATION_CREDENTIALS to point to your service account JSON file")
    print("3. Place a service account JSON file named 'firebase-admin.json' in python_code/api/ or 'coffee-shop-app-firebase-ServiceAccount.json' in the project root")
    db = None

# Initialize Pinecone
try:
    pinecone_api_key = os.getenv("PINECONE_API_KEY")
    pinecone_index_name = os.getenv("PINECONE_INDEX_NAME", "coffee-shop-index")
    
    if pinecone_api_key:
        pc = Pinecone(api_key=pinecone_api_key)
        
        # Check if index exists, create if it doesn't
        existing_indexes = [idx.name for idx in pc.list_indexes()]
        
        if pinecone_index_name not in existing_indexes:
            # Create index if it doesn't exist
            # Use text-embedding-3-small dimension (1536) by default
            embedding_model = os.getenv("OPENAI_EMBEDDING_MODEL", "text-embedding-3-small")
            dimension_map = {
                "text-embedding-3-small": 1536,
                "text-embedding-3-large": 3072,
                "text-embedding-ada-002": 1536
            }
            dimension = dimension_map.get(embedding_model, 1536)
            pc.create_index(
                name=pinecone_index_name,
                dimension=dimension,
                metric="cosine",
                spec=ServerlessSpec(cloud="aws", region="us-east-1")
            )
        
        index = pc.Index(pinecone_index_name)
        print("Pinecone initialized successfully")
    else:
        index = None
        print("Pinecone not configured - missing API key")
except Exception as e:
    print(f"Pinecone initialization failed: {e}")
    index = None

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup
    print("🚀 Starting Coffee Shop AI API...")
    yield
    # Shutdown
    print("🛑 Shutting down Coffee Shop AI API...")

app = FastAPI(title="Coffee Shop AI API", version="1.0.0", lifespan=lifespan)

# Add CORS middleware for React Native
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # In production, specify your React Native app's origin
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Initialize the agent controller with Pinecone index
try:
    agent_controller = AgentController(pinecone_index=index)
    print("AgentController initialized successfully")
    
    # Sync products to Pinecone on startup (async, non-blocking)
    if index:
        try:
            from agents.embedding_recommendation_service import EmbeddingRecommendationService
            embedding_service = EmbeddingRecommendationService(pinecone_index=index)
            if embedding_service.pinecone_available:
                # Run sync in background (non-blocking)
                import threading
                def sync_products():
                    print("🔄 Starting product sync to Pinecone...")
                    result = embedding_service.sync_all_products_to_pinecone()
                    if result.get("success"):
                        print(f"✅ Product sync completed: {result.get('synced')} products synced, {result.get('failed')} failed")
                    else:
                        print(f"⚠️ Product sync failed: {result.get('error', 'Unknown error')}")
                
                sync_thread = threading.Thread(target=sync_products, daemon=True)
                sync_thread.start()
        except Exception as sync_error:
            print(f"⚠️ Product sync initialization failed: {sync_error}")
except Exception as e:
    print(f"AgentController initialization failed: {e}")
    agent_controller = None

# Pydantic models for request/response
class ChatMessage(BaseModel):
    role: str
    content: str
    timestamp: Optional[str] = None

class ChatRequest(BaseModel):
    messages: List[ChatMessage]
    userId: Optional[str] = None
    sessionId: Optional[str] = None

class ChatResponse(BaseModel):
    type: str  # "text" or "order"
    response: str
    items: Optional[List[str]] = None  # For order type
    agent: Optional[str] = None
    confidence: Optional[float] = None
    recommendations: Optional[List[Dict[str, Any]]] = None
    orderDetails: Optional[Dict[str, Any]] = None
    orderNumber: Optional[str] = None  # Order number/ticket number (e.g., "P-123")
    orderId: Optional[str] = None  # Firestore document ID
    orderError: Optional[str] = None  # Error message if order creation failed
    # New structured order format for frontend
    intent: Optional[str] = None  # "confirm_order", "place_order", "finalize_order", "checkout", "order_submitted", etc.
    order: Optional[Dict[str, Any]] = None  # Structured order object for frontend to save

class UserLogin(BaseModel):
    email: str
    password: str

class UserRegister(BaseModel):
    name: str
    email: str
    password: str

class UserUpdate(BaseModel):
    name: Optional[str] = None
    email: Optional[str] = None

class Product(BaseModel):
    id: int
    name: str
    type: str
    price: float
    rating: float
    reviews: int
    category: str
    image: str

class OrderItem(BaseModel):
    productId: int
    quantity: int
    customizations: Optional[Dict[str, Any]] = None

class OrderRequest(BaseModel):
    items: List[OrderItem]
    userId: str
    specialInstructions: Optional[str] = None
    choices: Optional[Dict[str, Any]] = None

class EmbeddingRequest(BaseModel):
    text: str
    metadata: Optional[Dict[str, Any]] = None

class SearchRequest(BaseModel):
    query: str
    category: Optional[str] = None
    topK: int = 10

# Helper function to verify Firebase token
async def verify_firebase_token(authorization: str | None = Header(default=None)):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Invalid authorization header")
    
    token = authorization.split(" ")[1]
    try:
        decoded_token = auth.verify_id_token(token)
        return decoded_token
    except Exception as e:
        raise HTTPException(status_code=401, detail="Invalid token")

# Helper function to create embeddings
def create_embedding(text: str) -> List[float]:
    """
    Create embeddings for text using a simple hash-based approach.
    In production, use a proper embedding model like OpenAI's text-embedding-ada-002
    """
    # Simple hash-based embedding (replace with proper model)
    words = text.lower().split()
    embedding = [0.0] * 384  # 384-dimensional vector
    
    for i, word in enumerate(words):
        hash_val = hash(word) % 1000
        embedding[i % 384] = (hash_val / 1000.0) - 0.5  # Normalize to [-0.5, 0.5]
    
    return embedding

def generate_order_number(service_type: str = "Pickup", format_type: str = "chat") -> str:
    """Generate a unique order number/ticket number
    
    Args:
        service_type: "Pickup" or "Delivery"
        format_type: "chat" for BC-XXXXX format, "legacy" for P-XXX format
    """
    if format_type == "chat":
        # BC-XXXXX format (5 digits) for chat orders
        number = random.randint(10000, 99999)
        return f"BC-{number}"
    else:
        # Legacy format
        prefix = "P" if service_type == "Pickup" else "D"
        number = random.randint(100, 999)
        return f"{prefix}-{number}"

def find_product_by_name(product_name: str, products: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """Find a product by name (case-insensitive partial match)"""
    product_name_lower = product_name.lower().strip()
    for product in products:
        name = product.get('name', '').lower().strip()
        if product_name_lower in name or name in product_name_lower:
            return product
    return None

def determine_order_intent(response_text: str, step_number: str) -> Optional[str]:
    """Determine the intent for order confirmation based on response and step number
    
    Returns one of: "confirm_order", "place_order", "finalize_order", "checkout", "order_submitted"
    Returns None if not a confirmed order
    """
    response_lower = response_text.lower()
    step_str = str(step_number).lower()
    
    # Step 6 means order is complete
    if "6" in step_str:
        # Check response text for specific keywords to determine intent
        if "checkout" in response_lower or "check out" in response_lower:
            return "checkout"
        elif "finalize" in response_lower or "final" in response_lower:
            return "finalize_order"
        elif "place" in response_lower and "order" in response_lower:
            return "place_order"
        elif "submitted" in response_lower:
            return "order_submitted"
        else:
            # Default to confirm_order for step 6
            return "confirm_order"
    
    # Check for confirmation keywords even if not step 6
    confirm_keywords = ["confirmed", "order number", "thank you", "ready", "total"]
    if any(keyword in response_lower for keyword in confirm_keywords):
        return "confirm_order"
    
    return None

async def create_chat_order(
    user_id: str,
    items: List[str],
    products: List[Dict[str, Any]],
    service_type: str = "Pickup",
    customer_name: str = "Guest",
    item_quantities: Optional[Dict[str, int]] = None
) -> Dict[str, Any]:
    """
    Create an order in Firestore from chat items.
    Returns order data with order number.
    
    Args:
        user_id: User ID
        items: List of item names
        products: List of product dictionaries
        service_type: "Pickup" or "Delivery"
        customer_name: Customer name
        item_quantities: Optional dict mapping item names to quantities
    """
    if not db:
        raise ValueError("Firebase not configured")
    
    if item_quantities is None:
        item_quantities = {}
    
    # Convert item names to order items with product details
    order_items = []
    total = 0
    
    for item_name in items:
        product = find_product_by_name(item_name, products)
        if product:
            product_id = product.get('id')
            price = product.get('price_pkr', product.get('price', 0))
            # Get quantity from item_quantities dict, default to 1
            quantity = item_quantities.get(item_name, 1)
            
            order_items.append({
                "productId": product_id,
                "name": product.get('name', item_name),
                "price": price,
                "quantity": quantity,
                "image": product.get('image', '')
            })
            total += price * quantity
    
    if not order_items:
        raise ValueError("No valid products found in order")
    
    # Generate order number
    ticket_number = generate_order_number(service_type)
    pickup_code = ''.join(random.choices('ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', k=4))
    eta_minutes = 10 if service_type == "Pickup" else 20
    
    # Create order document
    order_ref = db.collection('orders').document()
    timestamp = firestore.SERVER_TIMESTAMP
    
    order_data = {
        "id": order_ref.id,
        "ticketNumber": ticket_number,
        "userId": user_id,
        "customerName": customer_name,
        "serviceType": service_type,
        "paymentMethod": "Cash/Wallet",  # Default for chat orders
        "total": total,
        "discount": 0,
        "serviceCharge": 0,
        "status": "pending",
        "placedAt": timestamp,
        "createdAt": timestamp,
        "etaMinutes": eta_minutes,
        "pickupCode": pickup_code,
        "items": order_items,
        "notes": "Order placed via chat",
        "source": "chat"
    }
    
    order_ref.set(order_data)
    
    # Award loyalty points
    try:
        points_earned = int(total // 100)  # 1 point per 100 PKR
        user_ref = db.collection('users').document(user_id)
        
        user_doc_check = user_ref.get()
        if not user_doc_check.exists:
            user_ref.set({
                'name': customer_name,
                'points': 0,
                'totalSpent': 0,
                'ordersCount': 0,
                'createdAt': timestamp
            }, merge=True)
        
        user_ref.update({
            'points': firestore.Increment(points_earned),
            'totalSpent': firestore.Increment(total),
            'ordersCount': firestore.Increment(1),
            'lastOrderAt': timestamp
        })
    except Exception as e:
        print(f"Loyalty update failed for user {user_id}: {e}")
    
    return {
        "orderId": order_ref.id,
        "ticketNumber": ticket_number,
        "total": total,
        "items": order_items,
        "etaMinutes": eta_minutes,
        "pickupCode": pickup_code
    }

@app.get("/health")
async def health_check():
    """Health check endpoint"""
    firebase_status = "healthy" if db else "unhealthy"
    pinecone_status = "healthy" if index else "unhealthy"
    
    return {
        "status": "healthy", 
        "service": "Coffee Shop AI API",
        "firebase": firebase_status,
        "pinecone": pinecone_status
    }

@app.post("/chat", response_model=ChatResponse)
async def chat_endpoint(request: ChatRequest):
    """Main chat endpoint that routes to appropriate AI agents using OpenAI.
    Returns JSON format with type ('text' or 'order'), response, and items (for orders)."""
    try:
        # Convert Pydantic models to the format expected by agent_controller
        messages = [{"role": msg.role, "content": msg.content} for msg in request.messages]

        # Check if OpenAI is configured
        openai_key = os.getenv("OPENAI_API_KEY")
        if not openai_key:
            raise HTTPException(status_code=500, detail="OpenAI API key not configured. Set OPENAI_API_KEY in environment.")

        # Fallback path: no agent controller available (missing env/config)
        if agent_controller is None:
            # Use OpenAI directly for simple responses
            from openai import OpenAI
            client = OpenAI(api_key=openai_key)
            model_name = os.getenv("OPENAI_MODEL_NAME", "gpt-4o-mini")
            
            last_message = messages[-1]["content"].lower() if messages else ""
            
            # Detect order intent
            order_keywords = ["order", "want", "get", "buy", "take", "have", "i want to order", "i'd like"]
            is_order = any(keyword in last_message for keyword in order_keywords)
            
            # Load products from file for detection
            try:
                from agents.product_loader import load_products_from_file, get_product_names
                products_list = load_products_from_file()
                product_names = get_product_names(products_list)
                detected_items = [p for p in product_names if p.lower() in last_message.lower()]
            except Exception as e:
                print(f"Error loading products for detection: {e}")
                import traceback
                traceback.print_exc()
                # Fallback to basic list
                products = [
                    "Cappuccino", "Latte", "Espresso", "Croissant", "Chocolate Croissant",
                    "Almond Croissant", "Biscotti", "Scone", "Dark chocolate"
                ]
                detected_items = [p for p in products if p.lower() in last_message]
            
            if is_order and detected_items:
                return ChatResponse(
                    type="order",
                    response=f"Great! I've noted your order for {', '.join(detected_items)}.",
                    items=detected_items,
                    agent="fallback"
                )
            else:
                # Use OpenAI for response
                system_prompt = "You are a helpful coffee shop assistant. Answer concisely in 1-2 short sentences."
                chat_messages = [{"role": "system", "content": system_prompt}] + messages[-3:]
                
                try:
                    response = client.chat.completions.create(
                        model=model_name,
                        messages=chat_messages,
                        temperature=0.7,
                        max_tokens=200
                    )
                    text = response.choices[0].message.content
                    
                    return ChatResponse(
                        type="text",
                        response=text,
                        agent="fallback"
                    )
                except Exception as e:
                    # Fallback to simple responses
                    if "coffee" in last_message or "espresso" in last_message:
                        text = "I'd recommend our signature Espresso! It's bold and rich with a perfect crema."
                    elif "latte" in last_message or "milk" in last_message:
                        text = "Our Cappuccino and Iced Latte are very popular! Both have creamy milk foam."
                    elif "price" in last_message or "cost" in last_message:
                        text = "Our coffees range from $2.50 for Espresso to $4.25 for specialty drinks."
                    elif "hello" in last_message or "hi" in last_message:
                        text = "Hello! Welcome to Blissful Coffee! How can I help you today?"
                    else:
                        text = "I'm here to help with your coffee needs! What would you like to know about our menu?"
                    
                    return ChatResponse(
                        type="text",
                        response=text,
                        agent="fallback"
                    )

        # Primary path: use the full agent pipeline
        try:
            # Retrieve user order history from Firebase if user is authenticated
            # Make this fast and non-blocking - skip if it takes too long
            order_history = []
            order_history_details = []  # Store full order details for past order queries
            if request.userId and request.userId != "guest" and db:
                try:
                    # Fast query with timeout protection - limit to 5 most recent orders
                    # Wrap in thread with timeout to prevent hanging
                    import concurrent.futures
                    orders_ref = db.collection('orders')
                    docs = []
                    
                    def fetch_order_history():
                        try:
                            query = orders_ref.where('userId', '==', request.userId).order_by('createdAt', direction=firestore.Query.DESCENDING).limit(5)
                            return list(query.stream())
                        except Exception:
                            # Fallback: try without order_by
                            try:
                                query = orders_ref.where('userId', '==', request.userId).limit(5)
                                return list(query.stream())
                            except Exception:
                                return []
                    
                    # Run query with 5 second timeout
                    with concurrent.futures.ThreadPoolExecutor() as executor:
                        future = executor.submit(fetch_order_history)
                        try:
                            docs = future.result(timeout=5.0)
                        except concurrent.futures.TimeoutError:
                            print(f"⚠️ Order history query timed out after 5 seconds")
                            docs = []
                    
                    # Quick extraction
                    for doc in docs:
                        try:
                            data = doc.to_dict()
                            items = data.get('items', [])
                            ticket_number = data.get('ticketNumber', '')
                            total = data.get('total', 0)
                            created_at = data.get('createdAt')
                            
                            # Extract item names for order_history (used by recommendation agent)
                            # Orders are saved with "item" field, not "name" field
                            if items:
                                for item in items:
                                    if isinstance(item, dict):
                                        # Try both "item" and "name" fields for compatibility
                                        item_name = item.get('item', '') or item.get('name', '')
                                        if item_name:
                                            # Add item name multiple times based on quantity
                                            quantity = item.get('quantity', 1)
                                            for _ in range(quantity):
                                                order_history.append(item_name)
                            
                            # Store full order details for past order queries
                            if items:
                                order_details = {
                                    'ticketNumber': ticket_number,
                                    'items': [item.get('item', '') or item.get('name', '') for item in items if isinstance(item, dict) and (item.get('item') or item.get('name'))],
                                    'total': total,
                                    'createdAt': created_at
                                }
                                order_history_details.append(order_details)
                        except Exception as e:
                            print(f"Warning: Error processing order history: {e}")
                            continue
                            
                except Exception as history_error:
                    # Silently continue - order history is optional
                    print(f"Warning: Order history retrieval failed: {history_error}")
                    order_history = []
                    order_history_details = []
            
            # Extract current order items from recent conversation messages
            # This helps when user asks for recommendations right after ordering
            current_order_items_for_history = []
            try:
                # Look at recent assistant messages to find order items
                # Check last few messages for order information
                from agents.product_loader import load_products_from_file
                products_list = load_products_from_file()
                
                # Check last 3 messages (user and assistant pairs)
                for msg in messages[-6:]:  # Check last 6 messages (3 pairs)
                    if msg.get("role") == "assistant" and isinstance(msg.get("content"), str):
                        content = msg.get("content", "").lower()
                        # Look for order-related keywords
                        if any(keyword in content for keyword in ["order", "noted", "added", "confirmed"]):
                            # Extract product names from the message
                            for product in products_list:
                                product_name = product.get("name", "").lower()
                                if product_name in content and product_name not in [item.lower() for item in current_order_items_for_history]:
                                    current_order_items_for_history.append(product.get("name", ""))
                
                # Also check the current user message for items
                if messages and len(messages) > 0:
                    last_user_msg = messages[-1].get("content", "").lower()
                    for product in products_list:
                        product_name = product.get("name", "").lower()
                        if product_name in last_user_msg and product_name not in [item.lower() for item in current_order_items_for_history]:
                            current_order_items_for_history.append(product.get("name", ""))
                
                if current_order_items_for_history:
                    print(f"📝 Found current order items in conversation: {current_order_items_for_history}")
            except Exception as extract_error:
                print(f"⚠️ Error extracting current order from conversation: {extract_error}")
            
            # Include current order items in order history for recommendations
            # This ensures recent orders are considered even if not saved to Firebase yet
            enhanced_order_history = list(order_history)  # Copy existing history
            if current_order_items_for_history:
                # Add current order items to the beginning (most recent first)
                enhanced_order_history = current_order_items_for_history + enhanced_order_history
                print(f"📝 Enhanced order history with current order: {current_order_items_for_history}")
                print(f"   Full enhanced history (first 5): {enhanced_order_history[:5]}")
            
            # Call agent controller with timeout protection
            # If it takes too long, return a fallback response
            try:
                import asyncio
                # Run the agent controller in a thread pool to prevent blocking
                import concurrent.futures
                with concurrent.futures.ThreadPoolExecutor() as executor:
                    future = executor.submit(
                        agent_controller.get_response,
                        {
                            "input": {
                                "messages": messages
                            }
                        },
                        request.userId if request.userId != "guest" else None,
                        enhanced_order_history,
                        order_history_details
                    )
                    # Wait max 45 seconds for response (increased for stability with parallel execution)
                    response = future.result(timeout=45.0)
            except concurrent.futures.TimeoutError:
                print(f"⚠️ Agent controller call timed out after 45 seconds")
                # Return a simple fallback response
                response = {
                    "type": "text",
                    "response": "I'm having trouble processing your request right now. Please try again in a moment.",
                    "agent": "timeout_fallback"
                }
            except Exception as agent_timeout_error:
                print(f"⚠️ Agent controller call error: {agent_timeout_error}")
                # Return a simple fallback response
                response = {
                    "type": "text",
                    "response": "I'm having trouble processing your request right now. Please try again in a moment.",
                    "agent": "error_fallback"
                }
        except Exception as agent_error:
            import traceback
            print(f"❌ Agent controller error: {agent_error}")
            print(f"📋 Traceback:\n{traceback.format_exc()}")
            # Fallback to simple OpenAI response
            from openai import OpenAI
            client = OpenAI(api_key=openai_key)
            model_name = os.getenv("OPENAI_MODEL_NAME", "gpt-4o-mini")
            system_prompt = "You are a helpful coffee shop assistant. Answer concisely. Do NOT use markdown formatting (no **, no *, no #). Use plain text only."
            chat_messages = [{"role": "system", "content": system_prompt}] + messages[-3:]
            try:
                openai_response = client.chat.completions.create(
                    model=model_name,
                    messages=chat_messages,
                    temperature=0.7,
                    max_tokens=200
                )
                text = openai_response.choices[0].message.content
                # Strip markdown
                from agents.text_utils import strip_markdown
                text = strip_markdown(text)
                response = {
                    "type": "text",
                    "response": text,
                    "agent": "fallback"
                }
            except Exception as fallback_error:
                print(f"Fallback OpenAI error: {fallback_error}")
                response = {
                    "type": "text",
                    "response": "I'm having trouble processing your request right now. Please try again later.",
                    "agent": "fallback"
                }

        # Extract response data and format as JSON
        # The agent should return format: {"type": "text"/"order", "response": "...", "items": [...]}
        response_type = response.get("type", "text")
        response_text = response.get("response") or response.get("content", "")
        items = response.get("items", [])
        
        # Get current order items from response for recommendation enhancement
        current_order_items_for_recs = []
        if response_type == "order":
            if isinstance(response, dict):
                if response.get("order") and response.get("order").get("items"):
                    current_order_items_for_recs = [item.get("name", "") for item in response.get("order").get("items", []) if item.get("name")]
                elif response.get("items"):
                    current_order_items_for_recs = response.get("items", [])
                elif response.get("memory") and response.get("memory").get("order"):
                    agent_order = response.get("memory", {}).get("order", [])
                    current_order_items_for_recs = [item.get("item", "") for item in agent_order if isinstance(item, dict) and item.get("item")]
        
        # Enhance order history with current order for recommendations
        enhanced_order_history_for_recs = list(order_history)
        if current_order_items_for_recs:
            enhanced_order_history_for_recs = current_order_items_for_recs + enhanced_order_history_for_recs
            print(f"📝 For recommendations, using enhanced history with current order: {current_order_items_for_recs}")
        
        # Ensure response_text is not empty
        if not response_text or not response_text.strip():
            response_text = "I'm here to help! How can I assist you today?"
        
        # If agent returned old format, convert it
        if "type" not in response:
            # Check if it's an order based on content or memory
            if "memory" in response:
                memory = response.get("memory", {})
                order = memory.get("order", [])
                if order and len(order) > 0:
                    response_type = "order"
                    items = [item.get("item", "") for item in order if isinstance(item, dict) and item.get("item")]
                    # Extract response text if not already set
                    if not response_text or response_text == "I'm here to help! How can I assist you today?":
                        response_text = response.get("content", response.get("response", "I've noted your order."))
                else:
                    response_type = "text"
                    # Extract response text if not already set
                    if not response_text or response_text == "I'm here to help! How can I assist you today?":
                        response_text = response.get("content", response.get("response", "I'm here to help! How can I assist you today?"))
            else:
                # Extract response text if not already set
                if not response_text or response_text == "I'm here to help! How can I assist you today?":
                    response_text = response.get("content", response.get("response", "I'm here to help! How can I assist you today?"))
        
        # Build final JSON response
        # Ensure response_text is never empty
        if not response_text or not response_text.strip():
            response_text = "I'm here to help! How can I assist you today?"
        
        # Strip markdown formatting from response
        from agents.text_utils import strip_markdown
        response_text = strip_markdown(response_text)
        
        # Ensure response_text is not JSON (sometimes LLM returns JSON in response field)
        if response_text and (response_text.strip().startswith('{') or response_text.strip().startswith('[')):
            try:
                import json
                json.loads(response_text)
                # If it's valid JSON, generate a natural language response instead
                if isinstance(response, dict) and "memory" in response:
                    memory = response.get("memory", {})
                    order = memory.get("order", [])
                    if order and len(order) > 0:
                        item_names = [item.get("item", "") if isinstance(item, dict) else str(item) for item in order[:3]]
                        items_text = ', '.join(item_names)
                        if len(order) > 3:
                            items_text += f" and {len(order) - 3} more"
                        response_text = f"Perfect! I've added {items_text} to your order. Would you like anything else?"
                    else:
                        response_text = "I'd be happy to help you with your order! What would you like?"
                else:
                    response_text = "I've noted your order. Would you like to add anything else?"
            except (json.JSONDecodeError, ValueError):
                # Not valid JSON, keep as is
                pass
        
        # Get agent name safely
        agent_name = "unknown"
        if isinstance(response, dict):
            if "memory" in response and isinstance(response["memory"], dict):
                agent_name = response["memory"].get("agent", "unknown")
            elif "agent" in response:
                agent_name = response.get("agent", "unknown")
        
        result = {
            "type": response_type,
            "response": response_text,
            "agent": agent_name
        }
        
        # Check for order confirmation - check both response_type and memory
        # Also check if response has order items even if type is "text"
        is_confirmed_order = False
        order_intent = None
        step_number = ""
        agent_order = []
        
        if isinstance(response, dict) and "memory" in response:
            memory = response.get("memory", {})
            step_number = memory.get("step number", "")
            agent_order = memory.get("order", [])
            
            # Determine intent based on response and step number
            order_intent = determine_order_intent(response_text, step_number)
            is_confirmed_order = order_intent is not None
            
            # Also check if we have order items and step 6 (order complete)
            if not is_confirmed_order and agent_order and len(agent_order) > 0:
                if isinstance(step_number, str) and "6" in str(step_number):
                    is_confirmed_order = True
                    order_intent = "confirm_order"
                # Check response text for confirmation keywords
                elif any(keyword in response_text.lower() for keyword in ["confirmed", "order number", "thank you", "ready", "total"]):
                    is_confirmed_order = True
                    order_intent = "confirm_order"
        
        # Handle order responses - if type is "order" from agent, always treat as confirmed
        if response_type == "order":
            # ALWAYS try to extract items from agent_order if items list is empty
            # Use a set to track unique items to avoid duplicates
            unique_items = set()
            if items:
                unique_items = set(items)  # Start with existing items
            
            if not items or len(items) == 0:
                if agent_order and len(agent_order) > 0:
                    extracted_items = [item.get("item", "") for item in agent_order if isinstance(item, dict) and item.get("item")]
                    unique_items.update(extracted_items)
                    items = list(unique_items)
                    print(f"📦 Extracted {len(items)} unique items from agent_order: {items}")
                else:
                    # Try to get agent_order from memory if not already set
                    if isinstance(response, dict) and "memory" in response:
                        memory = response.get("memory", {})
                        if not agent_order:
                            agent_order = memory.get("order", [])
                        if agent_order and len(agent_order) > 0:
                            extracted_items = [item.get("item", "") for item in agent_order if isinstance(item, dict) and item.get("item")]
                            unique_items.update(extracted_items)
                            items = list(unique_items)
                            print(f"📦 Extracted {len(items)} unique items from memory.order: {items}")
            else:
                # Deduplicate existing items
                items = list(set(items))
                print(f"📦 Deduplicated items: {len(items)} unique items")
            
            # If type is "order" from agent, treat it as confirmed
            if not is_confirmed_order:
                is_confirmed_order = True
                if not order_intent:
                    order_intent = "confirm_order"  # Default to confirm_order
                print(f"🔧 Auto-confirmed order: type='order' detected, setting intent to '{order_intent}'")
            
            # Always set intent when type is "order", even if items are empty
            if order_intent:
                result["intent"] = order_intent
                print(f"✅ Intent set: {order_intent}")
            
            # Set items if we have them (already deduplicated above)
            if items:
                result["items"] = items
                print(f"📦 Set result.items: {len(items)} unique items: {items[:10] if len(items) > 10 else items}")
            else:
                print(f"⚠️ No items found even after extraction attempts")
            
            result["type"] = "order"  # Ensure type is set to "order"
            
            # Pass through orderNumber from agent response if it exists
            if isinstance(response, dict) and "orderNumber" in response:
                result["orderNumber"] = response.get("orderNumber")
                print(f"🔢 Passed through orderNumber from agent: {result['orderNumber']}")
            elif isinstance(response, dict) and "memory" in response:
                memory = response.get("memory", {})
                if "order_number" in memory:
                    result["orderNumber"] = memory.get("order_number")
                    print(f"🔢 Passed through orderNumber from memory: {result['orderNumber']}")
            
            # Generate orderNumber if missing (for type='order' or intent='confirm_order')
            if result.get("type") == "order" and not result.get("orderNumber"):
                try:
                    from agents.utils import generate_unique_order_number
                    generated_order_number = generate_unique_order_number()
                    result["orderNumber"] = generated_order_number
                    print(f"🔢 Generated orderNumber for order: {generated_order_number}")
                except Exception as gen_error:
                    print(f"❌ Failed to generate orderNumber: {gen_error}")
            
            # IMMEDIATE SAVE: Try to save right away when order is detected (type='order' and has orderNumber)
            # This ensures the order is saved even if the structured order building fails
            # Get order number from result or response
            immediate_order_number = result.get("orderNumber")
            if not immediate_order_number and isinstance(response, dict):
                immediate_order_number = response.get("orderNumber") or response.get("order_number")
                if not immediate_order_number and "memory" in response:
                    immediate_order_number = response.get("memory", {}).get("order_number")
                if immediate_order_number:
                    result["orderNumber"] = immediate_order_number
                    print(f"🔢 IMMEDIATE SAVE: Retrieved orderNumber from response: {immediate_order_number}")
            
            print(f"🔍 IMMEDIATE SAVE CHECK: response_type={response_type}, result.type={result.get('type')}, orderNumber={immediate_order_number}")
            # Check both response_type and result.get("type") to ensure we catch the order
            if (response_type == "order" or result.get("type") == "order") and immediate_order_number:
                print(f"✅ IMMEDIATE SAVE: Condition met, proceeding with save...")
                try:
                    from agents.firestore_utils import save_order_to_firestore
                    immediate_user_id = request.userId if (request.userId and request.userId != "guest") else "guest"
                    
                    # Get items from agent_order or items list, deduplicate and aggregate quantities
                    immediate_items = []
                    item_quantity_map = {}  # Track quantities per item
                    
                    # ONLY use items from the CURRENT response, not from previous conversation history
                    # This prevents old items from being included in new orders
                    if isinstance(response, dict) and "memory" in response:
                        agent_order_items = response.get("memory", {}).get("order", [])
                        # Only use items if they're from the current order (check if they match the current user message)
                        # For now, use all items from memory but log them
                        print(f"📦 IMMEDIATE SAVE: Found {len(agent_order_items)} items in agent_order from memory")
                        # Aggregate quantities from agent_order
                        for order_item in agent_order_items:
                            if isinstance(order_item, dict):
                                item_name = order_item.get("item", "")
                                if item_name:
                                    quantity = order_item.get("quantity", 1)
                                    price = order_item.get("price", 0)
                                    if item_name in item_quantity_map:
                                        item_quantity_map[item_name]["quantity"] += quantity
                                    else:
                                        item_quantity_map[item_name] = {
                                            "item": item_name,
                                            "quantity": quantity,
                                            "price": price
                                        }
                        print(f"📦 IMMEDIATE SAVE: Aggregated items: {list(item_quantity_map.keys())}")
                    
                    # If no items from memory, build from items list (deduplicate and count)
                    if not item_quantity_map and items:
                        # Count occurrences of each item
                        item_counts = {}
                        for item_name in items:
                            item_counts[item_name] = item_counts.get(item_name, 0) + 1
                        
                        # Build items list from product names with quantities
                        from agents.product_loader import load_products_from_file
                        products_list = load_products_from_file()
                        for item_name, quantity in item_counts.items():
                            product = find_product_by_name(item_name, products_list)
                            if product:
                                item_quantity_map[item_name] = {
                                    "item": product.get("name", item_name),
                                    "quantity": quantity,
                                    "price": product.get("price_pkr", product.get("price", 0))
                                }
                    
                    # Convert map to list
                    immediate_items = list(item_quantity_map.values())
                    
                    # Use placeholder if still no items
                    if not immediate_items or len(immediate_items) == 0:
                        immediate_items = [{"item": "Order confirmed but items not captured", "quantity": 0, "price": 0}]
                    
                    print(f"🔄 IMMEDIATE SAVE: Attempting to save order {immediate_order_number} immediately")
                    print(f"   User ID: {immediate_user_id}, Items: {len(immediate_items)}")
                    items_preview = [f"{item.get('item', '')} x{item.get('quantity', 0)}" for item in immediate_items[:5]]
                    print(f"   Items detail: {items_preview}")
                    print(f"   Order Number: {immediate_order_number}")
                    
                    try:
                        immediate_save_result = save_order_to_firestore(immediate_user_id, immediate_order_number, immediate_items)
                        if immediate_save_result:
                            print(f"✅ IMMEDIATE SAVE: Order saved successfully to Firestore: {immediate_order_number}")
                            result["orderId"] = f"immediate_{immediate_order_number}"
                        else:
                            print(f"❌ IMMEDIATE SAVE: Order save failed: {immediate_order_number}")
                            print(f"   Check Firebase connection and credentials")
                            print(f"   User ID: {immediate_user_id}, Order Number: {immediate_order_number}")
                    except Exception as save_ex:
                        print(f"❌ IMMEDIATE SAVE: Exception during save: {save_ex}")
                        import traceback
                        traceback.print_exc()
                except Exception as immediate_error:
                    print(f"❌ IMMEDIATE SAVE: Exception during save: {immediate_error}")
                    import traceback
                    traceback.print_exc()
            
            # Debug logging
            print(f"🔍 Order detected: type={response_type}, step={step_number}, intent={order_intent}, items={len(items) if items else 0}, is_confirmed={is_confirmed_order}, userId={request.userId}, orderNumber={result.get('orderNumber')}")
        
        # Also handle confirmed orders from memory (legacy path)
        elif is_confirmed_order and agent_order:
            if not items and agent_order:
                # Extract items from agent_order if not already extracted
                items = [item.get("item", "") for item in agent_order if isinstance(item, dict) and item.get("item")]
            
            if items:
                result["items"] = items
                result["type"] = "order"  # Ensure type is set to "order"
                
                # Always set intent when we have an order, even if user is guest
                # Frontend can decide whether to save guest orders
                if order_intent:
                    result["intent"] = order_intent
                    print(f"✅ Intent set: {order_intent}")
                
                # Debug logging
                print(f"🔍 Order detected: type={response_type}, step={step_number}, intent={order_intent}, items={len(items)}, is_confirmed={is_confirmed_order}, userId={request.userId}")
            
            # Build structured order response for frontend to save
            # Build for confirmed orders (both authenticated and guest users)
            # Frontend will handle saving appropriately
            # ALWAYS build structured order when type is "order" or is_confirmed_order is True
            if is_confirmed_order or response_type == "order":
                try:
                    # Load products to match item names to product IDs
                    from agents.product_loader import load_products_from_file
                    products_list = load_products_from_file()
                    
                    # Extract order details with quantities if available from agent response
                    order_details = {}
                    # agent_order already extracted above, reuse it
                    if isinstance(response, dict) and "memory" in response:
                        memory = response.get("memory", {})
                        if not agent_order:  # Only get if not already set
                            agent_order = memory.get("order", [])
                        if agent_order:
                            # Create a map of item names to quantities
                            for order_item in agent_order:
                                if isinstance(order_item, dict):
                                    item_name = order_item.get("item", "")
                                    quantity = order_item.get("quanitity", order_item.get("quantity", 1))
                                    if item_name:
                                        order_details[item_name] = int(quantity) if quantity else 1
                    
                    # Build structured order items
                    structured_items = []
                    order_total = 0
                    
                    # If items list is empty but we have agent_order, extract items from agent_order
                    if not items and agent_order:
                        print(f"📦 No items in response, extracting from agent_order: {len(agent_order)} items")
                        extracted_items = set()
                        for order_item in agent_order:
                            if isinstance(order_item, dict):
                                item_name = order_item.get("item", "")
                                if item_name:
                                    extracted_items.add(item_name)
                        items = list(extracted_items)
                        print(f"📦 Extracted {len(items)} unique items from agent_order")
                    
                    # Deduplicate items before building structured items
                    items = list(dict.fromkeys(items))  # Preserves order while removing duplicates
                    
                    # Build structured items from items list (aggregate quantities)
                    item_quantities = {}  # Track quantities per item
                    for item_name in items:
                        # Count occurrences in the original items list (before deduplication)
                        item_quantities[item_name] = item_quantities.get(item_name, 0) + 1
                    
                    # Now build structured items with aggregated quantities
                    for item_name, quantity in item_quantities.items():
                        product = find_product_by_name(item_name, products_list)
                        if product:
                            product_id = product.get('id')
                            price = product.get('price_pkr', product.get('price', 0))
                            # Use quantity from order_details if available, otherwise use counted quantity
                            final_quantity = order_details.get(item_name, quantity)
                            item_total = price * final_quantity
                            order_total += item_total
                            
                            structured_items.append({
                                "id": str(product_id) if product_id else "",
                                "name": product.get('name', item_name),
                                "price": int(price),
                                "quantity": int(final_quantity),
                                "total": int(item_total)
                            })
                    
                    # If still no structured items but we have agent_order, try to build from agent_order directly
                    if len(structured_items) == 0 and agent_order:
                        print(f"📦 Building structured items directly from agent_order")
                        for order_item in agent_order:
                            if isinstance(order_item, dict):
                                item_name = order_item.get("item", "")
                                quantity = order_item.get("quantity", order_item.get("quanitity", 1))
                                price = order_item.get("price", 0)
                                
                                if item_name:
                                    product = find_product_by_name(item_name, products_list)
                                    if product:
                                        product_id = product.get('id')
                                        item_price = product.get('price_pkr', product.get('price', price))
                                        item_total = item_price * int(quantity)
                                        order_total += item_total
                                        
                                        structured_items.append({
                                            "id": str(product_id) if product_id else "",
                                            "name": product.get('name', item_name),
                                            "price": int(item_price),
                                            "quantity": int(quantity),
                                            "total": int(item_total)
                                        })
                                    elif price > 0:
                                        # Use price from order_item if product not found
                                        item_total = price * int(quantity)
                                        order_total += item_total
                                        structured_items.append({
                                            "id": "",
                                            "name": item_name,
                                            "price": int(price),
                                            "quantity": int(quantity),
                                            "total": int(item_total)
                                        })
                    
                    # Generate order number in BC-XXXXX format, or use from agent response if available
                    order_number = None
                    if isinstance(response, dict):
                        # Try to get orderNumber from agent response
                        order_number = response.get("orderNumber") or response.get("order_number")
                        if not order_number and "memory" in response:
                            order_number = response.get("memory", {}).get("order_number")
                    
                    # Generate new order number if not found
                    if not order_number:
                        order_number = generate_order_number(format_type="chat")
                        print(f"🔢 Generated new order number: {order_number}")
                    else:
                        print(f"🔢 Using order number from agent: {order_number}")
                    
                    # Get current timestamp
                    import time
                    timestamp = int(time.time())
                    
                    # Build structured order object
                    # Use userId from request, or "guest" if not provided/authenticated
                    order_user_id = request.userId if (request.userId and request.userId != "guest") else "guest"
                    structured_order = {
                        "userId": order_user_id,
                        "items": structured_items,
                        "suggestions": [],  # Empty array as specified
                        "orderTotal": int(order_total),
                        "orderNumber": order_number,
                        "timestamp": timestamp
                    }
                    
                    # Set intent to trigger frontend saving
                    # Valid intents: "confirm_order", "place_order", "finalize_order", "checkout", "order_submitted"
                    result["intent"] = order_intent or "confirm_order"  # Use determined intent or default
                    result["order"] = structured_order
                    
                    print(f"✅ Order structured and intent set: intent={result['intent']}, orderNumber={order_number}, userId={order_user_id}")
                    
                    # Also include legacy fields for backward compatibility
                    result["orderNumber"] = order_number
                    pickup_code = ''.join(random.choices('ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', k=4))
                    result["orderDetails"] = {
                        "total": order_total,
                        "etaMinutes": 10,  # Default for Pickup
                        "pickupCode": pickup_code
                    }
                    
                    # Update response text to include order number if not already present
                    original_response = result.get("response", "")
                    if "order number" not in original_response.lower() and order_number:
                        result["response"] = f"Order confirmed! Your order number is {order_number}. Total: PKR {order_total}. {original_response}"
                    
                    # ALSO save to Firestore as backup (frontend should also save, but backend ensures it's saved)
                    # Save even if structured_items is empty (to track the order attempt)
                    if db:
                        try:
                            # Convert structured order to Firestore format
                            firestore_order_items = []
                            for item in structured_items:
                                firestore_order_items.append({
                                    "productId": item.get("id", ""),
                                    "name": item.get("name", ""),
                                    "price": item.get("price", 0),
                                    "quantity": item.get("quantity", 1),
                                    "image": ""  # Can be added if available
                                })
                            
                            # If no items found, add a placeholder to track the order
                            if len(firestore_order_items) == 0:
                                print(f"⚠️ No structured items found, adding placeholder item for order tracking")
                                firestore_order_items.append({
                                    "productId": "",
                                    "name": "Order confirmed but items not captured",
                                    "price": 0,
                                    "quantity": 0,
                                    "image": ""
                                })
                            
                            # Get customer name
                            customer_name = "Guest"
                            try:
                                user_ref = db.collection('users').document(order_user_id)
                                user_doc = user_ref.get()
                                if user_doc.exists:
                                    user_data = user_doc.to_dict()
                                    customer_name = user_data.get('name', 'Guest')
                            except:
                                pass
                            
                            # Create order document in Firestore
                            order_ref = db.collection('orders').document()
                            firestore_timestamp = firestore.SERVER_TIMESTAMP
                            
                            firestore_order_data = {
                                "id": order_ref.id,
                                "ticketNumber": order_number,
                                "userId": order_user_id,
                                "customerName": customer_name,
                                "serviceType": "Pickup",
                                "paymentMethod": "Cash/Wallet",
                                "total": order_total,
                                "discount": 0,
                                "serviceCharge": 0,
                                "status": "pending",
                                "placedAt": firestore_timestamp,
                                "createdAt": firestore_timestamp,
                                "etaMinutes": 10,
                                "pickupCode": pickup_code,
                                "items": firestore_order_items,
                                "notes": "Order placed via chat",
                                "source": "chat"
                            }
                            
                            order_ref.set(firestore_order_data)
                            
                            # Award loyalty points
                            try:
                                points_earned = int(order_total // 100)  # 1 point per 100 PKR
                                user_ref = db.collection('users').document(order_user_id)
                                
                                user_doc = user_ref.get()
                                if not user_doc.exists:
                                    user_ref.set({
                                        'name': customer_name,
                                        'points': 0,
                                        'totalSpent': 0,
                                        'ordersCount': 0,
                                        'createdAt': firestore_timestamp
                                    }, merge=True)
                                
                                user_ref.update({
                                    'points': firestore.Increment(points_earned),
                                    'totalSpent': firestore.Increment(order_total),
                                    'ordersCount': firestore.Increment(1),
                                    'lastOrderAt': firestore_timestamp
                                })
                            except Exception as points_error:
                                print(f"Warning: Loyalty points update failed: {points_error}")
                            
                            result["orderId"] = order_ref.id
                            print(f"✅ Order saved to Firestore: {order_number} (ID: {order_ref.id}) for user {order_user_id}, Total: PKR {order_total}, Items: {len(firestore_order_items)}")
                            
                        except Exception as firestore_error:
                            # Log error but don't affect chat response
                            print(f"❌ Failed to save order to Firestore: {firestore_error}")
                            import traceback
                            traceback.print_exc()
                            # Still return structured order for frontend to save
                            print(f"⚠️ Chat response returned with structured order (frontend should save)")
                    
                    # ALWAYS try to save via agent's save_order_to_firestore as backup
                    # This ensures the order is saved even if fastapi_app save fails or items are empty
                    if order_number and isinstance(response, dict):
                        try:
                            from agents.firestore_utils import save_order_to_firestore
                            # Get order items from agent response
                            agent_order_to_save = []
                            if "memory" in response:
                                agent_order_to_save = response.get("memory", {}).get("order", [])
                            
                            # If no items, save placeholder
                            if not agent_order_to_save or len(agent_order_to_save) == 0:
                                print(f"⚠️ No items in agent_order, using placeholder for order {order_number}")
                                agent_order_to_save = [{"item": "Order confirmed but items not captured", "quantity": 0, "price": 0}]
                            
                            backup_user_id = request.userId if (request.userId and request.userId != "guest") else "guest"
                            print(f"🔄 Attempting backup save: order_number={order_number}, user_id={backup_user_id}, items={len(agent_order_to_save)}")
                            backup_save_result = save_order_to_firestore(backup_user_id, order_number, agent_order_to_save)
                            if backup_save_result:
                                print(f"✅ Backup order save successful via agent: {order_number}")
                            else:
                                print(f"⚠️ Backup order save failed via agent: {order_number}")
                        except Exception as backup_error:
                            print(f"⚠️ Backup order save exception: {backup_error}")
                            import traceback
                            traceback.print_exc()
                    
                    print(f"✅ Structured order response prepared: {order_number} for user {order_user_id}, Total: PKR {order_total}")
                    
                except Exception as order_error:
                    # Log error but don't affect chat response
                    print(f"❌ Failed to build structured order: {order_error}")
                    import traceback
                    traceback.print_exc()
                    # Still return the chat response normally
                    print(f"⚠️ Chat response returned despite order structure build failure")
        
        # FINAL FALLBACK: Always try to save when we have type='order'
        # This ensures the order is saved even if all other save attempts failed
        # Check both result and response for orderNumber
        order_number_final = result.get("orderNumber")
        if not order_number_final and isinstance(response, dict):
            order_number_final = response.get("orderNumber") or response.get("order_number")
            if not order_number_final and "memory" in response:
                order_number_final = response.get("memory", {}).get("order_number")
        
        # Generate order number if missing but we have type='order'
        if result.get("type") == "order" and not order_number_final:
            try:
                from agents.utils import generate_unique_order_number
                order_number_final = generate_unique_order_number()
                result["orderNumber"] = order_number_final
                print(f"🔢 FINAL FALLBACK: Generated order number: {order_number_final}")
            except Exception as gen_error:
                print(f"❌ FINAL FALLBACK: Failed to generate order number: {gen_error}")
        
        # FINAL FALLBACK SAVE: Save when we have type='order' and orderNumber
        print(f"🔍 FINAL FALLBACK CHECK: type={result.get('type')}, orderNumber_final={order_number_final}")
        if result.get("type") == "order" and order_number_final:
            print(f"✅ FINAL FALLBACK: Condition met, proceeding with save...")
            try:
                from agents.firestore_utils import save_order_to_firestore
                final_user_id = request.userId if (request.userId and request.userId != "guest") else "guest"
                
                # Get order items from response, deduplicate and aggregate quantities
                final_order_items = []
                item_quantity_map = {}
                
                if isinstance(response, dict) and "memory" in response:
                    agent_order_items = response.get("memory", {}).get("order", [])
                    # Aggregate quantities from agent_order
                    for order_item in agent_order_items:
                        if isinstance(order_item, dict):
                            item_name = order_item.get("item", "")
                            if item_name:
                                quantity = order_item.get("quantity", 1)
                                price = order_item.get("price", 0)
                                if item_name in item_quantity_map:
                                    item_quantity_map[item_name]["quantity"] += quantity
                                else:
                                    item_quantity_map[item_name] = {
                                        "item": item_name,
                                        "quantity": quantity,
                                        "price": price
                                    }
                
                # Convert map to list
                final_order_items = list(item_quantity_map.values())
                
                # If still no items, use placeholder
                if not final_order_items or len(final_order_items) == 0:
                    final_order_items = [{"item": "Order confirmed but items not captured", "quantity": 0, "price": 0}]
                
                print(f"🔄 FINAL FALLBACK: Attempting to save order {order_number_final} with {len(final_order_items)} items")
                final_items_preview = [f"{item.get('item', '')} x{item.get('quantity', 0)}" for item in final_order_items[:5]]
                print(f"   User ID: {final_user_id}, Items: {final_items_preview}")
                print(f"   Order Number: {order_number_final}")
                final_save_result = save_order_to_firestore(final_user_id, order_number_final, final_order_items)
                if final_save_result:
                    print(f"✅ FINAL FALLBACK: Order saved successfully: {order_number_final}")
                    result["orderId"] = f"backup_{order_number_final}"  # Mark as backup save
                else:
                    print(f"❌ FINAL FALLBACK: Order save failed: {order_number_final}")
                    print(f"   This might indicate a Firebase connection issue")
            except Exception as final_error:
                print(f"❌ FINAL FALLBACK: Exception during save: {final_error}")
                import traceback
                traceback.print_exc()
        elif result.get("type") == "order":
            print(f"⚠️ FINAL FALLBACK: type='order' but no orderNumber found. Result keys: {list(result.keys())}")
            print(f"   Result orderNumber: {result.get('orderNumber')}")
            if isinstance(response, dict):
                print(f"   Response keys: {list(response.keys())}")
                print(f"   Response orderNumber: {response.get('orderNumber')}")
                if "memory" in response:
                    print(f"   Memory keys: {list(response.get('memory', {}).keys())}")
                    print(f"   Memory order_number: {response.get('memory', {}).get('order_number')}")
            # Try to generate order number if missing and save
            if not result.get("orderNumber"):
                try:
                    from agents.utils import generate_unique_order_number
                    generated_order_number = generate_unique_order_number()
                    result["orderNumber"] = generated_order_number
                    order_number_final = generated_order_number
                    print(f"🔢 FINAL FALLBACK: Generated missing order number: {generated_order_number}")
                    # Try to save again with the generated number
                    try:
                        from agents.firestore_utils import save_order_to_firestore
                        final_user_id = request.userId if (request.userId and request.userId != "guest") else "guest"
                        final_order_items = [{"item": "Order confirmed but items not captured", "quantity": 0, "price": 0}]
                        if isinstance(response, dict) and "memory" in response:
                            agent_order_items = response.get("memory", {}).get("order", [])
                            if agent_order_items:
                                final_order_items = agent_order_items
                        print(f"🔄 FINAL FALLBACK RETRY: Attempting to save order {order_number_final}")
                        final_save_result = save_order_to_firestore(final_user_id, order_number_final, final_order_items)
                        if final_save_result:
                            print(f"✅ FINAL FALLBACK RETRY: Order saved successfully: {order_number_final}")
                        else:
                            print(f"❌ FINAL FALLBACK RETRY: Order save failed: {order_number_final}")
                    except Exception as retry_error:
                        print(f"❌ FINAL FALLBACK RETRY: Exception: {retry_error}")
                        import traceback
                        traceback.print_exc()
                except Exception as gen_error:
                    print(f"❌ FINAL FALLBACK: Failed to generate order number: {gen_error}")
        
        # Check if user is asking for menu - always show recommendations for menu requests
        last_message = messages[-1]["content"].lower() if messages else ""
        menu_keywords = ["menu", "show menu", "see menu", "what do you have", "what's on the menu", "list menu", "display menu", "show me the menu", "recommend", "suggest", "recommendations", "suggestions"]
        is_menu_request = any(keyword in last_message for keyword in menu_keywords)
        
        # Get recommendations ONLY after order confirmation or for explicit menu/recommendation requests
        # Do NOT send recommendations with every text response - only when explicitly requested
        if (result.get("type") == "order" and result.get("intent") in ["confirm_order", "place_order", "finalize_order"]) or (is_menu_request and request.userId and request.userId != "guest"):
            try:
                # Get embedding-based recommendations if available
                if agent_controller and agent_controller.recommendation_agent and agent_controller.recommendation_agent.embedding_available:
                    try:
                        # Get current order items to exclude from recommendations
                        current_order_items = []
                        if result.get("type") == "order":
                            if result.get("order") and result.get("order").get("items"):
                                current_order_items = [item.get("name", "") for item in result.get("order").get("items", []) if item.get("name")]
                            elif result.get("items"):
                                current_order_items = result.get("items", [])
                        
                        # Use enhanced order history that includes current order
                        rec_order_history = enhanced_order_history_for_recs if 'enhanced_order_history_for_recs' in locals() else order_history
                        
                        # Get recommendations using embedding service
                        embedding_recommendations = agent_controller.recommendation_agent.embedding_service.get_recommendations(
                            user_order_history=rec_order_history,
                            current_order_items=current_order_items,
                            top_k=5
                        )
                        
                        if embedding_recommendations and len(embedding_recommendations) > 0:
                            result["recommendations"] = embedding_recommendations
                            print(f"✅ Added {len(embedding_recommendations)} embedding-based recommendations")
                            
                            # Optionally store user preference for faster future recommendations
                            if request.userId and request.userId != "guest" and order_history:
                                try:
                                    agent_controller.recommendation_agent.embedding_service.store_user_preference(
                                        user_id=request.userId,
                                        order_history=order_history
                                    )
                                except Exception as pref_error:
                                    print(f"⚠️ Failed to store user preference: {pref_error}")
                    except Exception as embedding_error:
                        print(f"⚠️ Embedding recommendations error: {embedding_error}")
                        import traceback
                        traceback.print_exc()
                
                # Fallback: Get recommendations from Pinecone if embedding service not available
                elif response_type == "text" and index and request.userId:
                    try:
                        last_message = messages[-1]["content"] if messages else ""
                        # Note: create_embedding function needs to be defined or imported
                        # For now, skip this fallback if create_embedding is not available
                        if 'create_embedding' in globals() or 'create_embedding' in dir():
                            query_embedding = create_embedding(last_message)
                            
                            search_results = index.query(
                                vector=query_embedding,
                                top_k=5,
                                include_metadata=True
                            )
                            
                            recommendations = []
                            if db:
                                for match in search_results.matches:
                                    if not match.id.startswith("user_"):
                                        try:
                                            product_doc = db.collection('products').document(match.id).get()
                                            if product_doc.exists:
                                                product_data = product_doc.to_dict()
                                                recommendations.append({
                                                    "id": match.id,
                                                    "score": match.score,
                                                    **product_data
                                                })
                                        except Exception as e:
                                            print(f"Error fetching product {match.id}: {e}")
                            
                            if recommendations:
                                result["recommendations"] = recommendations
                    except Exception as e:
                        print(f"Pinecone search error: {e}")
            except Exception as e:
                print(f"⚠️ Recommendations error: {e}")
                import traceback
                traceback.print_exc()

        # ABSOLUTE FINAL SAVE: Always attempt to save if we have type='order' OR if we have items in memory
        # This is a fallback to ensure orders are saved even if type wasn't set correctly
        should_attempt_save = False
        absolute_order_number = result.get("orderNumber")
        absolute_items = []
        
        # Check if we should attempt to save
        if result.get("type") == "order":
            should_attempt_save = True
            print(f"🚨 ABSOLUTE FINAL SAVE: type='order' detected")
        else:
            # Fallback: Check if we have items in memory even if type is not "order"
            if isinstance(response, dict) and "memory" in response:
                memory_order = response.get("memory", {}).get("order", [])
                if memory_order and len(memory_order) > 0:
                    # Filter out placeholder items
                    valid_items = [item for item in memory_order if isinstance(item, dict) and item.get("item") and item.get("item") != "Order confirmed but items not captured"]
                    if valid_items and len(valid_items) > 0:
                        should_attempt_save = True
                        absolute_items = valid_items
                        print(f"🚨 ABSOLUTE FINAL SAVE: Found {len(valid_items)} items in memory even though type is not 'order'")
                        # Set type to "order" so frontend knows it's an order
                        result["type"] = "order"
        
        if should_attempt_save:
            # Generate order number if missing but we have items
            if not absolute_order_number:
                # Check if we have items to save
                has_items_to_save = False
                if absolute_items and len(absolute_items) > 0:
                    has_items_to_save = True
                elif isinstance(response, dict) and "memory" in response:
                    memory_order = response.get("memory", {}).get("order", [])
                    if memory_order and len(memory_order) > 0:
                        has_items_to_save = True
                if not has_items_to_save and result.get("items"):
                    has_items_to_save = True
                
                if has_items_to_save:
                    try:
                        from agents.utils import generate_unique_order_number
                        absolute_order_number = generate_unique_order_number()
                        result["orderNumber"] = absolute_order_number
                        print(f"🔢 ABSOLUTE FINAL SAVE: Generated order number: {absolute_order_number}")
                    except Exception as gen_error:
                        print(f"❌ ABSOLUTE FINAL SAVE: Failed to generate order number: {gen_error}")
            
            if absolute_order_number:
                print(f"🚨 ABSOLUTE FINAL SAVE: Proceeding with save, orderNumber={absolute_order_number}")
                try:
                    from agents.firestore_utils import save_order_to_firestore
                    absolute_user_id = request.userId if (request.userId and request.userId != "guest") else "guest"
                    
                    # Get items from various sources (try multiple places) if not already set
                    if not absolute_items or len(absolute_items) == 0:
                        # Source 1: Check memory.order from agent response
                        if isinstance(response, dict) and "memory" in response:
                            memory_order = response.get("memory", {}).get("order", [])
                            if memory_order and len(memory_order) > 0:
                                # Filter out placeholder items
                                absolute_items = [item for item in memory_order if isinstance(item, dict) and item.get("item") and item.get("item") != "Order confirmed but items not captured"]
                                if absolute_items and len(absolute_items) > 0:
                                    print(f"   📦 Got items from memory.order: {len(absolute_items)} items")
                        
                        # Source 2: Check result.items (item names) and build order items
                        if (not absolute_items or len(absolute_items) == 0) and result.get("items"):
                            items_list = result.get("items", [])
                            if items_list and len(items_list) > 0:
                                print(f"   📦 Building items from result.items: {items_list}")
                                from agents.product_loader import load_products_from_file
                                products_list = load_products_from_file()
                                for item_name in items_list:
                                    product = find_product_by_name(item_name, products_list)
                                    if product:
                                        absolute_items.append({
                                            "item": product.get("name", item_name),
                                            "quantity": 1,
                                            "price": product.get("price_pkr", product.get("price", 0))
                                        })
                                print(f"   📦 Built {len(absolute_items)} items from result.items")
                        
                        # Source 3: Check response.items directly
                        if (not absolute_items or len(absolute_items) == 0) and isinstance(response, dict) and "items" in response:
                            items_list = response.get("items", [])
                            if items_list and len(items_list) > 0:
                                print(f"   📦 Building items from response.items: {items_list}")
                                from agents.product_loader import load_products_from_file
                                products_list = load_products_from_file()
                                for item_name in items_list:
                                    product = find_product_by_name(item_name, products_list)
                                    if product:
                                        absolute_items.append({
                                            "item": product.get("name", item_name),
                                            "quantity": 1,
                                            "price": product.get("price_pkr", product.get("price", 0))
                                        })
                                print(f"   📦 Built {len(absolute_items)} items from response.items")
                        
                        # Source 4: Extract from conversation history if still no items
                        if not absolute_items or len(absolute_items) == 0:
                            print(f"   ⚠️ No items found in response, attempting to extract from conversation...")
                            # This is a fallback - try to extract from recent user messages
                            if request.messages:
                                last_user_msg = ""
                                for msg in reversed(request.messages[-3:]):
                                    # ChatMessage is a Pydantic model, access attributes directly
                                    msg_role = msg.role if hasattr(msg, 'role') else (msg.get("role") if isinstance(msg, dict) else None)
                                    msg_content = msg.content if hasattr(msg, 'content') else (msg.get("content", "") if isinstance(msg, dict) else "")
                                    if msg_role == "user":
                                        last_user_msg = msg_content.lower() if msg_content else ""
                                        break
                                
                                if last_user_msg:
                                    from agents.product_loader import load_products_from_file
                                    products_list = load_products_from_file()
                                    for product in products_list:
                                        product_name = product.get("name", "").lower()
                                        if product_name in last_user_msg:
                                            absolute_items.append({
                                                "item": product.get("name", ""),
                                                "quantity": 1,
                                                "price": product.get("price_pkr", product.get("price", 0))
                                            })
                                            print(f"   ✅ Extracted from conversation: {product.get('name')}")
                    
                    # Validate items - filter out placeholders
                    validated_items = []
                    for item in absolute_items:
                        if isinstance(item, dict):
                            item_name = item.get("item", "").strip()
                            if item_name and item_name != "Order confirmed but items not captured" and item_name != "":
                                validated_items.append({
                                    "item": item_name,
                                    "quantity": int(item.get("quantity", 1)),
                                    "price": int(item.get("price", 0))
                                })
                    
                    if not validated_items or len(validated_items) == 0:
                        print(f"   ⚠️ No valid items found after validation, skipping save")
                    else:
                        print(f"   ✅ Final validated items for save: {len(validated_items)} items")
                        for item in validated_items[:3]:
                            print(f"      - {item.get('quantity', 1)}x {item.get('item', 'Unknown')} (PKR {item.get('price', 0)})")
                        
                        print(f"🚨 ABSOLUTE FINAL SAVE: Attempting to save order {absolute_order_number}")
                        print(f"   User ID: {absolute_user_id}, Items: {len(validated_items)}")
                        absolute_save_result = save_order_to_firestore(absolute_user_id, absolute_order_number, validated_items)
                        if absolute_save_result:
                            print(f"✅ ABSOLUTE FINAL SAVE: Order saved successfully: {absolute_order_number}")
                            result["orderId"] = f"absolute_{absolute_order_number}"
                        else:
                            print(f"❌ ABSOLUTE FINAL SAVE: Order save failed: {absolute_order_number}")
                except Exception as absolute_error:
                    print(f"❌ ABSOLUTE FINAL SAVE: Exception: {absolute_error}")
                    import traceback
                    traceback.print_exc()
            else:
                print(f"⚠️ ABSOLUTE FINAL SAVE: Should save but no orderNumber! Result: {result}")
        
        # Validate and return ChatResponse
        try:
            return ChatResponse(**result)
        except Exception as validation_error:
            print(f"ChatResponse validation error: {validation_error}")
            print(f"Result data: {result}")
            # Return a safe fallback response
            return ChatResponse(
                type="text",
                response="I'm having trouble processing your request. Please try again.",
                agent="error_handler"
            )

    except Exception as e:
        import traceback
        error_trace = traceback.format_exc()
        print(f"❌ Chat endpoint error: {str(e)}")
        print(f"📋 Traceback:\n{error_trace}")
        raise HTTPException(status_code=500, detail=f"Internal server error: {str(e)}")

@app.post("/auth/login")
async def login(user_data: UserLogin):
    """User login endpoint - Firebase handles authentication"""
    try:
        # Firebase handles authentication on the client side
        # This endpoint is for server-side verification if needed
        return {"message": "Login handled by Firebase client SDK"}
    except Exception as e:
        raise HTTPException(status_code=401, detail="Authentication failed")

@app.post("/auth/register")
async def register(user_data: UserRegister):
    """User registration endpoint - Firebase handles registration"""
    try:
        # Firebase handles registration on the client side
        # This endpoint is for server-side operations if needed
        return {"message": "Registration handled by Firebase client SDK"}
    except Exception as e:
        raise HTTPException(status_code=400, detail="Registration failed")

@app.get("/products", response_model=List[Product])
async def get_products():
    """Get all products from Firebase"""
    if not db:
        raise HTTPException(status_code=500, detail="Firebase not configured")
    
    try:
        products_ref = db.collection('products')
        docs = products_ref.stream()
        
        products = []
        for doc in docs:
            data = doc.to_dict()
            products.append(Product(
                id=int(doc.id),
                name=data.get('name', ''),
                type=data.get('type', ''),
                price=data.get('price', 0.0),
                rating=data.get('rating', 0.0),
                reviews=data.get('reviews', 0),
                category=data.get('category', ''),
                image=data.get('image', '')
            ))
        
        return products
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to fetch products: {str(e)}")

@app.get("/products/{product_id}", response_model=Product)
async def get_product(product_id: int):
    """Get a specific product by ID from Firebase"""
    if not db:
        raise HTTPException(status_code=500, detail="Firebase not configured")
    
    try:
        doc_ref = db.collection('products').document(str(product_id))
        doc = doc_ref.get()
        
        if doc.exists:
            data = doc.to_dict()
            return Product(
                id=int(doc.id),
                name=data.get('name', ''),
                type=data.get('type', ''),
                price=data.get('price', 0.0),
                rating=data.get('rating', 0.0),
                reviews=data.get('reviews', 0),
                category=data.get('category', ''),
                image=data.get('image', '')
            )
        else:
            raise HTTPException(status_code=404, detail="Product not found")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to fetch product: {str(e)}")

@app.put("/users/{user_id}")
async def update_user(user_id: str, updates: UserUpdate, token: dict = Depends(verify_firebase_token)):
    """Update user profile in Firebase"""
    if not db:
        raise HTTPException(status_code=500, detail="Firebase not configured")
    
    try:
        # Verify user owns this profile
        if token['uid'] != user_id:
            raise HTTPException(status_code=403, detail="Not authorized")
        
        user_ref = db.collection('users').document(user_id)
        update_data = {}
        
        if updates.name:
            update_data['name'] = updates.name
        if updates.email:
            update_data['email'] = updates.email
        
        user_ref.update(update_data)
        
        # Get updated user data
        updated_doc = user_ref.get()
        data = updated_doc.to_dict()
        
        return {
            "id": user_id,
            "name": data.get('name', ''),
            "email": data.get('email', '')
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to update user: {str(e)}")

@app.get("/users/{user_id}/favorites")
async def get_user_favorites(user_id: str, token: dict = Depends(verify_firebase_token)):
    """Get user's favorite products from Firebase"""
    if not db:
        raise HTTPException(status_code=500, detail="Firebase not configured")
    
    try:
        # Verify user owns this data
        if token['uid'] != user_id:
            raise HTTPException(status_code=403, detail="Not authorized")
        
        user_ref = db.collection('users').document(user_id)
        user_doc = user_ref.get()
        
        if user_doc.exists:
            data = user_doc.to_dict()
            return data.get('favorites', [])
        else:
            return []
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to get favorites: {str(e)}")

@app.post("/users/{user_id}/favorites")
async def add_favorite(user_id: str, data: Dict[str, int], token: dict = Depends(verify_firebase_token)):
    """Add a product to user's favorites in Firebase"""
    if not db:
        raise HTTPException(status_code=500, detail="Firebase not configured")
    
    try:
        # Verify user owns this data
        if token['uid'] != user_id:
            raise HTTPException(status_code=403, detail="Not authorized")
        
        user_ref = db.collection('users').document(user_id)
        user_doc = user_ref.get()
        
        if user_doc.exists:
            user_data = user_doc.to_dict()
            favorites = user_data.get('favorites', [])
            product_id = data.get("productId")
            
            if product_id and product_id not in favorites:
                favorites.append(product_id)
                user_ref.update({'favorites': favorites})
        
        return {"success": True}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to add favorite: {str(e)}")

@app.delete("/users/{user_id}/favorites/{product_id}")
async def remove_favorite(user_id: str, product_id: int, token: dict = Depends(verify_firebase_token)):
    """Remove a product from user's favorites in Firebase"""
    if not db:
        raise HTTPException(status_code=500, detail="Firebase not configured")
    
    try:
        # Verify user owns this data
        if token['uid'] != user_id:
            raise HTTPException(status_code=403, detail="Not authorized")
        
        user_ref = db.collection('users').document(user_id)
        user_doc = user_ref.get()
        
        if user_doc.exists:
            user_data = user_doc.to_dict()
            favorites = user_data.get('favorites', [])
            
            if product_id in favorites:
                favorites.remove(product_id)
                user_ref.update({'favorites': favorites})
        
        return {"success": True}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to remove favorite: {str(e)}")

@app.post("/users/{user_id}/orders")
async def create_order(user_id: str, order_data: OrderRequest, token: dict = Depends(verify_firebase_token)):
    """Create a new order in Firebase"""
    if not db:
        raise HTTPException(status_code=500, detail="Firebase not configured")
    
    try:
        # Verify user owns this data
        if token['uid'] != user_id:
            raise HTTPException(status_code=403, detail="Not authorized")
        
        # Calculate total
        total = 0
        for item in order_data.items:
            try:
                product_doc = db.collection('products').document(str(item.productId)).get()
                if product_doc.exists:
                    product_data = product_doc.to_dict()
                    price = product_data.get('price', 0) if product_data else 0
                    quantity = getattr(item, 'quantity', 1)
                    total += price * quantity
            except Exception as e:
                print(f"Warning: Error calculating price for product {item.productId}: {e}")
                # Continue with other items
                continue
        
        # Create order
        order_ref = db.collection('orders').document()
        order = {
            "id": order_ref.id,
            "userId": user_id,
            "items": [item.dict() for item in order_data.items],
            "total": total,
            "status": "pending",
            "specialInstructions": order_data.specialInstructions,
            "choices": order_data.choices or {},
            "createdAt": firestore.SERVER_TIMESTAMP
        }
        
        order_ref.set(order)

        # Loyalty: update user stats (atomic increments)
        try:
            points_earned = int(total // 100)  # 1 point per 100 currency units
            user_ref = db.collection('users').document(user_id)

            # Initialize doc if missing
            user_doc_check = user_ref.get()
            if not user_doc_check.exists:
                user_ref.set({
                    'points': 0,
                    'totalSpent': 0,
                    'ordersCount': 0,
                    'createdAt': firestore.SERVER_TIMESTAMP
                }, merge=True)

            user_ref.update({
                'points': firestore.Increment(points_earned),
                'totalSpent': firestore.Increment(total),
                'ordersCount': firestore.Increment(1),
                'lastOrderAt': firestore.SERVER_TIMESTAMP
            })
        except Exception as e:
            # Do not fail the order if loyalty update fails; log and continue
            print(f"Loyalty update failed for user {user_id}: {e}")

        return order
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to create order: {str(e)}")

@app.get("/users/{user_id}/orders")
async def get_user_orders(user_id: str, token: dict = Depends(verify_firebase_token)):
    """Get user's order history from Firebase"""
    if not db:
        raise HTTPException(status_code=500, detail="Firebase not configured")
    
    try:
        # Verify user owns this data
        if token['uid'] != user_id:
            raise HTTPException(status_code=403, detail="Not authorized")
        
        orders_ref = db.collection('orders')
        query = orders_ref.where('userId', '==', user_id).order_by('createdAt', direction=firestore.Query.DESCENDING)
        docs = query.stream()
        
        orders = []
        for doc in docs:
            data = doc.to_dict()
            orders.append({
                "id": doc.id,
                **data
            })
        
        return orders
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to get orders: {str(e)}")

@app.get("/users/{user_id}/loyalty")
async def get_user_loyalty(user_id: str, token: dict = Depends(verify_firebase_token)):
    """Get user's loyalty summary (points and stats)"""
    if not db:
        raise HTTPException(status_code=500, detail="Firebase not configured")

    try:
        user_ref = db.collection('users').document(user_id)
        doc = user_ref.get()
        if not doc.exists:
            return {
                'points': 0,
                'totalSpent': 0,
                'ordersCount': 0,
                'lastOrderAt': None
            }
        data = doc.to_dict() or {}
        return {
            'points': data.get('points', 0),
            'totalSpent': data.get('totalSpent', 0),
            'ordersCount': data.get('ordersCount', 0),
            'lastOrderAt': data.get('lastOrderAt')
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to get loyalty: {str(e)}")

@app.post("/embeddings")
async def create_embedding_endpoint(request: EmbeddingRequest):
    """Create embeddings for text"""
    try:
        embedding = create_embedding(request.text)
        return {
            "embedding": embedding,
            "dimension": len(embedding),
            "text": request.text
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to create embedding: {str(e)}")

@app.post("/search")
async def search_products(request: SearchRequest):
    """Search products using Pinecone"""
    if not index:
        raise HTTPException(status_code=500, detail="Pinecone not configured")
    
    try:
        # Create embedding for search query
        query_embedding = create_embedding(request.query)
        
        # Search in Pinecone
        search_results = index.query(
            vector=query_embedding,
            top_k=request.topK,
            include_metadata=True
        )
        
        # Get product details from Firebase
        products = []
        if db:
            for match in search_results.matches:
                if not match.id.startswith("user_"):  # Exclude user vectors
                    try:
                        product_doc = db.collection('products').document(match.id).get()
                        if product_doc.exists:
                            product_data = product_doc.to_dict()
                            products.append({
                                "id": match.id,
                                "score": match.score,
                                **product_data
                            })
                    except Exception as e:
                        print(f"Error fetching product {match.id}: {e}")
        
        return {
            "query": request.query,
            "results": products,
            "total": len(products)
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Search failed: {str(e)}")

@app.post("/pinecone/upsert")
async def upsert_vectors(vectors: List[Dict[str, Any]]):
    """Upsert vectors to Pinecone"""
    if not index:
        raise HTTPException(status_code=500, detail="Pinecone not configured")
    
    try:
        # Format vectors for Pinecone
        pinecone_vectors = []
        for vector in vectors:
            pinecone_vectors.append({
                "id": str(vector["id"]),
                "values": vector["values"],
                "metadata": vector.get("metadata", {})
            })
        
        # Upsert to Pinecone
        index.upsert(vectors=pinecone_vectors)
        
        return {"success": True, "count": len(pinecone_vectors)}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to upsert vectors: {str(e)}")

@app.get("/pinecone/stats")
async def get_pinecone_stats():
    """Get Pinecone index statistics"""
    if not index:
        raise HTTPException(status_code=500, detail="Pinecone not configured")
    
    try:
        stats = index.describe_index_stats()
        return {
            "status": "healthy",
            "totalVectorCount": stats.total_vector_count,
            "dimension": stats.dimension,
            "indexFullness": stats.index_fullness
        }
    except Exception as e:
        return {
            "status": "unhealthy",
            "error": str(e)
        }

@app.post("/pinecone/sync-products")
async def sync_products_to_pinecone():
    """Manually sync all products to Pinecone"""
    if not index:
        raise HTTPException(status_code=500, detail="Pinecone not configured")
    
    try:
        from agents.embedding_recommendation_service import EmbeddingRecommendationService
        from agents.product_loader import load_products_from_file
        
        embedding_service = EmbeddingRecommendationService(pinecone_index=index)
        if not embedding_service.pinecone_available:
            raise HTTPException(status_code=500, detail="Embedding service not available")
        
        products = load_products_from_file()
        result = embedding_service.sync_all_products_to_pinecone(products=products)
        
        return {
            "success": result.get("success", False),
            "synced": result.get("synced", 0),
            "failed": result.get("failed", 0),
            "error": result.get("error")
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to sync products: {str(e)}")

@app.get("/recommendations/{user_id}")
async def get_recommendations(user_id: str, top_k: int = 5):
    """Get personalized recommendations for a user"""
    if not index:
        raise HTTPException(status_code=500, detail="Pinecone not configured")
    
    if not db:
        raise HTTPException(status_code=500, detail="Firebase not configured")
    
    try:
        from agents.embedding_recommendation_service import EmbeddingRecommendationService
        
        embedding_service = EmbeddingRecommendationService(pinecone_index=index)
        if not embedding_service.pinecone_available:
            raise HTTPException(status_code=500, detail="Embedding service not available")
        
        # Get user's order history from Firebase
        order_history = []
        try:
            orders_ref = db.collection('orders')
            query = orders_ref.where('userId', '==', user_id).limit(10)
            docs = list(query.stream())
            
            for doc in docs:
                data = doc.to_dict()
                items = data.get('items', [])
                if items:
                    order_history.extend([item.get('name', '') for item in items if isinstance(item, dict) and item.get('name')])
        except Exception as e:
            print(f"Warning: Failed to get order history: {e}")
        
        # Get recommendations
        recommendations = embedding_service.get_recommendations(
            user_order_history=order_history,
            top_k=top_k
        )
        
        return {
            "success": True,
            "recommendations": recommendations,
            "count": len(recommendations)
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to get recommendations: {str(e)}")

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8000)
