import * as T from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { materials, clamp } from './catalog.mjs';
const grain = `
varying vec3 vStone;
float hash21(vec2 p){vec3 a=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));a+=dot(a,a.yzx+33.33);return fract((a.x+a.y)*a.z);}
float fb(vec2 p){vec2 b=floor(p),q=fract(p);q=q*q*(3.-2.*q);return mix(mix(hash21(b),hash21(b+vec2(1.,0.)),q.x),mix(hash21(b+vec2(0.,1.)),hash21(b+1.),q.x),q.y);}
vec3 fabric(vec3 p, float kind){
 vec3 n=abs(normalize(cross(dFdx(p),dFdy(p))));
 vec2 uv=n.y>.65?p.xz:vec2(n.z>n.x+.025?p.x:p.z,p.y);
 vec2 a=uv*2.;float base=fb(a)*.43+fb(a*3.)*.28+fb(a*12.)*.18+fb(a*44.)*.11-.5;
 float patina=smoothstep(0.,.58,p.y)*.15+.85;
 vec3 tint=vec3(1.+base*.35,1.+base*.44,1.+base*.49)*patina;
 if(kind==1.){
 float ring=sin(uv.x*101.+fb(uv*vec2(5.,.9))*16.);
 return tint*(.98+.095*ring+.21*(fb(uv*vec2(37.,.35))-.5));
 }
 if(kind==3.){
 vec2 grid=uv*vec2(4.8,4.6);grid.x+=.5*floor(grid.y);
 vec2 cell=fract(grid);float k=hash21(floor(grid));
 vec3 ink=mix(vec3(.12,.32,.76),vec3(.58,.115,.085),step(.63,k));if(k>.86)ink=vec3(1.2,.75,.24);
 float rose=abs(sin(uv.y*2.5)*sin(uv.x*5.));
 ink=mix(ink,vec3(.84,.65,.32),smoothstep(.52,.64,rose));
 return tint*ink*(.3+smoothstep(.0,.075,min(min(cell.x,cell.y),min(1.-cell.x,1.-cell.y)))*1.32);
 }
 if(kind==4.)return tint*(.86+.25*fb(uv*50.));
 if(kind==5.)return tint;
 vec2 grid=uv/(kind==2.?vec2(1.14):vec2(1.42,.62));
 if(kind!=2.)grid.x+=.5*mod(floor(grid.y),2.);
 vec2 ed=abs(fract(grid)-.5);
 float seam=1.-smoothstep(.491,.505,max(ed.x,ed.y));
 float fade=1.-smoothstep(.02,.19,length(fwidth(grid)));
 float vein=sin(uv.x*2.5+uv.y*4.+fb(uv*.72)*8.+base*2.);
 tint*=1.+fade*((hash21(floor(grid))-.5)*.105-.28*(1.-seam));
 if(kind==2.)tint*=.96+.04*vein-.1*smoothstep(.96,1.,vein);
 return tint;
}`;
const fx = `
precision highp float;
uniform sampler2D colorTex,depthMap;
uniform vec2 px;
varying vec2 tc;
float depth(vec2 uv){return .055*580./(580.-texture2D(depthMap,uv).r*579.945);}
void main(){
 vec3 col=texture2D(colorTex,tc).rgb;float z=depth(tc);
 float occ=0.;
 for(int i=0;i<12;i++){
 float a=float(i)*2.4;vec2 v=vec2(cos(a),sin(a))*px;
 float r=(2.+float(i)*1.42)*clamp(7./z,.36,1.4);
 float q=z-depth(tc+v*r);float q2=z-depth(tc-v*r);
 occ+=clamp((q+q2-.018)*5.,0.,1.)*exp(-abs(q)*.73-abs(q2)*.73);
 }
 col*=1.-.057*occ;
 col=pow(col,vec3(1.13))*.94;
 col*=1.-.23*dot(tc-.5,tc-.5);
 gl_FragColor=vec4(col,1.);
 #include <colorspace_fragment>
}`;
function coat(name) {
    const m = materials[name],
        glass = name === 'glass',
        mat = new T.MeshStandardMaterial({
            color: m.color,
            side: T.DoubleSide,
            metalness: m.kind === 5 ? 0.56 : 0.02,
            roughness: m.kind === 2 ? 0.32 : m.kind === 5 ? 0.39 : 0.78,
            emissive: glass ? 0x93b9cc : 0x000000,
            emissiveIntensity: glass ? 1.22 : 0,
        });
    mat.name = name;
    mat.customProgramCacheKey = () => String(m.kind);
    mat.onBeforeCompile = (shader) => {
        shader.vertexShader =
            'varying vec3 vStone;\n' +
            shader.vertexShader.replace(
                '#include <begin_vertex>',
                '#include <begin_vertex>\nvStone=position;',
            );
        shader.fragmentShader =
            grain +
            '\n' +
            shader.fragmentShader.replace(
                '#include <color_fragment>',
                '#include <color_fragment>\nvec3 dye=fabric(vStone,' +
                    m.kind +
                    '.);diffuseColor.rgb*=dye;totalEmissiveRadiance*=dye;',
            );
    };
    return mat;
}
function release(group, nextBuffers) {
    const retained = nextBuffers && new Map();
    for (const obj of group.children) {
        obj.geometry?.dispose();
        if (retained && Object.hasOwn(nextBuffers, obj.name)) retained.set(obj.name, obj.material);
        else obj.material?.dispose();
    }
    group.clear();
    return retained;
}
export class Gallery {
    constructor(renderer) {
        this.r = renderer;
        this.scene = new T.Scene();
        this.cam = new T.PerspectiveCamera(68, 1, 0.055, 580);
        this.object = new T.Group();
        this.routes = new T.Group();
        this.sky = new T.HemisphereLight(0xfff5df, 0xbca288, 1.55);
        this.sun = new T.DirectionalLight(0xffdfa6, 3.3);
        this.sun.castShadow = true;
        this.sun.shadow.mapSize.set(2048, 2048);
        this.sun.shadow.bias = -0.00011;
        this.sun.shadow.normalBias = 0.034;
        this.sun.shadow.radius = 2;
        this.lamp = new T.PointLight(0xffe3ad, 18, 30, 1.52);
        this.fill = new T.PointLight(0xffdab0, 35, 45, 1.7);
        this.bg = new T.Mesh(
            new T.SphereGeometry(270, 32, 16),
            new T.ShaderMaterial({
                side: T.BackSide,
                depthWrite: false,
                vertexShader:
                    'varying vec3 v; void main(){v=position;gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);}',
                fragmentShader:
                    'varying vec3 v;void main(){vec3 d=normalize(v);float y=max(0.,d.y);vec3 c=mix(vec3(.94,.86,.68),vec3(.116,.343,.5),smoothstep(0.,.78,y));c+=pow(max(0.,dot(d,normalize(vec3(-.42,.71,.58)))),64.)*vec3(2.,1.74,1.33);gl_FragColor=vec4(d.y<-.01?mix(c,vec3(.27,.245,.18),smoothstep(-.1,0.,-d.y)):c,1.);}',
            }),
        );
        this.scene.add(
            this.bg,
            this.object,
            this.routes,
            this.sky,
            this.sun,
            this.sun.target,
            this.lamp,
            this.fill,
        );
        this.target = new T.WebGLRenderTarget(1, 1, { samples: 2 });
        this.target.depthTexture = new T.DepthTexture(1, 1, T.UnsignedIntType);
        this.final = new T.Scene();
        this.flat = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
        this.px = new T.Vector2(1, 1);
        this.final.add(
            new T.Mesh(
                new T.PlaneGeometry(2, 2),
                new T.ShaderMaterial({
                    uniforms: {
                        colorTex: { value: this.target.texture },
                        depthMap: { value: this.target.depthTexture },
                        px: { value: this.px },
                    },
                    vertexShader:
                        'varying vec2 tc;void main(){tc=uv;gl_Position=vec4(position.xy,0.,1.);}',
                    fragmentShader: fx,
                    depthWrite: false,
                    depthTest: false,
                }),
            ),
        );
        this.ramp = new T.Plane(new T.Vector3(0, -1, 0), 3);
        this.cut = false;
        this.exposure = 1;
    }
    set(g) {
        // Retain shader programs only for finishes present in the next mesh.
        const retained = release(this.object, g.buffers);
        this.g = g;
        this.triangles = 0;
        for (const [name, pos] of Object.entries(g.buffers)) {
            const geo = new T.BufferGeometry();
            geo.setAttribute('position', new T.BufferAttribute(pos, 3));
            geo.computeVertexNormals();
            geo.computeBoundingSphere();
            const mesh = new T.Mesh(geo, retained.get(name) ?? coat(name));
            mesh.name = name;
            this.triangles += pos.length / 9;
            mesh.castShadow = mesh.receiveShadow = true;
            this.object.add(mesh);
        }
        const D = g.scale,
            Z = g.center[1],
            H = Math.max(...g.faces.map((f) => f.center[1]));
        this.H = H;
        this.scene.fog = new T.FogExp2(0xd4c2aa, 0.48 / Math.max(36, D));
        const open = ['hampi', 'karnak', 'nara', 'epidaurus', 'athens'].includes(g.c.id);
        this.sky.intensity = open ? 1.11 : 1.28;
        this.sun.position.set(-0.57 * D, 1.56 * D, Z + 0.54 * D);
        this.sun.target.position.set(0, 0, Z);
        const cam = this.sun.shadow.camera,
            sz = D * 0.66;
        Object.assign(cam, { left: -sz, right: sz, top: sz, bottom: -sz, near: 0.1, far: 4 * D });
        cam.updateProjectionMatrix();
        this.fill.position.set(D * 0.094, Math.min(H * 0.55, 14), Z - D * 0.08);
        this.fill.intensity = open ? 12 : Math.min(172, H * 6.2);
        this.lamp.intensity = open ? 3 : 14;
        this.r.shadowMap.needsUpdate = true;
    }
    lines(solution, on) {
        release(this.routes);
        if (!on) return;
        const { route, S, L } = solution;
        for (const e of route.events.slice(0, 18)) {
            const geo = new T.BufferGeometry().setFromPoints(
                (e.first ? [S, e.first, e.hit, L] : e.hit ? [S, e.hit, L] : [S, L]).map(
                    (a) => new T.Vector3(...a),
                ),
            );
            const mat = new T.LineBasicMaterial({
                color: e.type === 'direct' ? 0x5afafa : 0xffa44c,
                transparent: true,
                opacity: 0.89,
                depthTest: false,
            });
            const line = new T.Line(geo, mat);
            line.renderOrder = 10;
            this.routes.add(line);
        }
        const dot = new T.Mesh(
            new T.SphereGeometry(0.114, 12, 8),
            new T.MeshBasicMaterial({ color: 0xffc36e }),
        );
        dot.position.fromArray(S);
        this.routes.add(dot);
    }
    draw(pose, mode, orb, quality = 1) {
        const r = this.r,
            g = this.g,
            camera = this.cam,
            W = innerWidth,
            H = innerHeight,
            d = Math.min(
                devicePixelRatio * quality,
                Math.sqrt((2300000 * quality * quality) / (W * H)),
            ),
            w = Math.max(1, Math.round(W * d)),
            h = Math.max(1, Math.round(H * d));
        if (
            this.target.width !== w ||
            this.target.height !== h ||
            r.domElement.width !== w ||
            r.domElement.height !== h
        ) {
            r.setSize(w, h, false);
            this.target.setSize(w, h);
            this.px.set(1 / w, 1 / h);
        }
        camera.aspect = w / h;
        camera.fov = mode === 'walk' ? clamp(68 / Math.pow(w / h / 1.52, 0.22), 58, 92) : 46;
        camera.updateProjectionMatrix();
        if (mode === 'walk') {
            camera.position.set(pose.x, pose.y, pose.z);
            camera.rotation.set(pose.pitch, pose.yaw, 0, 'YXZ');
        } else {
            const D = g.scale * orb.zoom * Math.max(1, 1 / camera.aspect),
                y = mode === 'section' ? 2 : this.H * 0.31,
                z = g.center[1];
            camera.position.set(
                D * Math.cos(orb.pitch) * Math.sin(orb.yaw),
                y + D * Math.sin(orb.pitch),
                z + D * Math.cos(orb.pitch) * Math.cos(orb.yaw),
            );
            camera.lookAt(0, y, z);
        }
        this.lamp.position.set(pose.x, pose.y + 0.95, pose.z);
        const cut = mode === 'section';
        if (cut !== this.cut) {
            r.shadowMap.needsUpdate = true;
            this.cut = cut;
        }
        this.ramp.constant = g.outside ? this.H * 0.8 : Math.max(2.75, this.H * 0.23);
        r.clippingPlanes = cut ? [this.ramp] : [];
        r.shadowMap.enabled = true;
        r.shadowMap.type = T.PCFSoftShadowMap;
        r.shadowMap.autoUpdate = false;
        r.toneMapping = T.NoToneMapping;
        r.info.reset();
        r.setRenderTarget(this.target);
        r.render(this.scene, camera);
        r.clippingPlanes = [];
        r.setRenderTarget(null);
        r.render(this.final, this.flat);
    }
    reset() {
        this.r.shadowMap.enabled = false;
        this.r.shadowMap.autoUpdate = true;
        this.r.clippingPlanes = [];
    }
    async export() {
        return new GLTFExporter().parseAsync(this.object, { binary: true });
    }
}
export function plan(canvas, g, pose, sim, show = false) {
    const ctx = canvas.getContext('2d'),
        w = canvas.width,
        h = canvas.height;
    const [l, r, b, t] = g.bounds,
        k = Math.min((w - 30) / (r - l), (h - 24) / (t - b)),
        ox = w / 2 - (k * (l + r)) / 2,
        oy = h / 2 - (k * (b + t)) / 2;
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(k, k);
    const line = (a, b, color, w = 1.7) => {
        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.lineWidth = w / k;
        ctx.moveTo(...a);
        ctx.lineTo(...b);
        ctx.stroke();
    };
    ctx.fillStyle = '#b4ccbc25';
    for (const f of g.faces)
        if (f.role === 'floor') {
            ctx.beginPath();
            for (const p of f.p) ctx.lineTo(p[0], p[2]);
            ctx.closePath();
            ctx.fill();
        }
    ctx.fillStyle = '#efdeb7';
    for (const item of g.blocks) {
        if (item.a) line(item.a, item.b, '#ecdab3', 2.6);
        else if (item.r) {
            ctx.beginPath();
            ctx.arc(item.x, item.z, Math.max(1.6 / k, item.r), 0, Math.PI * 2);
            ctx.fill();
        } else ctx.fillRect(item.x - item.w / 2, item.z - item.d / 2, item.w, item.d);
    }
    if (g.outside)
        for (const f of g.faces)
            if (f.role === 'riser')
                line([f.p[0][0], f.p[0][2]], [f.p[1][0], f.p[1][2]], '#e6d9b0a8', 0.8);
    if (sim && show) {
        const a = [sim.S[0], sim.S[2]],
            b = [pose.x, pose.z];
        for (const e of sim.route.events.slice(0, 16))
            if (e.hit) {
                const u = [e.hit[0], e.hit[2]],
                    v = e.first ? [e.first[0], e.first[2]] : a;
                if (e.first) line(a, v, '#ffc07296');
                line(v, u, '#ffc07296');
                line(u, b, '#ffc07296');
            }
        if (sim.route.visible) line(a, b, '#79ebe1', 2);
    }
    if (pose) {
        for (const [i, s] of g.stations.entries()) {
            ctx.beginPath();
            ctx.arc(s.x, s.z, 6 / k, 0, 2 * Math.PI);
            ctx.fillStyle = !g.probe && i === g.c.source ? '#ffc576' : '#f6ede888';
            ctx.fill();
        }
        if (g.probe) {
            ctx.beginPath();
            ctx.arc(g.probe.S[0], g.probe.S[2], 7 / k, 0, Math.PI * 2);
            ctx.fillStyle = '#ffc576';
            ctx.fill();
        }
        ctx.translate(pose.x, pose.z);
        ctx.rotate(-pose.yaw);
        ctx.scale(1 / k, 1 / k);
        ctx.beginPath();
        ctx.moveTo(0, -15);
        ctx.lineTo(10, 9);
        ctx.lineTo(0, 5);
        ctx.lineTo(-10, 9);
        ctx.closePath();
        ctx.fillStyle = '#71f3e3';
        ctx.fill();
        ctx.strokeStyle = '#0d282f';
        ctx.lineWidth = 2;
        ctx.stroke();
    }
    ctx.restore();
    return (x, y) => [(x - ox) / k, (y - oy) / k];
}
