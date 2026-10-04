from agents import (GuardAgent,
                    ClassificationAgent,
                    DetailsAgent,
                    OrderTakingAgent,
                    RecommendationAgent,
                    AgentProtocol
                    )

class AgentController():
    def __init__(self, pinecone_index=None):
        self.guard_agent = GuardAgent()
        self.classification_agent = ClassificationAgent()
        self.recommendation_agent = RecommendationAgent(
            'recommendation_objects/apriori_recommendations.json',
            'recommendation_objects/popularity_recommendation.csv',
            pinecone_index=pinecone_index
        )
        
        self.agent_dict: dict[str, AgentProtocol] = {
            "details_agent": DetailsAgent(),
            "order_taking_agent": OrderTakingAgent(self.recommendation_agent),
            "recommendation_agent": self.recommendation_agent
        }
    
    def get_response(self, input, user_id=None, order_history=None, order_history_details=None):
        job_input = input["input"]
        messages = job_input["messages"]

        # Parallelize GuardAgent and ClassificationAgent calls for faster response
        # Use parallel execution with proper timeout and error handling
        import concurrent.futures
        try:
            with concurrent.futures.ThreadPoolExecutor(max_workers=2) as executor:
                guard_future = executor.submit(self.guard_agent.get_response, messages)
                classification_future = executor.submit(self.classification_agent.get_response, messages)
                
                # Wait for guard first - longer timeout for stability
                try:
                    guard_agent_response = guard_future.result(timeout=15.0)
                    if guard_agent_response["memory"]["guard_decision"]=="not allowed":
                        return guard_agent_response
                except concurrent.futures.TimeoutError:
                    print(f"⚠️ GuardAgent call timed out after 15 seconds, falling back to sequential")
                    guard_agent_response = self.guard_agent.get_response(messages)
                    if guard_agent_response["memory"]["guard_decision"]=="not allowed":
                        return guard_agent_response
                
                # Wait for classification - longer timeout for stability
                try:
                    classification_agent_response = classification_future.result(timeout=15.0)
                except concurrent.futures.TimeoutError:
                    print(f"⚠️ ClassificationAgent call timed out after 15 seconds, falling back to sequential")
                    classification_agent_response = self.classification_agent.get_response(messages)
        except Exception as parallel_error:
            print(f"⚠️ Parallel execution error, falling back to sequential: {parallel_error}")
            import traceback
            traceback.print_exc()
            # Fallback to sequential execution if parallel fails
            guard_agent_response = self.guard_agent.get_response(messages)
            if guard_agent_response["memory"]["guard_decision"]=="not allowed":
                return guard_agent_response
            classification_agent_response = self.classification_agent.get_response(messages)
        
        chosen_agent = classification_agent_response["memory"]["classification_decision"]

        # Check conversation context for active orders
        has_active_order = False
        if messages:
            # Check if any previous message indicates an active order
            for msg in messages[-5:]:  # Check last 5 messages
                if msg.get("role") == "assistant":
                    content = msg.get("content", "").lower()
                    memory = msg.get("memory", {})
                    # Check for order-related indicators
                    if ("order" in content and ("detected" in content or "added" in content or "confirmed" in content)) or \
                       ("items:" in content) or \
                       (memory.get("order") or memory.get("items_in_order") or memory.get("current_order")):
                        has_active_order = True
                        break
        
        # Redirect order requests if misrouted
        if chosen_agent=="details_agent" and messages:
            last_msg = messages[-1].get("content","").lower()
            order_keywords = ["order", "want to order", "i'd like", "i would like", "i want", "i'll have", "i'll take", "i'll get", "can i get", "give me", "i need", "place an order", "how do i order", "can i order", "lets go with", "let's go with"]
            if any(k in last_msg for k in order_keywords):
                chosen_agent = "order_taking_agent"
        
        # CRITICAL: Redirect order finalization phrases to order_taking_agent if there's an active order
        if messages and has_active_order:
            last_msg = messages[-1].get("content","").lower()
            finalization_keywords = ["no thank you", "no thanks", "that's all", "thats all", "that's it", "thats it", "nothing else", "done", "finish", "complete", "confirm", "confirmed", "that's my order", "thats my order"]
            if any(k in last_msg for k in finalization_keywords) and chosen_agent != "order_taking_agent":
                print(f"🔄 Redirecting order finalization to order_taking_agent: '{last_msg}'")
                chosen_agent = "order_taking_agent"
        
        # Redirect recommendation requests if misrouted
        if messages:
            last_msg = messages[-1].get("content","").lower()
            recommendation_keywords = ["recommend", "suggest", "what should i", "what do you recommend", "what would you recommend", "do you recommend", "any recommendations", "what goes well", "what's good", "what should i get", "what should i try", "suggest something", "recommend me", "what's popular"]
            if any(k in last_msg for k in recommendation_keywords) and chosen_agent != "recommendation_agent":
                chosen_agent = "recommendation_agent"
        
        # Redirect order modification requests to order_taking_agent
        if messages:
            last_msg = messages[-1].get("content","").lower()
            modification_keywords = ["modify", "change", "edit", "update", "alter", "replace", "switch", "can i modify", "modify my order", "change my order", "edit my order"]
            if any(k in last_msg for k in modification_keywords) and chosen_agent != "order_taking_agent":
                print(f"🔄 Redirecting modification request to order_taking_agent: '{last_msg}'")
                chosen_agent = "order_taking_agent"

        agent = self.agent_dict[chosen_agent]

        import inspect
        sig = inspect.signature(agent.get_response)
        params = list(sig.parameters.keys())
        if 'user_id' in params or 'order_history' in params or 'order_history_details' in params:
            try:
                # Pass order_history_details if the agent accepts it
                if 'order_history_details' in params:
                    response = agent.get_response(messages, user_id=user_id, order_history=order_history, order_history_details=order_history_details)
                else:
                    response = agent.get_response(messages, user_id=user_id, order_history=order_history)
            except TypeError:
                response = agent.get_response(messages)
        else:
            response = agent.get_response(messages)

        return response
