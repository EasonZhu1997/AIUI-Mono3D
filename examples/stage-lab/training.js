// Two separate meshes and time bases. The parent owns the 12 px side
// margins, the 28 px header/footer and every control around the viewport.
export const trainingStage={
  viewport:{x:12,y:28,width:456,height:296},ownsSurface:false,
  camera:{mode:'simulate'},
  layers:[
    {id:'left',asset:'original',clip:'jog',transform:{x:102,y:160,yaw:8},
      crop:{x:0,y:0,width:228,height:296}},
    {id:'right',asset:'boxing',clip:'boxing',transform:{x:354,y:160,yaw:-8},
      crop:{x:228,y:0,width:228,height:296}}
  ],
  triggers:[
    {axis:'yaw',degrees:3,dwellMs:450,layer:'left',clip:'rope'},
    {axis:'yaw',degrees:-3,dwellMs:450,layer:'right',clip:'jog'},
    {key:'Enter',layer:'left',clip:'jog'}
  ]
}
