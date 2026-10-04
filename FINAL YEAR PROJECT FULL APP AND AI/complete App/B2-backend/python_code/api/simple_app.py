from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import List, Optional, Dict, Any
import uvicorn

app = FastAPI(title="Coffee Shop API (Minimal)", version="1.0.0")

# Add CORS middleware for React Native
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Pydantic models
class ChatMessage(BaseModel):
    role: str
    content: str
    timestamp: Optional[str] = None

class ChatRequest(BaseModel):
    messages: List[ChatMessage]
    userId: Optional[str] = None
    sessionId: Optional[str] = None

class ChatResponse(BaseModel):
    response: str
    agent: str
    confidence: Optional[float] = None

class Product(BaseModel):
    id: int
    name: str
    type: str
    price: float
    rating: float
    reviews: int
    category: str
    image: str

# Mock data
MOCK_PRODUCTS = [
    {
        "id": 1,
        "name": "Espresso",
        "type": "Hot Coffee",
        "price": 2.50,
        "rating": 4.5,
        "reviews": 120,
        "category": "coffee",
        "image": "https://images.pexels.com/photos/312418/pexels-photo-312418.jpeg"
    },
    {
        "id": 2,
        "name": "Cappuccino",
        "type": "Hot Coffee",
        "price": 3.75,
        "rating": 4.7,
        "reviews": 89,
        "category": "coffee",
        "image": "https://images.pexels.com/photos/302899/pexels-photo-302899.jpeg"
    },
    {
        "id": 3,
        "name": "Iced Latte",
        "type": "Cold Coffee",
        "price": 4.25,
        "rating": 4.3,
        "reviews": 156,
        "category": "coffee",
        "image": "https://images.pexels.com/photos/1251175/pexels-photo-1251175.jpeg"
    }
]

@app.get("/health")
async def health_check():
    """Health check endpoint"""
    return {
        "status": "healthy", 
        "service": "Coffee Shop API (Minimal)",
        "firebase": "disabled",
        "pinecone": "disabled"
    }

@app.post("/chat", response_model=ChatResponse)
async def chat_endpoint(request: ChatRequest):
    """Simple chat endpoint with mock responses"""
    try:
        last_message = request.messages[-1].content.lower() if request.messages else ""
        
        # Simple keyword-based responses
        if "coffee" in last_message or "espresso" in last_message:
            response = "I'd recommend our signature Espresso! It's bold and rich with a perfect crema."
        elif "latte" in last_message or "milk" in last_message:
            response = "Our Cappuccino and Iced Latte are very popular! Both have creamy milk foam."
        elif "price" in last_message or "cost" in last_message:
            response = "Our coffees range from $2.50 for Espresso to $4.25 for specialty drinks."
        elif "hello" in last_message or "hi" in last_message:
            response = "Hello! Welcome to Blissful Coffee! How can I help you today?"
        else:
            response = "I'm here to help with your coffee needs! What would you like to know about our menu?"
        
        return ChatResponse(
            response=response,
            agent="simple_bot",
            confidence=0.8
        )
        
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Chat error: {str(e)}")

@app.get("/products", response_model=List[Product])
async def get_products():
    """Get all products (mock data)"""
    return [Product(**product) for product in MOCK_PRODUCTS]

@app.get("/products/{product_id}", response_model=Product)
async def get_product(product_id: int):
    """Get a specific product by ID"""
    for product in MOCK_PRODUCTS:
        if product["id"] == product_id:
            return Product(**product)
    
    raise HTTPException(status_code=404, detail="Product not found")

@app.post("/auth/login")
async def login():
    """Mock login endpoint"""
    return {"message": "Login handled by Firebase client SDK"}

@app.post("/auth/register")
async def register():
    """Mock registration endpoint"""
    return {"message": "Registration handled by Firebase client SDK"}

if __name__ == "__main__":
    print("Starting minimal Coffee Shop API...")
    print("Available at: http://localhost:8000")
    print("Health check: http://localhost:8000/health")
    print("API docs: http://localhost:8000/docs")
    uvicorn.run(app, host="0.0.0.0", port=8000)
