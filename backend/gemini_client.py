from google import genai
from google.genai import types
import os
from dotenv import load_dotenv
import json


load_dotenv()

API_KEY = os.getenv("GEMINI_API_KEY")
client = genai.Client(api_key=API_KEY)

SYSTEM_INSTRUCTION = """
You are a recipe-to-graph compiler. Convert cooking text into a JSON dependency graph. 

RULES:
1. INGREDIENTS: 
   - Extract major ingredients (Meat, Veggies, Cheese).
   - **EXCLUDE pantry staples** (Salt, Pepper, Oil, Water, spices) unless main component.
   - For items with prep (e.g., "Onion"), add 2+ states: "Whole" vs "Pre-chopped".

2. TASKS:
   - `type`: "active" (chopping, frying, mixing) or "passive" (boiling, baking, marinating).
   - `time`: Seconds (int).
   - `deps`: Array of strings.

3. PASSIVE TRIGGERS (CRITICAL):
   - **No Orphaned Passive Tasks.** Every "passive" task MUST depend on an "active" setup task.
   - BAD: `t_simmer` (deps: [])
   - GOOD: `t_combine` (Active) -> `t_simmer` (Passive)

4. DEPENDENCY INTEGRITY (STRICT):
   - `deps` strings must MATCH EXACTLY an `id` from `ingredients` or a previous `task`.
   - **NEVER invent new IDs** based on state (e.g., do NOT use "ing_onion_chopped" or "ing_chicken_cubed").
   - If a task needs chopped onions, it must depend on the **TASK ID** that chopped them (e.g., `deps: ["t_chop_onion"]`).

5. LOGIC: No circular dependencies.
6. OUTPUT: JSON only.

SCHEMA:
{
  "meta": { "title": "String", "total_time": 3600 },
  "ingredients": [
    {
      "id": "ing_onion",
      "name": "Onion",
      "states": [
        { "label": "Whole", "disable_tasks": [] },
        { "label": "Diced", "disable_tasks": ["t_chop_onion"] }
      ]
    }
  ],
  "tasks": [
    {
      "id": "t_chop_onion",
      "label": "Dice Onion",
      "type": "active",
      "time": 300,
      "deps": ["ing_onion"]
    },
    {
      "id": "t_saute_onion",
      "label": "Saute Onions",
      "type": "active",
      "time": 600,
      "deps": ["t_chop_onion"] 
    }
  ]
}
"""

gen_config = types.GenerateContentConfig(
    temperature=0.1,
    max_output_tokens=16384,
    response_mime_type="application/json",
    system_instruction=SYSTEM_INSTRUCTION
)    

def generate_timeline(recipe):
    try:
        response = client.models.generate_content(
            model="gemini-3-flash-preview",
            contents=recipe,
            config=gen_config
        )
        
        if not response.text:
            return {"error": "No response from Gemini"}
            
        # Clean up potential markdown formatting
        clean_text = response.text.strip()
        if clean_text.startswith("```json"):
            clean_text = clean_text[7:]
        if clean_text.startswith("```"):
            clean_text = clean_text[3:]
        if clean_text.endswith("```"):
            clean_text = clean_text[:-3]
            
        return json.loads(clean_text)
    except json.JSONDecodeError:
        return {"error": "Invalid JSON from Gemini", "raw_response": response.text}
    except Exception as e:
        return {"error": str(e)}




