#!/bin/sh
set -eu
export OLLAMA_HOST=http://model:11434
if [ "${VACHAN_AI_PROVIDER:-ollama}" != "ollama" ]; then exit 0; fi
until ollama list >/dev/null 2>&1; do sleep 2; done
ollama pull "${VACHAN_AI_MODEL:-qwen3:4b-instruct}"
