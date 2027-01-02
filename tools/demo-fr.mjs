// Localized copies of the historical stand-alone pages. Preserve the original
// snapshots, binary data URIs, WebGL bundle logic and benchmark input files.
import {readFileSync, mkdirSync, writeFileSync} from 'node:fs'
import {join, dirname} from 'node:path'

const [dest,...rest]=process.argv.slice(2)
if(!dest?.trim()||rest.length)throw Error('npm run demo:fr -- <nouveau-dossier>')

const common={
  'lang="zh-CN"':'lang="fr"', '暂停':'Pause', '继续':'Reprendre', '回正':'Centrer',
}
const horse={
  '沉浸式观马 · 单绿 3D 引擎实测':'Le cheval en 3D · Mesures en vert monochrome',
  '马术大师':'Maître d’équitation', '单绿 3D 引擎':'Moteur 3D monochrome',
  '可拖动观察的三维马匹':'Cheval en 3D, faites glisser pour tourner',
  '沉浸式观马':'Observer le cheval',
  '拖动画面模拟转头。试着切换到马头，看它眨眼、转耳和轻轻点头。':'Faites glisser la vue pour simuler une rotation. Choisissez la tête pour voir bouger les yeux et les oreilles.',
  '全身':'Corps', '肩侧':'Épaule', '马头':'Tête', '马蹄':'Sabot', '采样精度':'Échantillonnage',
  '轻量':'Léger', '精细':'Fin', '个三角形':'triangles', '浏览器绘制':'Navigateur',
  '引擎耗时中位数':'Médiane', '深度与亮度缓冲':'Tampons',
  '本页在电脑浏览器直接运行 480 × 352 光栅化测试，包含连续的三维动作。眼镜端在同一视点保持静态姿势，转头时更新投影。此处数据无法代表真机性能。':
    'Rendu continu de 480 × 352 dans le navigateur. Les lunettes gardent la pose tant que la vue reste fixe et actualisent la projection à chaque rotation. Mesurez leur cadence séparément.',
  '马匹底模采用 Mint 提供的 Black Stallion Horse，按 CC0 授权。':'Modèle de base Black Stallion Horse de Mint, sous CC0.',
}
const lab={
  '录屏实验室':'Laboratoire vidéo', '同一段动作，三种画法':'Un mouvement, trois rendus',
  '拖动陀螺改变视角，双击回正。切换画法时，四个环的运动相位保持一致。':'Faites glisser pour tourner, double-cliquez pour recentrer. La phase des quatre anneaux reste identique entre les modes.',
  '单绿三维陀螺':'Anneaux en 3D monochrome', 'LIVE · LOCAL':'DIRECT · LOCAL',
  '绘制帧/秒':'Dessins/s', '耗时 P95':'Durée P95', '间隔 P95':'Intervalle P95',
  '绘制方式':'Rendu', '录屏优先':'Capture', '原生线段':'Traits natifs', '96 段':'96 segments',
  '轻量网格':'Maillage léger', '精细网格':'Maillage fin', '1,536 面':'1 536 triangles', '6,144 面':'6 144 triangles',
  '目标帧率':'Cadence', '自动 · 最高 40':'Auto · 40 max.', '固定 30':'30 fixes', '固定 60':'60 fixes',
  '视角':'Angle', '自动转头':'Rotation', '停止转头':'Arrêter', ' Hz 档':' Hz',
  '已复制本轮数据':'Résultats copiés', '复制本轮数据':'Copier les résultats', '本轮性能数据':'Résultats de la mesure',
  '无法写入剪贴板，已选中文本，请手动复制':'Copie automatique impossible. Copiez le texte sélectionné.',
  '浏览器绘制':'Rendu dans le navigateur', '绘制 ':'Cadence ', '帧/秒':'images/s',
  '当前浏览器的实测数据，仅统计绘制。未调用相机或录屏。':'Dessins locaux du navigateur, sans caméra ni enregistrement.',
  '马匹演示':'Voir le cheval',
  '直接投影环的中心线，按深度近似排序。适合骨架、细杆和环形装饰。':'L’axe des anneaux est projeté et trié par profondeur approximative. Utile pour les squelettes, tiges et anneaux.',
  '网格有完整深度测试。对比前后交叉的位置，观察环的遮挡和边缘。':'Le maillage teste la profondeur par pixel. Comparez les occultations et les bords aux croisements.',
}
const misa={
  '复古跑者':'Course rétro', '模型精度':'Finition', '复古':'Rétro', '柔光':'Doux',
  '显示风格':'Style', '原色':'Couleur', '桌面模拟镜片色调':'Teinte simulée', '单绿':'Vert', '漫画':'BD',
  'Misa 三维角色，左右拖动可旋转':'Misa en 3D, faites glisser pour tourner',
  '左转':'Gauche', '右转':'Droite', '站姿':'Debout', '慢跑':'Course', '快走':'Marche',
  '打招呼':'Salut', '自动转身':'Rotation',
}
const monkey={
  '拖动滑杆查看跟练动作。选「背面」可观察尾巴和步伐。漫画描边由预览页实时绘制，GLB 保留柔光模型和动作。':
    'Déplacez le curseur ou choisissez « Dos » pour voir la queue et les pas. Les contours sont calculés en direct. Le GLB contient le modèle en lumière douce et le mouvement.',
  'Rokid 小猴':'Singe Rokid', '背面与动态试镜':'Vues et mouvement', '漫画描边':'Contours',
  '柔光':'Lumière douce', '并排对比':'Côte à côte', '跟练视角':'Angle', '斜前':'Trois quarts', '背面':'Dos',
}
const characterLabels={
  '暂停':'Pause', '继续':'Reprendre', '播放':'Lire', '单绿版':'Vert', '原色版':'Couleur',
  '三角面':'triangles', '柔光':'Doux', '背面':'Dos', '描边':'Contours', '跟练':'Exercice',
  '正面':'Face', '侧面':'Profil',
}
function translate(source, words){
  for(const [key,value] of Object.entries({...words,...common}))source=source.replaceAll(key,value)
  return source
}
// The original esbuild bundle stores the visible labels as escaped Unicode.
// Only substitute complete, known labels. Leave other escapes and all code intact.
function characterText(source){
  return source.replace(/(?:\\u[0-9a-f]{4})+/gi, part=>{
    const key=JSON.parse('"'+part+'"')
    return characterLabels[key]??part
  })
}
const files={
  'demo.html':source=>translate(source,horse),
  'recording.html':source=>translate(source,lab),
  'recording.ink':source=>translate(source,{'准备中':'Préparation','已结束':'Terminé','加载失败':'Échec du chargement'}),
  'examples/characters/misa-v4/index.html':source=>translate(source,misa),
  'examples/characters/monkey-v3/index.html':source=>translate(source,monkey),
  'examples/characters/preview.js':characterText,
  'examples/characters/THREE-LICENSE.txt':null,
  'LICENSE':null,
}
mkdirSync(dest)
for(const [file,convert] of Object.entries(files)){
  const input=readFileSync(new URL('../'+file,import.meta.url),'utf8')
  const output=convert?convert(input):input
  if(convert&&/\p{Script=Han}/u.test(output))throw Error('Traduction incomplète dans '+file)
  const path=join(dest,file)
  mkdirSync(dirname(path),{recursive:true})
  writeFileSync(path,output,{flag:'wx'})
}
console.log('Ouvrez',join(dest,'recording.html'))
