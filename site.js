'use strict';

const $ = (query, root = document) => root.querySelector(query);
const $$ = (query, root = document) => [...root.querySelectorAll(query)];
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
const two = number => String(number).padStart(2, '0');
const indexText = (index, count) => two(index + 1) + ' / ' + two(count);

// The round p expands into the name, then returns to its spot in the header.
const html = document.documentElement;
const site = $('.site');
const lockup = $('.lockup');
const intro = $('#opening');
const headerMark = $('.wordmark');
const timings = { still: 440, spell: 990, hold: 580, dock: 790 };
const ease = 'cubic-bezier(.72,0,.18,1)';
let animations = [];
let playing = false;
let replaying = false;
let cycle = 0;

function finishIntro() {
  if (!playing && !html.classList.contains('opening')) return;
  ++cycle;
  playing = false;
  clearTimeout(window.openingFallback);
  html.classList.remove('opening');
  site.inert = false;
  animations.forEach(a => a.cancel());
  animations = [];
  if (intro.contains(document.activeElement) || replaying) headerMark.focus({preventScroll:true});
  replaying = false;
}

async function playIntro(manual = false) {
  if (playing) return;
  if (!manual && !html.classList.contains('opening')) return;
  const token = ++cycle;
  playing = true;
  replaying = manual;
  if (manual) {
    html.classList.add('opening');
  }
  window.scrollTo({top:0,behavior:'instant'});
  site.inert = true;
  clearTimeout(window.openingFallback);
  window.openingFallback = setTimeout(finishIntro, 5600);
  function animate(node, frames, options) {
    const anim = node.animate(frames, {fill:'both',...options});
    animations.push(anim);
    return anim;
  }
  try {
    await Promise.all($$('img', lockup).map(img => img.decode()));
    if (token !== cycle) return;
    const {still,spell,hold,dock} = timings;
    const start = 'translate(-50%, -50%) translateX(34.02061856%)';
    const center = 'translate(-50%, -50%) translateX(0%)';
    const unroll = {duration:spell,delay:still,easing:ease};
    animate(lockup,[{transform:start},{transform:center}],unroll);
    const reveal = animate($('.letters img'),[{transform:'translateX(-101%)'},{transform:'translateX(0)'}],unroll);
    await reveal.finished;
    if (token !== cycle) return;
    const box = lockup.getBoundingClientRect();
    const target = headerMark.getBoundingClientRect();
    const p = $('.p',lockup).getBoundingClientRect();
    const scale = target.width / p.width;
    const dx = target.left + target.width/2 - (box.left + box.width/2) + scale*(box.width-p.width)/2;
    const dy = target.top + target.height/2 - (box.top + box.height/2);
    const dest = 'translate(-50%, -50%) translate('+dx+'px,'+dy+'px) scale('+scale+')';
    const flight = animate(lockup,[
      {transform:'translate(-50%, -50%) translate(0px,0px) scale(1)'},
      {transform:dest}
    ], {delay:hold,duration:dock,easing:'cubic-bezier(.68,0,.18,1)'});
    animate($('.letters img'),[{transform:'translateX(0)'},{transform:'translateX(-101%)'}],
      {delay:hold,duration:dock*.72,easing:ease});
    animate($('.skip'), [{opacity:1},{opacity:0}], {delay:hold,duration:180});
    animate($('.wash'), [{opacity:1},{opacity:0}], {delay:hold+240,duration:dock-240,easing:'ease-in-out'});
    for (const [el,offset] of [[$('.intro-copy'),0],[$('.showcase'),65]]) {
      animate(el, [{transform:'translateY(16px)',opacity:0},{transform:'translateY(0)',opacity:1}],
        {delay:hold+200+offset,duration:dock-200-offset,easing:'cubic-bezier(.17,.68,.21,1)'});
    }
    await flight.finished;
  } catch (e) {
    if (e.name !== 'AbortError') console.warn('Opening skipped.', e);
  } finally {
    if (token === cycle) finishIntro();
  }
}
$('.skip').onclick = finishIntro;
$('#replay').onclick = () => playIntro(true);
// Phone browsers also fire resize at page load. The opening is positioned
// proportionally until the final move to the measured header position.
window.addEventListener('resize', () => {
  if (playing && animations.length > 2) finishIntro();
});
window.addEventListener('pagehide',finishIntro);
reduced.addEventListener('change',finishIntro);
playIntro();

// Portfolio content. Each frame is [image, caption, short description, optional PDF page].
// PDF page references include the cover sheet.
const projects = {
  reader:{
    name:'BioFET Reader', category:'H2OM · Mixed-Signal Design', cover:'finaltop.png', page:2,
    line:'A two-channel reader for sub-microampere sensor currents.',
    intro:'I joined H2OM after the first biosensor was built. I designed the subsequent board revisions, using bench measurements to guide changes to the analog front end.',
    frames:[
      ['finaltop.png','V3 · Integrated Reader','Current hardware, awaiting testing. The four-layer PCB combines two sensing channels, Bluetooth Low Energy and battery management.',3],
      ['v0.png','Original Hardware','The starting hardware used long, crossing wires. I did not design this board.'],
      ['v1.png','V1.0 · Interconnect','I moved the connectors closer to the hardware they served to shorten the wiring.'],
      ['v105.png','V1.05 · Isolation','I found leakage between sensor signals during testing. Rerouting the sensitive traces eliminated it.'],
      ['v11.png','V1.1 · External ADC','I added an external ADC. RMS drain-voltage linearity error fell from 0.602 to 0.201 mV.'],
      ['v15.png','V1.15 · Current Sensing','I replaced the shunt readout with a transimpedance amplifier to measure small changes in sensor current.'],
      ['v2.png','V2 · Dual Channels','I swept both drain channels at eight gate settings. With the cartridge socket empty, the voltage readback stayed within 29 mV of the setpoints.']
    ]
  },
  modules:{
    name:'RF Front End',category:'Pinetree Signal · RF Design',cover:'cadM01.png',page:6,
    line:'Ten standalone boards for a 5.8 GHz radar.',
    intro:'I split the radar front end into ten boards so I could test each stage independently. I wrote Python scripts to generate the KiCad layouts and compare the Gerber files with the copper geometry used in simulation. The boards are in development.',
    frames:[
      ['cadM01.png','M01 · Circulator','Routes transmit power to the antenna and passes the received signal to the receiver.'],
      ['cadM02.png','M02 · Quadrature Hybrid','Combines two receive paths into sum and null outputs using the X4C55K1-03S.'],
      ['cadM03.png','M03 · Transmit Filter','Selects the upper mixing product. I compared the feed geometry in HFSS and openEMS with matched loads at the filter pads.'],
      ['cadM04.png','M04 · Receive Filter','A bulk acoustic wave filter sits ahead of the low-noise amplifier. I checked the feed transitions across 5.78–5.82 GHz.'],
      ['cadM05.png','M05 · IF Filter','Selects the 140 MHz intermediate frequency. I compared 25 component variations in HFSS and tested an earlier matching network in openEMS.',7],
      ['cadM06.png','M06 · Upconverter','The LTC5576 mixes a 140 MHz input with the 5.66 GHz local oscillator.',7],
      ['cadM07.png','M07 · Receive Mixer','Converts 5.8 GHz to 140 MHz. Separate SMA connectors give access to the RF, local oscillator and intermediate frequency ports.',7],
      ['cadM08.png','M08 · Low-Noise Amplifier','I modelled how the input matching network and bias components affect the noise performance of the QPL9504.',8],
      ['cadM09.png','M09 · Transmit Gain','I used a 15-port model to sweep matching component values in Python without remeshing the PCB. I checked the signal path in openEMS and tracked mesh convergence in HFSS.',8],
      ['cadM10.png','M10 · Transmit Driver','I varied the assumed delay in the vendor test fixture to understand its effect on the predicted match.',8]
    ]
  },
  fixtures:{
    name:'RF Calibration Boards',category:'Pinetree Signal · Measurement',cover:'hybrid.png',page:4,
    line:'Bench measurements of hybrid couplers and circulators.',
    intro:'I designed and assembled the RF boards and companion calibration fixtures. I used a two-port vector network analyzer and processed the sweep data in Python.',
    frames:[
      ['hybrid.png','Quadrature Hybrid','With port 1 driven at 5.8 GHz, the two assemblies showed output imbalances of 0.36 and 0.50 dB. Phase separation was about 105°.'],
      ['standards-1.png','Hybrid Calibration Board','An open, two shorts, a load and a through line let me check the connector launches and compare calibration methods.'],
      ['labcirc.png','Circulator','I reversed the cables and measured each port pair under cable-end calibration. Mean forward loss ranged from 1.54 to 2.07 dB at 5.8 GHz.',5],
      ['standards-2.png','Circulator Calibration Board','I laid out open, short and load standards on the PCB and used a separate lab standard for the through connection.',5]
    ]
  },
  vco:{
    name:'Microwave Oscillator',category:'Carleton University · RF Design',cover:'vco.png',page:9,
    line:'A discrete Colpitts oscillator for a radar phase-locked loop.',
    intro:'I designed a voltage-controlled oscillator targeting 5.4 GHz. I used Keysight ADS Momentum to investigate the effect of trace lengths and grounding on the oscillator.',
    frames:[
      ['vco.png','Hand-Built Prototype','I assembled the oscillator by hand and measured its output on a spectrum analyzer.',10],
      ['theiterativeprocess.PNG','Iterative Design Progression','I tried several component placements to shorten the feedback path and bias traces.'],
      ['layout.PNG','Layout','I shortened the feedback paths and added ground stitching around the oscillator core.'],
      ['finalresults.PNG','Measured Spectrum','The measured peak was 6.785 GHz at −11.30 dBm. The frequency was 1.385 GHz above the design target.',10]
    ]
  }
};

const viewer = $('#detail');
let project,frame;
function showFrame(i) {
  const count = project.frames.length;
  frame = (i + count) % count;
  const [file,title,description,page=project.page] = project.frames[frame];
  $('#detail-image').src = 'assets/'+file;
  $('#detail-image').alt = title;
  $('#frame-title').textContent = title;
  $('#frame-text').textContent = description;
  $('#detail-index').textContent = indexText(frame,count);
  $('#detail-link').href = 'files/Prabh_Dhindsa_PCB_Portfolio.pdf#page='+page;
}
function openProject(key,i=0) {
  project = projects[key];
  $('#detail-title').textContent = project.name;
  $('#detail-type').textContent = project.category;
  $('#detail-intro').textContent = project.intro;
  showFrame(i);
  viewer.showModal();
  viewer.scrollTop = 0;
}
$('#dismiss').onclick = () => viewer.close();
viewer.addEventListener('click', e => { if(e.target === viewer) viewer.close(); });
$$('[data-frame]').forEach(b=>b.onclick=()=>showFrame(frame+Number(b.dataset.frame)));

Object.entries(projects).forEach(([key,info],i) => {
  const card = document.createElement('button');
  card.type='button';
  card.className='card';
  card.dataset.id=key;
  card.setAttribute('aria-haspopup','dialog');
  card.innerHTML = '<span class="photo"><img loading="lazy" alt=""><span class="mono"></span></span>'+
    '<span class="project-name"><span></span><svg aria-hidden="true"><use href="#out"/></svg></span><span class="project-desc"></span>';
  $('img',card).src = 'assets/'+info.cover;
  $('.mono',card).textContent = two(i+1);
  $('.project-name span',card).textContent = info.name;
  $('.project-desc',card).textContent = info.line;
  card.onclick = () => openProject(key);
  $('#projects').append(card);
});

function swipe(area,callback) {
  let start;
  area.addEventListener('pointerdown',e=>{ if(e.pointerType!=='mouse') start=[e.clientX,e.clientY]; });
  area.addEventListener('pointercancel',()=>{start=null;});
  area.addEventListener('pointerup',e=>{
    if(!start) return;
    const dx=e.clientX-start[0],dy=e.clientY-start[1];
    start=null;
    if(Math.abs(dx)>45 && Math.abs(dx)>Math.abs(dy)*1.5) {
      callback(dx>0?-1:1);
      const stop = ev => {ev.stopImmediatePropagation();ev.preventDefault();};
      area.addEventListener('click',stop,{capture:true,once:true});
      setTimeout(()=>area.removeEventListener('click',stop,true),320);
    }
  });
}
swipe($('.detail-stage'),step=>showFrame(frame+step));
const menu = $('.menu');
function toggleMenu(open){
  menu.setAttribute('aria-expanded',String(open));
  menu.setAttribute('aria-label',open?'Close Menu':'Open Menu');
  $('#mobile-menu').hidden=!open;
}
menu.onclick=()=>toggleMenu($('#mobile-menu').hidden);
document.addEventListener('click',e=>{ if(!menu.contains(e.target)) toggleMenu(false); });
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){
    if(playing) finishIntro();
    if(!$('#mobile-menu').hidden) {toggleMenu(false);menu.focus();}
  }
  const direction = e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0;
  if(!direction) return;
  if(viewer.open) showFrame(frame+direction);
});
