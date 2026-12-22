import type { VideoFit, WaterLook } from './water-looks.ts';
import type { Grid, Scene, SceneMaker } from './glyph-scenes/grid.ts';
import { rain } from './glyph-scenes/rain.ts';
import { ripples } from './glyph-scenes/ripples.ts';
import { fire } from './glyph-scenes/fire.ts';
import { life } from './glyph-scenes/life.ts';
import { warp } from './glyph-scenes/warp.ts';
import { drift } from './glyph-scenes/drift.ts';
import { magnet } from './glyph-scenes/magnet.ts';
import { storm } from './glyph-scenes/storm.ts';
import { lava } from './glyph-scenes/lava.ts';
import { onFrame } from './frames.ts';
import { directGl, type GlSurface } from './gl-calls.ts';

const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const CELL: readonly [number, number] = [8.5, 17];
const FONT_PX = 12;
const BASELINE = 10.5;
const SMALL = 0.5;
const GLYPH_WIDTH = 0.85;
const MAX_DROPS = 16;
const LIFE = 3.2;
const HOLD = 2.6;
const REVEAL_LIFE = 6.5;
const BOOST = 0.9;
const BOOST_TAU = 1.4;
const REST_FPS = 15;
const BUSY_FPS = 60;
const LIT_PEAK = 0.78;
const GRAY_PEAK = 0.24;
const VIDEO_GRAY = 0.6;
const TILES = 16;
const ASCII_TILE = 64;
const RAMP_TILE = 160;
const RAMP_LEVELS = 24;
export type Sheet = { cols: number; rows: number; frames: number; fps: number; aspect: number; anchor: number };
export type VideoClip = Sheet & { src: string };
export const whiplashSheet: Sheet = { cols: 8, rows: 7, frames: 51, fps: 23.976, aspect: 2.4, anchor: 0.56 };
export const agentsSheet: Sheet = { cols: 15, rows: 14, frames: 205, fps: 15, aspect: 16 / 9, anchor: 0.5 };
export const ringEvent = 'glyph-water-ring';
export { waterLooks } from './water-looks.ts';
const CONTROLS = 'button, a, input, textarea, select, label, summary, [role="button"], [role="menuitem"], [role="option"], [role="switch"], [role="tab"], [role="slider"], [role="combobox"], [role="listbox"], [contenteditable="true"]';

const scenes: Partial<Record<WaterLook, SceneMaker>> = { rain, ripples, fire, life, warp, drift, magnet, storm, lava };

export type GlyphLook = WaterLook | 'video';

const NOISE = `
  float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
  float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
  float fbm(vec2 p){return .55*noise(p)+.3*noise(p*2.07+17.3)+.15*noise(p*4.13+41.7);}
`;
const VIDEO = `
  uniform sampler2D sheet; uniform vec4 frameBox, videoRect; uniform float rampSize;
  float lum(vec2 p){vec2 uv=(p-videoRect.xy)/videoRect.zw;
    if(uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.) return 0.;
    return texture2D(sheet,frameBox.xy+clamp(uv,.002,.998)*frameBox.zw).r;}
  float rampPick(float v){return ${RAMP_TILE}.+floor(v*(rampSize-1.)+.5)+1.;}
  float tone(float l){return pow(smoothstep(.05,1.,l),1.4);}
`;
const VERT = 'attribute vec2 pos;void main(){gl_Position=vec4(pos,0.,1.);}';
const waveField = (look: 'waves-1' | 'waves-2' | 'whiplash'): string => {
  const reveal = look === 'whiplash';
  return `precision highp float;
  uniform vec2 cell; uniform float time, phase, scale;
  uniform vec4 drops[${MAX_DROPS}]; uniform int count;
  ${reveal ? VIDEO : ''}
  ${NOISE}
  const float TH=.555;
  vec2 bandFrame(vec2 p){float c=cos(TH),s=sin(TH);return vec2(c*p.x+s*p.y,-s*p.x+c*p.y);}
  void main(){
    vec2 id=floor(gl_FragCoord.xy);
    vec2 p=(id+.5)*cell;
    vec2 q=bandFrame(p/scale);
    float flow=phase*65.;
    vec2 b=vec2((q.x-flow)/260.,q.y/58.);
    vec2 warp=vec2(fbm(b*.6+vec2(0.,phase*.3)),fbm(b*.6+vec2(9.2,3.1-phase*.25)))-.5;
    float n=fbm(b+warp*1.3);
    float gray=pow(smoothstep(.5,.86,n),1.5)*.6;
    vec2 b2=vec2((q.x-flow)/140.,q.y/80.)+31.7;
    float e=fbm(b2+warp*1.6);
    float e2=fbm(b2*1.7+warp+7.9);
    float lit=0., wake=0., shown=0., edgeLit=0.;
    for(int i=0;i<${MAX_DROPS};i++){
      if(i>=count) break;
      vec4 d=drops[i]; float a=time-d.z;
      if(d.w<=0.||a<=0.||a>${(reveal ? REVEAL_LIFE : LIFE).toFixed(1)}) continue;
      vec2 dp=(p-d.xy)/scale; float dist=length(dp);
      float R=520.*pow(a,.95);
      float sig=4.+42.*min(a,1.3);
      float lobe=(fbm(dp/165.+vec2(float(i)*7.31,float(i)*2.9))-.5)/.13;
      float edge=dist+sig*lobe-R;
      float fw=(40.+40.*min(a,1.2))/1.665;
      float ring=exp(-edge*edge/(fw*fw));
      float amp=d.w*(.5+.6*exp(-a/.22))*(1.-smoothstep(1.2,2.4,a));
      float th=mix(.18,.6,smoothstep(.35,1.5,a)*(1.15-.3*d.w));
      float frag=smoothstep(th-.07,th+.07,fbm(dp/62.+vec2(float(i)*3.7,-float(i)*1.3)));
      lit+=ring*amp*frag;
      float early=1.-smoothstep(.04,.16,a);
      lit+=(1.-smoothstep(R*.55,R+8.,dist))*early*d.w*.55;
      float inside=1.-smoothstep(-50.,10.,edge);
      float env=${look === 'waves-1' ? 'smoothstep(.2,.5,a)*' : ''}(1.-smoothstep(1.8,3.,a));
      lit+=inside*env*smoothstep(.5+.1*a,.6+.1*a,e)*d.w*.85;
      float wenv=${look === 'waves-1' ? 'smoothstep(.08,.4,a)*' : ''}(1.-smoothstep(1.3,2.5,a));
      wake+=inside*wenv*(.03+.97*smoothstep(.48,.75,e2))*d.w*.75;
      ${
        reveal
          ? `float c=a-${HOLD.toFixed(1)};
      float edge2=dist+sig*lobe-520.*pow(max(c,0.),.95);
      float shut=c>0.?1.-smoothstep(-50.,10.,edge2):0.;
      shown=max(shown,inside*(1.-shut));
      edgeLit+=c>0.?exp(-edge2*edge2/(fw*fw))*d.w*.9*frag*(1.-smoothstep(1.4,2.6,c)):0.;`
          : ''
      }
    }
    float grain=.62+.38*hash(id+13.1);
    ${
      reveal
        ? `float v=tone(lum(p));
    float pick=shown>.5&&v>.02?rampPick(v):0.;
    lit=mix(clamp(lit,0.,1.)*grain,v*v,shown)+clamp(edgeLit,0.,1.)*grain;
    gray=mix(clamp(gray+wake,0.,1.)*grain,v*.85,shown);
    gl_FragColor=vec4(gray,clamp(lit,0.,1.),clamp(wake,0.,1.)*(1.-shown),pick/255.);`
        : `lit=clamp(lit,0.,1.)*grain;
    gray=clamp(gray+wake,0.,1.)*grain;
    gl_FragColor=vec4(gray,lit,clamp(wake,0.,1.),0.);`
    }
  }`;
};
const VIDEO_FIELD = `precision highp float;
  uniform vec2 cell; uniform float dim;
  ${VIDEO}
  void main(){
    vec2 p=(floor(gl_FragCoord.xy)+.5)*cell;
    float v=tone(lum(p));
    gl_FragColor=vec4(v*dim,smoothstep(.35,1.,v)*.8*dim,0.,(v>.02?rampPick(v):0.)/255.);
  }`;
const DRAW = `precision highp float;
  uniform sampler2D field, atlas; uniform vec2 res, size, grid, cell;
  uniform float time; uniform vec3 bg, acc; uniform float litPeak, grayPeak;
  ${NOISE}
  void main(){
    vec2 p=vec2(gl_FragCoord.x,res.y-gl_FragCoord.y)*size/res;
    vec2 id=floor(p/cell), within=fract(p/cell);
    vec4 f=texture2D(field,(id+.5)/grid);
    float pick=floor(f.a*255.+.5);
    float h=hash(id*1.37+5.1);
    float t0=floor(time*.28+h*17.);
    float t1=floor(time*4.+h*23.);
    float t2=floor(time*10.+h*29.);
    float tick=f.g>.12?t2+3000.:(f.b>.1?t1+1000.:t0);
    float glyph=pick>.5?pick-1.:floor(hash(id+vec2(tick*7.13,tick*.37+.5))*62.);
    vec2 tile=vec2(mod(glyph,${TILES}.),floor(glyph/${TILES}.));
    float ink=texture2D(atlas,(tile+within)/${TILES}.).a;
    vec3 c=bg+vec3(grayPeak*f.r);
    c=mix(c,mix(bg,acc,litPeak),clamp(f.g*1.25,0.,1.));
    gl_FragColor=vec4(mix(bg,c,ink),1.);
  }`;

export type Drop = [x: number, y: number, start: number, strength: number];

export function freeSlot(drops: ReadonlyArray<Drop | null>): number {
  const free = drops.indexOf(null);
  return free === -1 ? drops.reduce((oldest, drop, slot) => ((drop?.[2] ?? Infinity) < (drops[oldest]?.[2] ?? Infinity) ? slot : oldest), 0) : free;
}

export function endDrops(drops: Array<Drop | null>, clock: number, life: number): Drop[] {
  const ended: Drop[] = [];
  drops.forEach((drop, slot) => {
    if (drop === null || clock - drop[2] < life) return;
    ended.push(drop);
    drops[slot] = null;
  });
  return ended;
}
type Program = { program: WebGLProgram; uniforms: Map<string, WebGLUniformLocation | null> };

function colorOf(value: string): [number, number, number] {
  const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (paint === null) return [0, 0, 0];
  paint.fillStyle = value.trim() || 'black';
  paint.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0] = paint.getImageData(0, 0, 1, 1).data;
  return [r / 255, g / 255, b / 255];
}

function boostOf(drop: Drop, time: number): number {
  return BOOST * drop[3] * BOOST_TAU * (1 - Math.exp(-Math.max(0, time - drop[2]) / BOOST_TAU));
}

export function videoRect(width: number, height: number, fit: VideoFit, { aspect, anchor }: Pick<Sheet, 'aspect' | 'anchor'>): [number, number, number, number] {
  const wide = width / height > aspect;
  const byWidth = fit === 'width' || (fit === 'fill' && wide) || (fit === 'fit' && !wide);
  const w = byWidth ? width : height * aspect;
  const h = w / aspect;
  return [w > width ? Math.min(0, Math.max(width - w, width / 2 - w * anchor)) : (width - w) / 2, (height - h) / 2, w, h];
}

export type WaterOptions = {
  still?: boolean;
  ring?: boolean;
  look?: GlyphLook;
  video?: VideoClip;
  fit?: VideoFit;
  small?: boolean;
  dim?: number;
  onShown?: ((listener: (shown: boolean) => void) => () => void) | undefined;
  open?: (canvas: HTMLCanvasElement) => GlSurface | null;
};

type Pixels = { width: number; height: number; data: Uint8Array };
type Atlas = { pixels: ImageData; ramp: number[] };

const sheetPixels = new Map<string, Pixels>();
const atlases = new Map<string, Atlas>();
const mostAtlases = 6;

function readSheet(image: HTMLImageElement): Pixels | null {
  const { naturalWidth: width, naturalHeight: height } = image;
  const paper = document.createElement('canvas');
  paper.width = width;
  paper.height = height;
  const paint = paper.getContext('2d', { willReadFrequently: true });
  if (paint === null) return null;
  paint.drawImage(image, 0, 0);
  const colors = paint.getImageData(0, 0, width, height).data;
  const data = new Uint8Array(width * height);
  for (let i = 0; i < data.length; i++) data[i] = colors[i * 4]!;
  return { width, height, data };
}

const pixelsOf = (canvas: HTMLCanvasElement, device: number): [number, number] => [Math.round(canvas.clientWidth * device), Math.round(canvas.clientHeight * device)];

export function startWater(canvas: HTMLCanvasElement, { still = false, ring = false, look: asked = 'waves-2', video, fit = 'fill', small = false, dim = 1, onShown, open = directGl }: WaterOptions = {}): () => void {
  const host = canvas.parentElement;
  if (host === null || typeof WebGLRenderingContext === 'undefined') return () => {};
  if (canvas.clientWidth > 0 && canvas.clientHeight > 0) [canvas.width, canvas.height] = pixelsOf(canvas, (canvas.getBoundingClientRect().width / canvas.clientWidth) * (window.devicePixelRatio || 1));
  const surface = open(canvas);
  if (surface === null) return () => {};
  const { gl } = surface;
  const look: GlyphLook = asked === 'whiplash' && video === undefined ? 'waves-2' : asked;
  const waves = look === 'waves-1' || look === 'waves-2' || look === 'whiplash';
  const usesVideo = look === 'whiplash' || look === 'video';
  const maker = look === 'video' ? undefined : scenes[look];
  const k = small ? SMALL : 1;
  const cellSize: readonly [number, number] = [CELL[0] * k, CELL[1] * k];
  const style = getComputedStyle(canvas);
  const accent = colorOf(style.getPropertyValue('--acc'));
  const background = colorOf(style.getPropertyValue('--bg'));
  const font = style.getPropertyValue('--font-mono').trim() || 'monospace';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const sheetImage = usesVideo && video !== undefined && !sheetPixels.has(video.src) ? new Image() : null;
  let field: Program | null = null;
  let draw: Program | null = null;
  let quad: WebGLBuffer | null = null;
  let fieldTexture: WebGLTexture | null = null;
  let atlasTexture: WebGLTexture | null = null;
  let sheetTexture: WebGLTexture | null = null;
  let sheetReady = false;
  let frame: WebGLFramebuffer | null = null;
  let width = 0;
  let height = 0;
  let full: [number, number] = [0, 0];
  let pixels = 0;
  let cols = 1;
  let rows = 1;
  let ramp: number[] = [];
  let grid: Grid | null = null;
  let scene: Scene | null = null;
  const drops: Array<Drop | null> = Array.from({ length: MAX_DROPS }, () => null);
  let baseBoost = 0;
  let clock = 0;
  let last = 0;
  let lastDraw = 0;
  let raf = 0;
  let calm: (() => void) | null = null;
  let shown = true;
  let seen = false;
  let lost = false;
  let pending = ring;
  let holding = false;
  const life = look === 'whiplash' ? REVEAL_LIFE : LIFE;

  const compile = (source: string): Program => {
    const program = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, source]] as const) {
      const shader = gl.createShader(type);
      if (shader === null) throw new Error('No shader');
      gl.shaderSource(shader, text);
      gl.compileShader(shader);
      if (gl.getShaderParameter(shader, gl.COMPILE_STATUS) !== true) throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader error');
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.bindAttribLocation(program, 0, 'pos');
    gl.linkProgram(program);
    if (gl.getProgramParameter(program, gl.LINK_STATUS) !== true) throw new Error(gl.getProgramInfoLog(program) ?? 'Link error');
    return { program, uniforms: new Map() };
  };
  const uniform = (target: Program, name: string): WebGLUniformLocation | null => {
    if (!target.uniforms.has(name)) target.uniforms.set(name, gl.getUniformLocation(target.program, name));
    return target.uniforms.get(name) ?? null;
  };
  const texture = (filter: number): WebGLTexture => {
    const made = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, made);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return made;
  };
  const makeAtlas = (ratio: number): Atlas | null => {
    const tileWidth = Math.round(cellSize[0] * ratio);
    const tileHeight = Math.round(cellSize[1] * ratio);
    const atlas = document.createElement('canvas');
    atlas.width = tileWidth * TILES;
    atlas.height = tileHeight * TILES;
    const paint = atlas.getContext('2d', { willReadFrequently: true });
    if (paint === null) return null;
    paint.fillStyle = 'white';
    paint.textAlign = 'center';
    paint.textBaseline = 'alphabetic';
    paint.font = `300 ${FONT_PX * k * ratio}px ${font}`;
    const write = (char: string, tile: number): void => {
      paint.setTransform(GLYPH_WIDTH, 0, 0, 1, ((tile % TILES) + 0.5) * tileWidth, 0);
      paint.fillText(char, 0, Math.floor(tile / TILES) * tileHeight + BASELINE * k * ratio);
    };
    for (let i = 0; i < CHARS.length; i++) write(CHARS.charAt(i), i);
    const inks: Array<[code: number, ink: number]> = [];
    for (let code = 32; code < 127; code++) {
      const tile = ASCII_TILE + code - 32;
      write(String.fromCharCode(code), tile);
      paint.setTransform(1, 0, 0, 1, 0, 0);
      const { data } = paint.getImageData((tile % TILES) * tileWidth, Math.floor(tile / TILES) * tileHeight, tileWidth, tileHeight);
      let sum = 0;
      for (let i = 3; i < data.length; i += 4) sum += data[i] ?? 0;
      inks.push([code, sum]);
    }
    inks.sort((a, b) => a[1] - b[1]);
    const most = inks.at(-1)?.[1] ?? 1;
    const levels: number[] = [];
    for (let level = 0; level < RAMP_LEVELS; level++) {
      const want = (most * level) / (RAMP_LEVELS - 1);
      const best = inks.reduce((near, item) => (Math.abs(item[1] - want) < Math.abs(near[1] - want) ? item : near));
      if (levels.at(-1) !== best[0]) levels.push(best[0]);
    }
    const levelTiles = levels.map((code, index) => {
      write(String.fromCharCode(code), RAMP_TILE + index);
      return RAMP_TILE + index + 1;
    });
    paint.setTransform(1, 0, 0, 1, 0, 0);
    return { pixels: paint.getImageData(0, 0, atlas.width, atlas.height), ramp: levelTiles };
  };
  const buildAtlas = (ratio: number): void => {
    const key = `${ratio}|${k}|${font}|${document.fonts.status}`;
    const atlas = atlases.get(key) ?? makeAtlas(ratio);
    if (atlas === null) return;
    atlases.delete(key);
    atlases.set(key, atlas);
    for (const old of [...atlases.keys()].slice(0, -mostAtlases)) atlases.delete(old);
    ramp = atlas.ramp;
    gl.bindTexture(gl.TEXTURE_2D, atlasTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas.pixels);
  };
  const uploadSheet = (): void => {
    if (!usesVideo || video === undefined) return;
    const sheet = sheetPixels.get(video.src) ?? (sheetImage !== null && sheetImage.complete && sheetImage.naturalWidth > 0 ? readSheet(sheetImage) : null);
    if (sheet === null) return;
    sheetPixels.set(video.src, sheet);
    gl.bindTexture(gl.TEXTURE_2D, sheetTexture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, sheet.width, sheet.height, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, sheet.data);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    sheetReady = true;
  };
  const setup = (): void => {
    if (waves) field = compile(waveField(look));
    else if (look === 'video') field = compile(VIDEO_FIELD);
    else field = null;
    draw = compile(DRAW);
    quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    fieldTexture = texture(gl.NEAREST);
    atlasTexture = texture(gl.LINEAR);
    sheetTexture = usesVideo ? texture(gl.LINEAR) : null;
    sheetReady = false;
    uploadSheet();
    frame = gl.createFramebuffer();
    width = 0;
  };
  const scaleOf = (): number => Math.max(0.25, Math.min(width / 866, height / 734));
  const resize = (): boolean => {
    const box = canvas.getBoundingClientRect();
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w < 1 || h < 1 || box.width < 1) return false;
    const device = (box.width / w) * (window.devicePixelRatio || 1);
    if (w === width && h === height && device === pixels) return true;
    const regrid = Math.ceil(w / cellSize[0]) !== cols || Math.ceil(h / cellSize[1]) !== rows || grid === null;
    width = w;
    height = h;
    pixels = device;
    full = pixelsOf(canvas, device);
    surface.size(...full);
    cols = Math.ceil(w / cellSize[0]);
    rows = Math.ceil(h / cellSize[1]);
    gl.bindTexture(gl.TEXTURE_2D, fieldTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fieldTexture, 0);
    buildAtlas(Math.max(2, device));
    if (maker !== undefined && regrid) {
      const made: Grid = { cols, rows, cell: cellSize, scale: scaleOf(), data: new Uint8ClampedArray(cols * rows * 4), ramp, glyph: (char) => ASCII_TILE + char.charCodeAt(0) - 32 + 1 };
      grid = made;
      scene = maker(made);
    }
    return true;
  };
  const bind = (target: Program): void => {
    gl.useProgram(target.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  };
  const bindVideo = (target: Program, start: number): void => {
    if (video === undefined) return;
    const index = Math.floor(Math.max(0, clock - start) * video.fps) % video.frames;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, sheetTexture);
    gl.uniform1i(uniform(target, 'sheet'), 2);
    gl.uniform4f(uniform(target, 'frameBox'), (index % video.cols) / video.cols, Math.floor(index / video.cols) / video.rows, 1 / video.cols, 1 / video.rows);
    gl.uniform4fv(uniform(target, 'videoRect'), videoRect(width, height, fit, video));
    gl.uniform1f(uniform(target, 'rampSize'), ramp.length);
    gl.activeTexture(gl.TEXTURE0);
  };
  const renderField = (dt: number): void => {
    if (scene !== null && grid !== null) {
      scene.step(clock, dt);
      gl.bindTexture(gl.TEXTURE_2D, fieldTexture);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, cols, rows, gl.RGBA, gl.UNSIGNED_BYTE, grid.data);
      return;
    }
    if (field === null) return;
    bind(field);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.viewport(0, 0, cols, rows);
    gl.uniform2f(uniform(field, 'cell'), cellSize[0], cellSize[1]);
    if (look === 'video') {
      gl.uniform1f(uniform(field, 'dim'), sheetReady ? dim : 0);
      bindVideo(field, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      return;
    }
    for (const drop of endDrops(drops, clock, life)) baseBoost += boostOf(drop, clock);
    const data = new Float32Array(MAX_DROPS * 4);
    drops.forEach((drop, slot) => drop !== null && data.set(drop, slot * 4));
    const phase = drops.reduce((sum, drop) => sum + (drop === null ? 0 : boostOf(drop, clock)), clock + baseBoost);
    gl.uniform1f(uniform(field, 'time'), clock);
    gl.uniform1f(uniform(field, 'phase'), phase);
    gl.uniform1f(uniform(field, 'scale'), scaleOf());
    gl.uniform1i(uniform(field, 'count'), drops.findLastIndex((drop) => drop !== null) + 1);
    gl.uniform4fv(uniform(field, 'drops[0]'), data);
    if (look === 'whiplash') bindVideo(field, Math.max(0, ...drops.map((drop) => drop?.[2] ?? 0)));
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  };
  const render = (dt = 0): void => {
    if (lost || draw === null || surface.behind(() => render()) || !resize()) return;
    renderField(dt);
    bind(draw);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, ...full);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, fieldTexture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, atlasTexture);
    gl.uniform1i(uniform(draw, 'field'), 0);
    gl.uniform1i(uniform(draw, 'atlas'), 1);
    gl.uniform2f(uniform(draw, 'res'), ...full);
    gl.uniform2f(uniform(draw, 'size'), width, height);
    gl.uniform2f(uniform(draw, 'grid'), cols, rows);
    gl.uniform2f(uniform(draw, 'cell'), cellSize[0], cellSize[1]);
    gl.uniform1f(uniform(draw, 'time'), clock);
    gl.uniform3fv(uniform(draw, 'bg'), background);
    gl.uniform3fv(uniform(draw, 'acc'), accent);
    gl.uniform1f(uniform(draw, 'litPeak'), LIT_PEAK);
    gl.uniform1f(uniform(draw, 'grayPeak'), scene?.gray ?? (look === 'video' ? VIDEO_GRAY : GRAY_PEAK));
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  };
  const rest = (): number => (look === 'video' ? (video?.fps ?? REST_FPS) : (scene?.fps ?? REST_FPS));
  const showing = (): boolean => shown && seen && !document.hidden;
  const moving = (): boolean => showing() && !reduce.matches && !lost;
  const busy = (): boolean => (scene !== null ? scene.busy(clock) : drops.some((drop) => drop !== null && clock - drop[2] < life));
  const halt = (): void => {
    if (raf !== 0) cancelAnimationFrame(raf);
    calm?.();
    raf = 0;
    calm = null;
  };
  const tick = (now: number): void => {
    raf = 0;
    if (!moving()) return halt();
    if (busy() && now - lastDraw < 1000 / BUSY_FPS - 2) {
      halt();
      raf = requestAnimationFrame(tick);
      return;
    }
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    clock += dt;
    last = now;
    lastDraw = now;
    render(dt);
    if (busy()) {
      halt();
      raf = requestAnimationFrame(tick);
    } else if (!still) calm ??= onFrame(tick, 1000 / rest());
  };
  const dropAt = (x: number, y: number): boolean => {
    const box = canvas.getBoundingClientRect();
    if (lost || draw === null || look === 'video' || box.width < 1 || box.height < 1 || !resize()) return false;
    const px = ((x - box.left) * width) / box.width;
    const py = ((y - box.top) * height) / box.height;
    if (scene !== null) {
      scene.press(px / cellSize[0], py / cellSize[1], clock);
      return true;
    }
    const slot = freeSlot(drops);
    const old = drops[slot] ?? null;
    if (old !== null) baseBoost += boostOf(old, clock);
    drops[slot] = [px, py, clock, 1];
    return true;
  };
  const run = (): void => {
    halt();
    if (pending && moving()) {
      const box = canvas.getBoundingClientRect();
      if (dropAt(box.left + box.width / 2, box.top + box.height / 2)) pending = false;
    }
    if (!moving() || (still && !busy())) {
      if (showing()) render();
      return;
    }
    last = performance.now();
    raf = requestAnimationFrame(tick);
  };
  const wake = (): void => {
    if (raf === 0) run();
  };
  const aim = (event: PointerEvent): void => {
    const box = canvas.getBoundingClientRect();
    if (scene?.hold === undefined || box.width < 1 || box.height < 1) return;
    holding = true;
    scene.hold(((event.clientX - box.left) * width) / box.width / cellSize[0], ((event.clientY - box.top) * height) / box.height / cellSize[1], clock);
  };
  const release = (): void => {
    if (!holding) return;
    holding = false;
    scene?.hold?.(Number.NaN, Number.NaN, clock);
  };
  const press = (event: PointerEvent): void => {
    if (still || event.button !== 0 || !moving()) return;
    if (event.target instanceof Element && event.target.closest(CONTROLS) !== null) return;
    if (!dropAt(event.clientX, event.clientY)) return;
    aim(event);
    wake();
  };
  const hover = (event: PointerEvent): void => {
    if (event.type === 'pointerleave' || (event.buttons & 1) === 0) release();
    else if (holding) aim(event);
    if (still || scene?.point === undefined || !moving()) return;
    const box = canvas.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) return;
    const inside = event.type !== 'pointerleave';
    scene.point(inside ? ((event.clientX - box.left) * width) / box.width / cellSize[0] : Number.NaN, inside ? ((event.clientY - box.top) * height) / box.height / cellSize[1] : Number.NaN, clock);
    wake();
  };
  const ringFromTarget = (event: Event): void => {
    if (!moving() || !(event.target instanceof Element)) return;
    const box = event.target.getBoundingClientRect();
    if (dropAt(box.left + box.width / 2, box.top + box.height / 2)) wake();
  };
  const lose = (event: Event): void => {
    event.preventDefault();
    lost = true;
    halt();
  };
  const restore = (): void => {
    lost = false;
    grid = null;
    setup();
    run();
  };
  const loaded = (): void => {
    if (lost) return;
    uploadSheet();
    if (raf === 0 && calm === null && showing()) run();
  };
  const sized = new ResizeObserver(() => {
    if (raf === 0 && calm === null && !lost && showing()) render();
  });
  const view = new IntersectionObserver((entries) => {
    const entry = entries.at(-1);
    if (entry === undefined || entry.isIntersecting === seen) return;
    seen = entry.isIntersecting;
    run();
  });
  const stopShown = onShown?.((value) => {
    shown = value;
    run();
  });
  try {
    setup();
  } catch {
    stopShown?.();
    return () => {};
  }
  sized.observe(canvas);
  view.observe(canvas);
  host.addEventListener('pointerdown', press);
  host.addEventListener('pointermove', hover);
  host.addEventListener('pointerleave', hover);
  host.addEventListener('pointercancel', release);
  window.addEventListener('pointerup', release);
  window.addEventListener('blur', release);
  document.addEventListener('visibilitychange', release);
  host.addEventListener(ringEvent, ringFromTarget);
  document.addEventListener('visibilitychange', run);
  reduce.addEventListener('change', run);
  canvas.addEventListener('webglcontextlost', lose);
  canvas.addEventListener('webglcontextrestored', restore);
  if (sheetImage !== null && video !== undefined) {
    sheetImage.addEventListener('load', loaded);
    sheetImage.src = video.src;
  }
  run();
  return () => {
    halt();
    sized.disconnect();
    view.disconnect();
    stopShown?.();
    host.removeEventListener('pointerdown', press);
    host.removeEventListener('pointermove', hover);
    host.removeEventListener('pointerleave', hover);
    host.removeEventListener('pointercancel', release);
    window.removeEventListener('pointerup', release);
    window.removeEventListener('blur', release);
    document.removeEventListener('visibilitychange', release);
    host.removeEventListener(ringEvent, ringFromTarget);
    document.removeEventListener('visibilitychange', run);
    reduce.removeEventListener('change', run);
    canvas.removeEventListener('webglcontextlost', lose);
    canvas.removeEventListener('webglcontextrestored', restore);
    sheetImage?.removeEventListener('load', loaded);
    surface.end();
  };
}
