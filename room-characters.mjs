export const characters = new Map([
  ['cat', '고양이'], ['squirrel', '다람쥐'], ['mouse', '생쥐'],
  ['shiba', '시바견'], ['puppy', '말티즈'], ['dachshund', '닥스훈트'],
  ['rabbit', '토끼'], ['pony', '조랑말'], ['sheep', '양'],
  ['hamster', '햄스터'], ['rooster', '닭'], ['chick', '병아리']
]);
export const people = new Map([
  ['man','남성'], ['woman','여성'], ['neutral','대머리'],
  ['person-sprout','도준'], ['person-glasses','동현'], ['person-buns','민정'],
  ['person-buzz','유민'], ['person-bowl','주원'], ['person-sleepy','민']
]);
export function sceneCharacter(member){
  if(people.has(member.avatar))return member.avatar;
  return characters.has(member.room_character)?member.room_character:'cat';
}
