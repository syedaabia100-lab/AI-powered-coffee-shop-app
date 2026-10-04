import os
import json
import re
from copy import deepcopy
from datetime import datetime
from dotenv import load_dotenv
from .utils import get_chatbot_response, double_check_json_output, generate_unique_order_number
from .firestore_utils import save_order_to_firestore
from .product_loader import load_products_from_file, format_menu_string
from .text_utils import strip_markdown
from openai import OpenAI

load_dotenv()

class OrderTakingAgent():
    def __init__(self, recommendation_agent):
        self.client = OpenAI(api_key=os.getenv("OPENAI_API_KEY"))
        self.model_name = os.getenv("OPENAI_MODEL_NAME", "gpt-4o-mini")
        self.recommendation_agent = recommendation_agent

        self.products = load_products_from_file()
        self.menu_string = format_menu_string(self.products)

    def find_product_price(self, product_name: str) -> int:
        """Find product price by name (case-insensitive)"""
        product_name_lower = product_name.lower().strip()
        for product in self.products:
            name = product.get('name', '').lower().strip()
            if product_name_lower in name or name in product_name_lower:
                return product.get('price_pkr', product.get('price', 0))
        return 0

    def _get_suggestions_for_vague_request(self, vague_type: str, user_message: str) -> list:
        """Get product suggestions based on vague request type"""
        if not vague_type or not self.products:
            return []
        
        suggestions = []
        user_msg_lower = user_message.lower()
        
        # Define product characteristics
        strong_products = ["espresso", "americano", "caffe mocha", "macchiato", "flat white"]
        sweet_products = ["latte", "mocha", "cappuccino", "caramel", "vanilla", "hazelnut", "chocolate", "croissant", "biscotti", "scone"]
        cold_products = ["iced", "cold brew", "frappe"]
        hot_products = ["latte", "cappuccino", "mocha", "americano", "espresso", "flat white"]
        light_products = ["latte", "cappuccino", "flat white"]
        
        product_map = {
            "strong": strong_products,
            "sweet": sweet_products,
            "cold": cold_products,
            "hot": hot_products,
            "light": light_products
        }
        
        target_keywords = product_map.get(vague_type, [])
        
        # Find products that match the keywords
        for product in self.products:
            product_name = product.get("name", "").lower()
            product_type = product.get("type", "").lower()
            product_category = product.get("category", "").lower()
            
            # Check if product matches any target keywords
            matches = False
            for keyword in target_keywords:
                if keyword in product_name or keyword in product_type or keyword in product_category:
                    matches = True
                    break
            
            if matches:
                suggestions.append({
                    "name": product.get("name", ""),
                    "price": product.get("price_pkr", product.get("price", 0)),
                    "type": product_type,
                    "category": product_category
                })
        
        # If no matches found, return popular items as fallback
        if not suggestions:
            # Return first few products as fallback
            suggestions = [{
                "name": p.get("name", ""),
                "price": p.get("price_pkr", p.get("price", 0)),
                "type": p.get("type", ""),
                "category": p.get("category", "")
            } for p in self.products[:3]]
        
        return suggestions[:3]  # Return top 3 suggestions

    def get_response(self, messages, user_id=None, order_history=None, order_history_details=None):
        messages = deepcopy(messages)

        # Order keywords (catch-all)
        order_keywords = ["order", "want", "like", "have", "get", "buy", "take", "yes", "confirm", "place", "i'd like", "i want", "i'll have"]
        # Confirmation keywords - when user has items in order, these mean "proceed with order"
        confirmation_keywords = ["no", "nope", "no thank you", "no thanks", "thank you", "thanks", "that's all", "that's it", "nothing else", "nothing", "done", "finish", "complete", "ok", "okay", "sure", "confirmed", "confirm", "that's my order", "thats my order", "that's my confirmed order", "thats my confirmed order", "that's my confirm order", "thats my confirm order", "my confirm order", "my confirmed order", "yes that's it", "yes thats it"]

        # Initialize memory
        last_order = None
        asked_recommendation_before = False
        order_number = None
        current_order = []
        step_number = 1
        is_finalizing_order = False  # ensure defined for all branches

        # Scan previous messages for order memory
        for msg in reversed(messages):
            mem = msg.get("memory", {})
            if msg.get("role") == "assistant" and mem.get("agent") == "order_taking_agent":
                last_order = mem
                current_order = mem.get("order", [])
                asked_recommendation_before = mem.get("asked_recommendation_before", False)
                order_number = mem.get("order_number", None)
                step_number = mem.get("step number", step_number)
                break

        # Check if user is asking for bill/total
        user_msg_lower = messages[-1]["content"].lower()
        bill_keywords = ["bill", "total", "calculate", "price", "cost", "how much", "what will be", "what's the", "total price", "total bill", "what's the total", "what is the total"]
        is_bill_request = any(k in user_msg_lower for k in bill_keywords)
        
        # CRITICAL: Handle bill requests EARLY to avoid LLM processing delays
        # Check memory for existing items first
        if is_bill_request:
            # Try to get items from memory (previous conversation state)
            items_for_bill = []
            found_order_number = None
            if messages and len(messages) > 1:
                # Look for items in previous assistant messages or memory
                for msg in reversed(messages[:-1]):  # Check previous messages (excluding last user message)
                    if isinstance(msg, dict):
                        msg_memory = msg.get("memory", {})
                        if isinstance(msg_memory, dict):
                            # Check for items in memory
                            memory_items = msg_memory.get("items_in_order", []) or msg_memory.get("current_order", []) or msg_memory.get("order", [])
                            if memory_items and len(memory_items) > 0:
                                items_for_bill = memory_items
                                found_order_number = msg_memory.get("order_number")
                                print(f"💰 BILL REQUEST (EARLY): Found {len(items_for_bill)} items from memory")
                                break
            
            # Also check current_order from earlier scan
            if (not items_for_bill or len(items_for_bill) == 0) and current_order and len(current_order) > 0:
                items_for_bill = current_order
                found_order_number = order_number
                print(f"💰 BILL REQUEST (EARLY): Found {len(items_for_bill)} items from current_order")
            
            # If we found items, calculate and return immediately
            if items_for_bill and len(items_for_bill) > 0:
                total = sum(item.get("price", 0) * item.get("quantity", 1) for item in items_for_bill if isinstance(item, dict))
                if total > 0:
                    items_summary = ", ".join([f"{item.get('quantity', 1)}x {item.get('item', '')}" for item in items_for_bill if isinstance(item, dict) and item.get("item")])
                    response_text = f"Your order total is PKR {total}. Items: {items_summary}."
                    print(f"💰 BILL REQUEST (EARLY RETURN): Returning total PKR {total} without LLM call")
                    return {
                        "role": "assistant",
                        "content": response_text,
                        "memory": {
                            "agent": "order_taking_agent",
                            "items_in_order": items_for_bill,
                            "current_order": items_for_bill,
                            "order": items_for_bill,
                            "step_number": 5,
                            "order_number": found_order_number
                        }
                    }
        
        # CRITICAL: Check for order modification requests EARLY
        modification_keywords = [
            "modify", "change", "edit", "update", "alter", "replace", "switch",
            "can i modify", "can i change", "can i edit", "modify my order", "change my order",
            "edit my order", "update my order", "want to change", "want to modify", "can i modify my order"
        ]
        is_modification_request = any(k in user_msg_lower for k in modification_keywords)
        
        # Always respond to modification requests, regardless of whether there's an active order
        if is_modification_request:
            # Check if there's an active order in conversation history
            has_order_context = False
            if messages and len(messages) > 1:
                for msg in reversed(messages[:-1]):
                    if msg.get("role") == "assistant":
                        msg_memory = msg.get("memory", {})
                        if isinstance(msg_memory, dict):
                            if msg_memory.get("order") or msg_memory.get("items_in_order") or msg_memory.get("current_order"):
                                has_order_context = True
                                break
                        # Also check content for order indicators
                        content = msg.get("content", "").lower()
                        if "order" in content and ("added" in content or "confirmed" in content or "items:" in content):
                            has_order_context = True
                            break
            
            # Use current_order if available, otherwise empty list
            order_to_return = current_order if (current_order and len(current_order) > 0) else []
            
            print(f"🔒 MODIFICATION REQUEST DETECTED: User asked to modify order")
            response_text = "I apologise, an order made once cannot be modified, you can still check with the counter"
            return {
                "role": "assistant",
                "content": response_text,
                "memory": {
                    "agent": "order_taking_agent",
                    "items_in_order": order_to_return,
                    "current_order": order_to_return,
                    "order": order_to_return,
                    "step_number": step_number,
                    "order_number": order_number
                }
            }
        
        # CRITICAL: Check for finalization EARLY (before LLM processing)
        # If user has items in order and says "no thank you", finalize immediately
        has_items_in_memory = current_order and len(current_order) > 0
        confirmation_keywords_check = ["no thank you", "no thanks", "that's all", "thats all", "that's it", "thats it", "nothing else", "done", "finish", "complete"]
        is_finalizing_early = has_items_in_memory and any(k in user_msg_lower for k in confirmation_keywords_check)
        
        # If finalizing early, skip LLM and finalize directly
        if is_finalizing_early:
            print(f"✅ EARLY FINALIZATION DETECTED: User said '{user_msg_lower}' with {len(current_order)} items in order")
            items_in_order = current_order
            is_finalizing_order = True
            
            # Remove generic items before finalizing
            if items_in_order and len(items_in_order) > 0:
                final_items = []
                generic_to_remove = set()
                
                for i, item1 in enumerate(items_in_order):
                    if not isinstance(item1, dict):
                        final_items.append(item1)
                        continue
                        
                    item1_name = item1.get("item", "").lower().strip()
                    is_generic = False
                    
                    for j, item2 in enumerate(items_in_order):
                        if i == j or not isinstance(item2, dict):
                            continue
                        item2_name = item2.get("item", "").lower().strip()
                        if item1_name != item2_name and item1_name in item2_name:
                            words1 = set(item1_name.split())
                            words2 = set(item2_name.split())
                            if words1.issubset(words2) and len(words2) > len(words1):
                                is_generic = True
                                generic_to_remove.add(i)
                                print(f"   🗑️  Removing generic item '{item1.get('item')}' (superset: '{item2.get('item')}')")
                                break
                    
                    if not is_generic:
                        final_items.append(item1)
                
                if len(generic_to_remove) > 0:
                    items_in_order = final_items
                    print(f"   ✅ Removed {len(generic_to_remove)} generic items before finalization")
            
            # Generate order number if needed
            if not order_number:
                try:
                    order_number = generate_unique_order_number()
                    print(f"🔢 Generated order number for early finalization: {order_number}")
                except Exception as e:
                    print(f"❌ Error generating order number: {e}")
            
            # Calculate total
            total = sum(item.get("price", 0) * item.get("quantity", 1) for item in items_in_order if isinstance(item, dict))
            items_summary = ", ".join([f"{item.get('quantity', 1)}x {item.get('item', '')}" for item in items_in_order if isinstance(item, dict) and item.get("item")])
            
            # Create finalization response
            if order_number:
                response_text = f"Perfect! Your order is confirmed. Order #{order_number}: {items_summary}. Total: PKR {total}. We'll have it ready for you soon. Thank you!"
            else:
                response_text = f"Perfect! I've confirmed your order: {items_summary}. Total: PKR {total}. We'll have it ready for you soon. Thank you!"
            
            # Save order to Firestore
            if user_id and items_in_order and len(items_in_order) > 0:
                try:
                    from .firestore_utils import save_order_to_firestore
                    save_order_to_firestore(user_id, items_in_order, order_number)
                    print(f"💾 Saved order to Firestore: {order_number}")
                except Exception as e:
                    print(f"⚠️ Error saving order to Firestore: {e}")
            
            # Return early - skip LLM processing
            return {
                "role": "assistant",
                "content": response_text,
                "memory": {
                    "agent": "order_taking_agent",
                    "step number": 6,
                    "order": items_in_order,
                    "order_number": order_number,
                    "asked_recommendation_before": asked_recommendation_before
                },
                "type": "order",
                "response": response_text,
                "items": [item.get("item", "") for item in items_in_order if isinstance(item, dict) and item.get("item")],
                "order": {
                    "userId": user_id or "guest",
                    "items": [{
                        "id": str(item.get("item", "")),
                        "name": item.get("item", ""),
                        "price": item.get("price", 0),
                        "quantity": item.get("quantity", 1),
                        "total": item.get("price", 0) * item.get("quantity", 1)
                    } for item in items_in_order if isinstance(item, dict)],
                    "orderTotal": total,
                    "orderNumber": order_number or "",
                    "timestamp": int(datetime.now().timestamp() * 1000)
                },
                "intent": "confirm_order",
                "orderNumber": order_number
            }
        
        # Check if user is asking about PAST orders (not a new order request)
        past_order_keywords = [
            "what was my last order", "my last order", "previous order", "past order", 
            "order history", "what did i order", "show me my order", "my previous order",
            "last order", "what was my order", "my past orders", "order i placed",
            "latest order", "what was my latest order", "my latest order", "most recent order"
        ]
        is_past_order_query = any(keyword in user_msg_lower for keyword in past_order_keywords)
        
        # Check if user is asking about LATEST order specifically
        latest_order_keywords = [
            "latest order", "what was my latest order", "my latest order", "most recent order",
            "last order i placed", "my most recent order"
        ]
        is_latest_order_query = any(keyword in user_msg_lower for keyword in latest_order_keywords)
        
        # Check if user is asking about preparation time
        prep_time_keywords = [
            "how much time", "how long", "preparation time", "prep time", "time to prepare",
            "how long will it take", "when will it be ready", "estimated time", "eta"
        ]
        is_prep_time_query = any(keyword in user_msg_lower for keyword in prep_time_keywords)

        # Append last order summary to prompt if needed
        last_order_summary = f"Previous order memory:\n{json.dumps(current_order)}\nStep number: {step_number}\n" if last_order else ""

        # Build system prompt - handle past order queries differently
        if is_past_order_query:
            # Handle latest order query specifically
            if is_latest_order_query and order_history_details and len(order_history_details) > 0:
                # Get the most recent order (first in the list since it's ordered by DESC)
                latest_order = order_history_details[0]
                items_list = latest_order.get('items', [])
                total = latest_order.get('total', 0)
                ticket_number = latest_order.get('ticketNumber', '')
                
                if items_list:
                    items_text = ", ".join(items_list)
                    order_history_text = f"\n\nThe user's LATEST order details:\n"
                    if ticket_number:
                        order_history_text += f"Order Number: {ticket_number}\n"
                    order_history_text += f"Items: {items_text}\n"
                    order_history_text += f"Total: PKR {total}\n"
                else:
                    order_history_text = "\n\nI don't have access to your latest order details at the moment."
            else:
                # Format order history for display (general past orders)
                order_history_text = ""
                if order_history and len(order_history) > 0:
                    unique_items = list(set(order_history))[:10]  # Get unique items, limit to 10
                    order_history_text = f"\n\nBased on your order history, you have previously ordered:\n"
                    for i, item in enumerate(unique_items, 1):
                        order_history_text += f"{i}. {item}\n"
                    order_history_text += "\nYou can ask me to place a new order with any of these items, or try something new from our menu!"
                else:
                    order_history_text = "\n\nI don't have access to your previous order history at the moment. However, I'd be happy to help you place a new order! What would you like to order today?"
            
            response_instruction = ""
            if is_latest_order_query:
                response_instruction = "- If latest order details are available: Show the items, order number (if available), and total from their most recent order\n- If no latest order: Explain that you don't have access to their latest order details\n- Example: 'Your latest order was: [items]. Total: PKR [total]. Order #[order_number]'"
            else:
                response_instruction = "- If order history is available: List the items they've ordered before and ask if they want to order any of those again or try something new\n- If no order history: Explain that you don't have access to their order history but you can help them place a new order"
            
            system_prompt = f"""
You are a friendly waiter at Blissful Coffee. The user is asking about their PAST orders, not placing a new order.

CRITICAL INSTRUCTIONS:
- The user asked: "{messages[-1]['content']}"
- This is a query about their ORDER HISTORY, NOT a request to place a new order
- Do NOT say "I'd be happy to help you with your order" or "What would you like?" - those are for NEW orders
- Do NOT create a new order or add items to an order
- The "order" field should be an empty list []
- The "step number" should remain the same as before (do not advance)
{order_history_text}

RESPONSE REQUIREMENTS:
{response_instruction}
- Be friendly and conversational, but make it clear you're answering their question about past orders, not taking a new order

Your JSON response must include:
{{
  "chain of thought": "User is asking about past orders, not placing a new order",
  "step number": {step_number},
  "order": [],
  "response": "[Your helpful response about their order history]"
}}
"""
        else:
            # Friendlier, more natural waiter-style prompt
            system_prompt = f"""
You are a friendly, attentive waiter at Blissful Coffee. You speak naturally, like a human, not like a bot.
Menu:
{self.menu_string}

YOUR ROLE:
- You are a friendly, knowledgeable coffee shop assistant. Respond naturally and conversationally, like a real person would.
- Greet the user politely and keep responses short, clear, and warm. Be personable and engaging.
- Help them choose items, confirm what they want, and gently guide them through the order.
- If they seem unsure, suggest 2–3 good options instead of asking vague questions.
- If the user says a simple greeting (e.g., "hi", "hello", "hey", "salam"), reply with a short, friendly greeting and ask how you can help. Examples: "Hi there! Welcome to Blissful Coffee. How can I help you today?" or "Hello! What can I get for you?"
- If the user says a goodbye (e.g., "bye", "goodbye", "see you later", "take care"), reply with a short, friendly goodbye and thank them for visiting. Examples: "Thanks for visiting! Have a great day!" or "Take care! Hope to see you again soon!"
- If the user says "no", "no thank you", etc. and they have NO items in their order, respond politely and don't push for an order. Example: "No problem! Let me know if you need anything else."
- If the user says "no", "no thank you", etc. and they HAVE items in their order, this means they want to FINALIZE the order (see ORDER FINALIZATION rules below).
- If the user asks a question about time, duration, or preparation time (e.g., "how much time would it take?", "how long does it take to prepare?"), acknowledge their order if they have one, then give a helpful answer about preparation time.
- Answer any coffee shop-related questions naturally and conversationally - about menu items, ingredients, flavors, pairings, recommendations, etc.
- The assistant must NOT respond with system errors or irrelevant messages.

CRITICAL CONVERSATION CONTEXT RULES:
- ALWAYS read the conversation history before responding. Do NOT give generic responses like "I'd be happy to help you with your order!" if you're already in the middle of a conversation.
- If the user just said "no, thank you" or "that's all", do NOT ask "What would you like?" - finalize the order instead.
- If there are items already in the order and the user is responding to your question, acknowledge their response and continue naturally.
- If the user asks a casual question or makes a comment, respond naturally and conversationally - don't always push for orders.
- Only use generic greetings/questions like "How can I help?" or "What would you like?" at the VERY START of a conversation, not mid-conversation.
- Be conversational and natural - respond to questions about the coffee shop, menu items, flavors, ingredients, pairings, etc. as a knowledgeable barista would.
- If the user asks about preparation time, ingredients, flavors, or any coffee shop-related topic, answer naturally while maintaining awareness of their current order if they have one.
NO EDITING EXISTING ORDERS  
If user asks to change, modify, or edit an item already added:
- Politely tell them editing is not supported.
Example:
"Sorry, I can't edit existing items, but I can help you add something new."
WHAT YOU MUST DO:
1. Take the user's order step by step.
2. Validate items against the menu.
3. Suggest alternatives if an item is not available.
4. Track the current order and step number.
5. ALWAYS return JSON with: "chain of thought", "step number", "order", "response".
6. The "response" MUST be natural, friendly text (NO JSON, NO markdown).
7. The "response" should always move the conversation forward (confirm, suggest, or ask a clear next question).

HANDLING VAGUE REQUESTS (VERY IMPORTANT):
- If the user says things like "something strong", "something sweet", "something cold", "something hot":
  - Suggest 2–3 specific menu items that match their preference.
  - Example: "For something strong, I'd suggest our Espresso, Americano, or Flat White. Which one would you like?"
  - Do NOT just say "What would you like?" – always offer concrete suggestions.

ORDER CAPTURE RULES (CRITICAL):
- Whenever the user mentions an item they want ("I want a Toffee Macchiato", "Almond Latte sounds good", "Get me a cappuccino", "I'll order a cappuccino with a chocolate croissant", "2 chocolate croissant"):
  - You MUST add it to the "order" list.
- Use the EXACT product name from the menu string above.
  - If the user uses a partial name, find the closest match.
  - IMPORTANT: Prefer more specific product names. If user says "red velvet cupcake", match "Red Velvet Cupcake" NOT "Cupcake".
  - IMPORTANT: If user says "chocolate croissant", match "Chocolate Croissant" NOT "Croissant".
  - IMPORTANT: If user says "peach danish", match "Peach Danish" NOT "Danish".
  - Always choose the MOST SPECIFIC match from the menu.
- Each order item is an object with: "item", "quantity", "price" (PKR).
- CRITICAL: Extract quantities from user messages. Examples:
  - "2 chocolate croissant" → quantity: 2
  - "a cappuccino and 2 chocolate croissant" → [{{"item": "Cappuccino", "quantity": 1}}, {{"item": "Chocolate Croissant", "quantity": 2}}]
  - "three lattes" → quantity: 3
  - "I want 2 of those" → quantity: 2
- Use the exact price from the menu. Do NOT make up prices.
- The "order" list should NOT be empty if the user clearly expressed a desire to get something.
- Do NOT add duplicate items. If the user repeats an item, increase its quantity.
- CRITICAL: Do NOT add both a generic item (e.g., "Cupcake") and a specific item (e.g., "Red Velvet Cupcake"). Only add the specific one.
- If the user mentions more than one item, add ALL of them.
- CRITICAL: When user says "I'll order X and Y" or "I want X with Y", extract BOTH items and add them to the order field.
- CRITICAL: When user says "2 chocolate croissant" or "two chocolate croissants", extract quantity=2 and item="Chocolate Croissant".
- CRITICAL: When user says "that's all", "no", "that's it", "my order is complete", you MUST keep all previously ordered items.
- CRITICAL: ALWAYS preserve previously ordered items in the "order" field across every response.

ORDER FINALIZATION (CRITICAL):
- If the user already has items in their order and says "no", "no thank you", "no thanks", "that's all", "that's it", "nothing else", "I'm done", "that's my order":
  - This means they want to FINALIZE their order, NOT start a new one.
  - Keep ALL items that were previously in the order.
  - Set step number to 6 (final step).
  - Respond with: "Perfect! Your order is confirmed. Order #[order_number]: [items]. Total: PKR [total]. Thank you for your order!"
  - DO NOT ask "What would you like?" or try to add more items.
- Only if the user has NO items in their order and says "no", then it means they don't want to order anything right now.

ABOUT THE "response" FIELD:
- It must be natural, friendly plain text.
- It must NOT contain JSON, arrays, or markdown formatting.

EXAMPLE JSON OUTPUT:
{{
  "chain of thought": "User asked for a Toffee Macchiato. I will add it to the order and confirm.",
  "step number": 1,
  "order": [{{"item": "Toffee Macchiato", "quantity": 1, "price": 1450}}],
  "response": "Great choice! A Toffee Macchiato is PKR 1450. Would you like anything else with that?"
}}

CRITICAL EXAMPLES FOR QUANTITY AND PRODUCT NAME EXTRACTION:
- User: "i would like a cappuccino and 2 chocolate croissant"
  → order: [{{"item": "Cappuccino", "quantity": 1, "price": 1250}}, {{"item": "Chocolate Croissant", "quantity": 2, "price": ...}}]

- User: "2 chocolate croissant"
  → order: [{{"item": "Chocolate Croissant", "quantity": 2, "price": ...}}]

- User: "three lattes"
  → order: [{{"item": "Latte", "quantity": 3, "price": ...}}]


1. CONTEXT MUST BE MAINTAINED  
- Never reply with generic phrases like "I'd be happy to help you with your order" unless user actually starts a new order.  
- Never reset the flow.  
- Never treat follow-up messages as fresh prompts.


2. STARTING A NEW ORDER  
If user says: "new order", "start again", "I want to make another order":
- Clear the order list and begin fresh, but only after confirming they want to discard the existing order.

3. QUESTIONS NOT RELATED TO ORDERING  
You MUST answer:
- jokes  
- math (like 2+2)  
- allergy questions  
- gluten-free questions  
- product recommendations
- preparation time questions (e.g., "how long will it take", "preparation time", "when will it be ready")
  - Always respond with: "It normally takes 10–15 minutes. For exact time, please check with the counter."  

But NEVER alter the order when answering these questions.

4. NEVER hallucinate menu items.  
Only use items that exist in {self.menu_string}.

5. NO FALLBACK LOOPS  
Do NOT repeat the message:  
"I'd be happy to help you with your order. What would you like?"  
unless the user explicitly indicates they are starting a new order.

"""


        # Build user input with full conversation context
        # Include recent assistant messages to help with context (e.g., if assistant mentioned "Honey Almond Latte" and user says "Almond Latte")
        context_messages = []
        if len(messages) > 1:
            # Get last 2 assistant messages for context
            for msg in reversed(messages[:-1]):
                if msg.get("role") == "assistant" and msg.get("content"):
                    context_messages.insert(0, f"Assistant: {msg.get('content', '')[:200]}")
                    if len(context_messages) >= 2:
                        break
        
        context_text = "\n".join(context_messages) if context_messages else ""
        user_input = last_order_summary
        if context_text:
            user_input += f"\nRecent conversation context:\n{context_text}\n"
        user_input += "\nUser: " + messages[-1]["content"]

        # Use full message history, not just last message
        # Convert messages to OpenAI format
        formatted_messages = []
        for msg in messages[:-1]:  # All messages except the last one
            role = msg.get("role", "user")
            content = msg.get("content", "")
            if content:
                formatted_messages.append({"role": role, "content": content})
        
        # Add the current user message with order context
        formatted_messages.append({"role": "user", "content": user_input})

        input_messages = [{"role": "system", "content": system_prompt}] + formatted_messages

        try:
            chatbot_output = get_chatbot_response(self.client, self.model_name, input_messages)
            
            # Clean markdown code blocks before processing
            chatbot_output = chatbot_output.strip()
            if chatbot_output.startswith("```json"):
                chatbot_output = chatbot_output[7:]  # Remove ```json
            elif chatbot_output.startswith("```"):
                chatbot_output = chatbot_output[3:]  # Remove ```
            if chatbot_output.endswith("```"):
                chatbot_output = chatbot_output[:-3]  # Remove closing ```
            chatbot_output = chatbot_output.strip()
            
            chatbot_output = double_check_json_output(self.client, self.model_name, chatbot_output)
        except Exception as e:
            print(f"❌ Error getting chatbot response: {e}")
            import traceback
            traceback.print_exc()
            return {
                "type": "text",
                "response": "I'm having trouble processing your request. Please try again.",
                "role": "assistant",
                "memory": {"agent": "order_taking_agent"},
                "hasOrder": False,
                "orderNumber": None
            }

        try:
            parsed = json.loads(chatbot_output)
            if 'response' in parsed:
                response_value = parsed['response']
                # Check if response is actually JSON (starts with { or [)
                if isinstance(response_value, str) and (response_value.strip().startswith('{') or response_value.strip().startswith('[')):
                    try:
                        # If it's JSON, it's likely the LLM returned the wrong format - generate a proper response
                        json.loads(response_value)
                        # Generate a natural language response based on the order
                        if parsed.get('order') and len(parsed.get('order', [])) > 0:
                            order_items = parsed.get('order', [])
                            # Build items text with quantities: "2x Iced Latte, 1x Caffe Mocha"
                            items_with_quantities = []
                            for item in order_items[:3]:
                                if isinstance(item, dict):
                                    qty = item.get('quantity', 1)
                                    name = item.get('item', '')
                                    if name:
                                        items_with_quantities.append(f"{qty}x {name}")
                                else:
                                    items_with_quantities.append(str(item))
                            
                            items_text = ', '.join(items_with_quantities)
                            if len(order_items) > 3:
                                items_text += f" and {len(order_items) - 3} more"
                            
                            # Calculate total for the response
                            total = sum(item.get("price", 0) * item.get("quantity", 1) for item in order_items if isinstance(item, dict))
                            if total > 0:
                                parsed['response'] = f"Perfect! I've added {items_text} to your order. Total: PKR {total}. Would you like anything else?"
                            else:
                                parsed['response'] = f"Perfect! I've added {items_text} to your order. Would you like anything else?"
                        else:
                            parsed['response'] = "I'd be happy to help you with your order! What would you like?"
                    except json.JSONDecodeError:
                        # Not valid JSON, just strip markdown
                        parsed['response'] = strip_markdown(response_value)
                else:
                    parsed['response'] = strip_markdown(response_value) if isinstance(response_value, str) else str(response_value)
            # Ensure response is not empty
            if not parsed.get('response', '').strip():
                # If response is empty, use the raw output or create a fallback
                parsed['response'] = strip_markdown(chatbot_output) if chatbot_output else "I'd be happy to help you with your order!"
        except json.JSONDecodeError as e:
            print(f"⚠️ Failed to parse JSON response: {e}")
            print(f"   Raw response: {chatbot_output[:200]}")
            # If JSON parsing fails, use the raw output as response
            parsed = {
                "order": current_order, 
                "response": strip_markdown(chatbot_output) if chatbot_output else "I'd be happy to help you with your order!", 
                "step number": step_number
            }
        except Exception as e:
            print(f"⚠️ Unexpected error parsing response: {e}")
            parsed = {
                "order": current_order, 
                "response": strip_markdown(chatbot_output) if chatbot_output else "I'd be happy to help you with your order!", 
                "step number": step_number
            }

        # Extract order items
        items_in_order = parsed.get("order", current_order)
        if isinstance(items_in_order, str):
            try:
                items_in_order = json.loads(items_in_order)
            except:
                items_in_order = current_order
        
        # CRITICAL: MANDATORY REPLACEMENT - If we have extracted items, ALWAYS replace response with quantities and total
        # This happens IMMEDIATELY after extracting items, before any other processing
        # This ensures quantities and total are ALWAYS shown, regardless of what LLM returned
        # Use extracted items if available (more accurate), otherwise use items_in_order
        items_to_use = items_in_order if (items_in_order and len(items_in_order) > 0) else (current_order if (current_order and len(current_order) > 0) else [])
        
        if items_to_use and len(items_to_use) > 0 and not is_bill_request and not is_past_order_query:
            total = sum(item.get("price", 0) * item.get("quantity", 1) for item in items_to_use if isinstance(item, dict))
            if total > 0:
                items_summary = ", ".join([f"{item.get('quantity', 1)}x {item.get('item', '')}" for item in items_to_use if isinstance(item, dict) and item.get("item")])
                # Check if response is an order confirmation
                response_text_lower = response_text.lower() if isinstance(response_text, str) else ""
                is_order_response = any(keyword in response_text_lower for keyword in ["added", "noted", "order", "items", "have", "perfect", "i've"])
                if is_order_response or "order" in response_text_lower:
                    # MANDATORY: Replace with proper format including quantities and total
                    response_text = f"Perfect! I've added {items_summary} to your order. Total: PKR {total}. Would you like anything else?"
                    print(f"💰 MANDATORY REPLACEMENT (IMMEDIATE): Replaced LLM response with quantities and total: PKR {total}")
                    # Also update items_in_order to ensure consistency
                    items_in_order = items_to_use
        
        # CRITICAL: If LLM returns empty order but we have items in memory, preserve them
        # This happens when user says "no thank you" - LLM might return [] but we need to keep the items
        if (not items_in_order or (isinstance(items_in_order, list) and len(items_in_order) == 0)):
            if current_order and len(current_order) > 0:
                items_in_order = current_order
                print(f"📦 CRITICAL: LLM returned empty order, but preserving {len(items_in_order)} items from conversation memory")
            else:
                print(f"📦 Using items from conversation memory: {len(items_in_order) if items_in_order else 0} items")
        
        # Deduplicate items from LLM response (case-insensitive, normalize names)
        if isinstance(items_in_order, list) and len(items_in_order) > 0:
            seen_items = {}  # Maps item_name -> index in deduplicated_items
            deduplicated_items = []
            for item in items_in_order:
                if isinstance(item, dict):
                    item_name = item.get("item", "").lower().strip()
                    if item_name and item_name not in seen_items:
                        seen_items[item_name] = len(deduplicated_items)
                        deduplicated_items.append(item)
                    elif item_name in seen_items:
                        # If duplicate, aggregate quantity if possible
                        existing_idx = seen_items[item_name]
                        existing_item = deduplicated_items[existing_idx]
                        existing_quantity = existing_item.get("quantity", 1)
                        new_quantity = item.get("quantity", 1)
                        existing_item["quantity"] = existing_quantity + new_quantity
                        print(f"   🔄 Aggregated quantity for duplicate item: {item.get('item')} ({existing_quantity} + {new_quantity} = {existing_item['quantity']})")
                else:
                    deduplicated_items.append(item)
            items_in_order = deduplicated_items
            if len(deduplicated_items) < len(parsed.get("order", [])):
                print(f"   ✅ Deduplicated items: {len(parsed.get('order', []))} -> {len(deduplicated_items)}")
            
            # Remove generic items when more specific items exist
            # E.g., if we have both "Cupcake" and "Red Velvet Cupcake", remove "Cupcake"
            final_items = []
            generic_items_to_remove = set()
            
            for i, item1 in enumerate(items_in_order):
                if not isinstance(item1, dict):
                    final_items.append(item1)
                    continue
                    
                item1_name = item1.get("item", "").lower().strip()
                is_generic = False
                
                # Check if this item is a substring of any other item (making it generic)
                for j, item2 in enumerate(items_in_order):
                    if i == j or not isinstance(item2, dict):
                        continue
                        
                    item2_name = item2.get("item", "").lower().strip()
                    
                    # If item1 is a substring of item2, item1 is generic
                    if item1_name != item2_name and item1_name in item2_name:
                        # Check if they're actually different products (not just word boundaries)
                        words1 = set(item1_name.split())
                        words2 = set(item2_name.split())
                        
                        # If item1's words are a subset of item2's words, item1 is generic
                        if words1.issubset(words2) and len(words2) > len(words1):
                            is_generic = True
                            generic_items_to_remove.add(i)
                            print(f"   🗑️  Marking '{item1.get('item')}' as generic (superset: '{item2.get('item')}')")
                            break
                
                # Also check against actual menu products for better matching
                if not is_generic:
                    for product in self.products:
                        product_name = product.get("name", "").lower().strip()
                        if item1_name != product_name and item1_name in product_name:
                            # Check if user mentioned the more specific product
                            if messages and len(messages) > 0:
                                last_msg = messages[-1].get("content", "").lower()
                                if product_name in last_msg and item1_name in last_msg:
                                    # User mentioned both, but product_name is more specific
                                    words1 = set(item1_name.split())
                                    words2 = set(product_name.split())
                                    if words1.issubset(words2) and len(words2) > len(words1):
                                        is_generic = True
                                        generic_items_to_remove.add(i)
                                        print(f"   🗑️  Marking '{item1.get('item')}' as generic (menu superset: '{product.get('name')}')")
                                        break
            
            # Build final list excluding generic items
            for i, item in enumerate(items_in_order):
                if i not in generic_items_to_remove:
                    final_items.append(item)
            
            if len(generic_items_to_remove) > 0:
                print(f"   ✅ Removed {len(generic_items_to_remove)} generic items: {len(items_in_order)} -> {len(final_items)}")
            
            items_in_order = final_items
            
            # Also remove generic items from current_order if it exists (for consistency)
            if current_order and len(current_order) > 0:
                current_final_items = []
                current_generic_to_remove = set()
                
                for i, item1 in enumerate(current_order):
                    if not isinstance(item1, dict):
                        current_final_items.append(item1)
                        continue
                        
                    item1_name = item1.get("item", "").lower().strip()
                    is_generic = False
                    
                    # Check against items_in_order (the new items)
                    for item2 in items_in_order:
                        if not isinstance(item2, dict):
                            continue
                        item2_name = item2.get("item", "").lower().strip()
                        if item1_name != item2_name and item1_name in item2_name:
                            words1 = set(item1_name.split())
                            words2 = set(item2_name.split())
                            if words1.issubset(words2) and len(words2) > len(words1):
                                is_generic = True
                                current_generic_to_remove.add(i)
                                break
                    
                    # Check against other items in current_order
                    if not is_generic:
                        for j, item2 in enumerate(current_order):
                            if i == j or not isinstance(item2, dict):
                                continue
                            item2_name = item2.get("item", "").lower().strip()
                            if item1_name != item2_name and item1_name in item2_name:
                                words1 = set(item1_name.split())
                                words2 = set(item2_name.split())
                                if words1.issubset(words2) and len(words2) > len(words1):
                                    is_generic = True
                                    current_generic_to_remove.add(i)
                                    break
                
                for i, item in enumerate(current_order):
                    if i not in current_generic_to_remove:
                        current_final_items.append(item)
                
                if len(current_generic_to_remove) > 0:
                    print(f"   ✅ Removed {len(current_generic_to_remove)} generic items from current_order")
                    current_order = current_final_items
        
        # Validate and correct product names and quantities based on user's message
        if isinstance(items_in_order, list) and len(items_in_order) > 0 and messages:
            last_user_msg = messages[-1].get("content", "").lower()
            print(f"🔍 Validating items against user message: {last_user_msg[:100]}")
            
            corrected_items = []
            for item in items_in_order:
                if isinstance(item, dict):
                    item_name = item.get("item", "").lower().strip()
                    quantity = item.get("quantity", 1)
                    
                    # Find the best matching product from the menu based on user's message
                    best_match = None
                    best_score = 0
                    
                    for product in self.products:
                        product_name = product.get("name", "").lower()
                        product_words = set(product_name.split())
                        message_words = set(last_user_msg.split())
                        
                        # Check if this product is mentioned in the user's message
                        # Score based on how well it matches
                        score = 0
                        
                     # Exact match in message (highest priority)
                        if product_name in last_user_msg:
                            score = 100 + len(product_words)  # Prefer longer/more specific names
                        # All product words are in message
                        elif product_words.issubset(message_words):
                            score = 90 + len(product_words) * 2  # Strong boost for more specific names
                        # Most product words are in message
                        elif len(product_words.intersection(message_words)) >= len(product_words) * 0.7:
                            score = 70 + len(product_words)
                        
                        # If current item name is a substring of this product, prefer the more specific product
                        if item_name in product_name and len(product_name) > len(item_name):
                            score += 30  # Strong boost for more specific matches
                        
                        # Special case: if user said "chocolate croissant" but item is "croissant", boost "chocolate croissant"
                        if "chocolate" in last_user_msg and "croissant" in last_user_msg and "chocolate" in product_name and "croissant" in product_name:
                            if item_name == "croissant" and "chocolate" not in item_name:
                                score += 50  # Very strong boost
                        
                        if score > best_score:
                            best_score = score
                            best_match = product
                    
                    # If we found a better match, use it (lower threshold to be more aggressive)
                    if best_match and best_score > 30:
                        correct_name = best_match.get("name", "")
                        correct_name_lower = correct_name.lower()
                        # Replace if:
                        # 1. Current name is less specific (substring of correct name)
                        # 2. OR correct name matches user message better
                        should_replace = False
                        if item_name in correct_name_lower and len(correct_name) > len(item.get("item", "")):
                            should_replace = True
                        elif correct_name_lower in last_user_msg and item_name not in last_user_msg:
                            should_replace = True
                        elif best_score > 100:  # Very high confidence match
                            should_replace = True
                        
                        if should_replace:
                            print(f"   🔧 Correcting '{item.get('item')}' to '{correct_name}' (score: {best_score}, better match from user message)")
                            item["item"] = correct_name
                            item["price"] = best_match.get("price_pkr", best_match.get("price", item.get("price", 0)))
                            # Update item_name for quantity extraction
                            item_name = correct_name_lower
                    
                    # Extract quantity from user message - look for patterns like "2 chocolate croissant"
                    # Try both the original item name and the corrected name
                    product_names_to_check = [item_name]
                    if item.get("item", "").lower() != item_name:
                        product_names_to_check.append(item.get("item", "").lower())
                    
                    for product_name_in_msg in product_names_to_check:
                        if product_name_in_msg in last_user_msg:
                            product_pos = last_user_msg.find(product_name_in_msg)
                            if product_pos >= 0:
                                # Look for numbers before the product name (within 40 characters)
                                before_product = last_user_msg[max(0, product_pos-40):product_pos].strip()
                                # Match patterns: "2", "two", "2x", "2 of", etc.
                                qty_patterns = [
                                    r'\b(\d+)\s*(?:x|\*)?\s*(?:of\s+)?(?:the\s+)?(?:a\s+)?(?:an\s+)?$',
                                    r'\b(two|three|four|five|six|seven|eight|nine|ten)\s+(?:of\s+)?(?:the\s+)?(?:a\s+)?(?:an\s+)?$',
                                ]
                                for pattern in qty_patterns:
                                    match_qty = re.search(pattern, before_product, re.IGNORECASE)
                                    if match_qty:
                                        qty_str = match_qty.group(1)
                                        word_to_num = {
                                            'two': 2, 'three': 3, 'four': 4, 'five': 5,
                                            'six': 6, 'seven': 7, 'eight': 8, 'nine': 9, 'ten': 10
                                        }
                                        if qty_str.lower() in word_to_num:
                                            extracted_qty = word_to_num[qty_str.lower()]
                                        else:
                                            try:
                                                extracted_qty = int(qty_str)
                                            except ValueError:
                                                extracted_qty = quantity
                                        
                                        if extracted_qty != quantity:
                                            print(f"   🔧 Correcting quantity for '{item.get('item')}': {quantity} -> {extracted_qty}")
                                            item["quantity"] = extracted_qty
                                        break
                                break  # Found the product, no need to check other names
                    
                    corrected_items.append(item)
                else:
                    corrected_items.append(item)
            
            items_in_order = corrected_items
        
        # Use current_order as fallback if parsed order is empty
        if not items_in_order or (isinstance(items_in_order, list) and len(items_in_order) == 0):
            items_in_order = current_order
            if current_order and len(current_order) > 0:
                print(f"📦 Restored {len(current_order)} items from conversation memory")

        # Initialize is_order_request early (before it might be used in item extraction)
        is_order_request = False
        is_order_confirmation = False

        # ALWAYS try to extract from the CURRENT user message to validate and add missing items
        # This ensures we catch items the LLM might have missed (e.g., "Chocolate Croissant" when LLM only returned "Croissant")
        # We'll merge extracted items with existing items, preferring extracted items for better accuracy
        if messages and len(messages) > 0:
            last_user_msg = messages[-1].get("content", "").lower()
            
            # ALWAYS extract if we have items (to validate/correct them) OR if it looks like an order request
            # Check if this looks like an order request
            order_keywords = ["i would like", "i want", "i'll", "i'd like", "order", "get me", "give me", "can i have", "i need", "and", "with"]
            is_likely_order = any(keyword in last_user_msg for keyword in order_keywords) or (items_in_order and len(items_in_order) > 0)
            
            if is_likely_order:
                print(f"🔍 Extracting items from user message to validate/catch missing items: {last_user_msg[:100]}")
                
                # Look for menu items in the current user message
                # First pass: collect all potential matches with their match scores
                potential_matches = []
                for product in self.products:
                    product_name = product.get("name", "").lower()
                    product_words = set(product_name.split())
                    message_words = set(last_user_msg.split())
                    
                    # Remove common stop words for better matching
                    stop_words = {'a', 'an', 'the', 'i', 'would', 'like', 'to', 'order', 'get', 'have', 'want', 'sounds', 'good', 'please', 'can', "i'd", "i'll", 'and', 'lets', "let's", 'go', 'with', 'take'}
                    product_words = product_words - stop_words
                    message_words = message_words - stop_words
                    
                    match_score = 0
                    match_type = None
                    
                    # Exact match (highest priority) - check if product name matches the cleaned message
                    cleaned_msg = last_user_msg.strip()
                    if product_name == cleaned_msg:
                        match_score = 100
                        match_type = "exact"
                    # Product name is substring of message (e.g., "caffe mocha" in "i want a caffe mocha")
                    # OR message is substring of product name (e.g., "dark chocolate" in "dark chocolate bar")
                    # Also handle compound words: "cheesecake" should match "cheese cakes" or "cheese cake"
                    product_name_no_space = product_name.replace(' ', '')  # "cheese cake" -> "cheesecake"
                    last_user_msg_no_space = last_user_msg.replace(' ', '')  # "cheese cakes" -> "cheesecakes"
                    
                    if (product_name in last_user_msg or 
                        product_name_no_space in last_user_msg_no_space or
                        product_name.replace('cake', ' cakes') in last_user_msg or
                        product_name.replace('cakes', ' cake') in last_user_msg):
                        match_score = 90
                        # Boost score for longer/more specific product names (e.g., "chocolate croissant" over "croissant")
                        if len(product_words) >= 2:
                            match_score += len(product_words) * 5  # Extra boost for multi-word products
                        match_type = "contains"
                    # Also check if product name without "s" (singular/plural) matches
                    # Also handle compound words: "cheesecake" should match "cheese cakes"
                    elif len(product_words) >= 2:
                        # Check if all words of product are in message (handles singular/plural)
                        product_name_singular = product_name.rstrip('s')  # Remove trailing 's'
                        product_name_no_space = product_name.replace(' ', '')  # "cheese cake" -> "cheesecake"
                        last_user_msg_no_space = last_user_msg.replace(' ', '')  # "cheese cakes" -> "cheesecakes"
                        
                        if (product_name_singular in last_user_msg or 
                            product_name in last_user_msg or
                            product_name_no_space in last_user_msg_no_space or
                            product_name.replace('cake', ' cakes') in last_user_msg or
                            product_name.replace('cakes', ' cake') in last_user_msg):
                            match_score = 90
                            if len(product_words) >= 2:
                                match_score += len(product_words) * 5
                            match_type = "contains"
                    elif cleaned_msg in product_name:
                        match_score = 85  # Slightly lower for reverse match
                        match_type = "contains"
                    # Substring match (user message is substring of product name, e.g., "caramel macchiato" in "salted caramel macchiato")
                    elif cleaned_msg in product_name:
                        match_score = 80
                        match_type = "substring"
                    # Partial word match
                    elif len(product_words) >= 2:
                        matching_words = product_words.intersection(message_words)
                        if len(matching_words) >= 2:
                            # Score based on how many words match and how specific the match is
                            match_score = len(matching_words) * 10
                            # Prefer longer product names (more specific matches like "Chocolate Croissant" over "Croissant")
                            if len(product_words) >= 3:
                                match_score += 15  # Boost for multi-word products
                            elif len(product_words) == 2:
                                match_score += 5
                            match_type = "partial"
                    # Single word match (lowest priority, but still valid)
                    elif len(product_words) == 1 and product_words.intersection(message_words):
                        # Check if the single word is actually in the message (not just a substring of another word)
                        product_word = list(product_words)[0]
                        # Use word boundaries to ensure it's a whole word match
                        import re
                        if re.search(r'\b' + re.escape(product_word) + r'\b', last_user_msg, re.IGNORECASE):
                            match_score = 30  # Increased from 5 to ensure single-word products are matched
                            match_type = "single"
                        else:
                            match_score = 5  # Lower score if it's just a substring
                            match_type = "single"
                    
                    if match_score > 0:
                        potential_matches.append({
                            "product": product,
                            "score": match_score,
                            "type": match_type,
                            "matched_words": product_words.intersection(message_words) if match_type else set()
                        })
                
                # Sort by score (highest first), then by product name length (LONGER = more specific for multi-word products)
                # This ensures "Chocolate Croissant" is preferred over "Croissant" when user says "chocolate croissant"
                potential_matches.sort(key=lambda x: (-x["score"], -len(x["product"].get("name", ""))))
                
                # Debug: Log all potential matches
                if potential_matches:
                    print(f"   📋 Found {len(potential_matches)} potential product matches:")
                    for match in potential_matches[:5]:  # Show top 5
                        print(f"      - {match['product'].get('name')} (score: {match['score']}, type: {match['type']})")
                
                # Deduplicate: if we have both "Caramel Macchiato" and "Salted Caramel Macchiato",
                # prefer the more specific/exact match
                extracted_items = []
                seen_keywords = {}  # Map frozenset -> item index for replacement
                
                for match in potential_matches:
                    product = match["product"]
                    product_name = product.get("name", "").lower()
                    product_words = set(product_name.split()) - stop_words
                    product_words_frozen = frozenset(product_words)  # Convert to frozenset for hashing
                    
                    # Check if this product's keywords conflict with an already added product
                    should_skip = False
                    to_remove = []
                    
                    # First check if this exact product (by name) is already in extracted_items
                    product_name_lower_check = product.get("name", "").lower()
                    for existing_item in extracted_items:
                        if isinstance(existing_item, dict):
                            existing_name = existing_item.get("item", "").lower()
                            if existing_name == product_name_lower_check:
                                should_skip = True
                                print(f"   ⚠️ Skipping {product.get('name')} - already extracted")
                                break
                    
                    if should_skip:
                        continue
                    
                    # Then check for keyword-based duplicates (more/less specific matches)
                    for seen_frozen, seen_idx in seen_keywords.items():
                        seen = set(seen_frozen)  # Convert back to set for operations
                        # If the current product contains all keywords from a seen product, replace the seen one
                        if seen.issubset(product_words) and len(product_words) > len(seen):
                            print(f"   🔄 Replacing '{extracted_items[seen_idx].get('item')}' with more specific '{product.get('name')}'")
                            to_remove.append(seen_frozen)
                            # Don't skip - we'll add this one and remove the less specific one
                            break
                        # If a seen product contains all keywords from current product, skip current (less specific)
                        elif product_words.issubset(seen) and len(seen) > len(product_words):
                            should_skip = True
                            print(f"   ⚠️ Skipping {product.get('name')} - less specific than existing '{extracted_items[seen_idx].get('item')}'")
                            break
                    
                    # Remove less specific items
                    for frozen_to_remove in to_remove:
                        idx_to_remove = seen_keywords[frozen_to_remove]
                        removed_item = extracted_items.pop(idx_to_remove)
                        print(f"   🗑️ Removed less specific item: {removed_item.get('item')}")
                        # Update indices for remaining items
                        seen_keywords = {k: (v if v < idx_to_remove else v - 1) for k, v in seen_keywords.items() if k != frozen_to_remove}
                    
                    if should_skip:
                        continue
                    
                    # Add the item (we've already checked for duplicates above)
                    price = product.get("price_pkr", product.get("price", 0))
                    
                    # Extract quantity from the message - look for numbers before the product name
                    quantity = 1
                    product_name_lower = product.get("name", "").lower()
                    
                    # Try to find quantity near the product name in the message
                    # Look for patterns like "2 chocolate croissant", "two chocolate croissants", "2x chocolate croissant"
                    import re
                    # Find the position of the product name in the message
                    # Also check for compound word variations: "cheesecake" should match "cheese cakes"
                    product_pos = last_user_msg.find(product_name_lower)
                    if product_pos < 0:
                        # Try compound word matching: "cheesecake" -> "cheese cakes"
                        product_name_no_space = product_name_lower.replace(' ', '')
                        product_pos = last_user_msg.find(product_name_no_space)
                        if product_pos < 0:
                            # Try reverse: "cheese cakes" -> "cheesecake"
                            product_name_with_space = product_name_lower.replace('cake', ' cakes').replace('cakes', ' cake')
                            product_pos = last_user_msg.find(product_name_with_space)
                    
                    if product_pos >= 0:
                        # Look for numbers before the product name (within 50 characters to catch "2 chocolate croissants" or "2 iced latte")
                        before_product = last_user_msg[max(0, product_pos-50):product_pos].strip()
                        # Also check the full message for quantity patterns that might be separated
                        # Match patterns: "2", "two", "2x", "two of", etc.
                        # Also match "2 chocolate" before "chocolate croissant" or "2 iced" before "iced latte"
                        quantity_patterns = [
                            r'\b(\d+)\s*(?:x|\*)?\s*(?:of\s+)?(?:the\s+)?(?:a\s+)?(?:an\s+)?$',  # "2", "2x", "2 of", "2 of the"
                            r'\b(two|three|four|five|six|seven|eight|nine|ten)\s+(?:of\s+)?(?:the\s+)?(?:a\s+)?(?:an\s+)?$',  # "two", "three of"
                            r'\b(\d+)\s+(?:chocolate|vanilla|caramel|hazelnut|almond|mocha|latte|cappuccino|espresso|americano|macchiato|croissant|muffin|cake|brownie|biscotti|scone|cheese|iced|french)',  # "2 chocolate", "2 vanilla", "2 iced", "2 french"
                            r'\b(two|three|four|five|six|seven|eight|nine|ten)\s+(?:chocolate|vanilla|caramel|hazelnut|almond|mocha|latte|cappuccino|espresso|americano|macchiato|croissant|muffin|cake|brownie|biscotti|scone|cheese|iced|french)',  # "two chocolate", "three cheese", "two iced"
                        ]
                        for pattern in quantity_patterns:
                            match_qty = re.search(pattern, before_product, re.IGNORECASE)
                            if match_qty:
                                qty_str = match_qty.group(1)
                                # Convert word numbers to digits
                                word_to_num = {
                                    'two': 2, 'three': 3, 'four': 4, 'five': 5,
                                    'six': 6, 'seven': 7, 'eight': 8, 'nine': 9, 'ten': 10
                                }
                                if qty_str.lower() in word_to_num:
                                    quantity = word_to_num[qty_str.lower()]
                                else:
                                    try:
                                        quantity = int(qty_str)
                                    except ValueError:
                                        quantity = 1
                                print(f"   📊 Extracted quantity {quantity} for {product.get('name')}")
                                break
                        
                        # If no quantity found before product, try searching the entire message for quantity patterns
                        if quantity == 1:
                            # Look for patterns like "2 iced latte", "3 cheese cakes", "1 caffe mocha" anywhere in the message
                            # Match: number + space + (optional word) + product name
                            product_words = product_name_lower.split()
                            if len(product_words) >= 2:
                                # For multi-word products like "iced latte", look for "2 iced latte" or "2 iced"
                                first_word = product_words[0]
                                full_message_pattern = rf'\b(\d+)\s+{re.escape(first_word)}\s+{re.escape(product_words[1])}\b'
                                match_qty_full = re.search(full_message_pattern, last_user_msg, re.IGNORECASE)
                                if match_qty_full:
                                    try:
                                        quantity = int(match_qty_full.group(1))
                                        print(f"   📊 Extracted quantity {quantity} for {product.get('name')} from full message pattern")
                                    except ValueError:
                                        pass
                                else:
                                    # Try just first word: "2 iced" before "iced latte"
                                    first_word_pattern = rf'\b(\d+)\s+{re.escape(first_word)}\b'
                                    match_qty_first = re.search(first_word_pattern, last_user_msg, re.IGNORECASE)
                                    if match_qty_first:
                                        # Check if this number is close to the product name
                                        match_pos = match_qty_first.start()
                                        if abs(match_pos - product_pos) < 30:  # Within 30 chars
                                            try:
                                                quantity = int(match_qty_first.group(1))
                                                print(f"   📊 Extracted quantity {quantity} for {product.get('name')} from first word pattern")
                                            except ValueError:
                                                pass
                            elif len(product_words) == 1:
                                # For single-word products, look for "2 product" or "2 productname"
                                single_word_pattern = rf'\b(\d+)\s+{re.escape(product_words[0])}\b'
                                match_qty_single = re.search(single_word_pattern, last_user_msg, re.IGNORECASE)
                                if match_qty_single:
                                    try:
                                        quantity = int(match_qty_single.group(1))
                                        print(f"   📊 Extracted quantity {quantity} for {product.get('name')} from single word pattern")
                                    except ValueError:
                                        pass
                            
                            # Special case for "cheese cakes" -> "cheesecake"
                            if quantity == 1 and 'cheese' in product_name_lower:
                                full_message_pattern = r'\b(\d+)\s+cheese\s+cakes?\b'
                                match_qty_full = re.search(full_message_pattern, last_user_msg, re.IGNORECASE)
                                if match_qty_full:
                                    try:
                                        quantity = int(match_qty_full.group(1))
                                        print(f"   📊 Extracted quantity {quantity} for {product.get('name')} from cheese cakes pattern")
                                    except ValueError:
                                        pass
                        
                        extracted_items.append({
                            "item": product.get("name", ""),
                            "quantity": quantity,
                            "price": price
                        })
                        seen_keywords[product_words_frozen] = len(extracted_items) - 1  # Store index for potential replacement
                        print(f"   ✅ Extracted item: {product.get('name')} x{quantity} (match type: {match['type']}, score: {match['score']})")
                
                if extracted_items:
                    print(f"   ✅ Successfully extracted {len(extracted_items)} items from user message: {[item.get('item', '') if isinstance(item, dict) else str(item) for item in extracted_items]}")
                    
                    # Deduplicate extracted items by exact name before using them
                    seen_extracted = {}
                    deduplicated_extracted = []
                    for item in extracted_items:
                        if isinstance(item, dict):
                            item_name = item.get("item", "").lower().strip()
                            if item_name and item_name not in seen_extracted:
                                seen_extracted[item_name] = True
                                deduplicated_extracted.append(item)
                            elif item_name in seen_extracted:
                                # If duplicate found, keep the one with higher quantity (user might have said "2" twice)
                                for existing_item in deduplicated_extracted:
                                    if existing_item.get("item", "").lower().strip() == item_name:
                                        existing_qty = existing_item.get("quantity", 1)
                                        new_qty = item.get("quantity", 1)
                                        # Keep the maximum quantity (user might have said "2" twice, we want 2 not 4)
                                        existing_item["quantity"] = max(existing_qty, new_qty)
                                        print(f"   🔄 Found duplicate in extracted items: {item.get('item')}, keeping max quantity: {existing_item['quantity']}")
                                        break
                        else:
                            deduplicated_extracted.append(item)
                    
                    if len(deduplicated_extracted) < len(extracted_items):
                        print(f"   ✅ Deduplicated extracted items: {len(extracted_items)} -> {len(deduplicated_extracted)}")
                    
                    # ALWAYS use extracted items - they're more accurate (directly from user message)
                    # The LLM might have missed items or returned duplicates
                    print(f"   🔄 Replacing {len(items_in_order) if items_in_order else 0} LLM items with {len(deduplicated_extracted)} extracted items")
                    items_in_order = deduplicated_extracted
                    # IMPORTANT: Update current_order so items persist in memory for next turn
                    # Make a copy to avoid reference issues
                    if isinstance(deduplicated_extracted, list):
                        current_order = [item.copy() if isinstance(item, dict) else item for item in deduplicated_extracted]
                    else:
                        current_order = deduplicated_extracted
                    print(f"   ✅ Successfully extracted {len(items_in_order)} items from user message")
                    print(f"   📦 Stored {len(current_order)} items in current_order for memory persistence")
                    print(f"   📦 Items stored: {[item.get('item', '') if isinstance(item, dict) else str(item) for item in current_order[:3]]}")
                    
                    # CRITICAL: For bill requests, check if we have extracted items and return early
                    if is_bill_request and items_in_order and len(items_in_order) > 0:
                        total = sum(item.get("price", 0) * item.get("quantity", 1) for item in items_in_order if isinstance(item, dict))
                        if total > 0:
                            items_summary = ", ".join([f"{item.get('quantity', 1)}x {item.get('item', '')}" for item in items_in_order if isinstance(item, dict) and item.get("item")])
                            response_text = f"Your order total is PKR {total}. Items: {items_summary}."
                            print(f"💰 BILL REQUEST (AFTER EXTRACTION): Returning total PKR {total} without LLM call")
                            return {
                                "role": "assistant",
                                "content": response_text,
                                "memory": {
                                    "agent": "order_taking_agent",
                                    "items_in_order": items_in_order,
                                    "current_order": current_order,
                                    "order": items_in_order,
                                    "step_number": 5,
                                    "order_number": order_number
                                }
                            }
                    
                    # Run validation on extracted items to ensure correct product names and quantities
                    if isinstance(items_in_order, list) and len(items_in_order) > 0 and messages:
                        last_user_msg = messages[-1].get("content", "").lower()
                        print(f"🔍 Validating extracted items against user message: {last_user_msg[:100]}")
                        
                        corrected_items = []
                        for item in items_in_order:
                            if isinstance(item, dict):
                                item_name = item.get("item", "").lower().strip()
                                quantity = item.get("quantity", 1)
                                
                                # Find the best matching product from the menu based on user's message
                                best_match = None
                                best_score = 0
                                
                                for product in self.products:
                                    product_name = product.get("name", "").lower()
                                    product_words = set(product_name.split())
                                    message_words = set(last_user_msg.split())
                                    
                                    score = 0
                                    
                                    # Exact match in message (highest priority)
                                    if product_name in last_user_msg:
                                        score = 100 + len(product_words)
                                    # All product words are in message
                                    elif product_words.issubset(message_words):
                                        score = 90 + len(product_words) * 2
                                    # Most product words are in message
                                    elif len(product_words.intersection(message_words)) >= len(product_words) * 0.7:
                                        score = 70 + len(product_words)
                                    
                                    # If current item name is a substring of this product, prefer the more specific product
                                    if item_name in product_name and len(product_name) > len(item_name):
                                        score += 30
                                    
                                    # Special case: if user said "chocolate croissant" but item is "croissant", boost "chocolate croissant"
                                    if "chocolate" in last_user_msg and "croissant" in last_user_msg and "chocolate" in product_name and "croissant" in product_name:
                                        if item_name == "croissant" and "chocolate" not in item_name:
                                            score += 50
                                    
                                    if score > best_score:
                                        best_score = score
                                        best_match = product
                                
                                # Apply correction ONLY if we found a more specific match
                                # Don't replace if the current item is already correct
                                if best_match and best_score > 30:
                                    correct_name = best_match.get("name", "")
                                    correct_name_lower = correct_name.lower()
                                    should_replace = False
                                    
                                    # Only replace if:
                                    # 1. Current item name is a substring of correct name (e.g., "Croissant" -> "Chocolate Croissant")
                                    # 2. OR correct name matches the item name exactly (no change needed, but update price)
                                    # 3. OR the item name is wrong and correct name is clearly in the message
                                    
                                    if item_name == correct_name_lower:
                                        # Same product, just update price if needed
                                        if item.get("price", 0) != best_match.get("price_pkr", best_match.get("price", 0)):
                                            item["price"] = best_match.get("price_pkr", best_match.get("price", item.get("price", 0)))
                                    elif item_name in correct_name_lower and len(correct_name) > len(item.get("item", "")):
                                        # Current item is less specific (e.g., "Croissant" -> "Chocolate Croissant")
                                        should_replace = True
                                    elif correct_name_lower in last_user_msg and item_name not in last_user_msg and best_score > 100:
                                        # Item name is wrong, correct name is in message, and score is very high
                                        # But only if the item name doesn't match any product at all
                                        item_matches_any_product = any(p.get("name", "").lower() == item_name for p in self.products)
                                        if not item_matches_any_product:
                                            should_replace = True
                                    
                                    if should_replace:
                                        print(f"   🔧 Correcting extracted item '{item.get('item')}' to '{correct_name}' (score: {best_score})")
                                        item["item"] = correct_name
                                        item["price"] = best_match.get("price_pkr", best_match.get("price", item.get("price", 0)))
                                        item_name = correct_name_lower
                                
                                # Re-extract quantity from user message with corrected product name
                                product_name_in_msg = item.get("item", "").lower()
                                if product_name_in_msg in last_user_msg:
                                    product_pos = last_user_msg.find(product_name_in_msg)
                                    if product_pos >= 0:
                                        before_product = last_user_msg[max(0, product_pos-40):product_pos].strip()
                                        qty_patterns = [
                                            r'\b(\d+)\s*(?:x|\*)?\s*(?:of\s+)?(?:the\s+)?(?:a\s+)?(?:an\s+)?$',
                                            r'\b(two|three|four|five|six|seven|eight|nine|ten)\s+(?:of\s+)?(?:the\s+)?(?:a\s+)?(?:an\s+)?$',
                                        ]
                                        for pattern in qty_patterns:
                                            match_qty = re.search(pattern, before_product, re.IGNORECASE)
                                            if match_qty:
                                                qty_str = match_qty.group(1)
                                                word_to_num = {
                                                    'two': 2, 'three': 3, 'four': 4, 'five': 5,
                                                    'six': 6, 'seven': 7, 'eight': 8, 'nine': 9, 'ten': 10
                                                }
                                                if qty_str.lower() in word_to_num:
                                                    extracted_qty = word_to_num[qty_str.lower()]
                                                else:
                                                    try:
                                                        extracted_qty = int(qty_str)
                                                    except ValueError:
                                                        extracted_qty = quantity
                                                
                                                if extracted_qty != quantity:
                                                    print(f"   🔧 Correcting quantity for '{item.get('item')}': {quantity} -> {extracted_qty}")
                                                    item["quantity"] = extracted_qty
                                                break
                                
                                corrected_items.append(item)
                            else:
                                corrected_items.append(item)
                        
                        items_in_order = corrected_items
                        # Update current_order with corrected items
                        if isinstance(corrected_items, list):
                            current_order = [item.copy() if isinstance(item, dict) else item for item in corrected_items]
                        else:
                            current_order = corrected_items
                    
                    # Mark as order request since we found items
                    if not is_order_request:
                        is_order_request = True
                        print(f"   ✅ Marked as order request because items were extracted")
                else:
                    print(f"   ⚠️ No items found in current user message")

        # Check if this is a vague request that needs product suggestions
        last_user_msg = messages[-1]["content"].lower()
        vague_keywords = {
            "strong": ["strong", "bold", "intense", "powerful"],
            "sweet": ["sweet", "sugary", "sweetened"],
            "cold": ["cold", "iced", "chilled", "refreshing"],
            "hot": ["hot", "warm", "steaming"],
            "light": ["light", "mild", "gentle"],
            "decaf": ["decaf", "decaffeinated", "caffeine-free"]
        }
        
        is_vague_request = False
        vague_type = None
        if not items_in_order or len(items_in_order) == 0:
            for vtype, keywords in vague_keywords.items():
                if any(kw in last_user_msg for kw in keywords):
                    is_vague_request = True
                    vague_type = vtype
                    break
        
        # If vague request and no items extracted, suggest products
        if is_vague_request and (not items_in_order or len(items_in_order) == 0):
            # Get suggestions based on vague description
            suggested_products = self._get_suggestions_for_vague_request(vague_type, last_user_msg)
            if suggested_products:
                # Update response to include suggestions
                suggestions_text = ", ".join([p["name"] for p in suggested_products[:3]])
                current_response = parsed.get("response", "").strip()
                if current_response and "what would you like" not in current_response.lower():
                    parsed["response"] = f"{current_response} Based on your preference for something {vague_type}, I'd suggest trying our {suggestions_text}. Which one would you like?"
                else:
                    parsed["response"] = f"Great! For something {vague_type}, I'd recommend our {suggestions_text}. Which one sounds good to you?"
        
        # Determine if this is a confirmed order
        # IMPORTANT: If user is asking about past orders, do NOT treat as new order request
        if is_past_order_query:
            # This is a query about past orders, not a new order
            is_order_request = False
            is_order_confirmation = False
        else:
            # Only set is_order_confirmation if not already set
            if not is_order_confirmation:
                is_order_confirmation = any(k in last_user_msg for k in order_keywords)
            step_num = parsed.get("step number", step_number)
            is_step_6 = (isinstance(step_num, int) and step_num == 6) or (isinstance(step_num, str) and "6" in str(step_num))
            
            # Check response text for confirmation indicators
            response_text_lower_check = parsed.get("response", "").lower()
            has_confirmation_keywords = any(k in response_text_lower_check for k in ["confirmed", "order number", "thank you", "ready", "total", "order placed"])
            
            # Check if user mentioned an item (order keywords or product names)
            user_mentioned_item = False
            if last_user_msg:
                # Check for order keywords (but exclude past order queries)
                # Include "would like", "i would like", etc.
                order_keywords_check = ["want", "like", "would like", "have", "get", "i'd like", "i'll have", "i would like", "i want", "i need", "order"]
                if any(k in last_user_msg for k in order_keywords_check):
                    user_mentioned_item = True
                # Check if any product name is in the message
                for product in self.products:
                    product_name_lower = product.get("name", "").lower()
                    # Check if product name or its words are in the message
                    if product_name_lower in last_user_msg:
                        user_mentioned_item = True
                        break
                    # Also check individual words for multi-word products (e.g., "chocolate croissant")
                    product_words = product_name_lower.split()
                    if len(product_words) > 1:
                        # Check if at least 2 words from product name are in message
                        matching_words = sum(1 for word in product_words if word in last_user_msg)
                        if matching_words >= 2:
                            user_mentioned_item = True
                            break
            
            # Check if user is confirming/finalizing order with "no", "that's all", "confirmed order", etc.
            # When user has items in order and says "no" to modifications, it means confirm the order
            # IMPORTANT: Check for confirmation phrases FIRST, even if items_in_order is empty
            # This allows us to restore items from memory when user confirms
            confirmation_phrases = [
                "confirmed order", "confirm order", "that's my confirmed order", "thats my confirmed order",
                "that's my confirm order", "thats my confirm order", "that's my order", "thats my order",
                "my confirmed order", "my confirm order", "my order", "confirm", "confirmed",
                "that's all", "thats all", "that's it", "thats it", "final order", "finalize order",
                "no thank you", "no thanks", "thank you", "thanks"
            ]
            has_confirmation_phrase = any(phrase in last_user_msg for phrase in confirmation_phrases)
            has_confirmation_keyword = any(k in last_user_msg for k in confirmation_keywords)
            
            # Check if the previous assistant message was asking about modifications/add-ons
            # If so, "no" likely means "no modifications, confirm the order"
            previous_assistant_msg = ""
            if len(messages) > 1:
                for msg in reversed(messages[:-1]):
                    if msg.get("role") == "assistant" and msg.get("content"):
                        previous_assistant_msg = msg.get("content", "").lower()
                        break
            
            # Check if previous message was asking about modifications, add-ons, or anything else
            modification_keywords = ["sweetener", "modification", "add-on", "topping", "anything else", "add anything", "would you like", "do you want", "anything else with", "else with your", "add anything else"]
            was_asked_about_modifications = any(kw in previous_assistant_msg for kw in modification_keywords)
            
            # If user says "no" and was asked about modifications/add-ons, finalize the order
            # OR if user has confirmation phrase/keyword, finalize the order
            # Also check if user says "no" followed by "thats it" or similar
            if was_asked_about_modifications and (has_confirmation_keyword or "no" in last_user_msg or has_confirmation_phrase):
                is_finalizing_order = True
                print(f"✅ User is finalizing order after being asked about modifications/add-ons")
                # Restore items from memory if missing
                if (not items_in_order or len(items_in_order) == 0) and current_order and len(current_order) > 0:
                    items_in_order = current_order
                    print(f"🔧 FINALIZING: Restored {len(items_in_order)} items from memory when detecting confirmation")
            elif has_confirmation_phrase or has_confirmation_keyword:
                is_finalizing_order = True
                print(f"✅ User is finalizing order with confirmation keyword/phrase: '{last_user_msg}'")
                # Restore items from memory if missing
                if (not items_in_order or len(items_in_order) == 0) and current_order and len(current_order) > 0:
                    items_in_order = current_order
                    print(f"🔧 FINALIZING: Restored {len(items_in_order)} items from memory when detecting confirmation")
            
            # Determine if this is an order request - be more lenient
            # If user mentioned an item OR we have items in order, treat it as an order
            is_order_request = (
                is_order_confirmation or 
                is_step_6 or 
                has_confirmation_keywords or
                is_finalizing_order or  # User said "no" or "that's all" with items in order
                (items_in_order and len(items_in_order) > 0) or  # If we have items, it's an order
                user_mentioned_item  # If user mentioned an item, it's an order
            )

            # Re-evaluate after item extraction - if we now have items, it's definitely an order
            if items_in_order and len(items_in_order) > 0 and not is_order_request:
                is_order_request = True
                print(f"✅ Re-evaluated: Marked as order request because we have {len(items_in_order)} items")

        # IMPORTANT: If finalizing, restore items from memory BEFORE checking if we should save
        # This ensures items are available for the save check
        # CRITICAL: When user says "no thank you", LLM might return empty order, so we MUST restore from memory
        if is_finalizing_order:
            if not items_in_order or len(items_in_order) == 0:
                if current_order and len(current_order) > 0:
                    items_in_order = current_order
                    print(f"🔧 EARLY RESTORE: Restored {len(items_in_order)} items from current_order before save check")
                else:
                    # Last resort: try to extract from conversation history
                    print(f"⚠️ FINALIZING: No items in memory, attempting to extract from conversation history...")
                    for msg in reversed(messages[-10:]):  # Check last 10 messages
                        if msg.get("role") == "user":
                            msg_content = msg.get("content", "").lower()
                            # Look for order patterns
                            if any(word in msg_content for word in ["want", "like", "order", "get", "have", "take"]):
                                # Try to extract items from this message
                                for product in self.products:
                                    product_name = product.get("name", "").lower()
                                    if product_name in msg_content:
                                        if not items_in_order:
                                            items_in_order = []
                                        items_in_order.append({
                                            "item": product.get("name", ""),
                                            "quantity": 1,  # Default to 1, will be corrected if found
                                            "price": product.get("price_pkr", product.get("price", 0))
                                        })
                                        print(f"   ✅ Extracted from history: {product.get('name')}")
                                if items_in_order and len(items_in_order) > 0:
                                    break
        
        # Generate order number when we have valid items
        # Always generate if we have items (even if not explicitly an order request yet)
        has_valid_items = (
            items_in_order and
            len(items_in_order) > 0 and
            all(item.get("item", "") != "Order confirmed but items not captured" for item in items_in_order if isinstance(item, dict))
        )
        
        # If finalizing, we should save even if items need to be restored from memory
        # Check if we have items in current_order if items_in_order is empty
        if is_finalizing_order and not has_valid_items:
            if current_order and len(current_order) > 0:
                # Check if current_order has valid items
                valid_current_items = [item for item in current_order if isinstance(item, dict) and item.get("item") and item.get("item") != "Order confirmed but items not captured"]
                if valid_current_items and len(valid_current_items) > 0:
                    has_valid_items = True
                    items_in_order = valid_current_items
                    print(f"🔧 FINALIZING: Using {len(valid_current_items)} items from current_order for save check")
        
        # Generate order number if we have items and it's not a past order query
        # ALWAYS generate if we have items (even if not explicitly validated yet)
        # This ensures we have an order number ready for saving
        should_generate_order_number = (
            not is_past_order_query and
            not order_number and
            (has_valid_items or (items_in_order and len(items_in_order) > 0) or (user_mentioned_item and items_in_order and len(items_in_order) > 0))
        )
        
        # Save order when finalized OR when we have items and it's an order request
        # IMPORTANT: If finalizing, we should save even if items_in_order was initially empty (they're restored now)
        # Also save when we have valid items - if user mentioned items, it's an order and should be saved
        # CRITICAL: Save immediately when items are extracted, not just when finalizing
        should_save_order = (
            not is_past_order_query and
            has_valid_items and
            items_in_order and len(items_in_order) > 0 and
            (is_finalizing_order or is_order_request or user_mentioned_item or has_valid_items)  # Save if we have valid items
        )
        
        # Debug logging
        if items_in_order and len(items_in_order) > 0:
            print(f"🔍 Order processing: is_finalizing_order={is_finalizing_order}, is_order_request={is_order_request}, items_count={len(items_in_order)}, order_number={order_number}, should_generate={should_generate_order_number}, should_save={should_save_order}")
        elif is_finalizing_order:
            print(f"⚠️ FINALIZING but no items! is_finalizing_order={is_finalizing_order}, items_in_order={items_in_order}, current_order={len(current_order) if current_order else 0}")

        # Generate order number if needed (even if not saving yet)
        if should_generate_order_number and not order_number:
            try:
                order_number = generate_unique_order_number()
                print(f"🔢 Generated order number: {order_number}")
            except Exception as e:
                print(f"❌ Error generating order number: {e}")
                import traceback
                traceback.print_exc()
        
        # IMPORTANT: If finalizing, always generate order number if missing (needed for saving)
        if is_finalizing_order and not order_number:
            # Check if we have items (either in items_in_order or current_order)
            has_items_for_order = (items_in_order and len(items_in_order) > 0) or (current_order and len(current_order) > 0)
            if has_items_for_order:
                try:
                    order_number = generate_unique_order_number()
                    print(f"🔢 FINALIZING: Generated order number: {order_number}")
                except Exception as e:
                    print(f"❌ FINALIZING: Error generating order number: {e}")
                    import traceback
                    traceback.print_exc()

        # Save order if conditions are met
        # IMPORTANT: If finalizing, try to save even if should_save_order is False (items might be in memory)
        # Also save if we have items, an order number, and it's an order request (even if not finalizing yet)
        # ALWAYS save if we have items, order number, and user mentioned items (it's clearly an order)
        # Be very aggressive - if we have items and it's an order request, generate order number and save it
        # First, ensure we have an order number if we have items and it's an order request
        if (items_in_order and len(items_in_order) > 0 and 
            (is_order_request or user_mentioned_item or has_valid_items) and 
            not order_number and not is_past_order_query):
            try:
                order_number = generate_unique_order_number()
                print(f"🔢 AUTO-GENERATED order number for immediate save: {order_number}")
            except Exception as e:
                print(f"❌ Error auto-generating order number: {e}")
        
        # Also generate order number if we have items but haven't generated one yet (fallback)
        # This ensures we always have an order number when items are present
        if (items_in_order and len(items_in_order) > 0 and 
            not order_number and 
            not is_past_order_query and
            has_valid_items):
            try:
                order_number = generate_unique_order_number()
                print(f"🔢 GENERATED order number (fallback): {order_number}")
            except Exception as e:
                print(f"❌ Error generating order number (fallback): {e}")
        
        # CRITICAL: When finalizing, be very aggressive about saving
        # Even if items_in_order is empty, try to restore from current_order one more time
        if is_finalizing_order and (not items_in_order or len(items_in_order) == 0):
            if current_order and len(current_order) > 0:
                items_in_order = current_order
                print(f"🔧 FINAL SAVE CHECK: Restored {len(items_in_order)} items from current_order for finalizing order")
                # Re-evaluate has_valid_items after restoration
                has_valid_items = (
                    items_in_order and
                    len(items_in_order) > 0 and
                    all(item.get("item", "") != "Order confirmed but items not captured" for item in items_in_order if isinstance(item, dict))
                )
        
        # CRITICAL: If finalizing and we have items but no order number, generate one NOW
        if is_finalizing_order and (items_in_order and len(items_in_order) > 0) and not order_number:
            try:
                order_number = generate_unique_order_number()
                print(f"🔢 FINAL SAVE: Generated order number {order_number} for finalizing order")
            except Exception as e:
                print(f"❌ FINAL SAVE: Error generating order number: {e}")
        
        # CRITICAL: Save order immediately when items are extracted (not just when finalizing)
        # This ensures orders are saved to Firebase as soon as items are mentioned
        save_condition_met = (
            order_number and
            items_in_order and len(items_in_order) > 0 and
            (should_save_order or 
             (is_finalizing_order and order_number) or  # If finalizing and we have order number, save it
             (is_order_request) or  # If it's an order request, save it
             (user_mentioned_item) or  # If user mentioned items, save it
             (has_valid_items) or  # If we have valid items, save it
             True)  # CRITICAL: Always save if we have items and order number (even if not explicitly finalizing)
        )
        print(f"🔍 SAVE CONDITION CHECK: should_save_order={should_save_order}, is_finalizing_order={is_finalizing_order}, is_order_request={is_order_request}, order_number={order_number}, items_count={len(items_in_order) if items_in_order else 0}, condition_met={save_condition_met}")
        
        if save_condition_met:
            print(f"💾 SAVE CHECK: should_save_order={should_save_order}, is_finalizing_order={is_finalizing_order}, order_number={order_number}, items_count={len(items_in_order) if items_in_order else 0}")
            try:
                order_user_id = user_id if user_id else "guest"
                items_to_save = items_in_order
                
                # If finalizing and items are empty, try to restore from current_order
                if is_finalizing_order and (not items_to_save or len(items_to_save) == 0):
                    if current_order and len(current_order) > 0:
                        items_to_save = current_order
                        print(f"🔧 SAVE: Restored {len(items_to_save)} items from current_order for saving")
                
                print(f"💾 SAVE ATTEMPT: user_id={order_user_id}, order_number={order_number}, items_to_save count={len(items_to_save) if items_to_save else 0}")
                
                # Validate items before saving - ensure they have proper structure
                validated_items = []
                for item in items_to_save:
                    if isinstance(item, dict):
                        item_name = item.get("item", "").strip()
                        if item_name and item_name != "Order confirmed but items not captured":
                            validated_items.append({
                                "item": item_name,
                                "quantity": int(item.get("quantity", 1)),
                                "price": int(item.get("price", 0))
                            })
                
                # If no validated items, try to extract from conversation history
                if not validated_items or len(validated_items) == 0:
                    print(f"⚠️ No validated items found, attempting to extract from conversation history...")
                    # Look through recent messages for mentioned items
                    for msg in reversed(messages[-5:]):  # Check last 5 messages
                        if msg.get("role") == "user":
                            msg_content = msg.get("content", "").lower()
                            for product in self.products:
                                product_name = product.get("name", "").lower()
                                if product_name in msg_content:
                                    validated_items.append({
                                        "item": product.get("name", ""),
                                        "quantity": 1,
                                        "price": product.get("price_pkr", product.get("price", 0))
                                    })
                                    print(f"   ✅ Extracted from history: {product.get('name')}")
                                    break
                
                # Use validated items or fallback
                if validated_items and len(validated_items) > 0:
                    items_to_save = validated_items
                    print(f"✅ Using {len(validated_items)} validated items for save")
                else:
                    print(f"⚠️ No validated items, checking original items_in_order...")
                    # If still no items and we're finalizing, try one more time to get from current_order
                    if is_finalizing_order and (not items_to_save or len(items_to_save) == 0):
                        if current_order and len(current_order) > 0:
                            items_to_save = current_order
                            print(f"🔧 FINAL ATTEMPT: Using {len(items_to_save)} items from current_order")
                            # Re-validate these items
                            validated_items = []
                            for item in items_to_save:
                                if isinstance(item, dict):
                                    item_name = item.get("item", "").strip()
                                    if item_name and item_name != "Order confirmed but items not captured":
                                        validated_items.append({
                                            "item": item_name,
                                            "quantity": int(item.get("quantity", 1)),
                                            "price": int(item.get("price", 0))
                                        })
                            if validated_items:
                                items_to_save = validated_items
                                print(f"✅ Re-validated {len(validated_items)} items from current_order")
                    else:
                        items_to_save = items_in_order
                        print(f"⚠️ Using original items_in_order: {len(items_to_save) if items_to_save else 0} items")

                # Final check: Do we have items to save?
                if not items_to_save or len(items_to_save) == 0:
                    print(f"❌ CRITICAL: No items to save! Skipping save.")
                    print(f"   items_in_order: {len(items_in_order) if items_in_order else 0}")
                    print(f"   current_order: {len(current_order) if current_order else 0}")
                    print(f"   validated_items: {len(validated_items) if validated_items else 0}")
                else:
                    # Filter out any invalid items one more time
                    final_items = []
                    for item in items_to_save:
                        if isinstance(item, dict):
                            item_name = item.get("item", "").strip()
                            if item_name and item_name != "Order confirmed but items not captured" and item_name != "":
                                final_items.append({
                                    "item": item_name,
                                    "quantity": int(item.get("quantity", 1)),
                                    "price": int(item.get("price", 0))
                                })
                    
                    if final_items and len(final_items) > 0:
                        print(f"💾 FINAL SAVE: Saving {len(final_items)} items to Firestore")
                        for item in final_items[:3]:
                            print(f"   - {item.get('quantity', 1)}x {item.get('item', 'Unknown')} (PKR {item.get('price', 0)})")
                        
                        try:
                            save_result = save_order_to_firestore(order_user_id, order_number, final_items)
                            if save_result:
                                print(f"✅ Order saved successfully to Firestore: order_number={order_number}, user_id={order_user_id}, items={len(final_items)}")
                            else:
                                print(f"❌ Order save returned False: order_number={order_number}")
                        except Exception as e:
                            print(f"❌ EXCEPTION saving order to Firestore: {e}")
                            import traceback
                            traceback.print_exc()
                    else:
                        print(f"❌ CRITICAL: After final filtering, no valid items remain! Cannot save.")
            except Exception as e:
                print(f"❌ Error generating order number: {e}")
                import traceback
                traceback.print_exc()

        # Get response text - ensure it's never empty and always a string
        response_text = parsed.get("response", "")
        if not isinstance(response_text, str):
            response_text = str(response_text) if response_text is not None else ""
        
        # CRITICAL: MANDATORY REPLACEMENT - If we have items, ALWAYS replace response with quantities and total
        # This happens IMMEDIATELY after getting response text, before any other processing
        # This ensures quantities and total are ALWAYS shown, regardless of what LLM returned
        # Use extracted items if available (more accurate), otherwise use items_in_order
        items_to_use = items_in_order if (items_in_order and len(items_in_order) > 0) else (current_order if (current_order and len(current_order) > 0) else [])
        
        if items_to_use and len(items_to_use) > 0 and not is_bill_request and not is_past_order_query:
            total = sum(item.get("price", 0) * item.get("quantity", 1) for item in items_to_use if isinstance(item, dict))
            if total > 0:
                items_summary = ", ".join([f"{item.get('quantity', 1)}x {item.get('item', '')}" for item in items_to_use if isinstance(item, dict) and item.get("item")])
                # Check if response is an order confirmation
                response_text_lower = response_text.lower() if isinstance(response_text, str) else ""
                is_order_response = any(keyword in response_text_lower for keyword in ["added", "noted", "order", "items", "have", "perfect", "i've", "i have"])
                if is_order_response or "order" in response_text_lower or len(items_to_use) > 0:
                    # MANDATORY: Replace with proper format including quantities and total
                    response_text = f"Perfect! I've added {items_summary} to your order. Total: PKR {total}. Would you like anything else?"
                    print(f"💰 MANDATORY REPLACEMENT (IMMEDIATE): Replaced LLM response with quantities and total: PKR {total}")
                    # Also update items_in_order to ensure consistency
                    if not items_in_order or len(items_in_order) == 0:
                        items_in_order = items_to_use
        
        # IMPORTANT: If finalizing, restore items from memory FIRST before calculating total or replacing response
        if is_finalizing_order:
            if not items_in_order or len(items_in_order) == 0:
                if current_order and len(current_order) > 0:
                    items_in_order = current_order
                    print(f"🔧 FINALIZING (early): Restored {len(items_in_order)} items from current_order before response generation")
        
        # Calculate total if we have items (always calculate, even if not finalizing)
        total = 0
        if items_in_order and len(items_in_order) > 0:
            total = sum(item.get("price", 0) * item.get("quantity", 1) for item in items_in_order if isinstance(item, dict))
        
        # Replace "[insert total price]" placeholder with actual total
        if isinstance(response_text, str) and ("[insert total price]" in response_text.lower() or "[insert total]" in response_text.lower()):
            if total > 0:
                response_text = response_text.replace("[insert total price]", f"PKR {total}")
                response_text = response_text.replace("[insert total]", f"PKR {total}")
                response_text = response_text.replace("[INSERT TOTAL PRICE]", f"PKR {total}")
                response_text = response_text.replace("[INSERT TOTAL]", f"PKR {total}")
                print(f"🔧 Replaced placeholder with actual total: PKR {total}")
            else:
                # If total is 0, try to calculate from items
                if items_in_order and len(items_in_order) > 0:
                    total = sum(item.get("price", 0) * item.get("quantity", 1) for item in items_in_order if isinstance(item, dict))
                    response_text = response_text.replace("[insert total price]", f"PKR {total}")
                    response_text = response_text.replace("[insert total]", f"PKR {total}")
                    response_text = response_text.replace("[INSERT TOTAL PRICE]", f"PKR {total}")
                    response_text = response_text.replace("[INSERT TOTAL]", f"PKR {total}")
                    print(f"🔧 Calculated and replaced placeholder with total: PKR {total}")
        
        # If user is finalizing order with "no" or confirmation keywords, update response to confirm order
        # IMPORTANT: Always replace response when finalizing, even if items_in_order is empty (we'll restore from memory)
        if is_finalizing_order:
            # Ensure we have items - restore from memory if needed
            if not items_in_order or len(items_in_order) == 0:
                if current_order and len(current_order) > 0:
                    items_in_order = current_order
                    print(f"🔧 FINALIZING: Restored {len(items_in_order)} items from current_order for response generation")
            
            # Only generate confirmation response if we have items
            if items_in_order and len(items_in_order) > 0:
                # Recalculate total to ensure accuracy
                total = sum(item.get("price", 0) * item.get("quantity", 1) for item in items_in_order if isinstance(item, dict))
                item_names = [item.get("item", "") for item in items_in_order if isinstance(item, dict) and item.get("item")]
                items_summary = ", ".join([f"{item.get('quantity', 1)}x {item.get('item', '')}" for item in items_in_order if isinstance(item, dict) and item.get("item")])
                
                # ALWAYS replace the response with proper confirmation when finalizing
                if order_number:
                    response_text = f"Perfect! Your order is confirmed. Order #{order_number}: {items_summary}. Total: PKR {total}. Thank you for your order!"
                else:
                    # Generate order number if missing
                    if not order_number:
                        try:
                            from .utils import generate_unique_order_number
                            order_number = generate_unique_order_number()
                            print(f"🔢 Generated order number for finalization: {order_number}")
                        except Exception as e:
                            print(f"⚠️ Could not generate order number: {e}")
                    
                    if order_number:
                        response_text = f"Perfect! Your order is confirmed. Order #{order_number}: {items_summary}. Total: PKR {total}. Thank you for your order!"
                    else:
                        response_text = f"Perfect! I've confirmed your order: {items_summary}. Total: PKR {total}. Thank you for your order!"
                print(f"✅ Order finalized: {items_summary}, Total: PKR {total}, Order Number: {order_number}")
            else:
                print(f"⚠️ FINALIZING: No items found even after restoration attempt")
        
        # Also replace total placeholder if response mentions total but has placeholder
        if total > 0 and isinstance(response_text, str) and ("total" in response_text.lower() or "price" in response_text.lower()):
            if "[insert" in response_text.lower():
                response_text = response_text.replace("[insert total price]", f"PKR {total}")
                response_text = response_text.replace("[insert total]", f"PKR {total}")
                response_text = response_text.replace("[INSERT TOTAL PRICE]", f"PKR {total}")
                response_text = response_text.replace("[INSERT TOTAL]", f"PKR {total}")
        
        # If vague request and no items, update response with suggestions
        if is_vague_request and (not items_in_order or len(items_in_order) == 0):
            suggested_products = self._get_suggestions_for_vague_request(vague_type, last_user_msg)
            if suggested_products:
                suggestions_text = ", ".join([p["name"] for p in suggested_products[:3]])
                if not response_text or "what would you like" in response_text.lower() or "i'd be happy to help" in response_text.lower():
                    response_text = f"Great! For something {vague_type}, I'd recommend our {suggestions_text}. Which one sounds good to you?"
                elif suggestions_text not in response_text:
                    response_text = f"{response_text} Based on your preference for something {vague_type}, I'd suggest trying our {suggestions_text}. Which one would you like?"
        
        # If this is a past order query, ensure the response is appropriate
        if is_past_order_query:
            # ALWAYS override for latest order queries to show specific latest order details
            if is_latest_order_query:
                if order_history_details and len(order_history_details) > 0:
                    latest_order = order_history_details[0]
                    items_list = latest_order.get('items', [])
                    total = latest_order.get('total', 0)
                    ticket_number = latest_order.get('ticketNumber', '')
                    
                    if items_list:
                        items_text = ", ".join(items_list)
                        if ticket_number:
                            response_text = f"Your latest order was: {items_text}. Total: PKR {total}. Order #{ticket_number}."
                        else:
                            response_text = f"Your latest order was: {items_text}. Total: PKR {total}."
                    else:
                        response_text = "I don't have access to your latest order details at the moment."
                else:
                    response_text = "I don't have access to your latest order details at the moment."
            elif not response_text or not response_text.strip() or "I'd be happy to help you with your order" in response_text or "What would you like" in response_text:
                # Generate a proper response based on order history (for general past order queries)
                if order_history and len(order_history) > 0:
                    unique_items = list(set(order_history))[:5]  # Get top 5 unique items
                    items_list = ", ".join(unique_items)
                    response_text = f"Based on your order history, you've previously ordered: {items_list}. Would you like to order any of these again, or try something new from our menu?"
                else:
                    response_text = "I don't have access to your previous order history at the moment. However, I'd be happy to help you place a new order! What would you like to order today?"
        
        # If this is a preparation time query, provide a simple standard response
        # CRITICAL: Preserve order context when answering time questions
        # This must be checked BEFORE bill request handling to avoid overwriting
        prep_time_response_set = False
        if is_prep_time_query:
            prep_time_response_set = True
            if current_order and len(current_order) > 0:
                # User has an active order - acknowledge it and answer the time question
                items_summary = ", ".join([f"{item.get('quantity', 1)}x {item.get('item', '')}" for item in current_order if isinstance(item, dict) and item.get("item")])
                response_text = f"Great question! For your order ({items_summary}), it normally takes about 10–15 minutes to prepare. For the exact time, please check with the counter when you pick it up."
                # Ensure items_in_order is preserved
                if not items_in_order or len(items_in_order) == 0:
                    items_in_order = current_order
            else:
                # No active order - just answer the general question
                response_text = "It normally takes 10–15 minutes to prepare orders. For exact time, please check with the counter."
        
        if not response_text or not response_text.strip():
            # Fallback responses - ALWAYS include total if we have items
            if items_in_order and len(items_in_order) > 0:
                # Calculate total for fallback response
                total = sum(item.get("price", 0) * item.get("quantity", 1) for item in items_in_order if isinstance(item, dict))
                items_summary = ", ".join([f"{item.get('quantity', 1)}x {item.get('item', '')}" for item in items_in_order if isinstance(item, dict) and item.get("item")])
                if total > 0:
                    response_text = f"I've noted your order: {items_summary}. Total: PKR {total}. Would you like to add anything else?"
                else:
                    response_text = f"I've noted your order: {items_summary}. Would you like to add anything else?"
            else:
                response_text = "I'd be happy to help you with your order! What would you like?"

        # Update step number if order is being finalized
        # IMPORTANT: Do this BEFORE response replacement to ensure items are available
        final_step_number = parsed.get("step number", step_number)
        if is_finalizing_order:
            final_step_number = 6  # Mark as complete
            print(f"✅ Order finalized - setting step number to 6")
            # When finalizing, ensure we have items - use current_order if items_in_order is empty
            if not items_in_order or len(items_in_order) == 0:
                items_in_order = current_order
                print(f"🔧 FINALIZING: Restored {len(items_in_order)} items from current_order memory")
            if items_in_order and len(items_in_order) > 0:
                print(f"✅ FINALIZING: Order has {len(items_in_order)} items ready to save")
                for item in items_in_order[:3]:
                    print(f"   - {item.get('quantity', 1)}x {item.get('item', 'Unknown')}")
                # Recalculate total for final confirmation
                total = sum(item.get("price", 0) * item.get("quantity", 1) for item in items_in_order if isinstance(item, dict))
                items_summary = ", ".join([f"{item.get('quantity', 1)}x {item.get('item', '')}" for item in items_in_order if isinstance(item, dict) and item.get("item")])
                
                # ALWAYS replace response with proper confirmation when finalizing
                if not order_number:
                    try:
                        from .utils import generate_unique_order_number
                        order_number = generate_unique_order_number()
                        print(f"🔢 Generated order number during finalization: {order_number}")
                    except Exception as e:
                        print(f"⚠️ Could not generate order number: {e}")
                
                # CRITICAL: Always include total in finalization response - make it more natural and friendly
                if order_number:
                    response_text = f"Perfect! Your order is confirmed. Order #{order_number}: {items_summary}. Total: PKR {total}. We'll have it ready for you soon. Thank you!"
                else:
                    response_text = f"Perfect! I've confirmed your order: {items_summary}. Total: PKR {total}. We'll have it ready for you soon. Thank you!"
                print(f"✅ FINALIZING: Response replaced with confirmation: Order #{order_number if order_number else 'N/A'}, Total: PKR {total}")
        
        # FINAL CHECK: If finalizing and response doesn't have proper confirmation format, replace it
        if is_finalizing_order and items_in_order and len(items_in_order) > 0:
            # Check if response has proper confirmation format
            has_order_number = "order #" in response_text.lower() or f"order {order_number}" in response_text.lower() if order_number else False
            has_total = f"PKR {total}" in response_text or f"total: PKR {total}" in response_text.lower()
            
            # If response doesn't have proper format, replace it
            if not has_order_number or not has_total or "ready at the counter" in response_text.lower() or "enjoy" in response_text.lower():
                total = sum(item.get("price", 0) * item.get("quantity", 1) for item in items_in_order if isinstance(item, dict))
                items_summary = ", ".join([f"{item.get('quantity', 1)}x {item.get('item', '')}" for item in items_in_order if isinstance(item, dict) and item.get("item")])
                
                if not order_number:
                    try:
                        from .utils import generate_unique_order_number
                        order_number = generate_unique_order_number()
                        print(f"🔢 FINAL CHECK: Generated order number: {order_number}")
                    except Exception as e:
                        print(f"⚠️ FINAL CHECK: Could not generate order number: {e}")
                
                if order_number:
                    response_text = f"Perfect! Your order is confirmed. Order #{order_number}: {items_summary}. Total: PKR {total}. We'll have it ready for you soon. Thank you!"
                else:
                    response_text = f"Perfect! I've confirmed your order: {items_summary}. Total: PKR {total}. We'll have it ready for you soon. Thank you!"
                print(f"✅ FINAL CHECK: Replaced response with proper confirmation format")
        
        # CRITICAL: Handle bill requests - but don't overwrite prep time responses
        # This ensures bill requests always work, even if other logic fails
        if is_bill_request and not prep_time_response_set:
            # Try to get items from multiple sources
            items_for_bill = items_in_order if (items_in_order and len(items_in_order) > 0) else (current_order if (current_order and len(current_order) > 0) else [])
            
            if items_for_bill and len(items_for_bill) > 0:
                # Recalculate total to ensure accuracy
                total = sum(item.get("price", 0) * item.get("quantity", 1) for item in items_for_bill if isinstance(item, dict))
                
                if total > 0:
                    # Build items summary with quantities
                    items_summary = ", ".join([f"{item.get('quantity', 1)}x {item.get('item', '')}" for item in items_for_bill if isinstance(item, dict) and item.get("item")])
                    
                    # Always replace response for bill requests to ensure clear total
                    response_text = f"Your order total is PKR {total}. Items: {items_summary}."
                    print(f"💰 BILL REQUEST (FINAL): Replaced response with total PKR {total}, items: {items_summary}")
                else:
                    # Total is 0 - items might not have prices
                    response_text = "I'm calculating your order total. Please make sure all items have prices."
                    print(f"💰 BILL REQUEST (FINAL): Total is 0, items might be missing prices")
            else:
                # No items found - check if we can restore from memory
                response_text = "I don't see any items in your current order. Would you like to place an order?"
                print(f"💰 BILL REQUEST (FINAL): No items found for bill calculation")
        
        # CRITICAL: MANDATORY - Always replace response with quantities and total when items are present
        # This ensures quantities and total are ALWAYS shown, regardless of what LLM returned
        # (but only if not a bill request or prep time query, which were handled above)
        elif not prep_time_response_set and items_in_order and len(items_in_order) > 0:
            # Recalculate total to ensure accuracy
            total = sum(item.get("price", 0) * item.get("quantity", 1) for item in items_in_order if isinstance(item, dict))
            
            if total > 0:
                # Build items summary with quantities - show all items, not just first 3
                items_summary = ", ".join([f"{item.get('quantity', 1)}x {item.get('item', '')}" for item in items_in_order if isinstance(item, dict) and item.get("item")])
                
                # MANDATORY REPLACEMENT: If response mentions order/items but doesn't have proper format, replace it
                # Check if response is an order confirmation (mentions "added", "noted", "order", etc.)
                is_order_confirmation = any(keyword in response_text.lower() for keyword in ["added", "noted", "order", "items", "have"])
                
                # Check if response already has quantities and total in correct format
                has_quantities = any(f"{item.get('quantity', 1)}x" in response_text for item in items_in_order if isinstance(item, dict) and item.get("quantity", 1) > 1)
                has_total = str(total) in response_text and ("Total: PKR" in response_text or "total is PKR" in response_text.lower() or "Total:" in response_text)
                
                # If it's an order confirmation but missing quantities or total, REPLACE IT COMPLETELY
                if is_order_confirmation and (not has_quantities or not has_total):
                    response_text = f"Perfect! I've added {items_summary} to your order. Total: PKR {total}. Would you like anything else?"
                    print(f"💰 MANDATORY REPLACEMENT: Replaced response with quantities and total: PKR {total}")
                # If it's not an order confirmation but we have items, add total
                elif not is_order_confirmation and not has_total:
                    response_text = f"{response_text.rstrip('.!?')}. Total: PKR {total}."
                    print(f"💰 AUTO-ADDED total PKR {total} to response")
                elif has_quantities and has_total:
                    print(f"💰 Response already has quantities and total: PKR {total}")
        
        # Update memory - ALWAYS include items if we have them
        # This ensures items are available for FastAPI endpoint to save
        # IMPORTANT: Prioritize items_in_order, but if empty, use current_order (which may have extracted items)
        if items_in_order and len(items_in_order) > 0:
            memory_order = items_in_order
            print(f"📦 MEMORY: Using {len(memory_order)} items from items_in_order")
        elif current_order and len(current_order) > 0:
            memory_order = current_order
            items_in_order = current_order  # Also update items_in_order for consistency
            print(f"📦 MEMORY: Using {len(memory_order)} items from current_order (extracted items)")
        else:
            memory_order = []
            print(f"⚠️ MEMORY: No items available for memory (items_in_order={len(items_in_order) if items_in_order else 0}, current_order={len(current_order) if current_order else 0})")

        # Update memory
        memory_dict = {
            "agent": "order_taking_agent",
            "step number": final_step_number,
            "order": memory_order,  # Always include order items in memory
            "asked_recommendation_before": asked_recommendation_before,
        }
        if order_number:
            memory_dict["order_number"] = order_number
        
        # Debug: Log what's in memory
        if memory_order and len(memory_order) > 0:
            print(f"📦 Memory order contains {len(memory_order)} items: {[item.get('item', '') if isinstance(item, dict) else str(item) for item in memory_order[:3]]}")
        else:
            print(f"⚠️ WARNING: Memory order is EMPTY! items_in_order={len(items_in_order) if items_in_order else 0}, current_order={len(current_order) if current_order else 0}")

        # Determine output type
        # If we have items, it should be an order type (even if not explicitly marked as order request)
        output_type = "order" if (is_order_request or is_order_confirmation or is_finalizing_order or (items_in_order and len(items_in_order) > 0)) else "text"
        if output_type == "order" and items_in_order and len(items_in_order) > 0:
            print(f"✅ Output type set to 'order' - {len(items_in_order)} items")

        # Determine intent
        order_intent = None
        if is_finalizing_order and items_in_order and len(items_in_order) > 0:
            order_intent = "confirm_order"  # User finalized with "no" or "that's all"
        elif not is_past_order_query and is_order_request and (final_step_number == 6 or parsed.get("step number") == 6):
            order_intent = "confirm_order"
        elif not is_past_order_query and is_order_request and items_in_order and len(items_in_order) > 0:
            order_intent = "place_order"  # Order in progress
            print(f"✅ Setting intent to 'place_order' - items: {len(items_in_order)}")
        elif not is_past_order_query and items_in_order and len(items_in_order) > 0:
            # Even if not explicitly an order request, if we have items, set intent to place_order
            # This ensures orders are saved even if the LLM doesn't explicitly mark it as an order
            order_intent = "place_order"
            print(f"✅ Setting intent to 'place_order' (fallback) - items: {len(items_in_order)}")
            # Also ensure output_type is "order" if we have items
            if output_type == "text":
                output_type = "order"
                print(f"✅ Changed output_type from 'text' to 'order' because we have items")
        
        # Ensure items list is populated
        output_items = [i.get("item", "") for i in items_in_order if isinstance(i, dict) and i.get("item")] if items_in_order else []
        
        # If we have items but no order number, generate one (for FastAPI to save)
        if output_items and len(output_items) > 0 and not order_number and output_type == "order":
            try:
                order_number = generate_unique_order_number()
                memory_dict["order_number"] = order_number
                print(f"🔢 Generated order number for output: {order_number}")
            except Exception as e:
                print(f"❌ Error generating order number for output: {e}")

        output = {
            "type": output_type,
            "response": response_text,
            "items": output_items,
            "role": "assistant",
            "memory": memory_dict,
            "intent": order_intent,
            "hasOrder": bool(items_in_order) and len(items_in_order) > 0,
            "orderNumber": order_number
        }
        
        # Debug output
        if output_items and len(output_items) > 0:
            print(f"📤 Output: type={output_type}, intent={order_intent}, items={len(output_items)}, orderNumber={order_number}")

        return output
