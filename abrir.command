#!/bin/bash
# Reinicia el servidor de apuntes y abre la app en el navegador.
cd "$(dirname "$0")" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
command -v node >/dev/null || { echo "No se encuentra Node."; read -r; exit 1; }
PORT="${PORT:-4747}"
URL="http://127.0.0.1:$PORT"
# Si ya hay un servidor en marcha se para y se arranca de nuevo: así, al abrir, siempre se carga
# la última versión del código (un servidor viejo seguiría sirviendo el anterior). Solo se mata
# el proceso que escucha en este puerto, nunca otros node.
PID=$(lsof -ti tcp:"$PORT" -sTCP:LISTEN)
if [ -n "$PID" ]; then
  kill $PID
  for _ in $(seq 1 30); do lsof -ti tcp:"$PORT" -sTCP:LISTEN >/dev/null || break; sleep 0.2; done
fi
PORT="$PORT" nohup node server.mjs >/dev/null 2>&1 &
disown
for _ in $(seq 1 30); do curl -s -o /dev/null "$URL/" && break; sleep 0.2; done
open "$URL"
# Cierra esta ventana del Terminal al acabar (busca la suya por la tty; el servidor sigue con nohup).
# Va en segundo plano y con espera: si se cerrara antes de que termine el script, el Terminal preguntaría.
TTY=$(tty)
nohup osascript -e 'delay 1' -e "tell application \"Terminal\" to repeat with w in windows
  if (tty of selected tab of w) is \"$TTY\" then close w
end repeat" >/dev/null 2>&1 &
exit 0
