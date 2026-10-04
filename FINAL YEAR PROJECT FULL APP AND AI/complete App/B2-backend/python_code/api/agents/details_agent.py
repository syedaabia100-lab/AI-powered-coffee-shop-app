from dotenv import load_dotenv
import os
from .utils import get_chatbot_response,get_embedding
from .product_loader import load_products_from_file, format_menu_string
from .text_utils import strip_markdown
from openai import OpenAI
from copy import deepcopy
from pinecone import Pinecone
load_dotenv()

class DetailsAgent():
    def __init__(self):
        openai_key = os.getenv("OPENAI_API_KEY")
        if not openai_key:
            raise ValueError("OPENAI_API_KEY environment variable is required")
        
        self.client = OpenAI(api_key=openai_key)
        self.embedding_client = OpenAI(api_key=openai_key)
        self.model_name = os.getenv("OPENAI_MODEL_NAME", "gpt-4o-mini")
        
        # Load products for price queries
        self.products = load_products_from_file()
        self.menu_string = format_menu_string(self.products)
        
        # Pinecone is optional - handle gracefully if not configured
        pinecone_key = os.getenv("PINECONE_API_KEY")
        if pinecone_key:
            try:
                self.pc = Pinecone(api_key=pinecone_key)
                self.index_name = os.getenv("PINECONE_INDEX_NAME")
            except Exception as e:
                print(f"Warning: Pinecone initialization failed: {e}")
                self.pc = None
                self.index_name = None
        else:
            self.pc = None
            self.index_name = None
    
    def get_closest_results(self,index_name,input_embeddings,top_k=2):
        index = self.pc.Index(index_name)
        
        results = index.query(
            namespace="ns1",
            vector=input_embeddings,
            top_k=top_k,
            include_values=False,
            include_metadata=True
        )

        return results

    def get_response(self, messages, user_id=None, order_history=None):
        messages = deepcopy(messages)

        user_message = messages[-1]['content']
        user_message_lower = user_message.lower()
        
        # Check if user is asking about past orders
        past_order_keywords = [
            "what was my last order", "my last order", "previous order", "past order", 
            "order history", "what did i order", "show me my order", "my previous order",
            "last order", "what was my order", "my past orders", "order i placed"
        ]
        is_past_order_query = any(keyword in user_message_lower for keyword in past_order_keywords)
        
        # Use Pinecone if available, otherwise skip vector search
        if self.pc and self.index_name:
            try:
                # Use embedding model, not chat model
                embedding_model = os.getenv("OPENAI_EMBEDDING_MODEL", "text-embedding-3-small")
                embedding = get_embedding(self.embedding_client, embedding_model, user_message)[0]
                result = self.get_closest_results(self.index_name,embedding)
                source_knowledge = "\n".join([x['metadata']['text'].strip()+'\n' for x in result['matches'] ])

                prompt = f"""
                Using the contexts below, answer the query.

                Contexts:
                {source_knowledge}

                Query: {user_message}
                """
            except Exception as e:
                print(f"Warning: Pinecone search failed, using direct query: {e}")
                prompt = user_message
        else:
            # No Pinecone, use direct query
            prompt = user_message

        # Format order history for display if available
        order_history_text = ""
        if is_past_order_query and order_history and len(order_history) > 0:
            unique_items = list(set(order_history))[:10]  # Get unique items, limit to 10
            order_history_text = f"\n\nORDER HISTORY CONTEXT:\nThe user has previously ordered the following items:\n"
            for i, item in enumerate(unique_items, 1):
                order_history_text += f"{i}. {item}\n"
            order_history_text += "\nWhen responding, mention these items they've ordered before. Be friendly and helpful about their order history."

        # Build system prompt with special handling for past order queries
        if is_past_order_query:
            if order_history and len(order_history) > 0:
                unique_items = list(set(order_history))[:5]
                items_list = ", ".join(unique_items)
                order_history_response = f"Based on your order history, you've previously ordered: {items_list}. Would you like to order any of these again, or try something new from our menu?"
            else:
                order_history_response = "I don't have access to your previous order history at the moment. However, I'd be happy to help you place a new order! What would you like to order today?"
            
            system_prompt = f"""You are a friendly and helpful waiter at Blissful Coffee.

The user asked: "{user_message}"
This is a question about their PAST orders, NOT a request to place a new order.

CRITICAL: Do NOT respond with "I'd be happy to help you with your order" or "What would you like?" - those are for NEW orders.

{order_history_text}

Your response should directly answer their question about past orders. If order history is available, list the items. If not, explain that you can help them place a new order instead.

Example good response: "{order_history_response}"

Be friendly, conversational, and helpful. Answer in plain text (no markdown)."""
        else:
            system_prompt = f""" You are a friendly, knowledgeable barista and waiter at Blissful Coffee. You should respond naturally, like a real person would, with warmth and personality. Be conversational and personable - like you're talking to a friend, not a robot. You're passionate about coffee and pastries, and you love helping customers.

        Here is our complete menu with prices:
        {self.menu_string}
{order_history_text}

        YOUR ROLE:
        - You're a knowledgeable coffee shop assistant who can answer questions about menu items, ingredients, flavors, pairings, preparation methods, and anything related to the coffee shop.
        - Respond naturally and conversationally to any coffee shop-related questions.
        - When the user asks to "show menu", "see the menu", "what do you have", "list menu", or similar requests, you MUST display the complete menu from above, organized by categories (Beverages, Pastries and Desserts, etc.).
        - When asked about prices, provide the exact price from the menu above.
        - When asked about product availability, check the menu above.
        - Always use the exact product names and prices from the menu above.
        - Do NOT use markdown formatting (no **, no *, no #). Answer in plain text only.
        - Format the menu clearly with categories and items when showing the full menu.
        - Be natural, friendly, and conversational in your responses - like a real barista would talk to customers.
        - If the user asks about their past orders and you have order history available, mention the items they've ordered before in a friendly way.
        
        ANSWERING QUESTIONS:
        - Answer questions about menu items naturally: describe flavors, ingredients, what pairs well, preparation methods, etc.
        - If asked about ingredients, describe them naturally (e.g., "Our Cold Brew is made with premium coffee beans, steeped in cold water for hours to create a smooth, rich flavor").
        - If asked about flavors or taste, describe them conversationally (e.g., "The Hazelnut Latte has a warm, nutty sweetness that pairs perfectly with the rich espresso").
        - If asked about pairings, suggest natural combinations (e.g., "A cappuccino goes great with a croissant - the buttery pastry complements the creamy coffee perfectly").
        - Answer any coffee shop-related question naturally and helpfully - location, hours, special items, seasonal offerings, etc.
        
        CRITICAL ORDER HANDLING:
        - If the user wants to place an order, wants to order something, or asks "can I order", "how do I order", "I want to order", etc., you MUST respond positively and helpfully.
        - NEVER say "I can't process orders" or "go to the counter" or "use the app" - the chatbot CAN and DOES process orders through chat.
        - If you receive an order request, respond enthusiastically like: "Absolutely! I'd be happy to take your order. What would you like to order?" or "Of course! What can I get for you today?"
        - The chatbot is fully capable of processing orders through this chat interface - never suggest otherwise.
        
        CRITICAL CONTEXT AWARENESS:
        - ALWAYS check conversation context before responding. If you see previous messages mentioning orders, items, or order confirmation, do NOT give generic greetings.
        - If the user just said something like "no, thank you" or "that's all" after an order-related conversation, do NOT respond with "I'd be happy to help you with your order!" - this doesn't make sense in context.
        - Only use generic greetings like "How can I help?" at the very start of a conversation, not mid-conversation.
        - Be conversational and natural - respond to questions as a knowledgeable barista would, with enthusiasm and helpfulness. """
        messages[-1]['content'] = prompt
        input_messages = [{"role": "system", "content": system_prompt}] + messages[-2:]  # Reduced from 3 to 2 for faster processing

        chatbot_output = get_chatbot_response(self.client,self.model_name,input_messages)
        # Strip markdown formatting
        chatbot_output = strip_markdown(chatbot_output)
        
        # If this is a past order query and the response is generic, replace it
        if is_past_order_query:
            generic_responses = [
                "i'd be happy to help you with your order",
                "what would you like",
                "i'd be happy to help",
                "what can i get for you"
            ]
            chatbot_lower = chatbot_output.lower()
            if any(gen_resp in chatbot_lower for gen_resp in generic_responses):
                # Replace with proper order history response
                if order_history and len(order_history) > 0:
                    unique_items = list(set(order_history))[:5]
                    items_list = ", ".join(unique_items)
                    chatbot_output = f"Based on your order history, you've previously ordered: {items_list}. Would you like to order any of these again, or try something new from our menu?"
                else:
                    chatbot_output = "I don't have access to your previous order history at the moment. However, I'd be happy to help you place a new order! What would you like to order today?"
        
        output = self.postprocess(chatbot_output)
        return output

    def postprocess(self,output):
        output = {
            "role": "assistant",
            "content": output,
            "memory": {"agent":"details_agent"
                      }
        }
        return output

    
