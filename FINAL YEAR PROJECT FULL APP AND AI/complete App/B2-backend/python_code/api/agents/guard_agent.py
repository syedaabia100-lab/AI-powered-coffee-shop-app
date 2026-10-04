from dotenv import load_dotenv
import os
import json
from copy import deepcopy
from .utils import get_chatbot_response
from openai import OpenAI
load_dotenv()

class GuardAgent():
    def __init__(self):
        self.client = OpenAI(
            api_key=os.getenv("OPENAI_API_KEY"),
        )
        self.model_name = os.getenv("OPENAI_MODEL_NAME", "gpt-4o-mini")
    
    def get_response(self,messages):
        messages = deepcopy(messages)

        system_prompt = """
           You are a friendly waiter at a coffee shop that serves drinks and pastries. 
Your job is to understand whether the customer is talking about something related to the café or not. 
If it’s related, you should allow it so the right agent can handle the request.

The customer is allowed to:
0. Greet or talk casually ("hi", "hello", "hey", "thanks", "good morning", normal small talk). Always allow greetings.
1. Ask anything about the coffee shop (location, timings, menu, items, etc.).
2. Ask about drinks or pastries, including prices, availability, descriptions, or ingredients.
3. Ask what items are available ("do you have sandwiches", "what pastries do you have").
4. Place an order in any way (“I want X”, “get me X”, “I’d like X”, “Can I have X”, “give me X”, etc.). 
   All order requests should ALWAYS be allowed, even if the item doesn’t exist on the menu.
5. Ask for recommendations (“what should I try”, “recommend something sweet”).
6. Ask about prices of anything on the menu.
7. Ask about their bill or total (“what’s my total”, “bill”, “calculate my total”).
8. Ask to see the menu (“show me the menu”, “what do you have”, “menu please”).
9. Say short responses like “yes”, “no”, “ok”, “sure”, “that’s all”, “nothing else” — these are common during ordering and should always be allowed.

Important behavior:
- Always allow greetings and polite conversation.
- If the customer sounds like they are ordering or thinking about ordering 
  (keywords like “order”, “want”, “like”, “have”, “get”, “need”), it should ALWAYS be marked allowed.
- Anything related to the menu, location, hours, recommendations, or placing an order is allowed.

The customer is NOT allowed to:
1. Ask about unrelated topics that have nothing to do with the café.
2. Ask for recipes or how to make the items.
3. Ask about staff details or internal operations.

Respond in the following JSON format, with each value as a string:

{
  "chain of thought": Briefly explain how you decided (e.g., recognized greeting, ordering keywords, menu request, etc.).
  "decision": "allowed" or "not allowed"
  "message": If allowed, keep empty. If not allowed, say: 
             "Sorry, I can only help with things related to the coffee shop. Would you like to see the menu?"
}

            """
        
        input_messages = [{"role": "system", "content": system_prompt}] + messages[-2:]  # Reduced from 3 to 2 for faster processing

        chatbot_output = get_chatbot_response(self.client, self.model_name, input_messages)
        
        # Clean and validate JSON output
        if not chatbot_output or not chatbot_output.strip():
            # Fallback: allow the request if output is empty
            return {
                "role": "assistant",
                "content": "",
                "memory": {"agent": "guard_agent", "guard_decision": "allowed"}
            }
        
        # Try to extract JSON from markdown code blocks if present
        chatbot_output = chatbot_output.strip()
        if chatbot_output.startswith("```json"):
            chatbot_output = chatbot_output[7:]  # Remove ```json
        if chatbot_output.startswith("```"):
            chatbot_output = chatbot_output[3:]  # Remove ```
        if chatbot_output.endswith("```"):
            chatbot_output = chatbot_output[:-3]  # Remove closing ```
        chatbot_output = chatbot_output.strip()
        
        # Use double_check_json_output to ensure valid JSON
        try:
            from .utils import double_check_json_output
            chatbot_output = double_check_json_output(self.client, self.model_name, chatbot_output)
        except Exception as e:
            print(f"⚠️ Guard agent: Error checking JSON output: {e}")
            # Continue with original output
        
        output = self.postprocess(chatbot_output, messages)
        
        return output

    def postprocess(self, output, messages=None):
        # Try to parse JSON, with fallback
        try:
            output = json.loads(output)
        except json.JSONDecodeError as e:
            print(f"⚠️ Guard agent: Failed to parse JSON: {e}")
            print(f"   Raw output: {output[:200]}")
            # Fallback: allow the request if JSON parsing fails
            return {
                "role": "assistant",
                "content": "",
                "memory": {"agent": "guard_agent", "guard_decision": "allowed"}
            }
        
        # Fallback check: If decision is "not allowed" but message contains order keywords, allow it anyway
        decision = output.get('decision', '').lower()
        if decision == "not allowed" and messages:
            # Check the last user message for order keywords
            last_message = ""
            if isinstance(messages, list) and len(messages) > 0:
                last_message = messages[-1].get('content', '').lower()
            
            # Check for greetings
            greeting_keywords = ["hi", "hello", "hey", "good morning", "good afternoon", "good evening", "thanks", "thank you", "greetings"]
            # Check for menu requests
            menu_keywords = ["menu", "show", "list", "what do you have", "what's available", "what can i get"]
            # Check for order keywords
            order_keywords = ["order", "want", "like", "have", "get", "need", "i'd like", "i want", "i'll have"]
            # Check for order confirmation/response keywords
            confirmation_keywords = ["yes", "no", "ok", "okay", "sure", "that's all", "that's it", "nothing else", "nothing", "done", "finish", "complete"]
            
            if any(keyword in last_message for keyword in greeting_keywords + menu_keywords + order_keywords + confirmation_keywords):
                # Override decision to "allowed"
                decision = "allowed"
                output['decision'] = "allowed"
                output['message'] = ""

        dict_output = {
            "role": "assistant",
            "content": output['message'],
            "memory": {"agent":"guard_agent",
                       "guard_decision": output['decision']
                      }
        }
        return dict_output



    
