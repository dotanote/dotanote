#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
mkdir -p recordings

say -v Paulina -r 240 -o recordings/spanish-30s.aiff "Hola, hoy estamos probando el dictado local de dotanote. Esta aplicación funciona completamente en el ordenador, sin enviar el audio a ningún servidor. La voz se transforma directamente en texto y ese texto aparece donde dejaste el cursor. El modelo se llama Parakeet y funciona con sherpa onnx. Esta grabación contiene frases claras para medir la velocidad del reconocimiento. Repetimos dotanote para comprobar si el contexto puede mejorar la transcripción. Esta función puede ayudar a escribir notas, actualizar tareas y preparar mensajes más rápido. El objetivo es medir la carga, la velocidad y la memoria en este ordenador."

afconvert -f WAVE -d LEI16@16000 -c 1 \
  recordings/spanish-30s.aiff \
  recordings/spanish-30s.wav

say -v Paulina -r 220 -o recordings/hotword-terms.aiff "El proyecto dotanote usa Kubernetes, Prometheus, Grafana, PostgreSQL y Electron. Repetimos: dotanote, Kubernetes, Prometheus, Grafana, PostgreSQL y Electron."

afconvert -f WAVE -d LEI16@16000 -c 1 \
  recordings/hotword-terms.aiff \
  recordings/hotword-terms.wav

printf 'Generated recordings/spanish-30s.wav and recordings/hotword-terms.wav\n'
