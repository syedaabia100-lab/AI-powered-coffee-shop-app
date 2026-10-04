import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TextInput, Pressable, Alert, ActivityIndicator } from 'react-native';
import { Send, Bot, User, ShoppingCart, CheckCircle } from 'lucide-react-native';
import { chatService } from '../../services/chatService';
import { useUser } from '../../contexts/UserContext';
import { useTheme } from '../../contexts/ThemeContext';
import { router } from 'expo-router';
import { db } from '../../services/firebase';
import { doc, setDoc } from 'firebase/firestore';
import { CoffeeProduct } from '../../types/types';

interface Message {
  id: string;
  text: string;
  isBot: boolean;
  timestamp: Date;
  type?: 'text' | 'order';
  items?: string[];
}

export default function ChatScreen() {
  const { user } = useUser();
  const { colors } = useTheme();
  const [message, setMessage] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const [isLoadingSession, setIsLoadingSession] = useState(true);
  const [recommendations, setRecommendations] = useState<CoffeeProduct[]>([]);
  const [recommendationsDismissed, setRecommendationsDismissed] = useState(false);
  
  // Handle message input change and detect Enter key to send
  const handleMessageChange = (text: string) => {
    // Check if the text ends with a newline (Enter was pressed)
    if (text.endsWith('\n') && !text.endsWith('\n\n')) {
      // Remove the newline and send the message
      const messageToSend = text.trim();
      if (messageToSend && !isSending) {
        setMessage(''); // Clear input first
        sendMessage(messageToSend);
        return;
      }
    }
    // Otherwise, just update the message normally
    setMessage(text);
  };

  // Initialize a chat session and load from storage when user is available
  useEffect(() => {
    const loadSession = async () => {
      if (user) {
        setIsLoadingSession(true);
        const uid = user.id || 'guest';
        
        // Get or create session (loads from storage if exists)
        const session = await chatService.getOrCreateSession(uid);
        sessionIdRef.current = session.id;
        
        // Convert ChatMessage[] to Message[] format
        if (session.messages && session.messages.length > 0) {
          const convertedMessages: Message[] = session.messages.map((msg, index) => ({
            id: `msg-${index}-${Date.now()}`,
            text: msg.content,
            isBot: msg.role === 'assistant',
            timestamp: new Date(msg.timestamp || new Date().toISOString()),
            type: undefined, // Will be set from response if needed
            items: undefined,
          }));
          setMessages(convertedMessages);
        } else {
          // No messages, show welcome message only for truly new sessions
          setMessages([{
            id: 'welcome-1',
            text: 'Hello! Welcome to Blissful Coffee. How can I help you today?',
            isBot: true,
            timestamp: new Date(),
          }]);
        }
        
        // Don't load recommendations from session - they should only appear once per API response
        // Recommendations are ephemeral and should not persist across app reloads
        setRecommendations([]);
        setRecommendationsDismissed(false);
        
        setIsLoadingSession(false);
      }
    };
    
    loadSession();
  }, [user]);

  const sendMessage = async (textOverride?: string) => {
    const text = (textOverride ?? message).trim();
    if (!text || isSending) return;
    // Clear input only when sending from input box
    if (!textOverride) setMessage('');
    setMessage('');
    setError(null);

    const userMessage: Message = {
      id: Date.now().toString(),
      text,
      isBot: false,
      timestamp: new Date(),
    };
    setMessages(prev => [...prev, userMessage]);

    // Get or create session (loads from storage if exists)
    if (!sessionIdRef.current) {
      const session = await chatService.getOrCreateSession(user?.id || 'guest');
      sessionIdRef.current = session.id;
    }
    const sessionId = sessionIdRef.current;

    try {
      setIsSending(true);
      
      // Check if this message is requesting menu/recommendations
      const textLower = text.toLowerCase();
      const menuKeywords = ["menu", "show menu", "see menu", "what do you have", "what's on the menu", "list menu", "display menu", "show me the menu", "recommend", "suggest", "recommendations", "suggestions", "what should i order", "what would you recommend"];
      const isMenuRequest = menuKeywords.some(keyword => textLower.includes(keyword));
      
      // Reset dismissed flag if user explicitly requests menu/recommendations
      if (isMenuRequest) {
        setRecommendationsDismissed(false);
      }
      
      // Clear recommendations when sending a new message - they should only appear once per response
      setRecommendations([]);
      const result = await chatService.sendMessage(sessionId, text, user?.id || 'guest');
      if (result.success && result.response) {
        const response = result.response;
        const botMessage: Message = {
          id: (Date.now() + 1).toString(),
          text: response.response || '',
          isBot: true,
          timestamp: new Date(),
          type: response.type || 'text',
          items: response.items || [],
        };
        setMessages(prev => [...prev, botMessage]);
        
        // Check if this is an order confirmation
        const isOrderConfirmation = response.type === "order" && 
          ["confirm_order", "place_order", "finalize_order"].includes(response.intent || "");
        
        // Reset dismissed flag when order is confirmed - recommendations can appear after new order
        if (isOrderConfirmation) {
          setRecommendationsDismissed(false);
        }
        
        // Only show recommendations if:
        // 1. User explicitly requested menu/recommendations, OR
        // 2. This is an order confirmation, AND
        // 3. Recommendations haven't been dismissed
        const shouldShowRecommendations = (isMenuRequest || isOrderConfirmation) && !recommendationsDismissed;
        
        // Update recommendations if provided and should be shown
        if (shouldShowRecommendations && response.recommendations && response.recommendations.length > 0) {
          setRecommendations(response.recommendations);
        } else {
          // Explicitly clear if no recommendations in this response or shouldn't show
          setRecommendations([]);
        }
        
        // Check if this is a confirmed order that needs to be saved
        const SAVE_ORDER_TRIGGERS = [
          'confirm_order',
          'place_order',
          'finalize_order',
          'checkout',
          'order_submitted'
        ];
        
        // Debug logging
        console.log('📦 Chat Response:', {
          type: response.type,
          intent: response.intent,
          hasOrder: !!response.order,
          orderNumber: response.orderNumber
        });
        
        if (response.intent && SAVE_ORDER_TRIGGERS.includes(response.intent) && response.order) {
          console.log('💾 Attempting to save order to Firestore:', response.order.orderNumber);
          
          // Save order to Firestore
          try {
            const orderRef = doc(db, 'orders', response.order.orderNumber);
            const orderData = {
              ...response.order,
              status: 'pending',
              serviceType: 'Pickup',
              paymentMethod: 'Cash/Wallet',
              placedAt: new Date().toISOString(),
              createdAt: new Date().toISOString(),
              source: 'chat'
            };
            
            console.log('📝 Order data to save:', orderData);
            await setDoc(orderRef, orderData);
            console.log('✅ Order saved to Firestore:', response.order.orderNumber);
            
            // Show success message
            Alert.alert(
              'Order Confirmed!',
              `Your order ${response.order.orderNumber} has been saved. Total: PKR ${response.order.orderTotal}`,
              [
                { text: 'OK', style: 'default' },
                { 
                  text: 'View Orders', 
                  onPress: () => router.push('/(tabs)/orders') 
                },
              ]
            );
          } catch (error: any) {
            console.error('❌ Failed to save order to Firestore:', error);
            console.error('❌ Error details:', error.message, error.stack);
            Alert.alert(
              'Order Save Error',
              `Your order was confirmed but could not be saved: ${error.message}. Please contact support.`,
              [{ text: 'OK' }]
            );
          }
        } else if (response.type === 'order' && response.items && response.items.length > 0) {
          // Order detected but not confirmed yet - show alert
          const orderItems = response.items;
          setTimeout(() => {
            Alert.alert(
              'Order Detected!',
              `I've detected your order for: ${orderItems.join(', ')}. Please confirm to complete your order.`,
              [
                { text: 'OK', style: 'cancel' },
              ]
            );
          }, 500);
        }
      } else {
        setError(result.error || 'Failed to get response.');
      }
    } catch (e: any) {
      setError(e?.message || 'Unexpected error.');
    } finally {
      setIsSending(false);
    }
  };

  const handleProductPress = (product: CoffeeProduct) => {
    Alert.alert(
      product.name,
      `${product.name}\nPKR ${product.price}\n${product.type}`,
      [
        { text: 'Cancel', style: 'cancel' },
        { 
          text: 'Add to Order', 
          onPress: () => {
            const orderMessage = `I'd like to add ${product.name} to my order.`;
            setMessage(orderMessage);
          }
        },
      ]
    );
  };

  const styles = StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    header: {
      backgroundColor: colors.primary,
      paddingTop: 60,
      paddingHorizontal: 24,
      paddingBottom: 20,
      alignItems: 'center',
    },
    headerTitle: {
      fontSize: 18,
      fontWeight: '600',
      color: 'white',
      marginBottom: 4,
    },
    headerSubtitle: {
      fontSize: 14,
      color: 'rgba(255, 255, 255, 0.8)',
    },
    messagesContainer: {
      flex: 1,
      padding: 16,
    },
    messageContainer: {
      marginBottom: 16,
    },
    botMessage: {
      alignItems: 'flex-start',
    },
    userMessage: {
      alignItems: 'flex-end',
    },
    messageContent: {
      maxWidth: '80%',
    },
    messageHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: 8,
      gap: 8,
    },
    messageIcon: {
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    messageSender: {
      fontSize: 12,
      fontWeight: '500',
      color: colors.textSecondary,
    },
    messageBubble: {
      borderRadius: 16,
      paddingHorizontal: 16,
      paddingVertical: 12,
    },
    botBubble: {
      backgroundColor: colors.surface,
      borderBottomLeftRadius: 4,
    },
    userBubble: {
      backgroundColor: colors.primary,
      borderBottomRightRadius: 4,
    },
    messageText: {
      fontSize: 16,
      lineHeight: 20,
    },
    botMessageText: {
      color: colors.text,
    },
    userMessageText: {
      color: 'white',
    },
    inputContainer: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      padding: 16,
      backgroundColor: colors.card,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      gap: 12,
    },
    textInput: {
      flex: 1,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 20,
      paddingHorizontal: 16,
      paddingVertical: 12,
      fontSize: 16,
      maxHeight: 100,
      backgroundColor: colors.surface,
      color: colors.text,
    },
    sendButton: {
      backgroundColor: colors.primary,
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
    },
    sendButtonDisabled: {
      backgroundColor: colors.textSecondary,
    },
    orderBubble: {
      borderWidth: 2,
      borderColor: '#4CAF50',
      backgroundColor: colors.surface,
    },
    orderHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBottom: 8,
      paddingBottom: 8,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    orderHeaderText: {
      fontSize: 14,
      fontWeight: '600',
      color: '#4CAF50',
    },
    orderItemsContainer: {
      marginTop: 12,
      paddingTop: 12,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    orderItemsTitle: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.text,
      marginBottom: 8,
    },
    orderItem: {
      marginBottom: 4,
    },
    orderItemText: {
      fontSize: 14,
      color: colors.textSecondary,
    },
    viewOrderButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: colors.primary,
      paddingVertical: 10,
      paddingHorizontal: 16,
      borderRadius: 8,
      marginTop: 12,
    },
    viewOrderButtonText: {
      color: '#fff',
      fontSize: 14,
      fontWeight: '600',
    },
    recommendationsContainer: {
      padding: 10,
      backgroundColor: colors.card,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      maxHeight: 140,
    },
    recommendationsHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 8,
    },
    recommendationsTitle: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.text,
    },
    closeButton: {
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: colors.border,
      justifyContent: 'center',
      alignItems: 'center',
    },
    closeButtonText: {
      fontSize: 16,
      color: colors.text,
      fontWeight: 'bold',
    },
    recommendationsScroll: {
      marginHorizontal: -10,
      paddingHorizontal: 10,
    },
    recommendationCard: {
      backgroundColor: colors.surface,
      padding: 8,
      borderRadius: 8,
      marginRight: 8,
      minWidth: 100,
      maxWidth: 100,
      borderWidth: 1,
      borderColor: colors.border,
    },
    recommendationName: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.text,
      marginBottom: 4,
    },
    recommendationPrice: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.primary,
    },
  });

  return (
    <View style={styles.container}>
      <ScrollView style={styles.messagesContainer} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>Coffee Assistant</Text>
          <Text style={styles.headerSubtitle}>Online now</Text>
        </View>
        {isLoadingSession ? null : messages.map((msg) => (
          <View
            key={msg.id}
            style={[
              styles.messageContainer,
              msg.isBot ? styles.botMessage : styles.userMessage,
            ]}
          >
            <View style={styles.messageContent}>
              <View style={styles.messageHeader}>
                <View style={styles.messageIcon}>
                  {msg.isBot ? (
                    <Bot size={16} color="#C67C4E" />
                  ) : (
                    <User size={16} color="white" />
                  )}
                </View>
                <Text style={styles.messageSender}>
                  {msg.isBot ? 'Coffee Assistant' : 'You'}
                </Text>
              </View>
              <View
                style={[
                  styles.messageBubble,
                  msg.isBot ? styles.botBubble : styles.userBubble,
                  msg.type === 'order' && styles.orderBubble,
                ]}
              >
                {msg.type === 'order' && msg.items && msg.items.length > 0 && (
                  <View style={styles.orderHeader}>
                    <CheckCircle size={18} color="#4CAF50" />
                    <Text style={styles.orderHeaderText}>Order Detected</Text>
                  </View>
                )}
                <Text
                  style={[
                    styles.messageText,
                    msg.isBot ? styles.botMessageText : styles.userMessageText,
                  ]}
                >
                  {msg.text}
                </Text>
                {msg.type === 'order' && msg.items && msg.items.length > 0 && (
                  <View style={styles.orderItemsContainer}>
                    <Text style={styles.orderItemsTitle}>Items:</Text>
                    {msg.items.map((item, index) => (
                      <View key={index} style={styles.orderItem}>
                        <Text style={styles.orderItemText}>• {item}</Text>
                      </View>
                    ))}
                    <Pressable
                      style={styles.viewOrderButton}
                      onPress={() => router.push('/(tabs)/orders')}
                    >
                      <ShoppingCart size={16} color="#fff" />
                      <Text style={styles.viewOrderButtonText}>View Order</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            </View>
          </View>
        ))}

        {error && (
          <View style={{ paddingHorizontal: 16, marginBottom: 10 }}>
            <Text style={{ color: '#DC2626' }}>{error}</Text>
          </View>
        )}

        {isSending && (
          <View style={[styles.messageContainer, styles.botMessage]}>
            <View style={styles.messageContent}>
              <View style={styles.messageHeader}>
                <View style={styles.messageIcon}>
                  <Bot size={16} color="#C67C4E" />
                </View>
                <Text style={styles.messageSender}>Coffee Assistant</Text>
              </View>
              <View style={[styles.messageBubble, styles.botBubble]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <ActivityIndicator size="small" color="#C67C4E" />
                  <Text style={[styles.messageText, styles.botMessageText]}>Typing...</Text>
                </View>
              </View>
            </View>
          </View>
        )}

      </ScrollView>

      {/* Recommendations */}
      {(() => {
        const validRecommendations = recommendations.filter(product => product && product.name && product.price && product.price > 0);
        return validRecommendations.length > 0 ? (
          <View style={styles.recommendationsContainer}>
            <View style={styles.recommendationsHeader}>
              <Text style={styles.recommendationsTitle}>Recommended for you:</Text>
              <Pressable
                style={styles.closeButton}
                onPress={() => {
                  setRecommendations([]);
                  setRecommendationsDismissed(true);
                }}
              >
                <Text style={styles.closeButtonText}>✕</Text>
              </Pressable>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.recommendationsScroll}>
              {validRecommendations.map((product) => (
                <Pressable
                  key={product.id}
                  style={styles.recommendationCard}
                  onPress={() => handleProductPress(product)}
                >
                  <Text style={styles.recommendationName} numberOfLines={2}>
                    {product.name}
                  </Text>
                  <Text style={styles.recommendationPrice}>PKR {product.price}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null;
      })()}

      <View style={styles.inputContainer}>
        <TextInput
          style={styles.textInput}
          placeholder="Type your message..."
          placeholderTextColor={colors.textSecondary}
          value={message}
          onChangeText={handleMessageChange}
          multiline
          maxLength={500}
          blurOnSubmit={false}
          returnKeyType="send"
          onSubmitEditing={() => {
            if (message.trim() && !isSending) {
              sendMessage();
            }
          }}
        />
        <Pressable
          style={[styles.sendButton, (!message.trim() || isSending) && styles.sendButtonDisabled]}
          onPress={() => { void sendMessage(); }}
          disabled={!message.trim() || isSending}
        >
          <Send size={20} color="white" />
        </Pressable>
      </View>
    </View>
  );
}