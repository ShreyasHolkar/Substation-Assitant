# embedding_service.py
# Run with: python embedding_service.py
# Provides POST /embed that accepts {"texts": ["a","b",..."]} and returns {"embeddings": [[...],[...],...]}

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from typing import List
import uvicorn
import numpy as np

# Choose a small, fast model for local embeddings. Change if you prefer.
# Install: pip install sentence-transformers[torch] numpy fastapi uvicorn
from sentence_transformers import SentenceTransformer

app = FastAPI(title="Local Embedding Service")

# Load model once at startup
MODEL_NAME = "all-MiniLM-L6-v2"  # good balance speed/quality; ~384 dims
print("Loading embedding model:", MODEL_NAME)
model = SentenceTransformer(MODEL_NAME)
print("Model loaded.")

class EmbedRequest(BaseModel):
    texts: List[str]

class EmbedResponse(BaseModel):
    embeddings: List[List[float]]

@app.post("/embed", response_model=EmbedResponse)
async def embed(req: EmbedRequest):
    texts = req.texts
    if not isinstance(texts, list) or len(texts) == 0:
        raise HTTPException(status_code=400, detail="Provide texts: list[str]")
    # encode -> returns numpy array (n, dim)
    embs = model.encode(texts, convert_to_numpy=True, show_progress_bar=False)
    # convert to native lists (floats)
    out = [emb.astype(float).tolist() for emb in embs]
    return {"embeddings": out}

if __name__ == "__main__":
    # dev server on port 8001
    uvicorn.run(app, host="127.0.0.1", port=8001)
