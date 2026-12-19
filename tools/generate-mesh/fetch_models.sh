#!/usr/bin/env bash
# Fetches the small parts of FLUX.1-schnell (configs, tokenizers, CLIP, VAE: ~0.4 GB)
# from ModelScope's mirror of the official repository, which needs no login.
# The large 8-bit weights download from Hugging Face on first run (also no login).
set -euo pipefail
cd "$(dirname "$0")"
DEST=models/flux-schnell
BASE=https://modelscope.cn/models/black-forest-labs/FLUX.1-schnell/resolve/master
FILES=(
  model_index.json scheduler/scheduler_config.json
  text_encoder/config.json text_encoder/model.safetensors text_encoder_2/config.json
  tokenizer/merges.txt tokenizer/special_tokens_map.json tokenizer/tokenizer_config.json tokenizer/vocab.json
  tokenizer_2/special_tokens_map.json tokenizer_2/spiece.model tokenizer_2/tokenizer.json tokenizer_2/tokenizer_config.json
  transformer/config.json vae/config.json vae/diffusion_pytorch_model.safetensors
)
for f in "${FILES[@]}"; do
  [[ -s $DEST/$f ]] && continue
  mkdir -p "$DEST/$(dirname "$f")"
  echo "fetching $f"
  curl -fL --retry 3 -o "$DEST/$f.part" "$BASE/$f" && mv "$DEST/$f.part" "$DEST/$f"
done
echo "done: $(du -sh $DEST | cut -f1) in $DEST"
