const kinds={
  'TV':'tv','모니터':'monitor','에어컨':'air','공기청정기':'purifier','가습기':'humidifier','제습기':'dehumidifier',
  '조명':'light','조명 스위치':'switch','AI 홈 허브':'hub','로봇청소기':'robot_vacuum','냉장고':'fridge',
  '세탁기':'washer','건조기':'dryer','스타일러':'styler'
};
const byKey={tv:'tv',monitor:'monitor',ac:'air',purifier:'purifier',humid:'humidifier',dehumid:'dehumidifier',
  light:'light',switch:'switch',hub:'hub',robot:'robot_vacuum',fridge:'fridge',washer:'washer',dryer:'dryer'};

export function applianceKind(device){
  const key=device?.k||'';
  return kinds[device?.category]||byKey[key.split(':')[1]]||
    ({floor_lamp:'light',wall_light:'light',tvset:'tv',standbyme:'tv',tower_ac:'air',wall_ac:'air',puri_p:'purifier',
      humidifier:'humidifier',dehumidifier:'dehumidifier',robot_vacuum:'robot_vacuum',monitor:'monitor',dryer:'dryer',styler:'styler'})[key]||
    device?.kind;
}

export const powerToggleKinds=new Set(['tv','monitor','air','purifier','humidifier','dehumidifier','light']);
export const laundryKinds=new Set(['washer','dryer','styler']);

const switches={'TMCS1W4W':1,'TMCS2W4W':2,'TMCS3W4W':3};
export function connectedLights(sw,items){
  const count=switches[String(sw?.k).split(':')[2]];
  if(!count||!Array.isArray(sw.links)||new Set(sw.links).size!==count||sw.links.length!==count)return [];
  const lights=sw.links.map(id=>items.find(item=>item?.id===id&&applianceKind(item)==='light'&&!item.exhibit&&item.bundleId==null));
  return lights.every(Boolean)?lights:[];
}

export function controlledLights(item,items){
  const kind=applianceKind(item);
  if(kind==='switch')return connectedLights(item,items);
  if(kind!=='hub')return [];
  return [...new Set(items.filter(sw=>applianceKind(sw)==='switch'&&!sw.exhibit&&sw.bundleId==null)
    .flatMap(sw=>connectedLights(sw,items)))];
}

// A hub acts on lights through switches linked in this room. It has no power action of its own.
const controls=[
  ['tv-on','tv',true,'TV 켜기'],['tv-off','tv',false,'TV 끄기'],
  ['light-on','light',true,'조명 켜기'],['light-off','light',false,'조명 끄기'],
  ['air-on','air',true,'에어컨 켜기'],['air-off','air',false,'에어컨 끄기'],
  ['purifier-on','purifier',true,'공기청정기 켜기'],['purifier-off','purifier',false,'공기청정기 끄기'],
  ['humidifier-on','humidifier',true,'가습기 켜기'],['humidifier-off','humidifier',false,'가습기 끄기'],
  ['dehumidifier-on','dehumidifier',true,'제습기 켜기'],['dehumidifier-off','dehumidifier',false,'제습기 끄기'],
  ['switch-on','switch',true,'스위치 연결 조명 모두 켜기'],['switch-off','switch',false,'스위치 연결 조명 모두 끄기'],
  ['hub-lights-on','hub',true,'허브로 연결 조명 켜기'],['hub-lights-off','hub',false,'허브로 연결 조명 끄기'],
  ['robot-clean','robot_vacuum',true,'자동 청소'],['robot-pause','robot_vacuum',false,'충전대로 복귀']
];
export const powerOperations=Object.fromEntries(controls.map(([actionId,kind,value,label])=>[actionId,{actionId,kind,value,label}]));
const modes=[
  {actionId:'air-cool',kind:'air',label:'냉방'},
  {actionId:'air-dry',kind:'air',label:'제습'},
  {actionId:'air-fan',kind:'air',label:'송풍'},
  {actionId:'air-clean',kind:'purifier',label:'자동 청정'},
  {actionId:'air-quiet',kind:'purifier',label:'취침(저소음)'},
  {actionId:'humidify',kind:'humidifier',label:'가습'},
  {actionId:'dehumid-auto',kind:'dehumidifier',label:'자동 제습'}
];
export const commonModes=Object.fromEntries(modes.map(mode=>[mode.actionId,mode]));
export const commonModesFor=kind=>modes.filter(mode=>mode.kind===kind);
export const airOffTimer={actionId:'air-timer-off',kind:'air',label:'꺼짐 예약',min:1,max:8};
export const validTimerHours=hours=>Number.isInteger(hours)&&hours>=airOffTimer.min&&hours<=airOffTimer.max;
export const localPreparationOperation=operation=>['wash-normal','style-refresh'].includes(operation);
export function powerEffect(kind,on){
  return kind==='tv'||kind==='monitor'?kind+(on?'-on':'-off'):
    kind==='light'?(on?'light-on':'light-off'):on?kind:'power-off';
}
