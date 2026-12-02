export const actions = [
  {actionId:'tv-on',kind:'tv',capability:'power.set',value:true,required:true},
  {actionId:'light-dim',kind:'light',capability:'brightness.set',value:30,required:false},
  {actionId:'curtain-close',kind:'curtain',capability:'position.set',value:'closed',required:false}
];
export const movieTemplate={id:'movie-night',name:'영화 보기',anchor:'sofa',actions};
const purifyAir={actionId:'air-clean',kind:'purifier',capability:'mode.set',value:'auto',label:'자동 청정',required:false};
export const applianceTemplates=[
  {id:'room-comfort',name:'쾌적한 방',anchor:'air',actions:[
    {actionId:'air-cool',kind:'air',capability:'mode.set',value:'cool',label:'냉방',required:true},
    purifyAir
  ]},
  {id:'clothes-care',name:'의류 관리',anchor:'washer',actions:[
    {actionId:'wash-normal',kind:'washer',capability:'cycle.set',value:'normal',label:'표준 세탁',required:true},
    {actionId:'style-refresh',kind:'styler',capability:'cycle.set',value:'refresh',label:'리프레시',required:false}
  ]},
  {id:'cleaning-time',name:'청소 시간',anchor:'robot_vacuum',actions:[
    {actionId:'robot-clean',kind:'robot_vacuum',capability:'operation.set',value:'start',label:'바닥 청소',required:true},
    purifyAir
  ]}
];
