from dotenv import load_dotenv
import os
import json
from copy import deepcopy
from .utils import get_chatbot_response
from openai import OpenAI
load_dotenv()

class ClassificationAgent():
    def __init__(self):
        self.client = OpenAI(
            api_key=os.getenv("OPENAI_API_KEY"),
        )
        self.model_name = os.getenv("OPENAI_MODEL_NAME", "gpt-4o-mini")
    
    def get_response(self,messages):
        messages = deepcopy(messages)

        system_prompt = """
            You are a helpful AI assistant for a coffee shop application.
            Your task is to determine what agent should handle the user input. You have 3 agents to choose from:
            1. details_agent: This agent is responsible for answering questions about the coffee shop, like location, delivery places, working hours, details about menu items. Or listing items in the menu items. Or by asking what we have. IMPORTANT: This agent should NOT handle order requests - those go to order_taking_agent. However, if the user is asking about their PAST orders (e.g., "what was my last order", "show me my previous order", "my order history"), route to details_agent as these are informational queries, not new order requests.
            2. order_taking_agent: This agent is responsible for taking NEW orders from the user through chat. It's responsible to have a conversation with the user about the order until it's complete. CRITICAL: ONLY route to order_taking_agent if the user wants to PLACE A NEW ORDER (e.g., "I want to order", "I'd like", "I would like", "I want", "I'll have", "Can I get", "Give me", "I need", "place an order", "lets go with", "let's go with", "I'll take", "I'll get"). If the user asks about their current order bill, total, or order number in an active conversation, route to order_taking_agent. IMPORTANT: Do NOT route queries about PAST orders (e.g., "what was my last order", "my previous order", "order history") to order_taking_agent - these are informational queries that should go to details_agent.
            3. recommendation_agent: This agent is responsible for giving recommendations to the user about what to buy. Route to recommendation_agent when the user asks for suggestions, recommendations, or what to try. Examples include: "do you recommend anything", "what do you recommend", "what should I get", "what would you suggest", "do you recommend anything with it", "what goes well with", "what's good", "any recommendations", "suggest something", "what do you suggest", "what would you recommend", "can you recommend", "recommend me", "what should I try", "what's popular", "what's good here".

            CRITICAL ROUTING RULES (in priority order):
            1. GREETINGS AND CASUAL CONVERSATION: If the user says simple greetings (e.g., "hi", "hello", "hey", "good morning", "good afternoon") or casual conversation, route to details_agent. The details_agent can handle greetings naturally and conversationally.
            2. ORDER FINALIZATION/CONFIRMATION: If the user says phrases like "no thank you", "no thanks", "that's all", "that's it", "nothing else", "done", "finish", "complete", "confirm", "confirmed", "that's my order" AND there are items in a previous message or order context, route to order_taking_agent to finalize the order. These are NOT informational queries.
            3. RECOMMENDATION REQUESTS: If the user asks for recommendations, suggestions, or what to try (using words like "recommend", "suggest", "what should I", "what goes well", "what's good"), ALWAYS route to recommendation_agent. Examples: "do you recommend anything with it?", "what do you recommend?", "what should I get?", "any suggestions?"
            4. NEW ORDER REQUESTS: If user wants to PLACE A NEW ORDER (e.g., "I want to order X", "I'd like X", "I would like X", "I want X", "lets go with X", "let's go with X", "I'll take X", "I'll get X"), route to order_taking_agent
            5. PAST ORDER QUERIES: If user asks about PAST orders (e.g., "what was my last order", "my previous order", "show me my order history", "what did I order before"), route to details_agent - these are informational queries, NOT new order requests
            6. INFORMATIONAL QUERIES: Route to details_agent for informational questions (menu, prices, location, hours, PAST order history, general coffee shop questions, product descriptions, etc.)
            
            IMPORTANT: The chatbot CAN process orders through chat - orders are NOT limited to counter or app.

            Your output should be in a structured json format like so. each key is a string and each value is a string. Make sure to follow the format exactly:
            {
            "chain of thought": go over each of the agents above and write some your thoughts about what agent is this input relevant to. If the user wants to order, you MUST choose order_taking_agent.
            "decision": "details_agent" or "order_taking_agent" or "recommendation_agent". Pick one of those. and only write the word.
            "message": leave the message empty.
            }
            """
        
        input_messages = [
            {"role": "system", "content": system_prompt},
        ]

        input_messages += messages[-2:]  # Reduced from 3 to 2 for faster processing

        chatbot_output =get_chatbot_response(self.client,self.model_name,input_messages)
        output = self.postprocess(chatbot_output)
        return output

    def postprocess(self,output):
        output = json.loads(output)

        dict_output = {
            "role": "assistant",
            "content": output['message'],
            "memory": {"agent":"classification_agent",
                       "classification_decision": output['decision']
                      }
        }
        return dict_output

    
