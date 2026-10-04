import { Pinecone } from '@pinecone-database/pinecone';

// Pinecone configuration
const pineconeConfig = {
  apiKey: process.env.PINECONE_API_KEY || '',
  environment: process.env.PINECONE_ENVIRONMENT || '',
};

// Initialize Pinecone
const pinecone = new Pinecone(pineconeConfig);

// Get the index
const getIndex = () => {
  const indexName = process.env.PINECONE_INDEX_NAME || '';
  return pinecone.index(indexName);
};

// Pinecone service for vector operations
export class PineconeService {
  // Query vectors (for semantic search)
  static async queryVectors(
    vector: number[],
    topK: number = 5,
    filter?: any,
    includeMetadata: boolean = true
  ) {
    try {
      const index = getIndex();
      const queryResponse = await index.query({
        vector,
        topK,
        filter,
        includeMetadata,
      });
      
      return queryResponse.matches;
    } catch (error: any) {
      console.error('Pinecone query error:', error);
      throw new Error('Failed to query vectors');
    }
  }

  // Upsert vectors (add or update)
  static async upsertVectors(vectors: Array<{
    id: string;
    values: number[];
    metadata?: any;
  }>) {
    try {
      const index = getIndex();
      const upsertResponse = await index.upsert(vectors);
      return upsertResponse;
    } catch (error: any) {
      console.error('Pinecone upsert error:', error);
      throw new Error('Failed to upsert vectors');
    }
  }

  // Delete vectors
  static async deleteVectors(ids: string[]) {
    try {
      const index = getIndex();
      const deleteResponse = await index.deleteMany(ids);
      return deleteResponse;
    } catch (error: any) {
      console.error('Pinecone delete error:', error);
      throw new Error('Failed to delete vectors');
    }
  }

  // Fetch vectors by IDs
  static async fetchVectors(ids: string[]) {
    try {
      const index = getIndex();
      const fetchResponse = await index.fetch(ids);
      return fetchResponse.records;
    } catch (error: any) {
      console.error('Pinecone fetch error:', error);
      throw new Error('Failed to fetch vectors');
    }
  }

  // Describe index stats
  static async describeIndexStats(filter?: Record<string, any>) {
    try {
      const index = getIndex();
      const stats = await index.describeIndexStats();
      return stats;
    } catch (error: any) {
      console.error('Pinecone stats error:', error);
      throw new Error('Failed to get index stats');
    }
  }

  // Search for similar products
  static async searchSimilarProducts(
    queryVector: number[],
    category?: string,
    topK: number = 10
  ) {
    try {
      const filter = category ? { category: { $eq: category } } : undefined;
      
      const matches = await this.queryVectors(
        queryVector,
        topK,
        filter,
        true
      );
      
      return matches.map(match => ({
        id: match.id,
        score: match.score,
        metadata: match.metadata
      }));
    } catch (error: any) {
      console.error('Product search error:', error);
      throw new Error('Failed to search similar products');
    }
  }

  // Store product embeddings
  static async storeProductEmbedding(
    productId: string,
    embedding: number[],
    metadata: {
      name: string;
      category: string;
      type: string;
      price: number;
      description?: string;
    }
  ) {
    try {
      await this.upsertVectors([{
        id: productId,
        values: embedding,
        metadata
      }]);
      
      return true;
    } catch (error: any) {
      console.error('Store embedding error:', error);
      throw new Error('Failed to store product embedding');
    }
  }

  // Store user preference embeddings
  static async storeUserPreference(
    userId: string,
    embedding: number[],
    metadata: {
      preferences: string[];
      categories: string[];
      priceRange?: string;
    }
  ) {
    try {
      await this.upsertVectors([{
        id: `user_${userId}`,
        values: embedding,
        metadata
      }]);
      
      return true;
    } catch (error: any) {
      console.error('Store user preference error:', error);
      throw new Error('Failed to store user preference');
    }
  }

  // Get personalized recommendations
  static async getPersonalizedRecommendations(
    userEmbedding: number[],
    topK: number = 5
  ) {
    try {
      const matches = await this.queryVectors(
        userEmbedding,
        topK,
        undefined,
        true
      );
      
      return matches
        .filter(match => !match.id.startsWith('user_')) // Exclude user vectors
        .map(match => ({
          productId: match.id,
          score: match.score,
          metadata: match.metadata
        }));
    } catch (error: any) {
      console.error('Personalized recommendations error:', error);
      throw new Error('Failed to get personalized recommendations');
    }
  }

  // Search by text (requires text-to-vector conversion)
  static async searchByText(
    text: string,
    topK: number = 5,
    category?: string
  ) {
    try {
      // Note: This requires a text embedding model
      // You'll need to implement text-to-vector conversion
      // For now, this is a placeholder
      console.log('Text search requires embedding model integration');
      
      // Placeholder: return empty results
      return [];
    } catch (error: any) {
      console.error('Text search error:', error);
      throw new Error('Failed to search by text');
    }
  }

  // Batch operations
  static async batchUpsert(vectors: Array<{
    id: string;
    values: number[];
    metadata?: any;
  }>, batchSize: number = 100) {
    try {
      const batches = [];
      for (let i = 0; i < vectors.length; i += batchSize) {
        batches.push(vectors.slice(i, i + batchSize));
      }
      
      const results = [];
      for (const batch of batches) {
        const result = await this.upsertVectors(batch);
        results.push(result);
      }
      
      return results;
    } catch (error: any) {
      console.error('Batch upsert error:', error);
      throw new Error('Failed to batch upsert vectors');
    }
  }

  // Health check
  static async healthCheck() {
    try {
      const stats = await this.describeIndexStats();
      // Use optional chaining and nullish coalescing for better type safety
      return {
        status: 'healthy',
        totalVectorCount: stats.totalRecordCount ?? 0,
        dimension: stats.dimension ?? 0,
        indexFullness: stats.indexFullness ?? 0
      };
    } catch (error: any) {
      return {
        status: 'unhealthy',
        error: error.message
      };
    }
  }
}

export default pinecone;
