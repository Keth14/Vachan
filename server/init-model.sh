#!/bin/sh
set -eu
export OLLAMA_HOST=http://model:11434
if [ "${VACHAN_AI_PROVIDER:-ollama}" != "ollama" ]; then exit 0; fi
until ollama list >/dev/null 2>&1; do sleep 2; done
for attempt in 1 2 3; do
  if ollama pull "${VACHAN_AI_MODEL:-qwen3:4b-instruct}"; then exit 0; fi
  sleep 10
done
exit 1
