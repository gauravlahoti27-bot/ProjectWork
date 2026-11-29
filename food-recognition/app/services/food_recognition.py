"""Zero-shot food recognition with OpenCLIP (ViT-B-32).

How it works
------------
1. The model is loaded once (at application startup).
2. Every supported food has several text prompts. Their text embeddings are
   computed once, L2-normalised, averaged ("prompt ensembling") and re-normalised.
3. For each uploaded image we compute the normalised image embedding, take the
   cosine similarity with every class embedding, multiply by the model's learned
   ``logit_scale`` (100 for the OpenAI weights) and apply softmax.

The original prototype applied softmax directly to raw cosine similarities, which
are all roughly 0.2-0.3, so every class ended up with ~5 % "confidence". Using the
model's logit scale is what CLIP was trained with and gives meaningful scores.

Unsupported images
------------------
CLIP can only choose among the labels it is given. To avoid forcing every picture
into one of the 21 supported foods, a small set of *rejection* prompts (other foods
such as cake or soup, people, documents, ...) competes in the same softmax. If a
rejection class wins, the image is reported as unsupported.

These scores are model probabilities over a fixed label set. They are not
calibrated accuracy figures, and the model can be confidently wrong.
"""

from __future__ import annotations

import logging
import threading
from dataclasses import dataclass, field
from typing import Protocol

from PIL import Image

from app.services.nutrition_service import display_name

logger = logging.getLogger(__name__)

FOOD_PROMPTS: dict[str, list[str]] = {
    "pizza": [
        "a photo of a pizza",
        "a photo of a slice of cheese pizza with melted cheese",
        "a top-down photo of a whole pizza with toppings",
    ],
    "burger": [
        "a photo of a hamburger with a bun and a meat patty",
        "a photo of a cheeseburger with lettuce and tomato",
        "a close-up photo of a burger",
    ],
    "salad": [
        "a photo of a fresh green salad",
        "a photo of a bowl of mixed raw vegetable salad with lettuce, tomato and cucumber",
        "a photo of a healthy salad",
    ],
    "pasta": [
        "a photo of a plate of pasta with tomato or cream sauce",
        "a photo of spaghetti or penne pasta",
        "a photo of Italian pasta with sauce",
    ],
    "rice": [
        "a photo of a bowl of plain white steamed rice",
        "a photo of cooked white rice on a plate",
        "a photo of boiled rice grains",
    ],
    "sandwich": [
        "a photo of a sandwich made with sliced bread",
        "a photo of a grilled vegetable sandwich cut in half",
        "a photo of a sandwich with filling between two slices of bread",
    ],
    "dosa": [
        "a photo of a South Indian dosa, a thin crispy golden crepe",
        "a photo of masala dosa with potato filling and coconut chutney",
        "a photo of a rolled dosa served with sambar",
    ],
    "idli": [
        "a photo of idli, white round steamed rice cakes",
        "a photo of idlis served with sambar and coconut chutney",
        "a photo of South Indian steamed idli on a plate",
    ],
    "chapati": [
        "a photo of chapati, a round flat Indian whole wheat bread",
        "a photo of roti or phulka, an Indian flatbread",
        "a photo of a stack of Indian chapatis",
    ],
    "naan": [
        "a photo of naan, a leavened Indian oven-baked flatbread",
        "a photo of garlic butter naan",
        "a photo of tandoori naan bread",
    ],
    "fried_rice": [
        "a photo of vegetable fried rice with carrots and peas",
        "a photo of Chinese style fried rice in a bowl",
        "a photo of egg fried rice",
    ],
    "biryani": [
        "a photo of Indian chicken biryani, spiced layered rice with meat",
        "a photo of hyderabadi biryani in a serving bowl",
        "a photo of vegetable biryani with saffron colored rice",
    ],
    "paneer": [
        "a photo of paneer curry, cubes of Indian cottage cheese in gravy",
        "a photo of paneer butter masala",
        "a photo of palak paneer or paneer tikka",
    ],
    "omelette": [
        "a photo of an omelette",
        "a photo of a folded egg omelette on a plate",
        "a photo of an Indian masala omelette with onion and chilli",
    ],
    "boiled_eggs": [
        "a photo of boiled eggs",
        "a photo of a hard boiled egg cut in half showing the yolk",
        "a photo of peeled boiled eggs",
    ],
    "chicken_curry": [
        "a photo of Indian chicken curry in a bowl with gravy",
        "a photo of spicy chicken masala curry",
        "a photo of chicken pieces in a thick red curry sauce",
    ],
    "grilled_chicken": [
        "a photo of grilled chicken",
        "a photo of grilled chicken breast with grill marks",
        "a photo of tandoori chicken or roasted chicken pieces",
    ],
    "dal": [
        "a photo of Indian dal, a yellow lentil soup curry",
        "a photo of dal tadka in a bowl",
        "a photo of dal fry served with rice",
    ],
    "samosa": [
        "a photo of samosas, triangular fried Indian pastry snack",
        "a photo of crispy samosa with chutney",
        "a photo of potato filled samosa",
    ],
    "poha": [
        "a photo of poha, Indian flattened rice breakfast with peanuts and turmeric",
        "a photo of kanda poha garnished with coriander and lemon",
        "a photo of yellow poha in a bowl",
    ],
    "upma": [
        "a photo of upma, South Indian semolina breakfast porridge",
        "a photo of rava upma with mustard seeds and vegetables",
        "a photo of upma served on a plate",
    ],
}

# (label shown to the user, prompts). These are NOT supported foods; they only exist
# so that unrelated images do not get forced into a supported class.
REJECTION_PROMPTS: list[tuple[str, list[str]]] = [
    ("cake or dessert", ["a photo of a cake or a sweet dessert", "a photo of ice cream or pastry"]),
    ("fruit", ["a photo of fresh fruit", "a photo of apples, bananas or oranges"]),
    ("soup", ["a photo of a bowl of soup", "a photo of a thin broth with vegetables"]),
    ("noodles", ["a photo of a bowl of noodles or ramen", "a photo of stir-fried noodles"]),
    ("fries or fast-food sides", ["a photo of french fries", "a photo of fried snacks and chips"]),
    ("sushi", ["a photo of sushi rolls", "a photo of Japanese sashimi"]),
    ("a drink", ["a photo of a drink in a glass", "a photo of a cup of coffee or tea"]),
    ("an empty plate", ["a photo of an empty plate or empty bowl", "a photo of an empty table"]),
    ("a person", ["a photo of a person", "a selfie portrait of a face"]),
    ("an animal", ["a photo of a dog or a cat", "a photo of an animal"]),
    ("a landscape or building", ["a photo of a landscape", "a photo of a building or a street"]),
    ("a document or screenshot", ["a screenshot of a phone", "a photo of a page of printed text"]),
    ("an object", ["a photo of a car", "a photo of furniture in a room", "a photo of a laptop or a phone"]),
]


@dataclass
class Prediction:
    food_key: str
    food_name: str
    score: float  # softmax probability over all labels (supported + rejection)


@dataclass
class RecognitionResult:
    predictions: list[Prediction]  # top supported foods, best first
    supported: bool  # False when a rejection label beat every supported food
    rejection_label: str | None
    rejection_probability: float
    confidence: float  # score of the best supported food
    low_confidence: bool
    model: str = ""
    device: str = ""
    extra: dict = field(default_factory=dict)

    @property
    def best(self) -> Prediction:
        return self.predictions[0]


class Recognizer(Protocol):
    """Interface used by the API; the real implementation is :class:`FoodRecognizer`."""

    ready: bool

    def predict(self, image: Image.Image) -> RecognitionResult: ...

    def info(self) -> dict: ...


class ModelUnavailableError(RuntimeError):
    """Raised when the model cannot be loaded or used."""


class FoodRecognizer:
    def __init__(
        self,
        food_keys: list[str],
        model_name: str = "ViT-B-32",
        pretrained: str | None = "openai",
        device: str = "auto",
        low_confidence_threshold: float = 0.45,
        top_k: int = 3,
    ) -> None:
        self.food_keys = list(food_keys)
        self.model_name = model_name
        self.pretrained = pretrained
        self.requested_device = device
        self.low_confidence_threshold = low_confidence_threshold
        self.top_k = top_k
        self.ready = False
        self.load_error: str | None = None
        self.device = "cpu"
        self._lock = threading.Lock()

    # ------------------------------------------------------------------ loading
    def load(self) -> None:
        """Load OpenCLIP and pre-compute all text embeddings. Called once at startup."""
        try:
            import open_clip
            import torch
        except ImportError as exc:  # pragma: no cover - depends on environment
            self.load_error = f"torch/open_clip not installed: {exc}"
            raise ModelUnavailableError(self.load_error) from exc

        try:
            if self.requested_device == "auto":
                self.device = "cuda" if torch.cuda.is_available() else "cpu"
            elif self.requested_device == "cuda" and not torch.cuda.is_available():
                logger.warning("CUDA requested but unavailable; falling back to CPU")
                self.device = "cpu"
            else:
                self.device = self.requested_device

            logger.info("Loading OpenCLIP %s (%s) on %s ...", self.model_name, self.pretrained, self.device)
            model, _, preprocess = open_clip.create_model_and_transforms(
                self.model_name, pretrained=self.pretrained
            )
            model.eval().to(self.device)
            tokenizer = open_clip.get_tokenizer(self.model_name)

            labels: list[str] = []
            prompt_groups: list[list[str]] = []
            for key in self.food_keys:
                labels.append(key)
                prompt_groups.append(FOOD_PROMPTS.get(key) or [f"a photo of {display_name(key).lower()}"])
            self._n_foods = len(labels)
            self._rejection_labels = [label for label, _ in REJECTION_PROMPTS]
            for _, prompts in REJECTION_PROMPTS:
                prompt_groups.append(prompts)

            class_embeddings = []
            with torch.no_grad():
                for prompts in prompt_groups:
                    tokens = tokenizer(prompts).to(self.device)
                    emb = model.encode_text(tokens)
                    emb = emb / emb.norm(dim=-1, keepdim=True)
                    mean = emb.mean(dim=0)
                    class_embeddings.append(mean / mean.norm())
                self._text_features = torch.stack(class_embeddings)  # [n_classes, dim]
                self._logit_scale = float(model.logit_scale.exp().item())

            self._model = model
            self._preprocess = preprocess
            self._torch = torch
            self.ready = True
            self.load_error = None
            logger.info(
                "OpenCLIP ready: %d food classes, %d rejection classes, logit_scale=%.1f",
                self._n_foods, len(self._rejection_labels), self._logit_scale,
            )
        except Exception as exc:
            self.ready = False
            self.load_error = f"{type(exc).__name__}: {exc}"
            logger.exception("Failed to load OpenCLIP")
            raise ModelUnavailableError(self.load_error) from exc

    # ---------------------------------------------------------------- inference
    def predict(self, image: Image.Image) -> RecognitionResult:
        if not self.ready:
            raise ModelUnavailableError(self.load_error or "The AI model is not loaded.")
        torch = self._torch
        rgb = image.convert("RGB")
        with self._lock, torch.no_grad():
            tensor = self._preprocess(rgb).unsqueeze(0).to(self.device)
            features = self._model.encode_image(tensor)
            features = features / features.norm(dim=-1, keepdim=True)
            logits = self._logit_scale * features @ self._text_features.T
            probs = logits.softmax(dim=-1)[0].cpu().tolist()

        food_probs = probs[: self._n_foods]
        rejection_probs = probs[self._n_foods:]
        order = sorted(range(self._n_foods), key=lambda i: food_probs[i], reverse=True)
        top = [
            Prediction(self.food_keys[i], display_name(self.food_keys[i]), round(food_probs[i], 4))
            for i in order[: self.top_k]
        ]

        best_rejection_idx = max(range(len(rejection_probs)), key=lambda i: rejection_probs[i])
        supported = food_probs[order[0]] >= rejection_probs[best_rejection_idx]
        confidence = top[0].score
        return RecognitionResult(
            predictions=top,
            supported=supported,
            rejection_label=None if supported else self._rejection_labels[best_rejection_idx],
            rejection_probability=round(sum(rejection_probs), 4),
            confidence=confidence,
            low_confidence=confidence < self.low_confidence_threshold,
            model=f"OpenCLIP {self.model_name} ({self.pretrained})",
            device=self.device,
        )

    def info(self) -> dict:
        return {
            "name": self.model_name,
            "pretrained": self.pretrained,
            "device": self.device,
            "ready": self.ready,
            "error": self.load_error,
            "food_classes": len(self.food_keys),
        }
