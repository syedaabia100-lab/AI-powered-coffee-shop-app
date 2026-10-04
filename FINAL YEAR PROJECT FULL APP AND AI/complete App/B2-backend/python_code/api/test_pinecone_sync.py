"""
Test script to verify Pinecone connection and upsert product embeddings.
Run this script to test the Pinecone integration and sync products.
"""
import os
import sys
from dotenv import load_dotenv

# Load environment variables
load_dotenv()

# Add parent directory to path
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from agents.embedding_recommendation_service import EmbeddingRecommendationService
from agents.product_loader import load_products_from_file
from pinecone import Pinecone, ServerlessSpec

def test_pinecone_connection():
    """Test basic Pinecone connection"""
    print("=" * 60)
    print("Testing Pinecone Connection")
    print("=" * 60)
    
    pinecone_key = os.getenv("PINECONE_API_KEY")
    pinecone_index_name = os.getenv("PINECONE_INDEX_NAME", "coffee-shop-index")
    
    if not pinecone_key:
        print("❌ ERROR: PINECONE_API_KEY not found in environment variables")
        print("   Please set PINECONE_API_KEY in your .env file")
        return None
    
    try:
        print(f"✅ Pinecone API Key found")
        print(f"📋 Index Name: {pinecone_index_name}")
        
        # Initialize Pinecone
        pc = Pinecone(api_key=pinecone_key)
        print("✅ Pinecone client initialized successfully")
        
        # List existing indexes
        existing_indexes = [idx.name for idx in pc.list_indexes()]
        print(f"📊 Existing indexes: {existing_indexes}")
        
        # Get embedding model dimension
        embedding_model = os.getenv("OPENAI_EMBEDDING_MODEL", "text-embedding-3-small")
        dimension_map = {
            "text-embedding-3-small": 1536,
            "text-embedding-3-large": 3072,
            "text-embedding-ada-002": 1536
        }
        required_dimension = dimension_map.get(embedding_model, 1536)
        
        # Check if index exists
        if pinecone_index_name not in existing_indexes:
            print(f"⚠️  Index '{pinecone_index_name}' does not exist")
            print(f"🔧 Creating index '{pinecone_index_name}' with dimension {required_dimension}...")
            try:
                pc.create_index(
                    name=pinecone_index_name,
                    dimension=required_dimension,
                    metric="cosine",
                    spec=ServerlessSpec(cloud="aws", region="us-east-1")
                )
                print(f"✅ Index '{pinecone_index_name}' created successfully")
            except Exception as create_error:
                print(f"❌ Failed to create index: {create_error}")
                return None
        else:
            print(f"✅ Index '{pinecone_index_name}' exists")
        
        # Get index
        index = pc.Index(pinecone_index_name)
        
        # Get index stats and check dimension
        try:
            stats = index.describe_index_stats()
            current_dimension = stats.dimension
            print(f"📊 Index Stats:")
            print(f"   - Total Vectors: {stats.total_vector_count}")
            print(f"   - Current Dimension: {current_dimension}")
            print(f"   - Required Dimension: {required_dimension}")
            print(f"   - Index Fullness: {stats.index_fullness}")
            
            # Check if dimension matches
            if current_dimension != required_dimension:
                print(f"\n⚠️  DIMENSION MISMATCH DETECTED!")
                print(f"   The index has dimension {current_dimension}, but embeddings require {required_dimension}")
                print(f"   This will cause errors when upserting vectors.")
                
                if stats.total_vector_count == 0:
                    print(f"\n💡 The index is empty. We can delete and recreate it with the correct dimension.")
                    response = input(f"   Delete and recreate index '{pinecone_index_name}'? (y/n): ")
                    if response.lower() == 'y':
                        print(f"🗑️  Deleting index '{pinecone_index_name}'...")
                        try:
                            pc.delete_index(pinecone_index_name)
                            print(f"✅ Index deleted")
                            
                            # Wait a bit for deletion to complete
                            import time
                            print("⏳ Waiting for index deletion to complete...")
                            time.sleep(5)
                            
                            # Create new index with correct dimension
                            print(f"🔧 Creating new index with dimension {required_dimension}...")
                            pc.create_index(
                                name=pinecone_index_name,
                                dimension=required_dimension,
                                metric="cosine",
                                spec=ServerlessSpec(cloud="aws", region="us-east-1")
                            )
                            print(f"✅ New index created with correct dimension")
                            
                            # Reconnect to new index
                            index = pc.Index(pinecone_index_name)
                        except Exception as recreate_error:
                            print(f"❌ Failed to recreate index: {recreate_error}")
                            return None
                    else:
                        print(f"⚠️  Cannot proceed with dimension mismatch. Please fix the index manually.")
                        return None
                else:
                    print(f"\n❌ Index has {stats.total_vector_count} vectors. Cannot automatically fix.")
                    print(f"   Please manually delete the index in Pinecone console or use a different index name.")
                    return None
        except Exception as stats_error:
            print(f"⚠️  Could not get index stats: {stats_error}")
        
        return index
        
    except Exception as e:
        print(f"❌ ERROR: Failed to connect to Pinecone: {e}")
        import traceback
        traceback.print_exc()
        return None

def test_openai_connection():
    """Test OpenAI connection for embeddings"""
    print("\n" + "=" * 60)
    print("Testing OpenAI Connection")
    print("=" * 60)
    
    openai_key = os.getenv("OPENAI_API_KEY")
    embedding_model = os.getenv("OPENAI_EMBEDDING_MODEL", "text-embedding-3-small")
    
    if not openai_key:
        print("❌ ERROR: OPENAI_API_KEY not found in environment variables")
        print("   Please set OPENAI_API_KEY in your .env file")
        return False
    
    try:
        from openai import OpenAI
        client = OpenAI(api_key=openai_key)
        
        # Test embedding generation
        print(f"✅ OpenAI API Key found")
        print(f"📋 Embedding Model: {embedding_model}")
        print("🧪 Testing embedding generation...")
        
        test_text = "Test product: Cappuccino"
        response = client.embeddings.create(
            input=test_text,
            model=embedding_model
        )
        
        embedding = response.data[0].embedding
        print(f"✅ Embedding generated successfully")
        print(f"   - Dimension: {len(embedding)}")
        print(f"   - First 5 values: {embedding[:5]}")
        
        return True
        
    except Exception as e:
        print(f"❌ ERROR: Failed to connect to OpenAI: {e}")
        import traceback
        traceback.print_exc()
        return False

def test_product_loading():
    """Test loading products from file"""
    print("\n" + "=" * 60)
    print("Testing Product Loading")
    print("=" * 60)
    
    try:
        products = load_products_from_file()
        print(f"✅ Loaded {len(products)} products from file")
        
        if len(products) > 0:
            print(f"📦 Sample products:")
            for i, product in enumerate(products[:3], 1):
                print(f"   {i}. {product.get('name', 'Unknown')} - PKR {product.get('price_pkr', product.get('price', 0))}")
        
        return products
        
    except Exception as e:
        print(f"❌ ERROR: Failed to load products: {e}")
        import traceback
        traceback.print_exc()
        return []

def test_embedding_service():
    """Test the embedding recommendation service"""
    print("\n" + "=" * 60)
    print("Testing Embedding Recommendation Service")
    print("=" * 60)
    
    # Get Pinecone index
    index = test_pinecone_connection()
    if not index:
        print("❌ Cannot proceed without Pinecone connection")
        return False
    
    # Test OpenAI
    if not test_openai_connection():
        print("❌ Cannot proceed without OpenAI connection")
        return False
    
    # Load products
    products = test_product_loading()
    if not products:
        print("❌ Cannot proceed without products")
        return False
    
    try:
        # Initialize service
        print("\n🔧 Initializing EmbeddingRecommendationService...")
        service = EmbeddingRecommendationService(pinecone_index=index)
        
        if not service.pinecone_available:
            print("❌ Embedding service not available")
            return False
        
        print("✅ EmbeddingRecommendationService initialized")
        
        # Test single product embedding
        print("\n🧪 Testing single product embedding...")
        if products:
            test_product = products[0]
            embedding = service.generate_product_embedding(test_product)
            if embedding:
                print(f"✅ Generated embedding for '{test_product.get('name', 'Unknown')}'")
                print(f"   - Dimension: {len(embedding)}")
            else:
                print(f"❌ Failed to generate embedding")
                return False
        
        # Test storing single product
        print("\n🧪 Testing single product storage...")
        if products:
            test_product = products[0]
            success = service.store_product_in_pinecone(test_product)
            if success:
                print(f"✅ Stored '{test_product.get('name', 'Unknown')}' in Pinecone")
            else:
                print(f"❌ Failed to store product")
        
        return True
        
    except Exception as e:
        print(f"❌ ERROR: Failed to test embedding service: {e}")
        import traceback
        traceback.print_exc()
        return False

def sync_all_products():
    """Sync all products to Pinecone"""
    print("\n" + "=" * 60)
    print("Syncing All Products to Pinecone")
    print("=" * 60)
    
    # Get Pinecone index
    index = test_pinecone_connection()
    if not index:
        print("❌ Cannot proceed without Pinecone connection")
        return False
    
    # Load products
    products = test_product_loading()
    if not products:
        print("❌ Cannot proceed without products")
        return False
    
    try:
        # Initialize service
        service = EmbeddingRecommendationService(pinecone_index=index)
        
        if not service.pinecone_available:
            print("❌ Embedding service not available")
            return False
        
        print(f"🔄 Starting sync of {len(products)} products...")
        print("   This may take a few minutes...")
        
        # Sync products
        result = service.sync_all_products_to_pinecone(products=products)
        
        print("\n" + "=" * 60)
        print("Sync Results")
        print("=" * 60)
        
        if result.get("success"):
            print(f"✅ Sync completed successfully!")
            print(f"   - Synced: {result.get('synced', 0)} products")
            print(f"   - Failed: {result.get('failed', 0)} products")
            
            if result.get('failed', 0) > 0:
                print(f"⚠️  {result.get('failed')} products failed to sync")
        else:
            print(f"❌ Sync failed: {result.get('error', 'Unknown error')}")
            return False
        
        # Verify sync
        print("\n🔍 Verifying sync...")
        try:
            stats = index.describe_index_stats()
            print(f"📊 Current Index Stats:")
            print(f"   - Total Vectors: {stats.total_vector_count}")
            print(f"   - Dimension: {stats.dimension}")
            
            # Test query
            if products:
                test_product = products[0]
                test_embedding = service.generate_product_embedding(test_product)
                if test_embedding:
                    query_result = index.query(
                        vector=test_embedding,
                        top_k=3,
                        include_metadata=True
                    )
                    print(f"\n🧪 Test Query Results (similar to '{test_product.get('name', 'Unknown')}'):")
                    for i, match in enumerate(query_result.matches[:3], 1):
                        print(f"   {i}. {match.metadata.get('name', 'Unknown')} (score: {match.score:.3f})")
        
        except Exception as verify_error:
            print(f"⚠️  Verification error: {verify_error}")
        
        return True
        
    except Exception as e:
        print(f"❌ ERROR: Failed to sync products: {e}")
        import traceback
        traceback.print_exc()
        return False

def main():
    """Main test function"""
    print("\n" + "=" * 60)
    print("Pinecone Connection & Embedding Sync Test")
    print("=" * 60)
    print()
    
    # Check environment variables
    print("📋 Checking environment variables...")
    pinecone_key = os.getenv("PINECONE_API_KEY")
    openai_key = os.getenv("OPENAI_API_KEY")
    pinecone_index = os.getenv("PINECONE_INDEX_NAME", "coffee-shop-index")
    
    if not pinecone_key:
        print("❌ PINECONE_API_KEY not set")
        print("   Please add it to your .env file")
        return
    
    if not openai_key:
        print("❌ OPENAI_API_KEY not set")
        print("   Please add it to your .env file")
        return
    
    print(f"✅ Environment variables found")
    print(f"   - Pinecone Index: {pinecone_index}")
    print()
    
    # Run tests
    print("\n" + "=" * 60)
    print("Running Tests")
    print("=" * 60)
    
    # Test 1: Pinecone Connection
    index = test_pinecone_connection()
    if not index:
        print("\n❌ Pinecone connection test failed. Please check your configuration.")
        return
    
    # Test 2: OpenAI Connection
    if not test_openai_connection():
        print("\n❌ OpenAI connection test failed. Please check your configuration.")
        return
    
    # Test 3: Product Loading
    products = test_product_loading()
    if not products:
        print("\n❌ Product loading test failed.")
        return
    
    # Test 4: Embedding Service
    if not test_embedding_service():
        print("\n❌ Embedding service test failed.")
        return
    
    # Test 5: Sync All Products
    print("\n" + "=" * 60)
    print("Ready to Sync Products")
    print("=" * 60)
    
    # Auto-proceed if running non-interactively, otherwise ask
    import sys
    auto_sync = '--auto-sync' in sys.argv
    
    if auto_sync:
        print(f"\n🔄 Auto-sync mode: Syncing all {len(products)} products...")
        response = 'y'
    else:
        response = input(f"\nDo you want to sync all {len(products)} products to Pinecone? (y/n): ")
    
    if response.lower() == 'y':
        success = sync_all_products()
        if success:
            print("\n✅ All tests passed and products synced successfully!")
        else:
            print("\n⚠️  Tests passed but product sync had issues.")
    else:
        print("\n⏭️  Skipping product sync.")
        print("   You can run this script again later to sync products.")
        print("   Or run with --auto-sync flag to skip confirmation.")
    
    print("\n" + "=" * 60)
    print("Test Complete")
    print("=" * 60)

if __name__ == "__main__":
    main()

