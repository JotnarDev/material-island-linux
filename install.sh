#!/usr/bin/env bash
# Instala Material Island como extensión de usuario (enlace simbólico a src/, así los cambios se ven
# al reiniciar GNOME Shell sin copiar nada).
set -euo pipefail
UUID=material-island@jotnar
DEST="$HOME/.local/share/gnome-shell/extensions/$UUID"
SRC="$(cd "$(dirname "$0")" && pwd)/src"
mkdir -p "$(dirname "$DEST")"
if [ -e "$DEST" ] && [ ! -L "$DEST" ]; then
  echo "Ya existe $DEST y no es un enlace: lo dejo como está." >&2
  exit 1
fi
glib-compile-schemas "$SRC/schemas"
ln -sfn "$SRC" "$DEST"
echo "Enlazado: $DEST -> $SRC"
echo "X11: Alt+F2, escribe r, Enter.  Wayland: cierra sesión y vuelve a entrar."
echo "Después: gnome-extensions enable $UUID"
