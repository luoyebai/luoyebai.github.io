"""Pack the public DAE visual surfaces as indexed triangles for the browser.
Positions are link-local. The physics plant uses the URDF inertias, never these meshes.
"""
import collada
import json
import numpy as np

def convert(source, out, robot):
    packed=bytearray()
    meshes={}
    links={}
    def emit(a):
        while len(packed)%4:packed.append(0)
        pos=len(packed)
        packed.extend(a.tobytes())
        return pos
    for L in robot.findall('link'):
        visual=L.find('visual/geometry/mesh')
        if visual is None:continue
        name=visual.get('filename').split('/meshes/')[-1]
        links[L.get('name')]=name
        if name in meshes:continue
        doc=collada.Collada(str(source/name))
        assert doc.assetInfo.unitmeter in (1,None)
        groups=[]
        for geom in doc.scene.objects('geometry'):
            for poly in geom.primitives():
                t=poly.triangleset() if hasattr(poly,'triangleset') else poly
                p=t.vertex[t.vertex_index].reshape(-1,3)
                n=t.normal[t.normal_index].reshape(-1,3)
                n=n/np.maximum(1e-12,np.linalg.norm(n,axis=1,keepdims=True))
                # Deduplicate corners, retaining the authored crease normals.
                verts=np.hstack([np.rint(p*50000),np.rint(n*32767)])
                assert abs(verts).max()<=32767
                keys,ind=np.unique(verts.astype('<i2'),axis=0,return_inverse=True)
                wide=len(keys)>65535
                mat=getattr(poly.material,'name','white').lower()
                color='snow' if 'white' in mat else 'amber' if 'orange' in mat else 'graphite'
                if 'black_02' in mat:color='glass'
                if 'head_link3_1' in geom.original.id:color='visor'
                groups.append(dict(v=emit(keys),n=len(keys),i=emit(ind.astype('<u4' if wide else '<u2')),count=int(ind.size),paint=color))
        meshes[name]=groups
    (out/'surfaces.bin').write_bytes(packed)
    (out/'surfaces.json').write_text(json.dumps(dict(links=links,meshes=meshes),separators=(',',':'))+'\n',encoding='utf8',newline='\n')
    print('DAE surfaces', len(links), 'links',len(packed),'bytes')
