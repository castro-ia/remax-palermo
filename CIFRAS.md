# Cifras: qué hay que confirmar antes de publicar

Las cifras que se repiten en la web ahora tienen una fuente declarada. Nada de
esto se actualizó por su cuenta: los valores son los que ya estaban publicados.

| Cifra | Fuente | Valor hoy |
|---|---|---|
| Años en el mercado | `datos-cifras.json` | 8 |
| Operaciones cerradas | `datos-cifras.json` | 260+ |
| Horas de tasación | `datos-cifras.json` | 48 |
| Reseñas por oficina | `datos-resenas.json` | 103 Palermo · 162 San Justo |

Para revisar que todos los espejos digan lo mismo que la fuente:

```bash
python3 scripts/revisar-cifras.py
```

Sale con código 1 y lista los archivos donde quedó el número viejo.

## A confirmar (no lo puedo decidir yo)

1. **Reseñas: hay dos números distintos para lo mismo.**
   `datos-resenas.json` dice **103 + 162 = 265**.
   `llms.txt` dice **96 + 161 = 257**.
   No toqué ninguno de los dos: hay que mirar Google y decidir cuál es el bueno.
   El revisor marca esta diferencia hoy mismo.

2. **Años en el mercado: 8.** Confirmar contra la fecha de matrícula o de
   ingreso a RE/MAX. Aparece en el hero, en la meta description, en el
   `og:description` y en la tapa de las dos guías.

3. **Operaciones cerradas: 260+.** Confirmar contra el panel de RE/MAX al
   cierre del año.

4. **`reviewCount` del JSON-LD (265) y `ratingValue` (4.9).** El JSON-LD es
   HTML estático: no lo pisa el workflow de reseñas, así que si cambia el total
   hay que cambiarlo a mano. El revisor lo controla.

5. **Lo que informó la auditoría no es lo que dice el código.** La auditoría
   habla de «4 años» y «148 reseñas» en algún lugar de la página. En el código
   publicado no existe ninguno de los dos: todos los lugares dicen 8 años, y
   las reseñas son 103/162/265 salvo `llms.txt`, que dice 96/161. Si viste esos
   números en algún lado, probablemente sea una versión vieja en caché o una
   pieza que no está en este repo (Instagram, el subdominio de RE/MAX, una
   publicidad). Decime dónde y lo corrijo.

## Lo que no está centralizado y por qué

Las meta descriptions, el `og:description`, el JSON-LD y las tapas de las dos
guías son HTML estático: los lee el buscador antes de que corra el JavaScript,
así que pintarlos desde una variable no serviría. Siguen escritos a mano, y lo
que los mantiene juntos es el revisor, no el navegador.
