// Excalidraw añade como respaldo de fuentes un CDN (esm.sh): se apunta a la copia local para que no salga ninguna petición.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
const dir = new URL('../public/pizarra/', import.meta.url);
let n = 0;
for (const f of readdirSync(new URL('chunks/', dir))) {
  const u = new URL('chunks/' + f, dir), s = readFileSync(u, 'utf8');
  const t = s.replace(/`https:\/\/esm\.sh\/\$\{.*?\}\/dist\/prod\/`/g, 'location.origin+"/pizarra/"');
  if (t !== s) { writeFileSync(u, t); n++; }
}
if (!n) { console.error('despues.mjs: no se encontró la URL de respaldo; ¿cambió Excalidraw?'); process.exit(1); }

// El español de Excalidraw no trae los textos de la búsqueda (salía «Find on canvas»): se añaden al idioma compilado.
const ES = { title: 'Buscar en el lienzo', noMatch: 'No hay coincidencias…', singleResult: 'resultado', multipleResults: 'resultados', placeholder: 'Buscar texto en el lienzo…' };
const es = readdirSync(new URL('chunks/', dir)).filter((f) => /^es-ES-.*\.js$/.test(f));
if (es.length !== 1) { console.error('despues.mjs: no encuentro un único idioma es-ES; ¿cambió Excalidraw?'); process.exit(1); }
const ue = new URL('chunks/' + es[0], dir), se = readFileSync(ue, 'utf8');
if (se.split('export{').length !== 2 || se.includes(' as search')) { console.error('despues.mjs: el idioma es-ES no tiene la forma esperada; ¿cambió Excalidraw?'); process.exit(1); }
writeFileSync(ue, se.replace('export{', `var nimboBuscar=${JSON.stringify(ES)};export{nimboBuscar as search,`));

// Sin el filtro oscuro del lienzo (pizarra.css), el filtro contrario que Excalidraw pone a las imágenes en oscuro las dejaría en negativo: se anula.
const INV = '"invert(100%) hue-rotate(180deg) saturate(1.25)"';
let m = 0;
for (const f of readdirSync(new URL('chunks/', dir))) {
  const u = new URL('chunks/' + f, dir), s = readFileSync(u, 'utf8');
  if (s.includes(INV)) { writeFileSync(u, s.replaceAll(INV, '"none"')); m++; }
}
if (!m) { console.error('despues.mjs: no encuentro el filtro de imágenes del modo oscuro; ¿cambió Excalidraw?'); process.exit(1); }

// Color del texto en el modo oscuro de Nimbo (main.jsx, nimboTinta): la tinta negra se queda negra dentro de una forma con relleno claro.
const TXT = /([\w$]+)\.font=([\w$]+)\(([\w$]+)\),\1\.fillStyle=\3\.strokeColor,\1\.textAlign=\3\.textAlign/g;
let q = 0;
for (const f of readdirSync(new URL('chunks/', dir))) {
  const u = new URL('chunks/' + f, dir), s = readFileSync(u, 'utf8');
  const t = s.replace(TXT, (_, c, fn, e) => `${c}.font=${fn}(${e}),${c}.fillStyle=globalThis.nimboTinta?.(${e})??${e}.strokeColor,${c}.textAlign=${e}.textAlign`);
  if (t !== s) { writeFileSync(u, t); q++; }
}
if (!q) { console.error('despues.mjs: no encuentro dónde se pinta el color del texto; ¿cambió Excalidraw?'); process.exit(1); }

// Línea siempre limpia: el trazo «a mano» de Excalidraw (rugosidad Artista/Caricaturista) se pinta dos veces con temblor y, con mucho
// zoom, parecía un borde grueso con relieve. Se pinta con rugosidad 0 (Arquitecto) sin tocar los archivos; pizarra.css quita el selector.
const RUG = /hachureGap:([\w$]+)\.strokeWidth\*4,roughness:[\w$]+\(\1\),stroke:\1\.strokeColor/g;
let r = 0;
for (const f of readdirSync(new URL('chunks/', dir))) {
  const u = new URL('chunks/' + f, dir), s = readFileSync(u, 'utf8');
  const t = s.replace(RUG, (_, e) => `hachureGap:${e}.strokeWidth*4,roughness:0,stroke:${e}.strokeColor`);
  if (t !== s) { writeFileSync(u, t); r++; }
}
if (!r) { console.error('despues.mjs: no encuentro la rugosidad del trazo; ¿cambió Excalidraw?'); process.exit(1); }

// Discontinua y punteada: Excalidraw les suma 0,5 al grosor y con el grosor exacto (main.jsx) no bajaban de ahí. Desde 1 quedan igual.
const DIS = /strokeWidth:([\w$]+)\.strokeStyle!=="solid"\?\1\.strokeWidth\+\.5:/g;
let w = 0;
for (const f of readdirSync(new URL('chunks/', dir))) {
  const u = new URL('chunks/' + f, dir), s = readFileSync(u, 'utf8');
  const t = s.replace(DIS, (_, e) => `strokeWidth:${e}.strokeStyle!=="solid"?${e}.strokeWidth+Math.min(.5,${e}.strokeWidth/2):`);
  if (t !== s) { writeFileSync(u, t); w++; }
}
if (!w) { console.error('despues.mjs: no encuentro el grosor de las líneas discontinuas; ¿cambió Excalidraw?'); process.exit(1); }

// Fotos HEIC (iPhone): Excalidraw las acepta como imagen y, al recibirlas (pegar, soltar o elegir), las pasa a JPEG (main.jsx, nimboHeic).
const IMG = 'jfif:"image/jfif"}', ENT = /([\w$]+\(this,"initializeImage",async\(\{imageFile:([\w$]+),[^)]*\)=>\{|[\w$]+\(this,"setImagePreviewCursor",async ([\w$]+)=>\{)/g;
let h = 0, k = 0;
for (const f of readdirSync(new URL('chunks/', dir))) {
  const u = new URL('chunks/' + f, dir), s = readFileSync(u, 'utf8');
  if (s.includes(IMG)) { writeFileSync(u, s.replaceAll(IMG, 'jfif:"image/jfif",heic:"image/heic",heif:"image/heif"}')); h++; }
}
const um = new URL('main.js', dir), sm = readFileSync(um, 'utf8');
const tm = sm.replace(ENT, (t, _, a, b) => { k++; const v = a || b; return `${t}${v}=await globalThis.nimboHeic?.(${v})??${v};`; });
if (!h || k !== 2) { console.error('despues.mjs: no encuentro dónde recibe Excalidraw las imágenes; ¿cambió Excalidraw?'); process.exit(1); }
// Varias fotos con el botón de imagen: el selector se abre con «multiple» y la lista va a main.jsx (nimboFotos), que suelta cada una.
const SEL = /(\{clientX:([\w$]+),clientY:([\w$]+)\},this\.state\),[\w$]+=await )([\w$]+)\(\{description:"Image",extensions:(Object\.keys\([\w$]+\))\}\)/g;
let v = 0;
const tv = tm.replace(SEL, (_, pre, cx, cy, abrir, ext) => { v++; return `${pre}globalThis.nimboFotos(await ${abrir}({description:"Image",extensions:${ext},multiple:!0}),${cx},${cy})`; });
if (v !== 1) { console.error('despues.mjs: no encuentro el selector del botón de imagen; ¿cambió Excalidraw?'); process.exit(1); }
writeFileSync(um, tv);

// Lápiz con trazo normal: Excalidraw lo pinta como tinta (4,25 veces el grosor y más fino o más gordo según la velocidad) y rellena con
// el color de fondo lo que se cierra; las letras pequeñas salían como manchas. Aquí: grosor constante igual al número elegido y sin relleno.
// El borrador de Excalidraw no se usa: main.jsx lo sustituye por la goma de Nimbo.
const LAPIZ = [
  [/size:([\w$]+)\.strokeWidth\*4\.25,thinning:\.6,/g, (_, e) => `size:${e}.strokeWidth,thinning:0,`],
  [/case"line":case"freedraw":return ([^;]*?),([\w$]+);case"arrow":return \2;/g, (_, r, a) => `case"freedraw":return ${a};case"line":return ${r},${a};case"arrow":return ${a};`],
];
for (const [re, f] of LAPIZ) {
  let n = 0;
  for (const nom of readdirSync(new URL('chunks/', dir))) {
    const u = new URL('chunks/' + nom, dir), s = readFileSync(u, 'utf8');
    const t = s.replace(re, (...m) => { n++; return f(...m); });
    if (t !== s) writeFileSync(u, t);
  }
  if (!n) { console.error('despues.mjs: no encuentro cómo pinta el lápiz Excalidraw; ¿cambió Excalidraw?'); process.exit(1); }
}
