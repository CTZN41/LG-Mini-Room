export const statusMessageLimit=8;
const segmenter=new Intl.Segmenter('ko',{granularity:'grapheme'});
export function limitStatusMessage(value){
  let result='',count=0;
  for(const {segment} of segmenter.segment(value)){
    if(count++===statusMessageLimit)break;
    result+=segment;
  }
  return result;
}
