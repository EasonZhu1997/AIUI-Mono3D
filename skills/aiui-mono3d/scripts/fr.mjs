// Translate the two small templates before embedding the shared renderer.
const labels = {
  'lang="zh-CN"': 'lang="fr"',
  '单绿角色预览': 'Personnages en vert',
  '动作预览': 'Aperçu du mouvement',
  '原地跑步示范': 'Course sur place',
  '暂停': 'Pause', '播放': 'Lire', '视角': 'Angle', '回正': 'Centrer',
  '角色画风': 'Personnages', '选择画风': 'Choisir un style',
  '接入现有画布': 'Intégrer à Canvas', '复制代码': 'Copier le code',
  '将 mono3d-runner.js 和 LICENSE 放进项目。独立眼镜示例位于 app 目录。浏览器只预览画风，帧率请在眼镜上测量。':
    'Copiez mono3d-runner.js et LICENSE dans votre projet. La démo pour lunettes se trouve dans app. Vérifiez le style ici et mesurez la cadence sur les lunettes.',
  '在现有绘制回调中调用，seconds 为经过的秒数': 'Dans la boucle de dessin, seconds représente le temps écoulé en secondes',
  '已复制': 'Copié', '已选中，请复制': 'Texte sélectionné, copiez-le',
  '单击切换角色': 'Touchez pour changer de personnage',
}
export function localize(template) {
  for (const [source, target] of Object.entries(labels)) template = template.replaceAll(source, target)
  return template
}
