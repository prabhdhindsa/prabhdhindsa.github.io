'use strict';

// Local KiCad exports. Each model is fetched once, on first use. The small
// script wrapper lets the same viewer work over HTTPS and directly from disk.
(() => {
const boards = [
  {model:'h2om', title:'H2OM V3 Reader', file:'finaltop.png', project:'reader', frame:0},
  {model:'M07', title:'5.8 GHz Receive Mixer', file:'cadM07.png', project:'modules', frame:6},
  {model:'M01', title:'5.8 GHz Circulator', file:'cadM01.png', project:'modules', frame:0}
];
const stage = $('.board-view');
const canvas = $('canvas', stage);
const still = $('.feature', stage);
const orbit = $('.orbit');
const models = new Map();
let selected = 0, generation = 0, renderer, ready = false;

function loadMesh(name) {
  if (!models.has(name)) {
    const request = new Promise((resolve,reject) => {
      const script = document.createElement('script');
      script.src = 'assets/models/'+name+'.js';
      script.onerror = () => {script.remove(); reject(Error('Unable to load '+name));};
      script.onload = () => {
        const mesh = script.dataset.mesh;
        script.remove();
        resolve(mesh);
      };
      document.head.append(script);
    }).then(async encoded => {
      const binary = atob(encoded);
      const bytes = new Uint8Array(binary.length);
      for (let i=0;i<bytes.length;i++) bytes[i] = binary.charCodeAt(i);
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Response(stream).arrayBuffer();
    });
    models.set(name,request);
    request.catch(()=>models.delete(name));
  }
  return models.get(name);
}

// A single indexed mesh per board. Light-space depth supplies contact shadows
// under the components. The canvas only repaints when its pose or size changes.
function createRenderer() {
  const gl = canvas.getContext('webgl2',{alpha:true,antialias:true,powerPreference:'low-power'});
  if (!gl) return null;
  const vertex = `#version 300 es
    layout(location=0) in vec3 pos;
    layout(location=1) in vec3 normal;
    layout(location=2) in vec4 color;
    uniform mat3 rotation;
    uniform vec2 scale;
    uniform bool depthPass;
    out vec3 N, P, shadowCoord;
    out vec4 material;
    void main(){
      P = rotation * pos;
      N = rotation * normal;
      material = color;
      vec3 lightZ=normalize(vec3(-.47,.56,1.));
      vec3 lightX=normalize(vec3(1.,0.,.47));
      vec3 lightY=cross(lightZ,lightX);
      vec3 L=vec3(dot(P,lightX),dot(P,lightY),-dot(P,lightZ))*.68;
      shadowCoord=L*.5+.5;
      gl_Position=depthPass?vec4(L,1.):vec4(P.xy*scale,-P.z*.68,1.);
    }`;
  const fragment = `#version 300 es
    precision highp float;
    precision highp sampler2DShadow;
    uniform sampler2DShadow shadow;
    in vec3 N,P,shadowCoord;
    in vec4 material;
    out vec4 frag;
    void main(){
      vec3 n=normalize(N);
      if(n.z<0.) n=-n;
      vec3 key=normalize(vec3(-.47,.56,1.));
      float ndl=max(0.,dot(n,key));
      float bias=.00087+.0008*(1.-ndl);
      float vis=0.;
      for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){
        vec2 tap=vec2(float(x),float(y))*.00061;
        vis+=texture(shadow,vec3(shadowCoord.xy+tap,shadowCoord.z-bias))/9.;
      }
      float soft=.53+.085*n.y+.15*max(0.,dot(n,normalize(vec3(1.,-.3,.32))));
      vec3 v=normalize(vec3(-.15*P.xy,1.));
      vec3 r=reflect(-v,n);
      float highlight=pow(max(0.,dot(n,normalize(key+v))),54.)*vis;
      float rim=pow(1.-abs(dot(n,v)),3.);
      float stripe=smoothstep(.68,1.,abs(dot(r,normalize(vec3(.75,.5,.22)))));
      vec3 c=material.rgb*(soft+.53*ndl*vis);
      c+=vec3(.045,.05,.056)*rim;
      c+=vec3(.75,.84,.95)*(.018+material.a*.48)*(stripe*.82+highlight*.63);
      frag=vec4(c,1.);
    }`;
  const shadowFragment = '#version 300 es\nprecision highp float; void main(){}';
  function compile(type,src) {
    const shader=gl.createShader(type);
    gl.shaderSource(shader,src);
    gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
    return shader;
  }
  function program(frag) {
    const p=gl.createProgram();
    gl.attachShader(p,compile(gl.VERTEX_SHADER,vertex));
    gl.attachShader(p,compile(gl.FRAGMENT_SHADER,frag));
    gl.linkProgram(p);
    if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));
    const loc=key=>gl.getUniformLocation(p,key);
    return {p,rotation:loc('rotation'),scale:loc('scale'),depth:loc('depthPass')};
  }
  const main=program(fragment), depth=program(shadowFragment);
  const shadowSize=1536;
  const texture=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.DEPTH_COMPONENT24,shadowSize,shadowSize,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);
  for (const param of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])
    gl.texParameteri(gl.TEXTURE_2D,param,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_FUNC,gl.LEQUAL);
  const fbo=gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,texture,0);
  gl.drawBuffers([gl.NONE]);
  gl.readBuffer(gl.NONE);
  if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE) throw Error('Depth buffer unavailable');
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  const vertices=gl.createBuffer(),indices=gl.createBuffer();
  let count,extent;
  function setMesh(buf) {
    const n=new DataView(buf).getUint32(0,true);
    extent=new Float32Array(buf,4,3);
    const offset=(16+13*n+3)&~3;
    const faces=new Uint32Array(buf,offset);
    count=faces.length;
    gl.bindBuffer(gl.ARRAY_BUFFER,vertices);
    gl.bufferData(gl.ARRAY_BUFFER,new Uint8Array(buf,16,13*n),gl.STATIC_DRAW);
    gl.vertexAttribPointer(0,3,gl.SHORT,true,0,0);
    gl.vertexAttribPointer(1,3,gl.BYTE,true,0,6*n);
    gl.vertexAttribPointer(2,4,gl.UNSIGNED_BYTE,true,0,9*n);
    for(let i=0;i<3;i++)gl.enableVertexAttribArray(i);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,faces,gl.STATIC_DRAW);
  }
  function resize() {
    const ratio=Math.min(2.5,Math.max(2,window.devicePixelRatio||1),1800/Math.max(1,stage.clientWidth));
    const width=Math.round(stage.clientWidth*ratio),height=Math.round(stage.clientHeight*ratio);
    if(canvas.width!==width || canvas.height!==height){canvas.width=width; canvas.height=height;}
  }
  function draw(m) {
    if(!count || !canvas.width || !canvas.height) return;
    const aspect=canvas.width/canvas.height;
    const [x,y,z]=extent;
    // Keep the size constant as a board turns edge-on. Fit diagonal poses
    // into the viewer without clipping the corners or the connectors.
    const span=i=>x*Math.abs(m[i])+y*Math.abs(m[i+3])+z*Math.abs(m[i+6]);
    const size=Math.min(.913/x,.79/(y*aspect),.965/span(0),.90/(span(1)*aspect));
    function pass(prg,isDepth){
      gl.useProgram(prg.p);
      gl.uniformMatrix3fv(prg.rotation,false,m);
      gl.uniform1i(prg.depth,isDepth);
      gl.uniform2f(prg.scale,size,size*aspect);
      gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_INT,0);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
    gl.viewport(0,0,shadowSize,shadowSize);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    pass(depth,1);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.viewport(0,0,canvas.width,canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    pass(main,0);
  }
  return {setMesh,draw,resize};
}


// Unit quaternions let a user turn a board repeatedly in screen coordinates
// without restricting either axis or accumulating tilt errors.
const identity=[0,0,0,1];
let pose=identity, motion=0, drag=null, suppressClick=false;
function turn(q,dx,dy) {
  const length=Math.hypot(dx,dy);
  if(length===0) return q;
  const k=Math.sin(length/2)/length;
  const a=dy*k,b=dx*k,d=Math.cos(length/2);
  const [x,y,z,w]=q;
  return [d*x+a*w+b*z, d*y+b*w-a*z, d*z+a*y-b*x, d*w-a*x-b*y];
}
function paint(q){
  if(!ready) return;
  pose=q;
  const [x,y,z,w]=q;
  renderer.draw([
    1-2*(y*y+z*z), 2*(x*y+z*w), 2*(x*z-y*w),
    2*(x*y-z*w), 1-2*(x*x+z*z), 2*(y*z+x*w),
    2*(x*z+y*w), 2*(y*z-x*w), 1-2*(x*x+y*y)
  ]);
  const tilted=Math.abs(w)<.99995;
  if(orbit.classList.contains('reset')!==tilted){
    orbit.classList.toggle('reset',tilted);
    orbit.setAttribute('aria-label',tilted?'Reset Board to Front View':'Spin the Board');
    orbit.title=tilted?'Reset View':'Drag to Rotate or Click Here to Spin';
    $('use',orbit).setAttribute('href',tilted?'#replay-icon':'#orbit');
  }
}
function stop(){cancelAnimationFrame(motion);motion=0;}
function tween(duration,frame) {
  stop();
  const start=performance.now();
  function tick(t) {
    const f=Math.max(0,Math.min(1,(t-start)/duration));
    frame(f*f*(3-2*f));
    if(f<1)motion=requestAnimationFrame(tick);
  }
  motion=requestAnimationFrame(tick);
}
function reset(){
  stop();
  if(reduced.matches){paint(identity);return;}
  const [x,y,z,w]=pose;
  const sign=w<0?-1:1;
  const half=Math.acos(Math.min(1,Math.abs(w)));
  if(half<.0001){paint(identity);return;}
  tween(360,t=>{
    const s=sign*Math.sin(half*(1-t))/Math.sin(half);
    paint([x*s,y*s,z*s,Math.cos(half*(1-t))]);
  });
}
orbit.onclick=()=>{
  if(!ready)return;
  if(orbit.classList.contains('reset')){reset();return;}
  if(reduced.matches){paint(turn(identity,Math.PI,0));return;}
  // A full turn when the rotation icon is pressed. Never autoplay.
  tween(1550,t=>paint(t===1?identity:turn(identity,t*2*Math.PI,0)));
};
function coast(vx,vy) {
  const speed=Math.hypot(vx,vy);
  if(reduced.matches || speed<.0004)return;
  const limit=Math.min(1,.011/speed);
  const start=performance.now(), initial=pose;
  function next(t){
    const time=Math.max(0,t-start),distance=limit*160*(1-Math.exp(-time/160));
    paint(turn(initial,vx*distance,vy*distance));
    if(time<840)motion=requestAnimationFrame(next);
  }
  motion=requestAnimationFrame(next);
}
stage.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0)return;
  suppressClick=false;
  if(!ready)return;
  stop();
  stage.setPointerCapture(e.pointerId);
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,t:e.timeStamp,vx:0,vy:0};
});
stage.addEventListener('pointermove',e=>{
  if(!drag || drag.id!==e.pointerId)return;
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
  if(!suppressClick && Math.hypot(dx,dy)<4)return;
  suppressClick=true;
  stage.classList.add('dragging');
  const speed=Math.PI/(.68*stage.clientWidth);
  const dt=Math.max(5,e.timeStamp-drag.t);
  drag.vx=drag.vx*.4+.6*dx*speed/dt;
  drag.vy=drag.vy*.4+.6*dy*speed/dt;
  drag.x=e.clientX; drag.y=e.clientY; drag.t=e.timeStamp;
  paint(turn(pose,dx*speed,dy*speed));
});
function release(e){
  if(!drag || e.pointerId!==drag.id)return;
  if(e.type==='pointerup' && suppressClick && e.timeStamp-drag.t<70)coast(drag.vx,drag.vy);
  drag=null;
  stage.classList.remove('dragging');
}
for(const event of ['pointerup','pointercancel','lostpointercapture'])stage.addEventListener(event,release);
stage.onclick=e=>{
  if(suppressClick && e.detail){suppressClick=false;return;}
  const board=boards[selected];
  openProject(board.project,board.frame);
};
stage.addEventListener('keydown',e=>{
  if(!ready)return;
  const step=(e.shiftKey?45:15)*Math.PI/180;
  const directions={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowDown:[0,step],ArrowUp:[0,-step]};
  if(e.key==='Home'){e.preventDefault();reset();}
  if(!directions[e.key])return;
  e.preventDefault();
  stop();
  paint(turn(pose,...directions[e.key]));
});
function flatImage(){
  ready=false; stop(); drag=null;
  canvas.hidden=true;
  still.hidden=false;
  orbit.hidden=true;
  stage.classList.remove('ready','dragging');
  stage.removeAttribute('aria-describedby');
}
async function show(index){
  const token=++generation;
  flatImage();
  selected=(index+boards.length)%boards.length;
  const board=boards[selected];
  still.src='assets/'+board.file;
  stage.setAttribute('aria-label','View '+board.title+' Project');
  $('.counter').textContent=indexText(selected,boards.length);
  $('#board-name').textContent=board.title;
  if(!window.DecompressionStream)return;
  try{
    renderer ||= createRenderer();
    if(!renderer)return;
    const mesh=await loadMesh(board.model);
    if(token!==generation)return;
    renderer.setMesh(mesh);
    renderer.resize();
    ready=true;
    canvas.hidden=false;
    paint(identity);
    still.hidden=true;
    orbit.hidden=false;
    stage.classList.add('ready');
    stage.setAttribute('aria-describedby','rotate-help');
  }catch(error){
    if(token===generation)flatImage();
    console.warn('Displaying the KiCad top view.',error);
  }
}
$$('[data-step]').forEach(b=>{
  b.onclick=()=>show(selected+Number(b.dataset.step));
  b.onkeydown=e=>{
    if(e.key==='ArrowLeft'||e.key==='ArrowRight')show(selected+(e.key==='ArrowLeft'?-1:1));
  };
});
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();++generation;flatImage();});
canvas.addEventListener('webglcontextrestored',()=>{renderer=null;show(selected);});
new ResizeObserver(()=>{if(ready){renderer.resize();paint(pose);}}).observe(stage);
show(0);
})();
