export const labels={
  zh:{
    language:'简体中文',locale:'zh-CN',title:'动作切换实验室',action:'选择动作',space:'太空伙伴',
    list:{Hello:'挥手',Jog:'小步快跑',Open:'无跳开合',March:'踏步摆臂',Target:'脚尖找灯',Knee:'交替提膝',Curl:'后勾腿',Easy:'慢踏收操'},
    next:'下一个',previous:'上一个',pause:'暂停',play:'继续',swipe:'滑动切换',tap:'轻点',
    target:'目标帧率',draws:'画布绘制',ready:'相邻动作预热',hit:'切入时已备好',unit:'帧',
    control:'调度方式',on:'自适应',off:'固定 60',failed:'加载失败',loading:'准备中',
    cue:'等预热完成后切换动作，再用固定 60 对比。',sub:'固定视角 · 单绿跟练',
    note:'自适应会在动作平缓、绘制有余量时从 40 逐步升到 60 FPS，并提前准备前后动作。固定 60 会关闭三项调度。画布绘制次数由当前浏览器测得，眼镜实显需另外测量。',
    key:'方向键切换动作，空格暂停或继续。',restart:'重新开始',demo:'动作预览',restartHint:'从 40 FPS 重新启动'
  },
  en:{
    language:'English',locale:'en',title:'Motion lab',action:'Choose a motion',space:'Space',
    list:{Hello:'Wave',Jog:'Jog',Open:'Step jacks',March:'March',Target:'Toe tap',Knee:'Knee lifts',Curl:'Heel curls',Easy:'Cool down'},
    next:'Next',previous:'Previous',pause:'Pause',play:'Resume',swipe:'Swipe to switch',tap:'Tap',
    target:'Target',draws:'Canvas draws',ready:'Neighbours ready',hit:'Ready at switch',unit:'frames',
    control:'Playback',on:'Adaptive',off:'Fixed 60',failed:'Load failed',loading:'Loading',
    cue:'Let the queue fill, switch motions, then compare with Fixed 60.',sub:'Fixed view · Green display',
    note:'Adaptive steps from 40 to 60 FPS when motion slows and time permits. It prepares both adjacent clips. Fixed 60 disables all three features. Canvas draws are measured in your browser. Test actual display timing on the glasses separately.',
    key:'Arrow keys change motion. Space pauses or resumes.',restart:'Restart',demo:'Motion preview',restartHint:'Restart at 40 FPS'
  },
  fr:{
    language:'Français',locale:'fr',title:'Atelier de mouvement',action:'Choisir un mouvement',space:'Cosmonaute',
    list:{Hello:'Salut',Jog:'Course sur place',Open:'Pas écartés',March:'Marche',Target:'Pointe du pied',Knee:'Montées de genoux',Curl:'Talons-fesses',Easy:'Retour au calme'},
    next:'Suivant',previous:'Précédent',pause:'Pause',play:'Reprendre',swipe:'Balayez pour changer',tap:'Touchez',
    target:'Cible',draws:'Dessins Canvas',ready:'Images préparées',hit:'Prêtes au changement',unit:'images',
    control:'Lecture',on:'Adaptative',off:'60 fixes',failed:'Échec du chargement',loading:'Chargement',
    cue:'Attendez la fin du préchargement, changez de mouvement puis comparez avec le mode fixe.',sub:'Vue fixe · Écran vert',
    note:'Le mode adaptatif passe par paliers de 40 à 60 images/s quand le geste ralentit et que le temps le permet. Il prépare les deux séquences voisines. Le mode fixe désactive les trois mécanismes. Le compteur mesure les dessins du navigateur. Vérifiez l’affichage sur les lunettes séparément.',
    key:'Les flèches changent le mouvement. La barre d’espace suspend ou reprend la lecture.',restart:'Recommencer',demo:'Aperçu du mouvement',restartHint:'Repartir à 40 images/s'
  },
  ja:{
    language:'日本語',locale:'ja',title:'モーションラボ',action:'動きを選択',space:'宇宙の仲間',
    list:{Hello:'手を振る',Jog:'小走り',Open:'ステップジャック',March:'足踏み',Target:'つま先タッチ',Knee:'もも上げ',Curl:'かかと上げ',Easy:'クールダウン'},
    next:'次へ',previous:'前へ',pause:'一時停止',play:'再開',swipe:'スワイプで切替',tap:'タップで',
    target:'目標 FPS',draws:'描画回数',ready:'前後の動作を先読み',hit:'切替時に準備済み',unit:'枚',
    control:'再生方式',on:'自動調整',off:'60 固定',failed:'読み込み失敗',loading:'準備中',
    cue:'先読みが終わったら動きを切り替え、60 固定と比べてください。',sub:'固定視点 · 単色グリーン',
    note:'自動調整では描画に余裕があり、動きが穏やかなときに 40 から 60 FPS まで段階的に上げ、前後の動作を先読みします。60 固定では 3 機能を無効にします。描画回数はブラウザーの測定値です。グラスの表示頻度は実機で確認してください。',
    key:'矢印キーで動作を切り替え、スペースキーで一時停止・再開します。',restart:'最初から',demo:'動きのプレビュー',restartHint:'40 FPS から再開'
  }
}
