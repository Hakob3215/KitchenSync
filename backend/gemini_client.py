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
1. Parse INGREDIENTS. Identify 2 common states (e.g., "Whole" vs "Pre-chopped"). Map states to `disable_tasks` (task IDs to remove if that state is selected).
2. Parse TASKS. Split instructions into nodes.
   - `type`: "active" (chopping) or "passive" (boiling).
   - `time`: Seconds (int).
   - `deps`: Parent task IDs.
3. LOGIC. Ensure no circular dependencies.
4. OUTPUT. JSON only. No markdown.

SCHEMA & EXAMPLE:
{
  "meta": { "title": "String", "total_time": Int },
  "ingredients": [
    {
      "id": "ing_onion",
      "name": "Onion",
      "states": [
        { "label": "Whole", "disable_tasks": [] },
        { "label": "Diced", "disable_tasks": ["t_chop"] }
      ]
    }
  ],
  "tasks": [
    {
      "id": "t_chop",
      "label": "Diced Onion",
      "type": "active",
      "time": 300,
      "deps": []
    },
    {
      "id": "t_fry",
      "label": "Fry Onion",
      "type": "active",
      "time": 600,
      "deps": ["t_chop"]
    }
  ]
}
"""

gen_config = types.GenerateContentConfig(
    temperature=0.1,
    max_output_tokens=2000,
    response_mime_type="application/json",
    system_instruction=SYSTEM_INSTRUCTION
)    

def generate_timeline(recipe):
    try:
        response = client.models.generate_content(
            model="gemini-2.0-flash",
            contents = recipe,
            config=gen_config
        )
        if not response.text:
            return {"error": "No response from Gemini"}
        return json.loads(response.text)
    except json.JSONDecodeError:
        return {"error": "Invalid JSON from Gemini", "raw_response": response.text}
    except Exception as e:
        return {"error": str(e)}




