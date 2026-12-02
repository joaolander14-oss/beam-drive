"""
Converte um carro 3D (glb/gltf/fbx/obj) para o formato do Beam Drive usando o Blender (modo headless):
  blender -b --python tools/convert_car.py -- ENTRADA.glb SAIDA.glb --wheelbase 2.65 --front=+Y [--tris 70000] [--wheels REGEX]

O que faz:
  * remove as rodas do modelo (o jogo coloca as rodas físicas: pneus, aros e freios configuráveis);
  * gira o carro para a frente apontar para +X, centraliza entre os eixos e põe o chão em y=0;
  * escala para a distância entre-eixos real (--wheelbase, em metros);
  * reduz o número de triângulos (--tris, padrão 25000), diminui as texturas (--maxtex, padrão 512 px, JPEG --quality 72) e exporta um .glb com compressão Draco (~1 MB);
  * grava SAIDA.json com eixos, raio das rodas, bitola e dimensões, que o jogo usa para alinhar as rodas.
"""
import bpy, sys, json, math, re, mathutils

argv = sys.argv[sys.argv.index('--') + 1:]
src, out = argv[0], argv[1]
opt = {'wheelbase': 2.6, 'front': '+Y', 'tris': 25000, 'wheels': 'wheel', 'wheelmat': '', 'length': 0.0, 'maxtex': 512, 'quality': 72}
i = 2
while i < len(argv):
    k = argv[i].lstrip('-')
    if k in opt and i + 1 < len(argv):
        opt[k] = type(opt[k])(argv[i + 1]); i += 2
    else:
        print('opção desconhecida', argv[i]); i += 1

bpy.ops.wm.read_factory_settings(use_empty=True)
ext = src.lower().rsplit('.', 1)[-1]
if ext in ('glb', 'gltf'): bpy.ops.import_scene.gltf(filepath=src)
elif ext == 'fbx': bpy.ops.import_scene.fbx(filepath=src)
elif ext == 'obj': bpy.ops.wm.obj_import(filepath=src)
else: raise SystemExit('formato não suportado: ' + ext)

rx = re.compile(opt['wheels'], re.I)
def chain(o):
    while o:
        yield o
        o = o.parent
rmat = re.compile(opt['wheelmat'], re.I) if opt['wheelmat'] else None   # modelos sem nomes úteis: acha as rodas pelo nome do material (ex.: 'rim|tire')
matw = lambda o: bool(rmat) and o.type == 'MESH' and any(sl.material and rmat.search(sl.material.name) for sl in o.material_slots)
isw = lambda o: matw(o) or any(rx.search(p.name) and 'steer' not in p.name.lower() for p in chain(o))
wheels = [o for o in bpy.context.scene.objects if o.type == 'MESH' and isw(o)]
wempt = [o for o in bpy.context.scene.objects if o.type != 'MESH' and rx.search(o.name) and 'steer' not in o.name.lower()]

# ---- transformação (rotação para +X, escala, deslocamento) ----
R = mathutils.Matrix.Rotation(math.radians(-90 if opt['front'] == '+Y' else 90), 4, 'Z')
def wcorners(o): return [R @ (o.matrix_world @ mathutils.Vector(c)) for c in o.bound_box]
# agrupa rodas por proximidade (cada roda = um grupo): usa o ancestral "wheel*" mais alto ou a própria malha
groups = {}
for o in wheels:
    key = next((p.name for p in chain(o) if p.type != 'MESH' and rx.search(p.name) and 'steer' not in p.name.lower()), (o.parent.name if matw(o) and o.parent else o.name))
    groups.setdefault(key, []).append(o)
cent = []
for k, objs in groups.items():
    pts = [p for o in objs for p in wcorners(o)]
    mn = [min(p[i] for p in pts) for i in range(3)]; mx = [max(p[i] for p in pts) for i in range(3)]
    cent.append({'name': k, 'x': (mn[0] + mx[0]) / 2, 'y': (mn[1] + mx[1]) / 2, 'zmin': mn[2], 'zmax': mx[2], 'ymin': mn[1], 'ymax': mx[1]})
hmax = max(c['zmax'] - c['zmin'] for c in cent)
cent = [c for c in cent if (c['zmax'] - c['zmin']) > 0.6 * hmax]   # descarta peças pequenas que casaram com o nome (pastilhas, estepe...)
xs = sorted(c['x'] for c in cent); half = len(xs) // 2
xr = sum(xs[:half]) / max(1, half); xf = sum(xs[half:]) / max(1, len(xs) - half)
s = opt['wheelbase'] / max(1e-6, (xf - xr))
if opt['length'] > 0:   # escala pelo comprimento total real do carro (modelos com rodas/entre-eixos fora de proporção)
    keep = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o not in wheels and len(o.data.polygons) > 1500]   # só as peças grandes (carroceria): ignora antenas, placas e planos soltos
    lp = [(R @ (o.matrix_world @ mathutils.Vector(c)))[0] for o in keep for c in o.bound_box]
    s = opt['length'] / max(1e-6, (max(lp) - min(lp)))
zg = min(c['zmin'] for c in cent)
radius = sum((c['zmax'] - c['zmin']) / 2 for c in cent) / len(cent)
track = (max(c['y'] for c in cent) - min(c['y'] for c in cent))
cy = sum(c['y'] for c in cent) / len(cent)
M = mathutils.Matrix.Scale(s, 4) @ mathutils.Matrix.Translation(mathutils.Vector((-(xf + xr) / 2, -cy, -zg))) @ R

# remove as rodas
for o in wheels + wempt:
    bpy.data.objects.remove(o, do_unlink=True)
for o in list(bpy.context.scene.objects):
    if o.type == 'EMPTY' and not o.children: bpy.data.objects.remove(o, do_unlink=True)
for o in list(bpy.context.scene.objects):
    if o.parent is None:
        o.matrix_world = M @ o.matrix_world
bpy.context.view_layer.update()

# ---- limites do modelo ----
pts = [o.matrix_world @ mathutils.Vector(c) for o in bpy.context.scene.objects if o.type == 'MESH' for c in o.bound_box]
mn = [min(p[i] for p in pts) for i in range(3)]; mx = [max(p[i] for p in pts) for i in range(3)]

# ---- redução de triângulos ----
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
total = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in meshes)
ratio = min(1.0, opt['tris'] / max(1, total))
if ratio < 0.98:
    for o in meshes:
        n = sum(len(p.vertices) - 2 for p in o.data.polygons)
        if n > 1500:
            m = o.modifiers.new('dec', 'DECIMATE'); m.ratio = max(0.05, ratio)
# ---- texturas ----
for im in bpy.data.images:
    try:
        w, h = im.size
        if max(w, h) > opt['maxtex']:
            k = opt['maxtex'] / max(w, h); im.scale(max(1, int(w * k)), max(1, int(h * k)))
    except Exception as e:
        pass

bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_apply=True, export_image_format='JPEG', export_jpeg_quality=opt['quality'], export_yup=True, export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7, export_draco_position_quantization=12, export_draco_normal_quantization=8, export_draco_texcoord_quantization=11)
info = {
    'wheelbase': (xf - xr) * s, 'xf': (xf - xr) * s / 2, 'xr': -(xf - xr) * s / 2, 'wheelRadius': radius * s, 'track': track * s,
    'length': mx[0] - mn[0], 'width': mx[1] - mn[1], 'height': mx[2], 'xmin': mn[0], 'xmax': mx[0], 'trisBefore': total, 'ratio': ratio,
}
json.dump(info, open(out.rsplit('.', 1)[0] + '.json', 'w'), indent=1)
print('OK', json.dumps(info))
