import os
import json
import firebase_admin
from firebase_admin import credentials, firestore

# Lazy initialization - only initialize when needed
_db = None

def _get_db():
    """Get Firestore client, initializing Firebase if needed."""
    global _db
    if _db is not None:
        return _db
    
    # Check if Firebase is already initialized
    if not firebase_admin._apps:
        cred = None
        
        # Method 1: Try FIREBASE_SERVICE_ACCOUNT_KEY environment variable (JSON string)
        raw_key = os.getenv("FIREBASE_SERVICE_ACCOUNT_KEY")
        if raw_key:
            try:
                s = raw_key.strip()
                if (s.startswith('"') and s.endswith('"')) or (s.startswith("'") and s.endswith("'")):
                    s = s[1:-1]
                cred_json = json.loads(s)
                cred = credentials.Certificate(cred_json)
            except Exception:
                pass
        
        # Method 2: Try GOOGLE_APPLICATION_CREDENTIALS environment variable (file path)
        if not cred:
            creds_path = os.getenv("GOOGLE_APPLICATION_CREDENTIALS")
            if creds_path and os.path.exists(creds_path):
                try:
                    cred = credentials.Certificate(creds_path)
                except Exception:
                    pass
        
        # Method 3: Try FIREBASE_CREDENTIALS_JSON (legacy support)
        if not cred:
            cred_path = os.getenv("FIREBASE_CREDENTIALS_JSON")
            if cred_path and os.path.exists(cred_path):
                try:
                    cred = credentials.Certificate(cred_path)
                except Exception:
                    pass
        
        # Method 4: Try common local service account file locations
        if not cred:
            possible_paths = [
                os.path.join(os.path.dirname(__file__), "..", "firebase-admin.json"),
                os.path.join(os.path.dirname(__file__), "..", "..", "coffee-shop-app-firebase-ServiceAccount.json"),
                "coffee-shop-app-firebase-ServiceAccount.json",
            ]
            for path in possible_paths:
                abs_path = os.path.abspath(path)
                if os.path.exists(abs_path):
                    try:
                        cred = credentials.Certificate(abs_path)
                        break
                    except Exception:
                        continue
        
        # Method 5: Fall back to Application Default Credentials
        if not cred:
            try:
                cred = credentials.ApplicationDefault()
            except Exception:
                pass
        
        # Initialize if we have credentials
        if cred:
            try:
                firebase_admin.initialize_app(cred)
                _db = firestore.client()
            except Exception:
                _db = None
        else:
            _db = None
    
    else:
        # Firebase already initialized, just get the client
        try:
            _db = firestore.client()
        except Exception:
            _db = None
    
    return _db

def save_order_to_firestore(user_id, order_number, order_items):
    """
    Save order to Firestore under collection 'orders'.
    user_id: str
    order_number: str
    order_items: list of dicts [{"item":..., "quantity":..., "price":...}]
    """
    print(f"🔵 save_order_to_firestore CALLED: order_number={order_number}, user_id={user_id}, items_count={len(order_items) if order_items else 0}")
    
    db = _get_db()
    if not db:
        print(f"❌ ERROR: Firebase not initialized, cannot save order {order_number} to Firestore")
        print(f"   Check Firebase credentials and initialization")
        print(f"   Environment variables checked:")
        print(f"   - FIREBASE_SERVICE_ACCOUNT_KEY: {'SET' if os.getenv('FIREBASE_SERVICE_ACCOUNT_KEY') else 'NOT SET'}")
        print(f"   - GOOGLE_APPLICATION_CREDENTIALS: {os.getenv('GOOGLE_APPLICATION_CREDENTIALS', 'NOT SET')}")
        return False
    
    if not user_id:
        user_id = "guest"
        print(f"⚠️ user_id was empty, using 'guest'")
    
    if not order_number:
        print(f"❌ ERROR: order_number is empty, cannot save order")
        return False

    try:
        print(f"🔄 Saving order to Firestore: order_number={order_number}, user_id={user_id}, items={len(order_items) if order_items else 0}")
        items_preview = [f"{item.get('item', 'N/A')} x{item.get('quantity', 0)}" for item in (order_items[:3] if order_items else [])]
        print(f"   Items preview: {items_preview}")
        # Use order_number as document ID for easier lookup
        doc_ref = db.collection("orders").document(order_number)
        order_data = {
            "user_id": user_id,
            "userId": user_id,  # Also include userId for compatibility
            "order_number": order_number,
            "ticketNumber": order_number,  # Also include ticketNumber for compatibility
            "items": order_items,
            "status": "pending",
            "source": "chat_agent",
            "created_at": firestore.SERVER_TIMESTAMP,
            "placedAt": firestore.SERVER_TIMESTAMP,
            "createdAt": firestore.SERVER_TIMESTAMP
        }
        doc_ref.set(order_data)
        print(f"✅ Order saved successfully to Firestore: {order_number} (doc ID: {doc_ref.id})")
        print(f"   Collection: orders, Document ID: {doc_ref.id}, Order Number: {order_number}")
        print(f"   User ID: {user_id}, Items count: {len(order_items)}")
        saved_items_preview = [f"{item.get('item', 'N/A')} x{item.get('quantity', 0)}" for item in order_items[:5]]
        print(f"   Items: {saved_items_preview}")
        
        # Verify the document was actually saved
        try:
            saved_doc = doc_ref.get()
            if saved_doc.exists:
                print(f"✅ VERIFIED: Document exists in Firestore with ID: {saved_doc.id}")
            else:
                print(f"⚠️ WARNING: Document was not found after save attempt")
        except Exception as verify_error:
            print(f"⚠️ Could not verify document save: {verify_error}")
        
        return True
    except Exception as e:
        print(f"❌ ERROR saving order to Firestore: {e}")
        print(f"   Order Number: {order_number}, User ID: {user_id}")
        import traceback
        traceback.print_exc()
        return False
