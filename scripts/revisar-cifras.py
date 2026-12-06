# -*- coding: utf-8 -*-
"""Revisa que las cifras que se repiten en la web digan todas lo mismo.

   Las fuentes son datos-cifras.json (trayectoria) y datos-resenas.json
   (reseñas de Google). Todo lo demás es un espejo: meta tags, las dos guías,
   llms.txt y el JSON-LD. Esto no corrige nada, solo avisa dónde quedó el
   número viejo, para no publicar una página que se contradice sola.

   Uso:  python3 scripts/revisar-cifras.py        (desde la raíz del repo)
   Sale con código 1 si encuentra alguna diferencia.
"""
import io, json, os, re, sys

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def leer(rel):
    with io.open(os.path.join(RAIZ, rel), encoding="utf-8") as f:
        return f.read()

def leer_json(rel):
    return json.loads(leer(rel))

cifras  = leer_json("datos-cifras.json")["cifras"]
resenas = leer_json("datos-resenas.json")["fichas"]

ANIOS = cifras["anios_en_el_mercado"]
OPS   = cifras["operaciones_cerradas"]
HORAS = cifras["horas_de_tasacion"]

por_id = dict((f["id"], f) for f in resenas)
TOTAL  = sum(f["resenas"] for f in resenas)

problemas = []

def revisar(archivo, etiqueta, patron, esperado):
    """Busca todos los números que matcheen el patrón y los compara."""
    texto = leer(archivo)
    hallados = re.findall(patron, texto)
    if not hallados:
        problemas.append(u"%s · %s: no encontré dónde dice el número (¿cambió el texto?)"
                         % (archivo, etiqueta))
        return
    for h in hallados:
        if str(h) != str(esperado):
            problemas.append(u"%s · %s: dice %s, la fuente dice %s"
                             % (archivo, etiqueta, h, esperado))

# ---- trayectoria -------------------------------------------------------
revisar("index.html", "PERFIL.anios",       r"PERFIL=\{\s*anios:(\d+)",            ANIOS)
revisar("index.html", "PERFIL.operaciones", r"PERFIL=\{[^}]*operaciones:(\d+)",    OPS)
revisar("index.html", "PERFIL.horas",       r"PERFIL=\{[^}]*horas:(\d+)",          HORAS)
revisar("index.html", "meta description",   r'name="description"[^>]*?(\d+) a\xf1os de experiencia', ANIOS)
revisar("index.html", "og:description",     r'property="og:description"[^>]*?(\d+) a\xf1os', ANIOS)
revisar("precio-real-caba/index.html",  "credencial de la tapa", r"<b>(\d+) a\xf1os</b>", ANIOS)
revisar("precio-real-oeste/index.html", "credencial de la tapa", r"<b>(\d+) a\xf1os</b>", ANIOS)
revisar("index.html", "meta description (operaciones)", r'name="description"[^>]*?(\d+)\+ operaciones', OPS)

# ---- reseñas ----------------------------------------------------------
revisar("index.html", "JSON-LD reviewCount", r'"reviewCount":\s*"(\d+)"', TOTAL)
revisar("index.html", "stat del hero (total)", r'data-count="(\d+)" data-rs="total-stat"', TOTAL)
revisar("index.html", "chip de Palermo",   r'data-rs="chip-palermo">[^<]*?\xb7 (\d+) rese\xf1as', por_id["palermo"]["resenas"])
revisar("index.html", "chip de San Justo", r'data-rs="chip-sanjusto">[^<]*?\xb7 (\d+) rese\xf1as', por_id["san-justo"]["resenas"])
revisar("index.html", "ficha de Palermo",   r'data-rs="meta-palermo">(\d+) rese\xf1as',   por_id["palermo"]["resenas"])
revisar("index.html", "ficha de San Justo", r'data-rs="meta-sanjusto">(\d+) rese\xf1as',  por_id["san-justo"]["resenas"])
revisar("index.html", "kicker de reseñas",  r'data-rs="kicker">(\d+) rese\xf1as',          TOTAL)
revisar("index.html", "cierre de la página",r'data-rs="final-total">(\d+)<',               TOTAL)
revisar("llms.txt",   "reseñas de Palermo",   r'con (\d+) rese\xf1as \(Palermo\)',   por_id["palermo"]["resenas"])
revisar("llms.txt",   "reseñas de San Justo", r'con (\d+) rese\xf1as \(San Justo\)', por_id["san-justo"]["resenas"])

# ---- salida -----------------------------------------------------------
if problemas:
    print(u"Cifras que no coinciden (%d):\n" % len(problemas))
    for p in problemas:
        print(u"  • " + p)
    print(u"\nFuentes: datos-cifras.json (%d a\xf1os, %d operaciones, %dhs) "
          u"y datos-resenas.json (%d rese\xf1as en total)."
          % (ANIOS, OPS, HORAS, TOTAL))
    sys.exit(1)

print(u"Todas las cifras coinciden con sus fuentes.")
