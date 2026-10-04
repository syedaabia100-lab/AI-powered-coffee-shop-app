"""
Utility module to load products from rawProducts.txt file
"""
import json
import os
import re
from typing import List, Dict, Any

def load_products_from_file(file_path: str = None) -> List[Dict[str, Any]]:
    """
    Load products from rawProducts.txt file.
    Returns a list of product dictionaries.
    """
    if file_path is None:
        # Default path relative to the api directory
        # File structure: B2-backend/data/rawProducts.txt
        # This file is in: B2-backend/python_code/api/agents/product_loader.py
        # So we need to go up 3 levels: agents -> api -> python_code -> B2-backend
        current_file = os.path.abspath(__file__)
        agents_dir = os.path.dirname(current_file)
        api_dir = os.path.dirname(agents_dir)
        python_code_dir = os.path.dirname(api_dir)
        root_dir = os.path.dirname(python_code_dir)
        file_path = os.path.join(root_dir, "data", "rawProducts.txt")
    
    products = []
    
    try:
        with open(file_path, 'r', encoding='utf-8') as f:
            content = f.read()
        
        # Remove comments
        content = re.sub(r'//.*?$', '', content, flags=re.MULTILINE)
        
        # Try to fix the file format - it's a mix of JSON objects
        # First, try to find all JSON objects
        # Use a more robust approach to find JSON objects
        json_objects = []
        
        # Find all {...} blocks that look like JSON objects
        # The file has a mix of proper JSON (with quotes) and JavaScript-style objects (without quotes)
        # Use a more robust approach: find all JSON objects by tracking braces
        depth = 0
        start = -1
        in_string = False
        escape_next = False
        
        for i, char in enumerate(content):
            if escape_next:
                escape_next = False
                continue
            
            if char == '\\':
                escape_next = True
                continue
                
            if char == '"' and not escape_next:
                in_string = not in_string
                continue
                
            if not in_string:
                if char == '{':
                    if depth == 0:
                        start = i
                    depth += 1
                elif char == '}':
                    depth -= 1
                    if depth == 0 and start != -1:
                        json_str = content[start:i+1]
                        
                        # Skip if too short (probably not a valid product)
                        if len(json_str) < 20:
                            start = -1
                            continue
                        
                        # Fix unquoted keys (e.g., id: 1 -> "id": 1)
                        # Match keys that aren't already quoted
                        json_str = re.sub(r'(\s*)([a-zA-Z_][a-zA-Z0-9_]*)\s*:', r'\1"\2":', json_str)
                        
                        # Fix single quotes to double quotes for string values
                        json_str = re.sub(r"'([^']*)'", r'"\1"', json_str)
                        
                        try:
                            product = json.loads(json_str)
                            if 'name' in product and 'price' in product:  # Only add valid products
                                json_objects.append(product)
                        except json.JSONDecodeError:
                            # Try extracting just the fields we need
                            try:
                                # Extract id, name, price using regex
                                id_match = re.search(r'"id"\s*:\s*(\d+)', json_str)
                                name_match = re.search(r'"name"\s*:\s*"([^"]+)"', json_str)
                                price_match = re.search(r'"price"\s*:\s*(\d+)', json_str)
                                
                                if id_match and name_match and price_match:
                                    product = {
                                        'id': int(id_match.group(1)),
                                        'name': name_match.group(1),
                                        'price': int(price_match.group(1))
                                    }
                                    json_objects.append(product)
                            except Exception:
                                pass
                        start = -1
        
        products = json_objects
        
        # Prices are already in PKR (hundreds), use directly
        for product in products:
            if 'price' in product and isinstance(product['price'], (int, float)):
                # Prices are stored as integers (e.g., 1350 = PKR 1350)
                product['price_pkr'] = int(product['price'])
            else:
                product['price_pkr'] = 0
        
        return products
    except FileNotFoundError:
        print(f"Warning: Product file not found at {file_path}")
        return []
    except Exception as e:
        print(f"Error loading products: {e}")
        import traceback
        traceback.print_exc()
        return []

def format_menu_string(products: List[Dict[str, Any]]) -> str:
    """
    Format products list as a menu string for chatbot prompts.
    Returns a formatted string with product names and prices in PKR (no decimals).
    """
    if not products:
        return "Menu not available."
    
    menu_lines = []
    for product in products:
        name = product.get('name', 'Unknown')
        price_pkr = product.get('price_pkr', 0)
        # Format price as PKR (prices are already in hundreds, e.g., 1350 = PKR 1350)
        menu_lines.append(f"{name} - PKR {int(price_pkr)}")
    
    return "\n".join(menu_lines)

def get_product_names(products: List[Dict[str, Any]]) -> List[str]:
    """
    Extract just the product names from the products list.
    """
    return [p.get('name', '') for p in products if p.get('name')]

