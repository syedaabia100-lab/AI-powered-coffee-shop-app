import axios, { AxiosInstance, AxiosResponse } from 'axios';
import { User, CoffeeProduct } from '../types/types';

// API Response Types
export interface ApiResponse<T = any> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  timestamp?: string;
}

export interface ChatRequest {
  messages: ChatMessage[];
  userId?: string;
  sessionId?: string;
}

export interface ChatResponse {
  type: 'text' | 'order';
  response: string;
  items?: string[]; // Product names when type is "order"
  agent?: string;
  confidence?: number;
  recommendations?: CoffeeProduct[];
  orderDetails?: any;
  orderNumber?: string;
  orderId?: string;
  // New structured order format
  intent?: string; // "confirm_order", "place_order", "finalize_order", "checkout", "order_submitted", etc.
  order?: {
    userId: string;
    items: Array<{
      id: string;
      name: string;
      price: number;
      quantity: number;
      total: number;
    }>;
    suggestions: any[];
    orderTotal: number;
    orderNumber: string;
    timestamp: number;
  };
}

// API Service Class
// In-memory auth token managed by Firebase auth flow
let authToken: string | null = null;

export function setApiAuthToken(token: string | null) {
  authToken = token;
}

class ApiService {
  private api: AxiosInstance;
  private baseURL: string;

  constructor() {
    // For development, use localhost. RunPod endpoint disabled
    this.baseURL = process.env.API_BASE_URL || 'http://localhost:8000';
    
    this.api = axios.create({
      baseURL: this.baseURL,
      timeout: parseInt(process.env.API_TIMEOUT || '90000'),
      headers: {
        'Content-Type': 'application/json',
      },
    });

    // Request interceptor for authentication
    this.api.interceptors.request.use(
      (config) => {
        // Add auth token if available
        const token = this.getAuthToken();
        if (token) {
          config.headers.Authorization = `Bearer ${token}`;
        }
        return config;
      },
      (error) => {
        return Promise.reject(error);
      }
    );

    // Response interceptor for error handling
    this.api.interceptors.response.use(
      (response: AxiosResponse) => {
        return response;
      },
      (error) => {
        this.handleApiError(error);
        return Promise.reject(error);
      }
    );
  }

  // Authentication methods
  private getAuthToken(): string | null {
    return authToken;
  }

  // Deprecated internal setter; keep for backward compatibility
  // Prefer using exported setApiAuthToken from this module
  private setAuthToken(token: string): void {
    authToken = token;
  }

  private handleApiError(error: any): void {
    if (error.response) {
      // Server responded with error status
      console.error('API Error:', error.response.status, error.response.data);
    } else if (error.request) {
      // Network error
      console.error('Network Error:', error.request);
    } else {
      // Other error
      console.error('Error:', error.message);
    }
  }

  // Chat/Conversation API
  async sendMessage(request: ChatRequest): Promise<ApiResponse<ChatResponse>> {
    try {
      const response = await this.api.post('/chat', request);
      return {
        success: true,
        data: response.data,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.response?.data?.error || error.message,
      };
    }
  }

  // OpenAI Chat API (via backend)
  // This method is kept for backward compatibility but now just calls the main sendMessage
  async sendMessageRunpod(request: ChatRequest): Promise<ApiResponse<ChatResponse>> {
    // RunPod is deprecated, use OpenAI via main endpoint
    return this.sendMessage(request);
  }

  // Product API
  async getProducts(): Promise<ApiResponse<CoffeeProduct[]>> {
    try {
      const response = await this.api.get('/products');
      return {
        success: true,
        data: response.data,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.response?.data?.error || error.message,
      };
    }
  }

  async getProductById(id: number): Promise<ApiResponse<CoffeeProduct>> {
    try {
      const response = await this.api.get(`/products/${id}`);
      return {
        success: true,
        data: response.data,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.response?.data?.error || error.message,
      };
    }
  }

  // User API
  async login(email: string, password: string): Promise<ApiResponse<User>> {
    try {
      const response = await this.api.post('/auth/login', { email, password });
      const { user, token } = response.data;
      
      if (token) {
        this.setAuthToken(token);
      }
      
      return {
        success: true,
        data: user,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.response?.data?.error || error.message,
      };
    }
  }

  async register(name: string, email: string, password: string): Promise<ApiResponse<User>> {
    try {
      const response = await this.api.post('/auth/register', { name, email, password });
      const { user, token } = response.data;
      
      if (token) {
        this.setAuthToken(token);
      }
      
      return {
        success: true,
        data: user,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.response?.data?.error || error.message,
      };
    }
  }

  async updateProfile(userId: string, updates: { name?: string; email?: string }): Promise<ApiResponse<User>> {
    try {
      const response = await this.api.put(`/users/${userId}`, updates);
      return {
        success: true,
        data: response.data,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.response?.data?.error || error.message,
      };
    }
  }

  // Favorites API
  async getFavorites(userId: string): Promise<ApiResponse<number[]>> {
    try {
      const response = await this.api.get(`/users/${userId}/favorites`);
      return {
        success: true,
        data: response.data,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.response?.data?.error || error.message,
      };
    }
  }

  async addFavorite(userId: string, productId: number): Promise<ApiResponse<void>> {
    try {
      await this.api.post(`/users/${userId}/favorites`, { productId });
      return {
        success: true,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.response?.data?.error || error.message,
      };
    }
  }

  async removeFavorite(userId: string, productId: number): Promise<ApiResponse<void>> {
    try {
      await this.api.delete(`/users/${userId}/favorites/${productId}`);
      return {
        success: true,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.response?.data?.error || error.message,
      };
    }
  }

  // Orders API
  async createOrder(userId: string, orderData: any): Promise<ApiResponse<any>> {
    try {
      const response = await this.api.post(`/users/${userId}/orders`, orderData);
      return {
        success: true,
        data: response.data,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.response?.data?.error || error.message,
      };
    }
  }

  async getOrders(userId: string): Promise<ApiResponse<any[]>> {
    try {
      const response = await this.api.get(`/users/${userId}/orders`);
      return {
        success: true,
        data: response.data,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.response?.data?.error || error.message,
      };
    }
  }

  // Loyalty API
  async getLoyalty(userId: string): Promise<ApiResponse<{ points: number; totalSpent: number; ordersCount: number; lastOrderAt: string | null }>> {
    try {
      const response = await this.api.get(`/users/${userId}/loyalty`);
      return {
        success: true,
        data: response.data,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.response?.data?.error || error.message,
      };
    }
  }

  // Loyalty Rewards
  async redeemReward(userId: string, rewardId: number): Promise<ApiResponse<{ points: number }>> {
    try {
      const response = await this.api.post(`/users/${userId}/rewards/redeem`, { rewardId });
      return {
        success: true,
        data: response.data,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.response?.data?.error || 'Failed to redeem reward',
      };
    }
  }

  // Health check
  async healthCheck(): Promise<ApiResponse<{ status: string }>> {
    try {
      const response = await this.api.get('/health');
      return {
        success: true,
        data: response.data,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.response?.data?.error || error.message,
      };
    }
  }
}

// Export singleton instance
export const apiService = new ApiService();
export default apiService;
