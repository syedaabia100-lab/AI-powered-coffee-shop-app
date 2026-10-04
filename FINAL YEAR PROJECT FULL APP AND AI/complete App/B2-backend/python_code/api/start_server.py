#!/usr/bin/env python3
"""
Startup script for the Coffee Shop AI API
Can run either FastAPI server (development) or RunPod handler (production)
"""

import os
import sys
import argparse
from dotenv import load_dotenv

# Load environment variables
load_dotenv()

def start_fastapi_server():
    """Start the FastAPI development server"""
    import uvicorn
    from fastapi_app import app
    
    host = os.getenv("HOST", "0.0.0.0")
    port = int(os.getenv("PORT", "8000"))
    
    print(f"Starting FastAPI server on {host}:{port}")
    print(f"API Documentation available at: http://{host}:{port}/docs")
    print(f"Health check: http://{host}:{port}/health")
    
    # Use import string with reload to avoid warning and parent exit behavior
    uvicorn.run("fastapi_app:app", host=host, port=port, reload=True)

def start_runpod_handler():
    """Start the RunPod serverless handler"""
    from main import main
    
    print("Starting RunPod serverless handler...")
    main()

def main():
    parser = argparse.ArgumentParser(description="Coffee Shop AI API Server")
    parser.add_argument(
        "--mode", 
        choices=["fastapi", "runpod"], 
        default="fastapi",
        help="Server mode: fastapi (development) or runpod (production)"
    )
    
    args = parser.parse_args()
    
    if args.mode == "fastapi":
        start_fastapi_server()
    elif args.mode == "runpod":
        start_runpod_handler()
    else:
        print(f"Unknown mode: {args.mode}")
        sys.exit(1)

if __name__ == "__main__":
    main()
