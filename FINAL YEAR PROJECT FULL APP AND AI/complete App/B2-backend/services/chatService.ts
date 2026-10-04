import apiService, { ChatMessage, ChatRequest, ChatResponse } from './api';
// import { PineconeService } from './pinecone'; // DISABLED
import { FirestoreService } from './firebase';
import { CoffeeProduct } from '../types/types';
import { Storage } from '../utils/storage';

export interface ChatSession {
  id: string;
  userId: string;
  messages: ChatMessage[];
  currentAgent?: string;
  recommendations?: CoffeeProduct[];
  orderInProgress?: boolean;
  orderItems?: string[]; // Product names when order is detected
  userEmbedding?: number[]; // Store user's conversation embedding
}

export interface ChatState {
  session: ChatSession | null;
  isLoading: boolean;
  error: string | null;
}

class ChatService {
  private sessions: Map<string, ChatSession> = new Map();
  private readonly STORAGE_KEY_PREFIX = 'blissful.chat.session.';
  private hydrated = false;

  // Initialize and load sessions from storage
  async initialize(): Promise<void> {
    if (this.hydrated) return;
    
    try {
      // Load all sessions from storage
      // For now, we'll just load the most recent session per user
      // In a full implementation, you'd store multiple sessions
      const storedSession = await Storage.getItem('blissful.chat.currentSession');
      if (storedSession) {
        const session: ChatSession = JSON.parse(storedSession);
        this.sessions.set(session.id, session);
      }
      this.hydrated = true;
    } catch (error) {
      console.warn('Failed to load chat sessions from storage:', error);
      this.hydrated = true;
    }
  }

  // Persist session to storage
  private async persistSession(session: ChatSession): Promise<void> {
    try {
      await Storage.setItem('blissful.chat.currentSession', JSON.stringify(session));
      await Storage.setItem(`blissful.chat.session.${session.userId}`, JSON.stringify(session));
    } catch (error) {
      console.warn('Failed to persist chat session:', error);
    }
  }

  // Create a new chat session
  createSession(userId: string): ChatSession {
    const sessionId = `session_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const session: ChatSession = {
      id: sessionId,
      userId,
      messages: [],
      orderInProgress: false,
    };
    
    this.sessions.set(sessionId, session);
    this.persistSession(session);
    return session;
  }

  // Get existing session
  getSession(sessionId: string): ChatSession | null {
    return this.sessions.get(sessionId) || null;
  }

  // Get or create session for user (loads from storage if exists)
  async getOrCreateSession(userId: string): Promise<ChatSession> {
    await this.initialize();
    
    // Try to get existing session for user
    const existingSessions = this.getUserSessions(userId);
    if (existingSessions.length > 0) {
      // Use the most recent session
      return existingSessions[existingSessions.length - 1];
    }
    
    // Try to load from storage
    try {
      const storedSession = await Storage.getItem(`blissful.chat.session.${userId}`);
      if (storedSession) {
        const session: ChatSession = JSON.parse(storedSession);
        this.sessions.set(session.id, session);
        return session;
      }
    } catch (error) {
      console.warn('Failed to load session from storage:', error);
    }
    
    // Create new session if none exists
    return this.createSession(userId);
  }

  // Send message to the AI agent system with Pinecone integration
  async sendMessage(
    sessionId: string,
    message: string,
    userId: string
  ): Promise<{ success: boolean; response?: ChatResponse; error?: string }> {
    try {
      // Get or create session
      let session = this.getSession(sessionId);
      if (!session) {
        session = this.createSession(userId);
      }

      // Add user message to session
      const userMessage: ChatMessage = {
        role: 'user',
        content: message,
        timestamp: new Date().toISOString(),
      };
      
      session.messages.push(userMessage);

      // Prepare request for the Python backend
      const request: ChatRequest = {
        messages: session.messages,
        userId,
        sessionId,
      };

      // Use OpenAI via backend API
      const apiResponse = await apiService.sendMessage(request);
      
      if (apiResponse.success && apiResponse.data) {
        const response = apiResponse.data;
        
        // Handle new JSON format: { type: "text" | "order", response: "...", items: [...] }
        const responseType = response.type || 'text';
        const responseText = response.response || '';
        const orderItems = response.items || [];
        
        // Add assistant response to session
        const assistantMessage: ChatMessage = {
          role: 'assistant',
          content: responseText,
          timestamp: new Date().toISOString(),
        };
        
        session.messages.push(assistantMessage);
        session.currentAgent = response.agent || 'openai';
        
        // Update session with recommendations if provided
        if (response.recommendations) {
          session.recommendations = response.recommendations;
        }
        
        // Check if this is an order response
        if (responseType === 'order' && orderItems.length > 0) {
          session.orderInProgress = true;
          // Store order items in session for potential order placement
          session.orderItems = orderItems;
        } else {
          session.orderInProgress = false;
        }
        
        // Update session in storage
        this.sessions.set(sessionId, session);
        this.persistSession(session);
        
        // Store conversation embedding in Pinecone for future recommendations
        // await this.storeConversationEmbedding(session, userId); // DISABLED
        
        return {
          success: true,
          response,
        };
      } else {
        return {
          success: false,
          error: apiResponse.error || 'Failed to get response from AI agent',
        };
      }
    } catch (error: any) {
      console.error('Chat service error:', error);
      return {
        success: false,
        error: error.message || 'An unexpected error occurred',
      };
    }
  }

  // Store conversation embedding in Pinecone
  private async storeConversationEmbedding(session: ChatSession, userId: string) {
    try {
      // Create a simple embedding from conversation context
      // In production, you'll use a proper embedding model
      const conversationText = session.messages
        .map(msg => msg.content)
        .join(' ');
      
      // Simple hash-based embedding (replace with proper embedding model)
      const embedding = this.createSimpleEmbedding(conversationText);
      
      // Store user preference embedding
      // await PineconeService.storeUserPreference(userId, embedding, {
      //   preferences: this.extractPreferences(session.messages),
      //   categories: this.extractCategories(session.messages),
      //   priceRange: this.extractPriceRange(session.messages)
      // }); // DISABLED
      
      // Update session with embedding
      session.userEmbedding = embedding;
      
    } catch (error) {
      console.error('Failed to store conversation embedding:', error);
    }
  }

  // Create simple embedding (placeholder - replace with proper model)
  private createSimpleEmbedding(text: string): number[] {
    // This is a placeholder implementation
    // In production, use a proper embedding model like OpenAI's text-embedding-ada-002
    const words = text.toLowerCase().split(/\s+/);
    const embedding = new Array(384).fill(0); // 384-dimensional vector
    
    words.forEach((word, index) => {
      const hash = this.simpleHash(word);
      embedding[index % 384] = (hash % 100) / 100; // Normalize to 0-1
    });
    
    return embedding;
  }

  // Simple hash function
  private simpleHash(str: string): number {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convert to 32-bit integer
    }
    return Math.abs(hash);
  }

  // Extract user preferences from conversation
  private extractPreferences(messages: ChatMessage[]): string[] {
    const preferences: string[] = [];
    const text = messages.map(msg => msg.content).join(' ').toLowerCase();
    
    // Extract coffee preferences
    if (text.includes('espresso') || text.includes('strong')) preferences.push('strong_coffee');
    if (text.includes('latte') || text.includes('milk')) preferences.push('milk_based');
    if (text.includes('cold') || text.includes('iced')) preferences.push('cold_drinks');
    if (text.includes('hot')) preferences.push('hot_drinks');
    if (text.includes('sweet') || text.includes('caramel')) preferences.push('sweet_drinks');
    if (text.includes('bitter') || text.includes('dark')) preferences.push('dark_roast');
    
    return preferences;
  }

  // Extract categories from conversation
  private extractCategories(messages: ChatMessage[]): string[] {
    const categories: string[] = [];
    const text = messages.map(msg => msg.content).join(' ').toLowerCase();
    
    if (text.includes('coffee')) categories.push('coffee');
    if (text.includes('tea')) categories.push('tea');
    if (text.includes('pastry') || text.includes('cake')) categories.push('pastries');
    if (text.includes('sandwich')) categories.push('food');
    
    return categories;
  }

  // Extract price range from conversation
  private extractPriceRange(messages: ChatMessage[]): string {
    const text = messages.map(msg => msg.content).join(' ').toLowerCase();
    
    if (text.includes('cheap') || text.includes('budget')) return 'low';
    if (text.includes('expensive') || text.includes('premium')) return 'high';
    return 'medium';
  }

  // Get personalized recommendations using Pinecone
  async getPersonalizedRecommendations(userId: string, topK: number = 5): Promise<CoffeeProduct[]> {
    try {
      const session = this.getUserSessions(userId)[0];
      if (!session?.userEmbedding) {
        return [];
      }

      // const recommendations = await PineconeService.getPersonalizedRecommendations(
      //   session.userEmbedding,
      //   topK
      // ); // DISABLED
      const recommendations: any[] = [];

      // Fetch product details from Firebase
      const products: CoffeeProduct[] = [];
      for (const rec of recommendations) {
        try {
          const product = await FirestoreService.getProductById(rec.productId);
          if (product) {
            products.push(product);
          }
        } catch (error) {
          console.error(`Failed to fetch product ${rec.productId}:`, error);
        }
      }

      return products;
    } catch (error) {
      console.error('Failed to get personalized recommendations:', error);
      return [];
    }
  }

  // Search products using Pinecone
  async searchProducts(query: string, category?: string, topK: number = 10): Promise<CoffeeProduct[]> {
    try {
      // Create embedding for search query
      const queryEmbedding = this.createSimpleEmbedding(query);
      
      // const searchResults = await PineconeService.searchSimilarProducts(
      //   queryEmbedding,
      //   category,
      //   topK
      // ); // DISABLED
      const searchResults: any[] = [];

      // Fetch product details from Firebase
      const products: CoffeeProduct[] = [];
      for (const result of searchResults) {
        try {
          const product = await FirestoreService.getProductById(result.productId);
          if (product) {
            products.push(product);
          }
        } catch (error) {
          console.error(`Failed to fetch product ${result.productId}:`, error);
        }
      }

      return products;
    } catch (error) {
      console.error('Failed to search products:', error);
      return [];
    }
  }

  // Get conversation history
  getConversationHistory(sessionId: string): ChatMessage[] {
    const session = this.getSession(sessionId);
    return session?.messages || [];
  }

  // Clear conversation history
  clearConversation(sessionId: string): void {
    const session = this.getSession(sessionId);
    if (session) {
      session.messages = [];
      session.recommendations = undefined;
      session.orderInProgress = false;
      session.userEmbedding = undefined;
      this.sessions.set(sessionId, session);
      this.persistSession(session);
    }
  }

  // Get current recommendations
  getCurrentRecommendations(sessionId: string): CoffeeProduct[] {
    const session = this.getSession(sessionId);
    return session?.recommendations || [];
  }

  // Check if order is in progress
  isOrderInProgress(sessionId: string): boolean {
    const session = this.getSession(sessionId);
    return session?.orderInProgress || false;
  }

  // Get current agent
  getCurrentAgent(sessionId: string): string | undefined {
    const session = this.getSession(sessionId);
    return session?.currentAgent;
  }

  // End session
  endSession(sessionId: string): void {
    this.sessions.delete(sessionId);
  }

  // Get all active sessions for a user
  getUserSessions(userId: string): ChatSession[] {
    return Array.from(this.sessions.values()).filter(
      session => session.userId === userId
    );
  }

  // Store product embeddings in Pinecone (for admin use)
  async storeProductEmbeddings(products: CoffeeProduct[]): Promise<void> {
    try {
      for (const product of products) {
        const embedding = this.createSimpleEmbedding(
          `${product.name} ${product.type} ${product.category}`
        );
        
        // await PineconeService.storeProductEmbedding(
        //   product.id.toString(),
        //   embedding,
        //   {
        //     name: product.name,
        //     category: product.category,
        //     type: product.type,
        //     price: product.price,
        //     description: `${product.name} - ${product.type}`
        //   }
        // ); // DISABLED
      }
    } catch (error) {
      console.error('Failed to store product embeddings:', error);
      throw error;
    }
  }
}

// Export singleton instance
export const chatService = new ChatService();
export default chatService;
