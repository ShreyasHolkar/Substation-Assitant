import json

src = "uploads/docs/training_history.json"
dst = "uploads/docs/training_history.txt"

with open(src, "r") as f:
    data = json.load(f)

with open(dst, "w") as out:
    out.write(json.dumps(data, indent=2))

print("Converted to:", dst)
