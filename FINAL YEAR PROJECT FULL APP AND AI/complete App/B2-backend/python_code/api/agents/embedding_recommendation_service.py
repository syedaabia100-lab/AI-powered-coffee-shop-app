"""
Embedding-based recommendation service using OpenAI embeddings and Pinecone.
Generates personalized product recommendations based on user order history.
"""
import os
from typing import List, Dict, Any, Optional
from openai import OpenAI
from pinecone import Pinecone
from dotenv import load_dotenv
from .utils import get_embedding
from .product_loader import load_products_from_file

load_dotenv()

class EmbeddingRecommendationService:
    """Service for generating product recommendations using embeddings and Pinecone"""
    
    def __init__(self, pinecone_index=None, openai_client=None):
        """
        Initialize the recommendation service.
        
        Args:
            pinecone_index: Pinecone index instance (optional, will create if not provided)
            openai_client: OpenAI client instance (optional, will create if not provided)
        """
        # Initialize OpenAI client
        openai_key = os.getenv("OPENAI_API_KEY")
        if not openai_key:
            raise ValueError("OPENAI_API_KEY environment variable is required")
        
        self.openai_client = openai_client or OpenAI(api_key=openai_key)
        self.embedding_model = os.getenv("OPENAI_EMBEDDING_MODEL", "text-embedding-3-small")
        
        # Get embedding dimension based on model
        self.embedding_dimension = self._get_embedding_dimension()
        
        # Initialize Pinecone
        pinecone_key = os.getenv("PINECONE_API_KEY")
        pinecone_index_name = os.getenv("PINECONE_INDEX_NAME", "coffee")
        
        if pinecone_key and pinecone_index:
            self.pinecone_index = pinecone_index
            self.pinecone_available = True
        elif pinecone_key:
            try:
                pc = Pinecone(api_key=pinecone_key)
                # Check if index exists
                existing_indexes = [idx.name for idx in pc.list_indexes()]
                if pinecone_index_name not in existing_indexes:
                    # Create index with correct dimension
                    from pinecone import ServerlessSpec
                    pc.create_index(
                        name=pinecone_index_name,
                        dimension=self.embedding_dimension,
                        metric="cosine",
                        spec=ServerlessSpec(cloud="aws", region="us-east-1")
                    )
                    print(f"✅ Created Pinecone index '{pinecone_index_name}' with dimension {self.embedding_dimension}")
                
                self.pinecone_index = pc.Index(pinecone_index_name)
                self.pinecone_available = True
                print("✅ EmbeddingRecommendationService initialized with Pinecone")
            except Exception as e:
                print(f"⚠️ Pinecone initialization failed: {e}")
                self.pinecone_index = None
                self.pinecone_available = False
        else:
            self.pinecone_index = None
            self.pinecone_available = False
            print("⚠️ Pinecone not configured - embedding recommendations will be disabled")
    
    def _get_embedding_dimension(self) -> int:
        """Get the embedding dimension for the selected model"""
        dimension_map = {
            "text-embedding-3-small": 1536,
            "text-embedding-3-large": 3072,
            "text-embedding-ada-002": 1536
        }
        return dimension_map.get(self.embedding_model, 1536)
    
    def generate_product_embedding(self, product: Dict[str, Any]) -> Optional[List[float]]:
        """
        Generate embedding for a product based on its description.
        
        Args:
            product: Product dictionary with name, category, description, etc.
        
        Returns:
            Embedding vector or None if generation fails
        """
        try:
            # Build text representation of product for embedding
            name = product.get('name', '')
            category = product.get('category', product.get('type', ''))
            description = product.get('description', '')
            
            # Create a rich text representation
            text_parts = [name]
            if category:
                text_parts.append(f"Category: {category}")
            if description:
                text_parts.append(description)
            else:
                # If no description, use category and name to create context
                text_parts.append(f"A {category} product")
            
            text = " ".join(text_parts)
            
            # Generate embedding
            embeddings = get_embedding(self.openai_client, self.embedding_model, text)
            if embeddings and len(embeddings) > 0:
                return embeddings[0]
            return None
        except Exception as e:
            print(f"❌ Error generating product embedding: {e}")
            return None
    
    def store_product_in_pinecone(self, product: Dict[str, Any]) -> bool:
        """
        Store a product embedding in Pinecone.
        
        Args:
            product: Product dictionary
        
        Returns:
            True if successful, False otherwise
        """
        if not self.pinecone_available:
            return False
        
        try:
            product_id = str(product.get('id', ''))
            if not product_id:
                print(f"⚠️ Product missing ID, skipping: {product.get('name', 'Unknown')}")
                return False
            
            # Generate embedding
            embedding = self.generate_product_embedding(product)
            if not embedding:
                print(f"⚠️ Failed to generate embedding for product: {product.get('name', 'Unknown')}")
                return False
            
            # Prepare metadata
            metadata = {
                "name": product.get('name', ''),
                "category": product.get('category', product.get('type', '')),
                "price": product.get('price', product.get('price_pkr', 0)),
                "description": product.get('description', ''),
                "type": product.get('type', '')
            }
            
            # Upsert to Pinecone
            self.pinecone_index.upsert(vectors=[{
                "id": product_id,
                "values": embedding,
                "metadata": metadata
            }])
            
            return True
        except Exception as e:
            print(f"❌ Error storing product in Pinecone: {e}")
            return False
    
    def sync_all_products_to_pinecone(self, products: Optional[List[Dict[str, Any]]] = None) -> Dict[str, Any]:
        """
        Sync all products to Pinecone. This should be called on startup or when products are updated.
        
        Args:
            products: List of products (optional, will load from file if not provided)
        
        Returns:
            Dictionary with sync results
        """
        if not self.pinecone_available:
            return {"success": False, "error": "Pinecone not available", "synced": 0, "failed": 0}
        
        try:
            if products is None:
                products = load_products_from_file()
            
            synced = 0
            failed = 0
            
            # Batch upsert for better performance
            batch_size = 100
            vectors = []
            
            for product in products:
                product_id = str(product.get('id', ''))
                if not product_id:
                    failed += 1
                    continue
                
                embedding = self.generate_product_embedding(product)
                if not embedding:
                    failed += 1
                    continue
                
                metadata = {
                    "name": product.get('name', ''),
                    "category": product.get('category', product.get('type', '')),
                    "price": product.get('price', product.get('price_pkr', 0)),
                    "description": product.get('description', ''),
                    "type": product.get('type', '')
                }
                
                vectors.append({
                    "id": product_id,
                    "values": embedding,
                    "metadata": metadata
                })
                
                # Upsert in batches
                if len(vectors) >= batch_size:
                    try:
                        self.pinecone_index.upsert(vectors=vectors)
                        synced += len(vectors)
                        vectors = []
                    except Exception as e:
                        print(f"⚠️ Batch upsert error: {e}")
                        failed += len(vectors)
                        vectors = []
            
            # Upsert remaining vectors
            if vectors:
                try:
                    self.pinecone_index.upsert(vectors=vectors)
                    synced += len(vectors)
                except Exception as e:
                    print(f"⚠️ Final batch upsert error: {e}")
                    failed += len(vectors)
            
            print(f"✅ Synced {synced} products to Pinecone, {failed} failed")
            return {"success": True, "synced": synced, "failed": failed}
        except Exception as e:
            print(f"❌ Error syncing products to Pinecone: {e}")
            return {"success": False, "error": str(e), "synced": 0, "failed": 0}
    
    def generate_user_embedding(self, order_history: List[str]) -> Optional[List[float]]:
        """
        Generate a combined embedding from user's order history.
        
        Args:
            order_history: List of product names from user's past orders
        
        Returns:
            Combined embedding vector or None if generation fails
        """
        if not order_history or len(order_history) == 0:
            return None
        
        try:
            # Combine all past orders into a single text
            # This represents the user's preferences
            # Prioritize recent orders by keeping order (most recent first)
            # Remove duplicates while preserving order (most recent kept)
            seen = set()
            unique_items = []
            for item in order_history:
                item_lower = item.lower().strip()
                if item_lower and item_lower not in seen:
                    seen.add(item_lower)
                    unique_items.append(item)
            
            # Use most recent items (first in list) for embedding
            text = f"User has ordered: {', '.join(unique_items[:10])}"  # Limit to 10 items, most recent first
            
            # Generate embedding
            embeddings = get_embedding(self.openai_client, self.embedding_model, text)
            if embeddings and len(embeddings) > 0:
                return embeddings[0]
            return None
        except Exception as e:
            print(f"❌ Error generating user embedding: {e}")
            return None
    
    def get_recommendations(
        self,
        user_order_history: List[str],
        current_order_items: Optional[List[str]] = None,
        top_k: int = 5,
        category_filter: Optional[str] = None
    ) -> List[Dict[str, Any]]:
        """
        Get personalized product recommendations based on user's order history.
        
        Args:
            user_order_history: List of product names from user's past orders
            current_order_items: List of items in current order (to exclude from recommendations)
            top_k: Number of recommendations to return
            category_filter: Optional category to filter recommendations
        
        Returns:
            List of recommended products with metadata
        """
        if not self.pinecone_available:
            return []
        
        try:
            # Generate user embedding from order history
            user_embedding = self.generate_user_embedding(user_order_history)
            if not user_embedding:
                print("⚠️ Failed to generate user embedding, returning empty recommendations")
                return []
            
            # Build filter if category is specified
            filter_dict = None
            if category_filter:
                filter_dict = {"category": {"$eq": category_filter}}
            
            # Query Pinecone
            query_response = self.pinecone_index.query(
                vector=user_embedding,
                top_k=top_k * 2,  # Get more results to filter out current order items
                include_metadata=True,
                filter=filter_dict
            )
            
            # Process results
            recommendations = []
            current_order_set = set((current_order_items or []))
            
            for match in query_response.matches:
                product_id = match.id
                metadata = match.metadata or {}
                product_name = metadata.get('name', '')
                
                # Skip if product is in current order
                if product_name.lower() in [item.lower() for item in current_order_set]:
                    continue
                
                # Skip if product is in recent order history (to avoid recommending same items)
                if product_name.lower() in [item.lower() for item in user_order_history[-5:]]:
                    continue
                
                recommendations.append({
                    "id": product_id,
                    "name": product_name,
                    "category": metadata.get('category', metadata.get('type', '')),
                    "price": metadata.get('price', 0),
                    "description": metadata.get('description', ''),
                    "score": match.score  # Similarity score
                })
                
                if len(recommendations) >= top_k:
                    break
            
            return recommendations
        except Exception as e:
            print(f"❌ Error getting recommendations: {e}")
            import traceback
            traceback.print_exc()
            return []
    
    def store_user_preference(self, user_id: str, order_history: List[str]) -> bool:
        """
        Optionally store user preference embedding in Pinecone for faster recommendations.
        
        Args:
            user_id: User ID
            order_history: List of product names from user's past orders
        
        Returns:
            True if successful, False otherwise
        """
        if not self.pinecone_available:
            return False
        
        try:
            user_embedding = self.generate_user_embedding(order_history)
            if not user_embedding:
                return False
            
            # Store user embedding with prefix
            self.pinecone_index.upsert(vectors=[{
                "id": f"user_{user_id}",
                "values": user_embedding,
                "metadata": {
                    "preferences": order_history[:10],  # Store top 10 preferences
                    "user_id": user_id
                }
            }])
            
            return True
        except Exception as e:
            print(f"❌ Error storing user preference: {e}")
            return False

