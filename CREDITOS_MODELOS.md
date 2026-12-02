# Créditos dos modelos 3D de carros

Os modelos ficam em `models/` (convertidos no Blender por `tools/convert_car.py`: rodas removidas, escala pela distância entre-eixos real, menos triângulos, texturas de até 1024 px).

| Arquivo | Modelo | Autor / fonte | Licença |
|---|---|---|---|
| `ferrari458.glb` | Ferrari 458 Italia | vicenzo81 (Sketchfab), distribuído nos exemplos do three.js | CC BY 4.0 |
| `concept.glb` | Free Concept Car 004 | Unity Fan (Sketchfab), via Khronos glTF-Sample-Assets (CarConcept) | CC0 / domínio público |
| `milktruck.glb` | Cesium Milk Truck | Cesium, via Khronos glTF-Sample-Assets | CC BY 4.0 |

As placas de trânsito (sinalização brasileira do CONTRAN) são imagens do Wikimedia Commons (domínio público), baixadas em tempo de execução.

## Como adicionar mais carros reais
1. Baixe um modelo `.glb/.gltf/.fbx/.obj` com licença que permita uso em jogos (Sketchfab "Downloadable", Poly Pizza, Kenney, etc.) e guarde os créditos neste arquivo.
2. Converta (o Blender 4/5 precisa estar instalado):
   `blender -b --python tools/convert_car.py -- entrada.glb models/meucarro.glb --wheelbase 2.65 --front +Y --tris 60000`
   (`--front` é o lado da frente no modelo: `+Y` ou `-Y`; `--wheels` é um regex dos nomes das peças das rodas, padrão `wheel`).
3. Em `js/glbcar.js`, acrescente a entrada em `GLB` (arquivo e regex do material de pintura) e ligue o modelo a um carro do jogo, ex.: `CARS.meucarro.glb = 'meucarro'`.
