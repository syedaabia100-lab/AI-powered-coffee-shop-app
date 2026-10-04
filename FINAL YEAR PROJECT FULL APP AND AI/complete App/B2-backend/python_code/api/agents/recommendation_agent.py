import json
import pandas as pd
import os
from .utils import get_chatbot_response
from .text_utils import strip_markdown
from openai import OpenAI
from copy import deepcopy
from dotenv import load_dotenv
from .embedding_recommendation_service import EmbeddingRecommendationService
load_dotenv()


class RecommendationAgent():
    def __init__(self,apriori_recommendation_path,popular_recommendation_path, pinecone_index=None):
        self.client = OpenAI(
            api_key=os.getenv("OPENAI_API_KEY"),
        )
        self.model_name = os.getenv("OPENAI_MODEL_NAME", "gpt-4o-mini")

        with open(apriori_recommendation_path, 'r') as file:
            self.apriori_recommendations = json.load(file)

        self.popular_recommendations = pd.read_csv(popular_recommendation_path)
        self.products = self.popular_recommendations['product'].tolist()
        self.product_categories = self.popular_recommendations['product_category'].tolist()
        
        # Initialize embedding recommendation service
        try:
            self.embedding_service = EmbeddingRecommendationService(pinecone_index=pinecone_index, openai_client=self.client)
            self.embedding_available = self.embedding_service.pinecone_available
        except Exception as e:
            print(f"⚠️ Embedding recommendation service initialization failed: {e}")
            self.embedding_service = None
            self.embedding_available = False
    
    def get_apriori_recommendation(self,products,top_k=5):
        recommendation_list = []
        for product in products:
            if product in self.apriori_recommendations:
                recommendation_list += self.apriori_recommendations[product]
        
        # Sort recommendation list by "confidence"
        recommendation_list = sorted(recommendation_list,key=lambda x: x['confidence'],reverse=True)

        recommendations = []
        recommendations_per_category = {}
        for recommendation in recommendation_list:
            # If Duplicated recommendations then skip
            if recommendation in recommendations:
                continue 

            # Limit 2 recommendations per category
            product_catory = recommendation['product_category']
            if product_catory not in recommendations_per_category:
                recommendations_per_category[product_catory] = 0
            
            if recommendations_per_category[product_catory] >= 2:
                continue

            recommendations_per_category[product_catory]+=1

            # Add recommendation
            recommendations.append(recommendation['product'])

            if len(recommendations) >= top_k:
                break

        return recommendations 

    def get_popular_recommendation(self,product_categories=None,top_k=5):
        recommendations_df = self.popular_recommendations
        
        if type(product_categories) == str:
            product_categories = [product_categories]

        if product_categories is not None:
            recommendations_df = self.popular_recommendations[self.popular_recommendations['product_category'].isin(product_categories)]
        recommendations_df = recommendations_df.sort_values(by='number_of_transactions',ascending=False)
        
        if recommendations_df.shape[0] == 0:
            return []

        recommendations = recommendations_df['product'].tolist()[:top_k]
        return recommendations

    def recommendation_classification(self,messages):
        system_prompt = """ You are a helpful AI assistant for a coffee shop application which serves drinks and pastries. We have 3 types of recommendations:

        1. Apriori Recommendations: These are recommendations based on the user's order history. We recommend items that are frequently bought together with the items in the user's order.
        2. Popular Recommendations: These are recommendations based on the popularity of items in the coffee shop. We recommend items that are popular among customers.
        3. Popular Recommendations by Category: Here the user asks to recommend them product in a category. Like what coffee do you recommend me to get?. We recommend items that are popular in the category of the user's requested category.
        
        Here is the list of items in the coffee shop:
        """+ ",".join(self.products) + """
        Here is the list of Categories we have in the coffee shop:
        """ + ",".join(self.product_categories) + """

        Your task is to determine which type of recommendation to provide based on the user's message.

        Your output should be in a structured json format like so. Each key is a string and each value is a string. Make sure to follow the format exactly:
        {
        "chain of thought": Write down your critical thinking about what type of recommendation is this input relevant to.
        "recommendation_type": "apriori" or "popular" or "popular by category". Pick one of those and only write the word.
        "parameters": This is a  python list. It's either a list of of items for apriori recommendations or a list of categories for popular by category recommendations. Leave it empty for popular recommendations. Make sure to use the exact strings from the list of items and categories above.
        }
        """

        input_messages = [{"role": "system", "content": system_prompt}] + messages[-2:]  # Reduced from 3 to 2 for faster processing

        chatbot_output = get_chatbot_response(self.client,self.model_name,input_messages)
        # Strip markdown if present
        chatbot_output = strip_markdown(chatbot_output) if isinstance(chatbot_output, str) else chatbot_output
        output = self.postprocess_classfication(chatbot_output)
        return output

    def get_response(self, messages, user_id=None, order_history=None):
        """Get response with optional user context (order history, allergies)"""
        # If called with context, use the context method
        if user_id is not None or order_history is not None:
            return self.get_response_with_context(messages, user_id=user_id, order_history=order_history)
        # Otherwise use the original method
        return self._get_response_original(messages)
    
    def _get_response_original(self, messages):
        """Original get_response method for backward compatibility"""
        messages = deepcopy(messages)

        recommendation_classification = self.recommendation_classification(messages)
        recommendation_type = recommendation_classification['recommendation_type']
        recommendations = []
        if recommendation_type == "apriori":
            recommendations = self.get_apriori_recommendation(recommendation_classification['parameters'])
        elif recommendation_type == "popular":
            recommendations = self.get_popular_recommendation()
        elif recommendation_type == "popular by category":
            recommendations = self.get_popular_recommendation(recommendation_classification['parameters'])
        
        # Fallback to popular recommendations if no recommendations found
        if recommendations == []:
            recommendations = self.get_popular_recommendation(top_k=5)
        
        # If still no recommendations, provide a helpful response
        if recommendations == []:
            return {
                "type": "text",
                "response": "I'd be happy to help you find something perfect! What type of drink or pastry are you in the mood for today?",
                "role": "assistant",
                "memory": {"agent": "recommendation_agent"}
            }
        
        # Respond to User
        recommendations_str = ", ".join(recommendations)
        
        system_prompt = f"""
        You are a friendly and helpful waiter at Blissful Coffee. You should respond naturally, like a real person would, with warmth and personality.
        Your task is to recommend items to the user based on their input message. Respond in a conversational, friendly way - like you're talking to a friend.
        Do NOT use markdown formatting (no **, no *, no #). Use plain text only. Be natural and personable.

        I will provide what items you should recommend to the user: {recommendations_str}
        """

        prompt = f"""
        {messages[-1]['content']}

        Please recommend these items to the user in a friendly, natural way: {recommendations_str}
        """

        messages[-1]['content'] = prompt
        input_messages = [{"role": "system", "content": system_prompt}] + messages[-2:]  # Reduced from 3 to 2 for faster processing

        chatbot_output = get_chatbot_response(self.client,self.model_name,input_messages)
        # Strip markdown formatting
        chatbot_output = strip_markdown(chatbot_output)
        output = self.postprocess(chatbot_output)

        return output
    
    def get_response_with_context(self, messages, user_id=None, order_history=None):
        """Get response with user context for personalized recommendations"""
        messages = deepcopy(messages)
        
        # Check for allergies in user message
        user_message_lower = messages[-1].get('content', '').lower() if messages else ''
        allergy_keywords = ['allergy', 'allergic', 'can\'t have', 'cannot have', 'avoid', 'intolerant', 'intolerance']
        has_allergy_mention = any(keyword in user_message_lower for keyword in allergy_keywords)
        
        # Load products to filter by allergies
        from .product_loader import load_products_from_file
        all_products = load_products_from_file()
        
        # Filter recommendations based on allergies if mentioned
        safe_products = all_products
        allergy_info = ""
        if has_allergy_mention:
            # Extract allergy information
            allergy_info = self._extract_allergy_info(user_message_lower, all_products)
            safe_products = self._filter_allergen_safe_products(all_products, allergy_info)
        
        # Get current order items from messages/context if available
        current_order_items = []
        # Try to extract from the last user message or conversation context
        # This helps when user asks for recommendations right after ordering
        
        # Try embedding-based recommendations first if available and user has order history
        embedding_recommendations = []
        if self.embedding_available and order_history and len(order_history) > 0:
            try:
                # Use order_history which should already include current order if passed from fastapi_app
                embedding_recommendations = self.embedding_service.get_recommendations(
                    user_order_history=order_history,
                    current_order_items=current_order_items,
                    top_k=5
                )
                # Convert to product names for compatibility
                embedding_recommendations = [r['name'] for r in embedding_recommendations if r.get('name')]
                print(f"✅ Generated {len(embedding_recommendations)} embedding recommendations based on order history: {order_history[:5]}")
            except Exception as e:
                print(f"⚠️ Embedding recommendations failed: {e}")
                import traceback
                traceback.print_exc()
                embedding_recommendations = []
        
        recommendation_classification = self.recommendation_classification(messages)
        recommendation_type = recommendation_classification['recommendation_type']
        recommendations = []
        
        # Use embedding recommendations if available, otherwise fall back to traditional methods
        if embedding_recommendations and len(embedding_recommendations) > 0:
            recommendations = embedding_recommendations
        else:
            # Use order history if available for apriori recommendations
            if recommendation_type == "apriori":
                params = recommendation_classification['parameters']
                # If no parameters but we have order history, use it
                if (not params or len(params) == 0) and order_history and len(order_history) > 0:
                    params = order_history[:5]  # Use last 5 unique items from history
                if params:
                    recommendations = self.get_apriori_recommendation(params)
            elif recommendation_type == "popular":
                recommendations = self.get_popular_recommendation()
            elif recommendation_type == "popular by category":
                recommendations = self.get_popular_recommendation(recommendation_classification['parameters'])
        
        # Filter recommendations by allergies if needed
        if has_allergy_mention and safe_products:
            safe_product_names = [p.get('name', '').lower() for p in safe_products]
            recommendations = [r for r in recommendations if r.lower() in safe_product_names]
        
        # Fallback to popular recommendations if no recommendations found
        if recommendations == []:
            recommendations = self.get_popular_recommendation(top_k=5)
        
        if recommendations == []:
            if has_allergy_mention:
                return {
                    "type": "text",
                    "response": f"I understand you have an allergy. Let me recommend some safe options for you. Based on your preferences, I'd suggest trying our {', '.join([p.get('name', '') for p in safe_products[:3]])}. Would you like to know more about any of these?",
                    "role": "assistant",
                    "memory": {"agent": "recommendation_agent"}
                }
            return {
                "type": "text",
                "response": "I'd be happy to help you find something perfect! What type of drink or pastry are you in the mood for today?",
                "role": "assistant",
                "memory": {"agent": "recommendation_agent"}
            }
        
        # Respond to User
        recommendations_str = ", ".join(recommendations)
        
        # Build context for personalized response
        context_parts = []
        if order_history and len(order_history) > 0:
            context_parts.append(f"The user has previously ordered: {', '.join(set(order_history[:5]))}")
        if has_allergy_mention and allergy_info:
            context_parts.append(f"IMPORTANT: The user mentioned an allergy to: {allergy_info}. Only recommend products that are safe for them.")
        
        context_text = "\n".join(context_parts) if context_parts else ""
        
        system_prompt = f"""
        You are a friendly and helpful waiter at Blissful Coffee. You should respond naturally, like a real person would, with warmth and personality. 
        Your task is to recommend items to the user based on their input message. Respond in a conversational, friendly way - like you're talking to a friend.
        Do NOT use markdown formatting (no **, no *, no #). Use plain text only. Be natural and personable.
        
        {context_text}
        
        I will provide what items you should recommend to the user: {recommendations_str}
        """

        prompt = f"""
        {messages[-1]['content']}

        Please recommend these items to the user in a friendly, natural way: {recommendations_str}
        """

        messages[-1]['content'] = prompt
        input_messages = [{"role": "system", "content": system_prompt}] + messages[-2:]  # Reduced from 3 to 2 for faster processing

        chatbot_output = get_chatbot_response(self.client,self.model_name,input_messages)
        # Strip markdown formatting
        chatbot_output = strip_markdown(chatbot_output)
        output = self.postprocess(chatbot_output)
        
        # Add recommendations metadata to output if using embeddings
        if embedding_recommendations and len(embedding_recommendations) > 0:
            # Get full recommendation details from embedding service
            try:
                full_recommendations = self.embedding_service.get_recommendations(
                    user_order_history=order_history,
                    top_k=5
                )
                if 'memory' not in output:
                    output['memory'] = {}
                output['memory']['recommendations'] = full_recommendations
            except:
                pass

        return output
    
    def _extract_allergy_info(self, message, products):
        """Extract allergy information from user message"""
        # Common allergens
        allergens = ['dairy', 'milk', 'lactose', 'gluten', 'wheat', 'nuts', 'peanuts', 'almonds', 'soy', 'eggs', 'egg']
        
        mentioned_allergens = []
        for allergen in allergens:
            if allergen in message:
                mentioned_allergens.append(allergen)
        
        return ', '.join(mentioned_allergens) if mentioned_allergens else "unknown allergen"
    
    def _filter_allergen_safe_products(self, products, allergy_info):
        """Filter products that are safe for the user's allergies"""
        allergy_lower = allergy_info.lower()
        safe_products = []
        
        for product in products:
            name_lower = product.get('name', '').lower()
            # Simple filtering - in production, you'd have allergen data in product info
            is_safe = True
            
            if 'dairy' in allergy_lower or 'milk' in allergy_lower or 'lactose' in allergy_lower:
                # Products that typically don't have dairy
                if 'oat milk' in name_lower or 'almond milk' in name_lower:
                    is_safe = True
                elif 'latte' in name_lower or 'cappuccino' in name_lower or 'mocha' in name_lower or 'milkshake' in name_lower:
                    is_safe = False  # These typically have milk
                elif 'cheesecake' in name_lower or 'cream' in name_lower:
                    is_safe = False
            
            if 'nuts' in allergy_lower or 'almond' in allergy_lower or 'peanut' in allergy_lower:
                if 'almond' in name_lower or 'nut' in name_lower:
                    is_safe = False
            
            if 'gluten' in allergy_lower or 'wheat' in allergy_lower:
                # Most pastries have gluten, but some drinks are safe
                if any(word in name_lower for word in ['croissant', 'muffin', 'cake', 'cookie', 'biscotti', 'scone', 'danish', 'pie', 'tart', 'bread']):
                    is_safe = False
            
            if is_safe:
                safe_products.append(product)
        
        # If no safe products found, return some basic safe options
        if not safe_products:
            # Return basic drinks that are typically safe
            basic_safe = [p for p in products if any(word in p.get('name', '').lower() for word in ['espresso', 'cold brew', 'iced coffee'])]
            return basic_safe if basic_safe else products[:5]  # Fallback to first 5
        
        return safe_products



    def postprocess_classfication(self,output):
        output = json.loads(output)

        dict_output = {
            "recommendation_type": output['recommendation_type'],
            "parameters": output['parameters'],
        }
        return dict_output

    def get_recommendations_from_order(self,messages,order):
        products = []
        for product in order:
            products.append(product['item'])

        recommendations = self.get_apriori_recommendation(products)
        recommendations_str = ", ".join(recommendations)

        system_prompt = f"""
        You are a helpful AI assistant for a coffee shop application which serves drinks and pastries.
        your task is to recommend items to the user based on their order. Do NOT use markdown formatting (no **, no *, no #). Use plain text only.

        I will provide what items you should recommend to the user based on their order in the user message. 
        """

        prompt = f"""
        {messages[-1]['content']}

        Please recommend me those items exactly: {recommendations_str}
        """

        messages[-1]['content'] = prompt
        input_messages = [{"role": "system", "content": system_prompt}] + messages[-2:]  # Reduced from 3 to 2 for faster processing

        chatbot_output = get_chatbot_response(self.client,self.model_name,input_messages)
        # Strip markdown formatting
        chatbot_output = strip_markdown(chatbot_output)
        output = self.postprocess(chatbot_output)

        return output
    
    def postprocess(self,output):
        # Strip markdown from output if it's a string
        output_clean = strip_markdown(output) if isinstance(output, str) else output
        # Return JSON format compatible with Expo/React Native
        return {
            "type": "text",
            "response": output_clean,
            "role": "assistant",
            "memory": {"agent":"recommendation_agent"}
        }


