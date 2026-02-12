# filepath: c:\Users\hataj\Projects\Portfolio\DubHub\backend\main.py
from fastapi import FastAPI

app = FastAPI(title="KitchenSync Architect")

@app.get("/")
def read_root():
    return {"status": "The Architect is online", "version": "0.0.1"}

@app.get("/recipe/{item}")
def test_recipe(item: str):
    # Placeholder for Gemini logic later
    return {"recipe": item, "graph": "TODO: Generate DAG"}