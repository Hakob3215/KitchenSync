from fastapi import FastAPI
from pydantic import BaseModel
from gemini_client import generate_timeline
import json

app = FastAPI()

# 1. Define the Envelope Shape
class RecipeRequest(BaseModel):
    text: str  # This matches the 'text' key in your Frontend JSON

# 2. Use POST, and accept the envelope (request)
@app.post("/recipe/")
async def generate_timeline_endpoint(request: RecipeRequest):
    
    # 3. Access the text from inside the envelope
    recipe_content = request.text 
    
    # Call your Gemini function
    timeline_json = generate_timeline(recipe_content)
    
    return timeline_json

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(
        "main:app", 
        host="0.0.0.0", 
        port=8000, 
        reload=True
    )