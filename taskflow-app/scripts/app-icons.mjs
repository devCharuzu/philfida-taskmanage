// One original mark for the browser, adaptive Android masks and splash screen.
// Coordinates are relative to a 108-unit canvas. The outer circle is radius 33.
import { writeFileSync, mkdirSync } from 'node:fs'
import { chromium } from 'playwright'

const green = '#053E32'
const shapes = [
  ['#FFFFFF','M33,57 C25,37 47,34 63,28 Q66,27 66,31 C66,47 59,58 42,58 Q48,48 56,42 Q42,48 37,57 Q35,61 33,57 Z'],
  ['#FFC550','M32,64 Q34,60 38,63 L47,71 L74,43 Q78,39 81,43 Q84,46 80,50 L51,80 Q47,84 43,80 L32,70 Q29,67 32,64 Z'],
]
const base = 'android/app/src/main/res/'
function vector(name, size, legacy=false, monochrome=false) {
  const paths = shapes.map(([color,path]) =>
    '    <path android:fillColor="'+(monochrome?'#FFFFFF':color)+'" android:pathData="'+path+'"/>').join('\n')
  const back = legacy ? '    <path android:fillColor="'+green+'" android:pathData="M54,1 A53,53 0,1 0,54,107 A53,53 0,1 0,54,1"/>\n' : ''
  writeFileSync(base+name+'.xml','<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="'+size+'dp" android:height="'+size+'dp" android:viewportWidth="108" android:viewportHeight="108">\n'+back+paths+'\n</vector>\n')
}
vector('drawable/taskflow_mark',108)
vector('drawable/taskflow_mono',108,false,true)
vector('drawable/taskflow_splash',288)
for (const name of ['ic_launcher','ic_launcher_round']) {
  vector('mipmap/'+name,48,true)
  for (const api of [26,33]) {
    const dir=base+'mipmap-anydpi-v'+api
    mkdirSync(dir,{recursive:true})
    writeFileSync(dir+'/'+name+'.xml','<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'+
      '    <background android:drawable="@color/ic_launcher_background"/>\n'+
      '    <foreground android:drawable="@drawable/taskflow_mark"/>\n'+
      (api===33?'    <monochrome android:drawable="@drawable/taskflow_mono"/>\n':'')+'</adaptive-icon>\n')
  }
}
const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108">\n'+
  '<rect width="108" height="108" rx="24" fill="'+green+'"/>\n'+
  shapes.map(([color,path]) => '<path fill="'+color+'" d="'+path+'"/>').join('\n')+'\n</svg>\n'
writeFileSync('public/taskflow.svg',svg)
const browser=await chromium.launch({channel:'chrome'})
try {
  const page = await browser.newPage()
  await page.setContent('<style>body{margin:0}svg{display:block}</style>'+svg)
  for (const size of [192,512]) {
    await page.setViewportSize({width:size,height:size})
    await page.screenshot({path:'public/taskflow-'+size+'.png',omitBackground:true})
  }
} finally { await browser.close() }
