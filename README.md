# Hiperbólica: del hiperboloide al disco de Poincaré

[▶ Ver el video (renders/hiperbolica.mp4)](renders/hiperbolica.mp4)

Video vertical (1080×1920, 30 fps, 42 s) para Reels/TikTok que muestra **cómo se ve el espacio hiperbólico**, con estética neón sobre fondo negro al estilo de un gráfico 3D. Hecho con [Remotion](https://www.remotion.dev) + [@remotion/three](https://www.remotion.dev/docs/three) (react-three-fiber).

| Proyección | Geodésicas | Teselado {7,3} |
|---|---|---|
| ![Proyección](docs/frame-proyeccion.png) | ![Geodésicas](docs/frame-geodesicas.png) | ![Teselado](docs/frame-teselado.png) |

## Qué muestra el video

1. **¿Cómo se ve el espacio hiperbólico?** — aparece la caja 3D con ejes.
2. **El hiperboloide** — se dibuja la hoja superior de `z² − x² − y² = 1` (z > 0) con su cono asintótico `z² = x² + y²`.
3. **Proyección** — cada punto se proyecta hacia `(0, 0, −1)` sobre el disco unidad en `z = 0`:
   `(x, y, z) ↦ (x, y) / (1 + z)`. Un punto recorre el hiperboloide y su imagen traza una curva en el disco.
4. **Las líneas rectas se vuelven arcos** — un plano por el origen corta al hiperboloide en una hipérbola (geodésica). Su imagen es un arco de circunferencia que corta el borde del disco en ángulo recto (o un diámetro si el plano contiene al eje z).
5. **El disco de Poincaré** — la malla se aplana: cada vértice se interpola hacia su proyección, y la cámara gira a vista cenital. Los anillos equiespaciados (en distancia hiperbólica) se amontonan junto al borde.
6. **Infinito… dentro de un círculo** — un teselado hiperbólico {7,3} que se mueve con una transformación de Möbius del disco.

## Las matemáticas (verificadas en `src/math.ts`)

- Parametrización: `(sinh t cos φ, sinh t sin φ, cosh t)`; su proyección tiene radio `tanh(t/2)`.
- Geodésica: `G(s) = R_β (cosh s · sinh d, sinh s, cosh s · cosh d)`, en el plano `x cosh d = z sinh d` (rotado β).
  Su imagen está en la circunferencia de centro `(coth d, 0)` y radio `1/sinh d`; como `coth² d = 1 + 1/sinh² d`, es **ortogonal al círculo unidad**.
- Teselado {7,3}: heptágono central con `cosh(centro→vértice) = cot(π/7)·cot(π/3)`, reflejado sucesivamente en sus lados (reflexiones hiperbólicas = inversiones en geodésicas). Las aristas se dibujan como geodésicas exactas.
- Movimiento final: `z ↦ e^{iθ} (z − a) / (1 − ā z)`, una isometría del disco.

## Cómo usarlo

```bash
npm install
npx remotion studio                       # vista previa interactiva
npx remotion render Hiperbolica renders/hiperbolica.mp4 --gl=swangle   # render (en Linux sin GPU usa swangle)
```

Código: `src/Scene.tsx` (escenas, cámara, textos) y `src/math.ts` (geometría).
