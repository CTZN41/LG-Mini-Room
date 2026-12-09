export const statusMessageLimit=30;
export const statusMessagePreviewLimit=8;
const segmenter=new Intl.Segmenter('ko',{granularity:'grapheme'});
export function limitStatusMessage(value,limit=statusMessageLimit){
  let result='',count=0;
  for(const {segment} of segmenter.segment(value)){
    if(count++===limit)break;
    result+=segment;
  }
  return result;
}
