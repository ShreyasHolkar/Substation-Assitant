from flask import Flask, request, jsonify
from flask_cors import CORS
import google.generativeai as genai
import json
import os
from datetime import datetime
import base64
from PIL import Image
import io

app = Flask(__name__)
CORS(app)  # Allow frontend to connect

# Configure Gemini API
GEMINI_API_KEY = "YOUR_GEMINI_API_KEY_HERE"
genai.configure(api_key=GEMINI_API_KEY)
model = genai.GenerativeModel('gemini-pro')
vision_model = genai.GenerativeModel('gemini-pro-vision')

# Simple file-based storage for chat history
CHATS_FILE = 'chats_data.json'

def load_chats():
    """Load chats from file"""
    if os.path.exists(CHATS_FILE):
        with open(CHATS_FILE, 'r') as f:
            return json.load(f)
    return []

def save_chats(chats):
    """Save chats to file"""
    with open(CHATS_FILE, 'w') as f:
        json.dump(chats, f, indent=2)

def analyze_image_with_model(image_data):
    """
    Replace this with your actual image classification model
    
    Args:
        image_data: Base64 encoded image string
    
    Returns:
        dict: Analysis results from your model
    """
    # Remove the data URL prefix if present
    if ',' in image_data:
        image_data = image_data.split(',')[1]
    
    # Decode base64 to image
    image_bytes = base64.b64decode(image_data)
    image = Image.open(io.BytesIO(image_bytes))
    
    # TODO: Replace this with your actual model
    # Example:
    # from your_model import classify_image
    # result = classify_image(image)
    # return result
    
    # Placeholder response
    return {
        "classification": "sample_class",
        "confidence": 0.95,
        "description": "Image analyzed successfully",
        "details": "This is a placeholder. Replace with your actual model."
    }

@app.route('/api/chats', methods=['GET'])
def get_chats():
    """Get all chat histories"""
    chats = load_chats()
    return jsonify(chats)

@app.route('/api/chats', methods=['POST'])
def create_chat():
    """Create a new chat"""
    chats = load_chats()
    new_chat = {
        "id": int(datetime.now().timestamp() * 1000),
        "title": "New Conversation",
        "messages": [],
        "timestamp": int(datetime.now().timestamp() * 1000)
    }
    chats.insert(0, new_chat)
    save_chats(chats)
    return jsonify(new_chat)

@app.route('/api/chats/<int:chat_id>', methods=['DELETE'])
def delete_chat(chat_id):
    """Delete a specific chat"""
    chats = load_chats()
    chats = [chat for chat in chats if chat['id'] != chat_id]
    save_chats(chats)
    return jsonify({"success": True})

@app.route('/api/message', methods=['POST'])
def process_message():
    """Process a user message with images"""
    try:
        data = request.json
        chat_id = data.get('chat_id')
        user_text = data.get('text', '')
        images = data.get('images', [])  # Base64 encoded images
        
        # Load chats
        chats = load_chats()
        chat = next((c for c in chats if c['id'] == chat_id), None)
        
        if not chat:
            return jsonify({"error": "Chat not found"}), 404
        
        # Add user message to chat
        user_message = {
            "id": int(datetime.now().timestamp() * 1000),
            "type": "user",
            "text": user_text,
            "images": images,
            "timestamp": datetime.now().strftime("%I:%M %p")
        }
        chat['messages'].append(user_message)
        
        # Update chat title if it's the first message
        if len(chat['messages']) == 1 and chat['title'] == "New Conversation":
            title = user_text[:30] + "..." if len(user_text) > 30 else user_text
            chat['title'] = title or "Image query"
        
        # Analyze images with your model
        image_analyses = []
        if images:
            for img in images:
                analysis = analyze_image_with_model(img)
                image_analyses.append(analysis)
        
        # Create prompt for Gemini
        if image_analyses:
            analysis_text = "\n".join([
                f"Image {i+1} Analysis: {json.dumps(analysis)}" 
                for i, analysis in enumerate(image_analyses)
            ])
            prompt = f"{analysis_text}\n\nUser Query: {user_text}\n\nBased on the image analysis above, provide a helpful and detailed response to the user's query."
        else:
            prompt = user_text
        
        # Query Gemini API
        try:
            response = model.generate_content(prompt)
            bot_response = response.text
        except Exception as e:
            print(f"Gemini API Error: {e}")
            bot_response = "I apologize, but I encountered an error processing your request. Please try again."
        
        # Add bot response to chat
        bot_message = {
            "id": int(datetime.now().timestamp() * 1000) + 1,
            "type": "bot",
            "text": bot_response,
            "timestamp": datetime.now().strftime("%I:%M %p")
        }
        chat['messages'].append(bot_message)
        
        # Save updated chats
        save_chats(chats)
        
        return jsonify({
            "success": True,
            "bot_message": bot_message
        })
        
    except Exception as e:
        print(f"Error: {e}")
        return jsonify({"error": str(e)}), 500

@app.route('/api/health', methods=['GET'])
def health_check():
    """Check if server is running"""
    return jsonify({"status": "healthy", "timestamp": datetime.now().isoformat()})

if __name__ == '__main__':
    print("🚀 Starting Flask backend server...")
    print("📝 Chat history will be saved to:", CHATS_FILE)
    print("🌐 Server running on http://localhost:5000")
    app.run(debug=True, port=5000)