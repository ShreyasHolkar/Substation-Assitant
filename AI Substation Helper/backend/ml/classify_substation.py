import sys
import os
import json
import torch
from PIL import Image
from torchvision import transforms

# ---------- CONFIG ----------
MODEL_PATH = os.path.join(
    os.path.dirname(__file__),
    "..",
    "models",
    "substation_classifier_efficientnet_b2_full.pth",
)
THRESHOLD = 0.65  # your optimal threshold

CLASS_NAMES = [
    "Open blade disconnect switch",
    "Closed blade disconnect switch",
    "Open tandem disconnect switch",
    "Closed tandem disconnect switch",
    "Breaker",
    "Fuse disconnect switch",
    "Glass disc insulator",
    "Porcelain pin insulator",
    "Muffle",
    "Lightning arrester",
    "Recloser",
    "Power transformer",
    "Current transformer",
    "Potential transformer",
    "Tripolar disconnect switch",
]
# ----------------------------


def load_model():
    """
    Load your EfficientNet-B2 model from the .pth file.

    Handles:
      1) full nn.Module saved with torch.save(model, ...)
      2) state_dict saved with torch.save(model.state_dict(), ...)
         or inside a dict under 'state_dict'.
    """
    from torchvision.models import efficientnet_b2

    # IMPORTANT: weights_only=False to allow class unpickling in PyTorch 2.6+
    ckpt = torch.load(MODEL_PATH, map_location="cpu", weights_only=False)

    # Case 1: full model object was saved
    if isinstance(ckpt, torch.nn.Module):
        model = ckpt
        model.eval()
        return model

    # Case 2: state_dict (possibly in ckpt["state_dict"])
    state_dict = ckpt.get("state_dict", ckpt)

    num_classes = len(CLASS_NAMES)
    model = efficientnet_b2(weights=None)
    # Adjust classifier head to num_classes
    in_features = model.classifier[1].in_features
    model.classifier[1] = torch.nn.Linear(in_features, num_classes)

    model.load_state_dict(state_dict)
    model.eval()
    return model


def get_transforms():
    # If your training used different transforms, mirror those here.
    # This is a solid default for EfficientNet:
    return transforms.Compose([
        transforms.Resize(260),
        transforms.CenterCrop(224),
        transforms.ToTensor(),
        transforms.Normalize(
            mean=[0.485, 0.456, 0.406],
            std=[0.229, 0.224, 0.225],
        ),
    ])


@torch.no_grad()
def classify_image(image_path: str):
    if not os.path.exists(image_path):
        raise FileNotFoundError(f"Image not found: {image_path}")

    model = load_model()
    tfm = get_transforms()

    img = Image.open(image_path).convert("RGB")
    x = tfm(img).unsqueeze(0)  # [1, C, H, W]

    logits = model(x)

    # Assuming multi-label (your use of threshold / F1 suggests this)
    probs = torch.sigmoid(logits)[0]  # [num_classes]
    probs_list = probs.tolist()

    labels = []
    for idx, p in enumerate(probs_list):
        if p >= THRESHOLD:
            labels.append({
                "label": CLASS_NAMES[idx],
                "score": float(p),
            })

    # If nothing beats threshold, still return top-1
    if not labels:
        top_idx = int(torch.argmax(probs).item())
        labels.append({
            "label": CLASS_NAMES[top_idx],
            "score": float(probs_list[top_idx]),
        })

    return labels


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"error": "No image path provided"}))
        sys.exit(1)

    image_path = sys.argv[1]

    try:
        labels = classify_image(image_path)
        print(json.dumps({"labels": labels}))
    except Exception as e:
        # Print error to stderr so Node can see it
        sys.stderr.write(str(e))
        sys.exit(1)


if __name__ == "__main__":
    main()
